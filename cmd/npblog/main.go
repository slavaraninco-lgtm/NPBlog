package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"npblog/internal/app"
	"npblog/internal/config"
	"npblog/internal/service"
)

func listenWithRetry(addr string, attempts int, delay time.Duration) (net.Listener, error) {
	var lastErr error
	for i := 0; i < attempts; i++ {
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			return ln, nil
		}
		lastErr = err
		time.Sleep(delay)
	}
	return nil, lastErr
}

func spawnRestartProcess() error {
	exePath, err := os.Executable()
	if err != nil || exePath == "" {
		return fmt.Errorf("cannot locate executable: %w", err)
	}
	newPath := exePath + ".new"
	args := os.Args[1:]

	if _, statErr := os.Stat(newPath); statErr == nil {
		if runtime.GOOS == "windows" {
			// Отложенная замена заблокированного .exe через cmd сразу после освобождения порта
			quotedArgs := make([]string, len(args))
			for i, a := range args {
				quotedArgs[i] = `"` + strings.ReplaceAll(a, `"`, `\"`) + `"`
			}
			script := fmt.Sprintf(`timeout /t 1 /nobreak >nul & move /y "%s" "%s" & "%s" %s`,
				newPath, exePath, exePath, strings.Join(quotedArgs, " "))
			cmd := exec.Command("cmd", "/c", script)
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			return cmd.Start()
		}
		_ = os.Rename(newPath, exePath)
	}

	cmd := exec.Command(exePath, args...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Start()
}

func main() {
	cfg, err := config.LoadConfig()
	if err != nil {
		log.Fatalf("Ошибка загрузки конфигурации: %v", err)
	}
	service.CleanupOldBinaries(cfg.BaseDir)

	srvComp := app.NewServer(cfg, true)
	fmt.Print(srvComp.SelfTest.FormatConsoleReport(srvComp.SelfTestReport))
	if !srvComp.SelfTestReport.Passed {
		log.Printf("⚠️ ВНИМАНИЕ: %s", srvComp.SelfTestReport.Summary)
	}
	serverAddr := app.ListenAddress(cfg)

	restartCh := make(chan struct{}, 1)
	srvComp.System.SetRestartFunc(func() error {
		select {
		case restartCh <- struct{}{}:
			return nil
		default:
			return nil
		}
	})

	ln, err := listenWithRetry(serverAddr, 20, 200*time.Millisecond)
	if err != nil && !cfg.PortExplicit && cfg.FallbackPort != "" && cfg.FallbackPort != cfg.Port {
		// Do not leave the process without a listener when a port from the settings
		// is occupied or unavailable. Fall back to the operator-provided/default port.
		fallbackAddr := net.JoinHostPort(cfg.Host, cfg.FallbackPort)
		log.Printf("⚠️ Не удалось открыть порт %s из настроек: %v. Использую порт %s.", cfg.Port, err, cfg.FallbackPort)
		cfg.Port = cfg.FallbackPort
		serverAddr = fallbackAddr
		ln, err = listenWithRetry(serverAddr, 20, 200*time.Millisecond)
	}
	if err != nil {
		log.Fatalf("Критическая ошибка открытия порта %s: %v", serverAddr, err)
	}

	srv := &http.Server{
		Addr:         serverAddr,
		Handler:      srvComp.Router,
		ReadTimeout:  60 * time.Second,
		WriteTimeout: 0, // Не ограничиваем время записи для поддержки непрерывных SSE потоков (FTP синхронизация и др.)
		IdleTimeout:  120 * time.Second,
	}

	go func() {
		log.Printf("🚀 NPBlog Go Сервер запущен на http://%s", serverAddr)
		log.Printf("📁 Рабочая директория: %s", cfg.BaseDir)
		log.Printf("🎨 Каталог ресурсов (Hybrid): %s", cfg.AssetsDir)
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Критическая ошибка сервера: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, os.Interrupt, syscall.SIGTERM)

	select {
	case <-quit:
		log.Println("🛑 Остановка сервера NPBlog...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := srv.Shutdown(ctx); err != nil {
			log.Fatalf("Ошибка при остановке сервера: %v", err)
		}
		log.Println("✅ Сервер успешно остановлен")

	case <-restartCh:
		log.Println("🔄 Перезапуск сервера NPBlog после обновления...")
		time.Sleep(180 * time.Millisecond)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = srv.Shutdown(ctx)
		cancel()
		if err := spawnRestartProcess(); err != nil {
			log.Fatalf("Ошибка запуска новой версии сервера: %v", err)
		}
		log.Println("✅ Новый экземпляр сервера запущен, завершение старого процесса...")
	}
}
