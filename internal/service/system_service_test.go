package service

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"npblog/internal/config"
	"npblog/internal/domain"
	"npblog/updateserver"
)

func TestIsNewerVersion(t *testing.T) {
	tests := []struct {
		name    string
		latest  string
		current string
		want    bool
	}{
		{name: "newer patch", latest: "2.361", current: "2.360", want: true},
		{name: "older release", latest: "2.359", current: "2.360", want: false},
		{name: "same version", latest: "2.360", current: "2.360", want: false},
		{name: "numeric segments", latest: "2.100", current: "2.99", want: true},
		{name: "newer major", latest: "3.0", current: "2.360", want: true},
		{name: "release tag prefix", latest: "v2.361", current: "2.360", want: true},
		{name: "equivalent zero padding", latest: "2.360.0", current: "2.360", want: false},
		{name: "missing latest", latest: "", current: "2.360", want: false},
		{name: "invalid latest", latest: "development", current: "2.360", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := isNewerVersion(tt.latest, tt.current); got != tt.want {
				t.Fatalf("isNewerVersion(%q, %q) = %v, want %v", tt.latest, tt.current, got, tt.want)
			}
		})
	}
}

func buildTestUpdateZip(t *testing.T, entries map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range entries {
		fw, err := zw.Create(name)
		if err != nil {
			t.Fatalf("zip create %q: %v", name, err)
		}
		if _, err := fw.Write([]byte(content)); err != nil {
			t.Fatalf("zip write %q: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("zip close: %v", err)
	}
	return buf.Bytes()
}

func newTestSystemEnv(t *testing.T, serverURL string) (string, *SystemService) {
	t.Helper()
	tmpDir := t.TempDir()

	mustWrite := func(rel, content string) {
		full := filepath.Join(tmpDir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil {
			t.Fatalf("mkdir %s: %v", full, err)
		}
		if err := os.WriteFile(full, []byte(content), 0644); err != nil {
			t.Fatalf("write %s: %v", full, err)
		}
	}

	mustWrite("version.json", `{"version":"2.361","dev":false,"last_updated":"2026-11-28","changelog":["init"]}`)
	mustWrite("editor_settings.json", `{"blogPaths":["data","data_custom"],"update_server_url":"`+serverURL+`"}`)
	mustWrite("sessions.json", `{"secret-session":"token-value"}`)
	mustWrite("data/blog/posts/post1.json", `{"id":"post1","title":"User Post"}`)
	mustWrite("data_custom/blog/posts/post2.json", `{"id":"post2","title":"Alt Blog Post"}`)
	mustWrite("old_back/index.php", `<?php echo 'legacy';`)
	mustWrite("updateserver/config.json", `{"admin_port":"8091","update_port":"8090"}`)
	mustWrite("web/templates/editor.html", `<html>old-ui</html>`)
	mustWrite("npblog.exe", `OLD_WIN_BIN`)
	mustWrite("npblog", `OLD_LINUX_BIN`)
	mustWrite("dist/npblog.exe", `OLD_DIST_WIN_BIN`)
	mustWrite("dist/npblog-linux-amd64", `OLD_DIST_LINUX_BIN`)

	cfg := &config.AppConfig{
		BaseDir:   tmpDir,
		AssetsDir: tmpDir,
		Settings: domain.EditorSettings{
			UpdateServerURL: serverURL,
			BlogPaths:       []string{"data", "data_custom"},
		},
	}
	storage := NewStorageService(cfg)
	return tmpDir, NewSystemService(cfg, storage)
}

func TestUpdateServerEndToEndCheckPrepareApplyAndUserDataProtection(t *testing.T) {
	updApp, err := updateserver.NewApp(t.TempDir())
	if err != nil {
		t.Fatalf("updateserver.NewApp: %v", err)
	}
	updSrv := httptest.NewServer(updApp.UpdateRouter())
	defer updSrv.Close()
	admSrv := httptest.NewServer(updApp.AdminRouter())
	defer admSrv.Close()

	archiveBytes := buildTestUpdateZip(t, map[string]string{
		"NPBlog/version.json":                  `{"version":"2.362","changelog":["Release 2.362"]}`,
		"NPBlog/web/templates/editor.html":     `<html>new-server-ui</html>`,
		"NPBlog/npblog.exe":                    `NEW_WIN_BIN`,
		"NPBlog/npblog":                        `NEW_LINUX_BIN`,
		"NPBlog/dist/npblog.exe":               `NEW_DIST_WIN_BIN`,
		"NPBlog/dist/npblog-linux-amd64":       `NEW_DIST_LINUX_BIN`,
		"NPBlog/editor_settings.json":          `{"hacked":true}`,
		"NPBlog/data/blog/posts/post1.json":    `{"title":"OVERWRITTEN"}`,
		"NPBlog/data_custom/blog/posts/p.json": `{"title":"OVERWRITTEN_ALT"}`,
		"NPBlog/old_back/index.php":            `OVERWRITTEN_OLD_BACK`,
		"NPBlog/updateserver/config.json":      `{"hacked":true}`,
		"NPBlog/sessions.json":                 `{}`,
	})

	// Загружаем релиз 2.362 в Update Server через его Admin API
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("version", "2.362")
	_ = mw.WriteField("changelog", "Обновление через Update Server\nБезопасная замена")
	fw, _ := mw.CreateFormFile("file", "npblog-update-2.362.zip")
	_, _ = fw.Write(archiveBytes)
	_ = mw.Close()
	upResp, err := http.Post(admSrv.URL+"/admin/api/releases", mw.FormDataContentType(), &body)
	if err != nil || upResp.StatusCode != http.StatusCreated {
		t.Fatalf("upload release failed: err=%v status=%v", err, upResp)
	}
	_ = upResp.Body.Close()

	tmpDir, sysSvc := newTestSystemEnv(t, updSrv.URL)

	// 1. Проверка обновлений по серверу обновлений
	checkRes := sysSvc.CheckAutoUpdate("", true)
	if !checkRes.Success || !checkRes.HasUpdate || checkRes.LatestVersion != "2.362" {
		t.Fatalf("unexpected CheckAutoUpdate result: %+v", checkRes)
	}
	if checkRes.SHA256 == "" || len(checkRes.Changelog) != 2 {
		t.Fatalf("expected SHA256 and changelog, got: %+v", checkRes)
	}

	// 2. Попытка подмены SHA256 должна отклоняться
	if _, err := sysSvc.PrepareAutoUpdate(UpdatePrepareRequest{
		ServerURL:  updSrv.URL,
		ArchiveURL: checkRes.DownloadURL,
		Version:    "2.362",
		SHA256:     "0000000000000000000000000000000000000000000000000000000000000000",
	}); err == nil {
		t.Fatal("expected SHA256 mismatch error")
	}

	// 3. Попытка SSRF на сторонний хост должна отклоняться
	if _, err := sysSvc.PrepareAutoUpdate(UpdatePrepareRequest{
		ServerURL:  updSrv.URL,
		ArchiveURL: "http://127.0.0.1:1/evil.zip",
		Version:    "2.362",
	}); err == nil {
		t.Fatal("expected SSRF host mismatch rejection")
	}

	// 4. Штатная заготовка + применение
	meta, err := sysSvc.PrepareAutoUpdate(UpdatePrepareRequest{
		ServerURL:  updSrv.URL,
		ArchiveURL: checkRes.DownloadURL,
		Version:    checkRes.LatestVersion,
		ReleaseID:  checkRes.ReleaseID,
		SHA256:     checkRes.SHA256,
		Changelog:  checkRes.Changelog,
	})
	if err != nil {
		t.Fatalf("PrepareAutoUpdate failed: %v", err)
	}

	applyRes, err := sysSvc.ApplyUpdate(meta.Token)
	if err != nil {
		t.Fatalf("ApplyUpdate failed: %v", err)
	}
	if !applyRes.Success || !applyRes.RestartRequired || applyRes.BackupFile == "" || applyRes.NewVersion != "2.362" {
		t.Fatalf("unexpected ApplyUpdate result: %+v", applyRes)
	}

	if _, err := os.Stat(filepath.Join(tmpDir, "editor_backup", applyRes.BackupFile)); err != nil {
		t.Fatalf("expected backup file: %v", err)
	}

	assertContent := func(rel, want string) {
		t.Helper()
		b, err := os.ReadFile(filepath.Join(tmpDir, filepath.FromSlash(rel)))
		if err != nil {
			t.Fatalf("missing file %s: %v", rel, err)
		}
		if string(b) != want {
			t.Fatalf("file %s content=%q, want %q", rel, string(b), want)
		}
	}

	// Системные компоненты обновились
	assertContent("web/templates/editor.html", `<html>new-server-ui</html>`)
	if runtime.GOOS == "windows" {
		assertContent("npblog.exe", `NEW_WIN_BIN`)
	} else {
		assertContent("npblog", `NEW_LINUX_BIN`)
	}

	// Пользовательские данные и папка updateserver остались нетронутыми
	assertContent("editor_settings.json", `{"blogPaths":["data","data_custom"],"update_server_url":"`+updSrv.URL+`"}`)
	assertContent("sessions.json", `{"secret-session":"token-value"}`)
	assertContent("data/blog/posts/post1.json", `{"id":"post1","title":"User Post"}`)
	assertContent("data_custom/blog/posts/post2.json", `{"id":"post2","title":"Alt Blog Post"}`)
	assertContent("old_back/index.php", `<?php echo 'legacy';`)
	assertContent("updateserver/config.json", `{"admin_port":"8091","update_port":"8090"}`)

	vRaw, err := os.ReadFile(filepath.Join(tmpDir, "version.json"))
	if err != nil {
		t.Fatalf("read version.json: %v", err)
	}
	var vd VersionData
	if err := json.Unmarshal(vRaw, &vd); err != nil {
		t.Fatalf("unmarshal version.json: %v", err)
	}
	if vd.Version != "2.362" {
		t.Fatalf("expected version.json=2.362, got %+v", vd)
	}

	// Повторная проверка обновлений -> версия 2.362 совпадает -> HasUpdate == false
	recheck := sysSvc.CheckAutoUpdate("", true)
	if !recheck.Success || recheck.HasUpdate {
		t.Fatalf("expected HasUpdate=false after updating to 2.362, got: %+v", recheck)
	}
}

func TestAtomicReplaceLiveRunningExecutable(t *testing.T) {
	// Копируем тестовый бинарник (самого себя, запускаем с -test.run=^$) как живой запущенный процесс и подменяем его на лету
	exeSelf, err := os.Executable()
	if err != nil {
		t.Fatalf("os.Executable: %v", err)
	}
	dir := t.TempDir()
	binName := "live_app"
	if runtime.GOOS == "windows" {
		binName = "live_app.exe"
	}
	livePath := filepath.Join(dir, binName)

	src, err := os.Open(exeSelf)
	if err != nil {
		t.Fatalf("open self: %v", err)
	}
	dst, err := os.OpenFile(livePath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		_ = src.Close()
		t.Fatalf("create livePath: %v", err)
	}
	if _, err := io.Copy(dst, src); err != nil {
		_ = src.Close()
		_ = dst.Close()
		t.Fatalf("copy livePath: %v", err)
	}
	_ = src.Close()
	_ = dst.Close()

	// Запускаем живой процесс через helper sub-test режим (NPBLOG_LIVE_SLEEP=1)
	if os.Getenv("NPBLOG_LIVE_SLEEP") == "1" {
		time.Sleep(5 * time.Second)
		return
	}

	cmd := exec.Command(livePath, "-test.run=^TestAtomicReplaceLiveRunningExecutable$")
	cmd.Env = append(os.Environ(), "NPBLOG_LIVE_SLEEP=1")
	if err := cmd.Start(); err != nil {
		t.Fatalf("start live exe: %v", err)
	}
	defer func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
			_, _ = cmd.Process.Wait()
		}
		CleanupOldBinaries(dir)
	}()

	time.Sleep(150 * time.Millisecond)

	// Пока процесс работает, подменяем его файл на новую сборку!
	newMarker := []byte("UPDATED_LIVE_BINARY_PAYLOAD")
	deferred, err := atomicReplaceBinary(livePath, newMarker)
	if err != nil {
		t.Fatalf("atomicReplaceBinary while process running failed: %v", err)
	}

	if !deferred {
		got, rErr := os.ReadFile(livePath)
		if rErr != nil {
			t.Fatalf("read replaced livePath: %v", rErr)
		}
		if !bytes.Equal(got, newMarker) {
			t.Fatalf("expected replaced payload, got len=%d", len(got))
		}
	} else {
		if _, sErr := os.Stat(livePath + ".new"); sErr != nil {
			t.Fatalf("expected .new file when deferred=true: %v", sErr)
		}
	}

	// Завершаем старый процесс и проверяем уборку .old.*
	_ = cmd.Process.Kill()
	_, _ = cmd.Process.Wait()
	CleanupOldBinaries(dir)
}

func TestPreviewUploadedUpdateZipRejectsZipSlip(t *testing.T) {
	_, sysSvc := newTestSystemEnv(t, "")

	evilZip := buildTestUpdateZip(t, map[string]string{
		"../evil_escape.php": "<?php phpinfo();",
		"version.json":       `{"version":"9.9.9"}`,
	})

	if _, err := sysSvc.PreviewUploadedUpdateZip(bytes.NewReader(evilZip), int64(len(evilZip))); err == nil {
		t.Fatal("expected Zip-Slip archive to be rejected by PreviewUploadedUpdateZip")
	}
}

func TestEd25519SignatureVerificationOnNPBlogClient(t *testing.T) {
	pub, priv, err := updateserver.GenerateEd25519KeyPair()
	if err != nil {
		t.Fatalf("GenerateEd25519KeyPair: %v", err)
	}

	updApp, err := updateserver.NewApp(t.TempDir())
	if err != nil {
		t.Fatalf("updateserver.NewApp: %v", err)
	}
	updSrv := httptest.NewServer(updApp.UpdateRouter())
	defer updSrv.Close()
	admSrv := httptest.NewServer(updApp.AdminRouter())
	defer admSrv.Close()

	pkg := buildTestUpdateZip(t, map[string]string{
		"NPBlog/web/templates/editor.html": "<html>signed-v2.362</html>",
		"NPBlog/version.json":              `{"version":"2.362"}`,
	})
	sum := sha256.Sum256(pkg)
	sig, err := updateserver.SignSHA256Hex(priv, hex.EncodeToString(sum[:]))
	if err != nil {
		t.Fatalf("SignSHA256Hex: %v", err)
	}

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("version", "2.362")
	_ = mw.WriteField("signature", sig)
	fw, _ := mw.CreateFormFile("file", "signed-2.362.zip")
	_, _ = fw.Write(pkg)
	_ = mw.Close()
	upResp, err := http.Post(admSrv.URL+"/admin/api/releases", mw.FormDataContentType(), &body)
	if err != nil || upResp.StatusCode != http.StatusCreated {
		t.Fatalf("upload failed: err=%v resp=%v", err, upResp)
	}
	_ = upResp.Body.Close()

	_, sysSvc := newTestSystemEnv(t, updSrv.URL)
	sysSvc.cfg.Settings.UpdatePublicKey = pub
	sysSvc.cfg.Settings.UpdateRequireSignature = true

	chk := sysSvc.CheckAutoUpdate("", true)
	if !chk.Success || !chk.HasUpdate || !chk.Signed || chk.Signature != sig {
		t.Fatalf("unexpected signed CheckAutoUpdate result: %+v", chk)
	}

	// Повреждённая подпись отклоняется
	if _, err := sysSvc.PrepareAutoUpdate(UpdatePrepareRequest{
		ServerURL:  updSrv.URL,
		ArchiveURL: chk.DownloadURL,
		Version:    "2.362",
		SHA256:     chk.SHA256,
		Signature:  "tampered-signature",
	}); err == nil {
		t.Fatal("expected PrepareAutoUpdate to reject tampered Ed25519 signature")
	}

	// Валидная подпись принимается
	meta, err := sysSvc.PrepareAutoUpdate(UpdatePrepareRequest{
		ServerURL:  updSrv.URL,
		ArchiveURL: chk.DownloadURL,
		Version:    "2.362",
		SHA256:     chk.SHA256,
		Signature:  chk.Signature,
	})
	if err != nil {
		t.Fatalf("expected valid signed PrepareAutoUpdate to succeed, got: %v", err)
	}
	if _, err := sysSvc.ApplyUpdate(meta.Token); err != nil {
		t.Fatalf("ApplyUpdate failed: %v", err)
	}
}

func TestSystemServiceStatusAndStopCallback(t *testing.T) {
	cfg := &config.AppConfig{BaseDir: t.TempDir()}
	storage := NewStorageService(cfg)
	service := NewSystemService(cfg, storage)

	status := service.GetStatus()
	if status.Status != "healthy" || status.Server == "" || status.StartedAt == "" {
		t.Fatalf("unexpected system status: %+v", status)
	}
	if status.UptimeSeconds < 0 || status.Uptime == "" {
		t.Fatalf("expected non-negative uptime metadata, got: %+v", status)
	}
	if err := service.TriggerStop(); err == nil {
		t.Fatalf("expected stop callback error when callback is not registered")
	}

	stopped := false
	service.SetStopFunc(func() error {
		stopped = true
		return nil
	})
	if err := service.TriggerStop(); err != nil {
		t.Fatalf("expected stop callback to succeed, got: %v", err)
	}
	if !stopped {
		t.Fatalf("expected registered stop callback to be invoked")
	}
}
