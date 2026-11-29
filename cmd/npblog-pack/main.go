package main

import (
	"archive/zip"
	"bufio"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"npblog/updateserver"
)

type versionJSON struct {
	Version     string   `json:"version"`
	Dev         bool     `json:"dev"`
	LastUpdated string   `json:"last_updated"`
	Changelog   []string `json:"changelog,omitempty"`
}

type settingsPartial struct {
	BlogPaths      []string `json:"blogPaths"`
	ActiveBlogPath string   `json:"active_blog_path"`
}

func resolveDefaultRoot() string {
	exe, err := os.Executable()
	if err == nil {
		dir := filepath.Dir(exe)
		low := strings.ToLower(dir)
		if !strings.Contains(low, "go-build") && !strings.Contains(low, `\temp\`) {
			return dir
		}
	}
	if wd, err := os.Getwd(); err == nil {
		return wd
	}
	return "."
}

func readProtectedDirs(root string) map[string]bool {
	protected := map[string]bool{
		"data":           true,
		"data_backup":    true,
		"editor_backup":  true,
		"sys_update_tmp": true,
		"rollback_tmp":   true,
		"old_back":       true,
		"updateserver":   true,
		".git":           true,
		".github":        true,
		".vscode":        true,
		".idea":          true,
		"node_modules":   true,
		"cmd":            true,
		"internal":       true,
		"api":            true,
	}
	raw, err := os.ReadFile(filepath.Join(root, "editor_settings.json"))
	if err != nil {
		return protected
	}
	var s settingsPartial
	if json.Unmarshal(raw, &s) == nil {
		addPath := func(p string) {
			p = strings.TrimSpace(p)
			if p == "" {
				return
			}
			abs := p
			if !filepath.IsAbs(abs) {
				abs = filepath.Join(root, p)
			}
			if rel, rErr := filepath.Rel(root, abs); rErr == nil && !strings.HasPrefix(rel, "..") {
				clean := strings.ToLower(strings.Trim(filepath.ToSlash(rel), "/"))
				if clean != "" && clean != "." {
					protected[clean] = true
				}
			}
		}
		for _, bp := range s.BlogPaths {
			addPath(bp)
		}
		addPath(s.ActiveBlogPath)
	}
	return protected
}

func rebuildProjectBinaries(root string) error {
	fmt.Println("🔨 Сборка актуальных бинарников NPBlog (Windows + Linux)...")
	distDir := filepath.Join(root, "dist")
	if err := os.MkdirAll(distDir, 0755); err != nil {
		return err
	}

	buildOne := func(goos, goarch, outPath string) error {
		cmd := exec.Command("go", "build", "-o", outPath, "./cmd/npblog")
		cmd.Dir = root
		env := os.Environ()
		if goos != "" {
			env = append(env, "GOOS="+goos)
		}
		if goarch != "" {
			env = append(env, "GOARCH="+goarch)
		}
		cmd.Env = env
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		return cmd.Run()
	}

	winDist := filepath.Join(distDir, "npblog.exe")
	if err := buildOne("windows", "amd64", winDist); err != nil {
		return fmt.Errorf("сборка windows/amd64: %w", err)
	}
	win386Dist := filepath.Join(distDir, "npblog-windows-386.exe")
	if err := buildOne("windows", "386", win386Dist); err != nil {
		return fmt.Errorf("сборка windows/386: %w", err)
	}
	linAmdDist := filepath.Join(distDir, "npblog-linux-amd64")
	if err := buildOne("linux", "amd64", linAmdDist); err != nil {
		return fmt.Errorf("сборка linux/amd64: %w", err)
	}
	lin386Dist := filepath.Join(distDir, "npblog-linux-386")
	if err := buildOne("linux", "386", lin386Dist); err != nil {
		return fmt.Errorf("сборка linux/386: %w", err)
	}
	linArmDist := filepath.Join(distDir, "npblog-linux-arm64")
	if err := buildOne("linux", "arm64", linArmDist); err != nil {
		return fmt.Errorf("сборка linux/arm64: %w", err)
	}

	if err := copyFile(winDist, filepath.Join(root, "npblog.exe")); err != nil {
		fmt.Printf("⚠️  Не удалось обновить корневой npblog.exe (возможно запущен): %v\n", err)
	}
	_ = copyFile(linAmdDist, filepath.Join(root, "npblog"))
	return nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(tmp)
		return err
	}
	_ = out.Close()
	return os.Rename(tmp, dst)
}

func sanitizeVersion(v string) string {
	v = strings.TrimSpace(v)
	v = strings.TrimPrefix(v, "v")
	v = strings.TrimPrefix(v, "V")
	return v
}

func addFileToZip(zw *zip.Writer, diskPath, archiveName string) error {
	info, err := os.Stat(diskPath)
	if err != nil || info.IsDir() {
		return nil
	}
	hdr, err := zip.FileInfoHeader(info)
	if err != nil {
		return err
	}
	hdr.Name = "NPBlog/" + strings.TrimPrefix(filepath.ToSlash(archiveName), "/")
	hdr.Method = zip.Deflate
	w, err := zw.CreateHeader(hdr)
	if err != nil {
		return err
	}
	f, err := os.Open(diskPath)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(w, f)
	return err
}

func packUpdateArchive(root, outZip, ver string, changelog []string) (int, int64, string, error) {
	protectedDirs := readProtectedDirs(root)

	tmpZip := outZip + ".tmp"
	outFile, err := os.OpenFile(tmpZip, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return 0, 0, "", err
	}

	zw := zip.NewWriter(outFile)
	fileCount := 0

	// 1. Системные каталоги фронтенда/ресурсов
	systemDirs := []string{"web", "lang", "modals", "assets", "editorjs"}
	for _, sd := range systemDirs {
		absSD := filepath.Join(root, sd)
		if _, err := os.Stat(absSD); os.IsNotExist(err) {
			continue
		}
		walkErr := filepath.Walk(absSD, func(path string, info os.FileInfo, err error) error {
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			relSlash := filepath.ToSlash(rel)
			lower := strings.ToLower(relSlash)
			if info.IsDir() {
				if protectedDirs[lower] {
					return filepath.SkipDir
				}
				return nil
			}
			if strings.HasSuffix(lower, ".zip") || strings.Contains(lower, ".old") || strings.HasSuffix(lower, ".new") || strings.HasSuffix(lower, ".key") || strings.HasSuffix(lower, ".sig") {
				return nil
			}
			if err := addFileToZip(zw, path, relSlash); err != nil {
				return err
			}
			fileCount++
			return nil
		})
		if walkErr != nil {
			_ = zw.Close()
			_ = outFile.Close()
			_ = os.Remove(tmpZip)
			return 0, 0, "", walkErr
		}
	}

	// 2. Системные файлы в корне (без пользовательских конфигов, секретов и ключей)
	systemRootFiles := []string{
		"editor-style.css",
		"editor-img.js",
		"editor_settings.example.json",
		"npblog.exe",
		"npblog",
		"dist/npblog.exe",
		"dist/npblog-windows-386.exe",
		"dist/npblog-linux-amd64",
		"dist/npblog-linux-386",
		"dist/npblog-linux-arm64",
	}
	for _, rf := range systemRootFiles {
		diskPath := filepath.Join(root, filepath.FromSlash(rf))
		if st, err := os.Stat(diskPath); err == nil && !st.IsDir() {
			if err := addFileToZip(zw, diskPath, rf); err != nil {
				_ = zw.Close()
				_ = outFile.Close()
				_ = os.Remove(tmpZip)
				return 0, 0, "", err
			}
			fileCount++
		}
	}

	// 3. Актуальный version.json внутри архива
	vData := versionJSON{
		Version:     ver,
		Dev:         false,
		LastUpdated: time.Now().UTC().Format(time.RFC3339),
		Changelog:   changelog,
	}
	vBytes, _ := json.MarshalIndent(vData, "", "  ")
	vBytes = append(vBytes, '\n')
	vw, err := zw.Create("NPBlog/version.json")
	if err != nil {
		_ = zw.Close()
		_ = outFile.Close()
		_ = os.Remove(tmpZip)
		return 0, 0, "", err
	}
	if _, err := vw.Write(vBytes); err != nil {
		_ = zw.Close()
		_ = outFile.Close()
		_ = os.Remove(tmpZip)
		return 0, 0, "", err
	}
	fileCount++

	if err := zw.Close(); err != nil {
		_ = outFile.Close()
		_ = os.Remove(tmpZip)
		return 0, 0, "", err
	}
	_ = outFile.Close()

	if err := os.Rename(tmpZip, outZip); err != nil {
		_ = os.Remove(tmpZip)
		return 0, 0, "", err
	}

	zf, err := os.Open(outZip)
	if err != nil {
		return fileCount, 0, "", err
	}
	defer zf.Close()
	st, _ := zf.Stat()
	h := sha256.New()
	_, _ = io.Copy(h, zf)
	return fileCount, st.Size(), hex.EncodeToString(h.Sum(nil)), nil
}

func main() {
	dirFlag := flag.String("dir", "", "Корневая директория NPBlog")
	verFlag := flag.String("version", "", "Версия редактора для архива обновления (например 2.362)")
	clFlag := flag.String("changelog", "", "Список изменений (через ';')")
	outFlag := flag.String("out", "", "Путь к итоговому .zip файлу")
	signKeyFlag := flag.String("sign-key", "", "Путь к приватному ключу Ed25519 (по умолчанию release_private.key если существует)")
	genKeysFlag := flag.Bool("gen-keys", false, "Сгенерировать пару ключей Ed25519 (release_private.key и release_public.key)")
	buildFlag := flag.Bool("build", false, "Пересобрать бинарники npblog.exe и linux перед упаковкой")
	noPauseFlag := flag.Bool("no-pause", false, "Не ждать нажатия Enter перед завершением")
	flag.Parse()

	root := strings.TrimSpace(*dirFlag)
	if root == "" {
		root = resolveDefaultRoot()
	}
	if abs, err := filepath.Abs(root); err == nil {
		root = abs
	}

	if *genKeysFlag {
		pub, priv, err := updateserver.GenerateEd25519KeyPair()
		if err != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка генерации ключей: %v\n", err)
			os.Exit(1)
		}
		privPath := filepath.Join(root, "release_private.key")
		pubPath := filepath.Join(root, "release_public.key")
		if err := os.WriteFile(privPath, []byte(priv+"\n"), 0600); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка записи %s: %v\n", privPath, err)
			os.Exit(1)
		}
		if err := os.WriteFile(pubPath, []byte(pub+"\n"), 0644); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка записи %s: %v\n", pubPath, err)
			os.Exit(1)
		}
		fmt.Printf("🔐 Ключи Ed25519 сгенерированы!\n")
		fmt.Printf("   Приватный (храните в тайне): %s\n", privPath)
		fmt.Printf("   Публичный (вставьте в NPBlog и updateserver): %s\n", pub)
		if !*noPauseFlag && runtime.GOOS == "windows" {
			fmt.Print("\nНажмите Enter для выхода...")
			_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
		}
		return
	}

	var curV versionJSON
	if raw, err := os.ReadFile(filepath.Join(root, "version.json")); err == nil {
		_ = json.Unmarshal(raw, &curV)
	}
	if curV.Version == "" {
		curV.Version = "2.361"
	}

	ver := sanitizeVersion(*verFlag)
	interactive := flag.NFlag() == 0 && !*noPauseFlag

	if interactive {
		reader := bufio.NewReader(os.Stdin)
		fmt.Printf("==============================================\n")
		fmt.Printf("  NPBlog Update Package Builder\n")
		fmt.Printf("  Корень проекта: %s\n", root)
		fmt.Printf("==============================================\n")
		fmt.Printf("Введите версию обновления [по умолчанию %s]: ", curV.Version)
		if line, err := reader.ReadString('\n'); err == nil {
			line = sanitizeVersion(line)
			if line != "" {
				ver = line
			}
		}
		if *clFlag == "" {
			fmt.Print("Краткий список изменений (через ';', Enter — из version.json): ")
			if line, err := reader.ReadString('\n'); err == nil {
				*clFlag = strings.TrimSpace(line)
			}
		}
	}

	if ver == "" {
		ver = sanitizeVersion(curV.Version)
	}

	var changelog []string
	if strings.TrimSpace(*clFlag) != "" {
		for _, part := range strings.Split(*clFlag, ";") {
			if t := strings.TrimSpace(part); t != "" {
				changelog = append(changelog, t)
			}
		}
	} else if len(curV.Changelog) > 0 {
		changelog = curV.Changelog
	}

	if *buildFlag {
		if err := rebuildProjectBinaries(root); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка сборки бинарников: %v\n", err)
			os.Exit(1)
		}
	}

	outZip := strings.TrimSpace(*outFlag)
	if outZip == "" {
		safeVer := strings.Map(func(r rune) rune {
			if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '-' || r == '_' {
				return r
			}
			return '_'
		}, ver)
		outZip = filepath.Join(root, fmt.Sprintf("npblog-update-%s.zip", safeVer))
	} else if !filepath.IsAbs(outZip) {
		outZip = filepath.Join(root, outZip)
	}

	count, size, sha, err := packUpdateArchive(root, outZip, ver, changelog)
	if err != nil {
		fmt.Fprintf(os.Stderr, "❌ Ошибка создания архива обновления: %v\n", err)
		os.Exit(1)
	}

	// Цифровая подпись Ed25519 (если задан -sign-key или в корне есть release_private.key)
	keyPath := strings.TrimSpace(*signKeyFlag)
	if keyPath == "" {
		defKey := filepath.Join(root, "release_private.key")
		if _, err := os.Stat(defKey); err == nil {
			keyPath = defKey
		}
	}
	var sigB64, pubB64, sigPath string
	if keyPath != "" {
		rawKey, kErr := os.ReadFile(keyPath)
		if kErr != nil {
			fmt.Fprintf(os.Stderr, "❌ Не удалось прочитать ключ подписи %s: %v\n", keyPath, kErr)
			os.Exit(1)
		}
		priv, pErr := updateserver.ParsePrivateKey(string(rawKey))
		if pErr != nil {
			fmt.Fprintf(os.Stderr, "❌ Некорректный приватный ключ %s: %v\n", keyPath, pErr)
			os.Exit(1)
		}
		sig, sErr := updateserver.SignSHA256Hex(string(rawKey), sha)
		if sErr != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка подписи архива: %v\n", sErr)
			os.Exit(1)
		}
		sigB64 = sig
		pubB64 = base64.StdEncoding.EncodeToString(priv.Public().(ed25519.PublicKey))
		sigPath = outZip + ".sig"
		if err := os.WriteFile(sigPath, []byte(sigB64+"\n"), 0644); err != nil {
			fmt.Fprintf(os.Stderr, "❌ Ошибка записи файла подписи %s: %v\n", sigPath, err)
			os.Exit(1)
		}
	}

	fmt.Printf("\n✅ Архив обновления успешно собран!\n")
	fmt.Printf("   Файл   : %s\n", outZip)
	fmt.Printf("   Версия : %s\n", ver)
	fmt.Printf("   Файлов : %d\n", count)
	fmt.Printf("   Размер : %.2f МБ\n", float64(size)/(1024*1024))
	fmt.Printf("   SHA-256: %s\n", sha)
	if sigB64 != "" {
		fmt.Printf("   Подпись (.sig): %s\n", sigPath)
		fmt.Printf("   Ed25519 Sign  : %s\n", sigB64)
		fmt.Printf("   Публичный ключ: %s\n", pubB64)
	} else {
		fmt.Printf("   Подпись: не выполнена (запустите -gen-keys для создания ключей Ed25519)\n")
	}
	fmt.Printf("\nЗагрузите этот ZIP-архив (и файл .sig при наличии) в веб-панель updateserver и укажите версию %s.\n", ver)

	if interactive && runtime.GOOS == "windows" {
		fmt.Print("\nНажмите Enter для выхода...")
		_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
	}
}
