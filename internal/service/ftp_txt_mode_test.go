package service

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"npblog/internal/config"
)

func TestCollectTxtUploadItemsLayout(t *testing.T) {
	tempDir := t.TempDir()
	cfg := &config.AppConfig{BaseDir: tempDir, AssetsDir: tempDir}
	cfg.ReloadSettings()
	storage := NewStorageService(cfg)
	ftpSvc := NewFtpService(cfg, storage)

	txtDir := filepath.Join(tempDir, "data", "blog", "txt")
	if err := os.MkdirAll(txtDir, 0755); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"2.txt":        "<h3>Два</h3>\n<p>2</p>",
		"10.txt":       "<h3>Десять</h3>\n<p>10</p>",
		"1.txt":        "<h3>Один</h3>\n<p>1</p>",
		"notes.txt":    "not an article",
		"style.css":    "/* custom */",
		"ignored.html": "<p>x</p>",
	} {
		if err := os.WriteFile(filepath.Join(txtDir, name), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	mediaFiles := map[string]string{
		"uploads/image.png":       "png",
		"files/documents/doc.pdf": "pdf",
		"files/videos/clip.mp4":   "mp4",
		"fonts/custom.woff":       "woff",
		"smiles/set1/smile.png":   "smile",
		"backgrounds/bg.jpg":      "bg",
		"uploads/.DS_Store":       "junk",
	}
	for rel, content := range mediaFiles {
		full := filepath.Join(tempDir, "data", filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}

	items, totalBytes, err := ftpSvc.collectTxtUploadItems(filepath.Join(tempDir, "data"), "/public_html", context.Background())
	if err != nil {
		t.Fatalf("collectTxtUploadItems failed: %v", err)
	}
	if len(items) != 10 {
		t.Fatalf("expected 3 txt + 6 media + style.css, got %d: %+v", len(items), items)
	}
	wantRemote := []string{
		"/public_html/blog/1.txt",
		"/public_html/blog/2.txt",
		"/public_html/blog/10.txt",
		"/public_html/data/uploads/image.png",
		"/public_html/data/files/documents/doc.pdf",
		"/public_html/data/files/videos/clip.mp4",
		"/public_html/data/fonts/custom.woff",
		"/public_html/data/smiles/set1/smile.png",
		"/public_html/data/backgrounds/bg.jpg",
		"/public_html/style.css",
	}
	wantRel := []string{
		"blog/1.txt", "blog/2.txt", "blog/10.txt",
		"data/uploads/image.png",
		"data/files/documents/doc.pdf",
		"data/files/videos/clip.mp4",
		"data/fonts/custom.woff",
		"data/smiles/set1/smile.png",
		"data/backgrounds/bg.jpg",
		"style.css",
	}
	for i, item := range items {
		if item.remotePath != wantRemote[i] || item.relPath != wantRel[i] {
			t.Fatalf("item %d = (%q, %q), want (%q, %q)", i, item.relPath, item.remotePath, wantRel[i], wantRemote[i])
		}
	}
	if totalBytes <= 0 {
		t.Fatalf("totalBytes should be positive, got %d", totalBytes)
	}
	if items[2].remoteDir != "/public_html/blog" {
		t.Fatalf("txt remoteDir = %q", items[2].remoteDir)
	}
	if items[5].remoteDir != "/public_html/data/files/videos" {
		t.Fatalf("video remoteDir = %q", items[5].remoteDir)
	}
	if items[9].remoteDir != "/public_html" {
		t.Fatalf("style.css remoteDir = %q", items[9].remoteDir)
	}
	if items[9].localPath != filepath.Join(txtDir, "style.css") {
		t.Fatalf("style.css localPath = %q", items[9].localPath)
	}

	// With an empty remote base, files go to /blog/, media to /data/..., and style.css to /style.css.
	items, _, err = ftpSvc.collectTxtUploadItems(filepath.Join(tempDir, "data"), "", context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if items[0].remotePath != "/blog/1.txt" || items[3].remotePath != "/data/uploads/image.png" || items[len(items)-1].remotePath != "/style.css" {
		t.Fatalf("unexpected root paths: %+v", items)
	}

	// Missing style.css falls back to the embedded default stylesheet.
	if err := os.Remove(filepath.Join(txtDir, "style.css")); err != nil {
		t.Fatal(err)
	}
	items, _, err = ftpSvc.collectTxtUploadItems(filepath.Join(tempDir, "data"), "", context.Background())
	if err != nil {
		t.Fatal(err)
	}
	styleItem := items[len(items)-1]
	if styleItem.content == nil || !strings.Contains(string(styleItem.content), "max-width: 920px") {
		t.Fatalf("expected fallback style.css content, got %+v", styleItem)
	}
}

func TestCollectTxtUploadItemsMissingFolder(t *testing.T) {
	tempDir := t.TempDir()
	cfg := &config.AppConfig{BaseDir: tempDir, AssetsDir: tempDir}
	cfg.ReloadSettings()
	ftpSvc := NewFtpService(cfg, NewStorageService(cfg))
	if _, _, err := ftpSvc.collectTxtUploadItems(filepath.Join(tempDir, "data"), "", context.Background()); err == nil {
		t.Fatal("expected error for missing blog/txt folder")
	}
}

func TestUploadBlogStreamModeTxtReportsModeAndConnectionError(t *testing.T) {
	tempDir := t.TempDir()
	cfg := &config.AppConfig{BaseDir: tempDir, AssetsDir: tempDir}
	cfg.ReloadSettings()
	storage := NewStorageService(cfg)
	ftpSvc := NewFtpService(cfg, storage)

	txtDir := filepath.Join(tempDir, "data", "blog", "txt")
	if err := os.MkdirAll(txtDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(txtDir, "1.txt"), []byte("<h3>One</h3>\n<p>Text</p>"), 0644); err != nil {
		t.Fatal(err)
	}

	events := make([]string, 0)
	messages := make([]string, 0)
	err := ftpSvc.UploadBlogStreamMode(context.Background(), &FtpCredentials{
		Server:    "localhost",
		Protocol:  "ftp",
		Port:      21,
		Username:  "u",
		Password:  "p",
		RemoteDir: "/",
	}, "data", "txt", func(evtType string, data interface{}) {
		events = append(events, evtType)
		if m, ok := data.(map[string]interface{}); ok {
			if msg, ok := m["message"].(string); ok {
				messages = append(messages, msg)
			}
		}
	})
	if err == nil {
		t.Fatal("expected connection error for localhost")
	}
	hasModeLog := false
	hasError := false
	for _, evt := range events {
		if evt == "error" {
			hasError = true
		}
	}
	for _, msg := range messages {
		if strings.Contains(msg, "Режим TXT") {
			hasModeLog = true
		}
	}
	if !hasModeLog || !hasError {
		t.Fatalf("expected TXT mode log and error event; events=%v messages=%v", events, messages)
	}
}
