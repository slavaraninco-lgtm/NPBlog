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
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"
	"time"

	"npblog/internal/app"
	"npblog/internal/config"
	"npblog/internal/service"
)

// init ограничивает число P по умолчанию: NPBlog — лёгкий локальный сервер,
// и на многоядерных машинах стандартный GOMAXPROCS создаёт лишние потоки и
// служебные аллокации Go runtime. Пользователь может переопределить значение
// переменной окружения GOMAXPROCS.
func init() {
	if os.Getenv("GOMAXPROCS") == "" && runtime.NumCPU() > 2 {
		runtime.GOMAXPROCS(2)
	}
}

func isPortPermissionError(err error) bool {
	if err == nil {
		return false
	}
	if os.IsPermission(err) || errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "permission denied") ||
		strings.Contains(msg, "access is denied") ||
		strings.Contains(msg, "operation not permitted")
}

func listenWithRetry(addr string, attempts int, delay time.Duration) (net.Listener, error) {
	var lastErr error
	for i := 0; i < attempts; i++ {
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			return ln, nil
		}
		lastErr = err
		// Permission errors are permanent (for example port 80 without root/CAP_NET_BIND_SERVICE);
		// retrying only delays switching to a safe fallback port.
		if isPortPermissionError(err) {
			return nil, err
		}
		time.Sleep(delay)
	}
	return nil, lastErr
}

// fallbackPortCandidates returns free-port candidates to try when the configured port
// cannot be bound (occupied, privileged port without permissions, etc.).
func fallbackPortCandidates(requestedPort int, fallbackPort string) []int {
	seen := make(map[int]bool)
	if requestedPort > 0 {
		seen[requestedPort] = true
	}
	candidates := make([]int, 0, 12)
	add := func(port int) {
		if port < 1 || port > 65535 || seen[port] {
			return
		}
		seen[port] = true
		candidates = append(candidates, port)
	}
	if p, err := strconv.Atoi(strings.TrimSpace(fallbackPort)); err == nil {
		add(p)
	}
	// Common unprivileged HTTP ports first; this keeps Linux runs without root working.
	for port := 8080; port <= 8090; port++ {
		add(port)
	}
	// Last resort: let the OS pick any free ephemeral port.
	candidates = append(candidates, 0)
	return candidates
}

// listenOnFallbackPort tries fallback candidates and returns a bound listener and actual address.
func listenOnFallbackPort(cfg *config.AppConfig, requestedPort int) (net.Listener, string, int, error) {
	var lastErr error
	for _, port := range fallbackPortCandidates(requestedPort, cfg.FallbackPort) {
		addr := net.JoinHostPort(cfg.Host, strconv.Itoa(port))
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			actualPort := port
			if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok && tcpAddr.Port > 0 {
				actualPort = tcpAddr.Port
			}
			return ln, net.JoinHostPort(cfg.Host, strconv.Itoa(actualPort)), actualPort, nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = errors.New("нет доступных резервных портов")
	}
	return nil, "", 0, lastErr
}

// buildAutostartURL формирует локальный URL редактора для автоматического открытия в браузере.
func buildAutostartURL(cfg *config.AppConfig) string {
	host := strings.Trim(strings.TrimSpace(cfg.Host), "[]")
	if host == "" || host == "0.0.0.0" || host == "::" || host == "0:0:0:0:0:0:0:0" {
		host = "localhost"
	}
	port := strings.TrimSpace(cfg.Port)
	if port == "" {
		port = "80"
	}

	urlHost := host
	if strings.Contains(host, ":") {
		urlHost = "[" + host + "]"
	}
	if port != "80" {
		urlHost += ":" + port
	}
	return "http://" + urlHost + "/"
}

// openBrowserURL открывает URL в браузере по умолчанию без блокировки основного процесса.
func openBrowserURL(url string) error {
	var candidates [][]string
	switch runtime.GOOS {
	case "windows":
		candidates = [][]string{{"rundll32", "url.dll,FileProtocolHandler", url}}
	case "darwin":
		candidates = [][]string{{"open", url}}
	default:
		candidates = [][]string{
			{"xdg-open", url},
			{"gio", "open", url},
			{"sensible-browser", url},
		}
	}

	var lastErr error
	for _, candidate := range candidates {
		path, err := exec.LookPath(candidate[0])
		if err != nil {
			lastErr = err
			continue
		}
		cmd := exec.Command(path, candidate[1:]...)
		if err := cmd.Start(); err != nil {
			lastErr = err
			continue
		}
		go func(c *exec.Cmd) {
			_ = c.Wait()
		}(cmd)
		return nil
	}
	if lastErr == nil {
		lastErr = errors.New("не найден обработчик для открытия браузера")
	}
	return lastErr
}

func spawnRestartProcess() error {
	exePath, err := os.Executable()
	if err != nil || exePath == "" {
		return fmt.Errorf("cannot locate executable: %w", err)
	}
	newPath := exePath + ".new"
	args := os.Args[1:]
	restartEnv := append(os.Environ(), "NPBLOG_SKIP_AUTOSTART=1")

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
			cmd.Env = restartEnv
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			return cmd.Start()
		}
		_ = os.Rename(newPath, exePath)
	}

	cmd := exec.Command(exePath, args...)
	cmd.Env = restartEnv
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
	debug.FreeOSMemory()
	fmt.Print(srvComp.SelfTest.FormatConsoleReport(srvComp.SelfTestReport))
	if !srvComp.SelfTestReport.Passed {
		log.Printf("⚠️ ВНИМАНИЕ: %s", srvComp.SelfTestReport.Summary)
	}
	requestedPort, _ := strconv.Atoi(strings.TrimSpace(cfg.Port))
	serverAddr := app.ListenAddress(cfg)

	const (
		serverControlRestart = "restart"
		serverControlStop    = "stop"
	)
	controlCh := make(chan string, 1)
	sendControl := func(action string) error {
		select {
		case controlCh <- action:
			return nil
		default:
			return nil
		}
	}
	srvComp.System.SetRestartFunc(func() error { return sendControl(serverControlRestart) })
	srvComp.System.SetStopFunc(func() error { return sendControl(serverControlStop) })

	ln, err := listenWithRetry(serverAddr, 20, 200*time.Millisecond)
	if err != nil && !cfg.PortExplicit {
		// Port 80 on Linux requires root or CAP_NET_BIND_SERVICE, and a configured port
		// may be occupied. Try the fallback port, common unprivileged HTTP ports, then
		// an ephemeral port so the application still starts.
		fallbackLn, fallbackAddr, fallbackPort, fallbackErr := listenOnFallbackPort(cfg, requestedPort)
		if fallbackErr == nil {
			ln = fallbackLn
			serverAddr = fallbackAddr
			cfg.Port = strconv.Itoa(fallbackPort)
			fallbackReason := err
			err = nil
			log.Printf("⚠️ Не удалось открыть порт %d (%v). NPBlog запущен на свободном порту %d: %s", requestedPort, fallbackReason, fallbackPort, buildAutostartURL(cfg))
		} else {
			log.Printf("⚠️ Не удалось подобрать резервный порт: %v", fallbackErr)
		}
	}
	if err != nil {
		if isPortPermissionError(err) {
			log.Fatalf("Критическая ошибка открытия порта %s: %v. Запустите NPBlog с правами root, выдайте CAP_NET_BIND_SERVICE или укажите порт выше 1024 через -port.", serverAddr, err)
		}
		log.Fatalf("Критическая ошибка открытия порта %s: %v", serverAddr, err)
	}
	// Synchronize the actual port when binding an ephemeral port (for example :0).
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok && tcpAddr.Port > 0 && strconv.Itoa(tcpAddr.Port) != cfg.Port {
		cfg.Port = strconv.Itoa(tcpAddr.Port)
		serverAddr = net.JoinHostPort(cfg.Host, cfg.Port)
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

	if cfg.GetSettings().Autostart && os.Getenv("NPBLOG_SKIP_AUTOSTART") != "1" {
		browserURL := buildAutostartURL(cfg)
		go func() {
			// Небольшая задержка гарантирует, что HTTP-сервер уже принимает соединения.
			time.Sleep(350 * time.Millisecond)
			if err := openBrowserURL(browserURL); err != nil {
				log.Printf("⚠️ Не удалось автоматически открыть браузер (%s): %v", browserURL, err)
				return
			}
			log.Printf("🌐 Автоматически открываю редактор в браузере: %s", browserURL)
		}()
	}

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

	case action := <-controlCh:
		switch action {
		case serverControlRestart:
			log.Println("🔄 Перезапуск сервера NPBlog...")
			time.Sleep(180 * time.Millisecond)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			_ = srv.Shutdown(ctx)
			cancel()
			if err := spawnRestartProcess(); err != nil {
				log.Fatalf("Ошибка запуска новой версии сервера: %v", err)
			}
			log.Println("✅ Новый экземпляр сервера запущен, завершение старого процесса...")
		case serverControlStop:
			log.Println("🛑 Остановка сервера NPBlog по запросу из редактора...")
			time.Sleep(120 * time.Millisecond)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			if err := srv.Shutdown(ctx); err != nil {
				log.Printf("Ошибка при остановке сервера: %v", err)
			}
			cancel()
			log.Println("✅ Сервер успешно остановлен")
			return
		}
	}
}
