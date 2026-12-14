package service_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"npblog/internal/config"
	"npblog/internal/service"
)

func TestTxtPostSaveListUpdateDelete(t *testing.T) {
	tempDir := t.TempDir()
	cfg := &config.AppConfig{BaseDir: tempDir, AssetsDir: tempDir}
	cfg.ReloadSettings()
	storage := service.NewStorageService(cfg)
	postSvc := service.NewPostService(cfg, storage)

	id1, name1, err := postSvc.SaveTxtPost("data", "Первый <заголовок>", "<p>Контент 1</p>")
	if err != nil || id1 != 1 || name1 != "1.txt" {
		t.Fatalf("SaveTxtPost first = (%d, %q, %v)", id1, name1, err)
	}
	id2, name2, err := postSvc.SaveTxtPost("data", "Второй заголовок", "<p>Контент 2</p>")
	if err != nil || id2 != 2 || name2 != "2.txt" {
		t.Fatalf("SaveTxtPost second = (%d, %q, %v)", id2, name2, err)
	}

	txtDir := filepath.Join(tempDir, "data", "blog", "txt")
	firstBytes, err := os.ReadFile(filepath.Join(txtDir, "1.txt"))
	if err != nil {
		t.Fatal(err)
	}
	wantFirst := "<h3>Первый &lt;заголовок&gt;</h3>\n<p>Контент 1</p>"
	if string(firstBytes) != wantFirst {
		t.Fatalf("1.txt = %q; want %q", string(firstBytes), wantFirst)
	}

	stylePath := filepath.Join(txtDir, "style.css")
	styleBytes, err := os.ReadFile(stylePath)
	if err != nil {
		t.Fatalf("style.css was not created next to txt files: %v", err)
	}
	if !strings.Contains(string(styleBytes), "details") || !strings.Contains(string(styleBytes), "table") {
		t.Fatalf("style.css does not contain table/details rules: %q", string(styleBytes))
	}

	title, content, err := postSvc.GetTxtPostContent("data", 1)
	if err != nil || title != "Первый <заголовок>" || content != "<p>Контент 1</p>" {
		t.Fatalf("GetTxtPostContent = (%q, %q, %v)", title, content, err)
	}

	items, err := postSvc.ListTxtPosts("data")
	if err != nil || len(items) != 2 {
		t.Fatalf("ListTxtPosts = (%v, %v)", items, err)
	}
	if items[0].ID != 2 || items[0].Title != "Второй заголовок" || items[1].Title != "Первый <заголовок>" {
		t.Fatalf("unexpected txt list order/titles: %+v", items)
	}

	if err := postSvc.UpdateTxtPost("data", 1, "Обновлённый", "<p>Новый контент</p>"); err != nil {
		t.Fatalf("UpdateTxtPost failed: %v", err)
	}
	title, content, err = postSvc.GetTxtPostContent("data", 1)
	if err != nil || title != "Обновлённый" || content != "<p>Новый контент</p>" {
		t.Fatalf("updated content = (%q, %q, %v)", title, content, err)
	}

	renumbered, err := postSvc.DeleteTxtPost("data", 1)
	if err != nil || !renumbered {
		t.Fatalf("DeleteTxtPost = (%v, %v)", renumbered, err)
	}
	if _, err := os.Stat(filepath.Join(txtDir, "2.txt")); !os.IsNotExist(err) {
		t.Fatalf("2.txt should be renumbered to 1.txt")
	}
	title, content, err = postSvc.GetTxtPostContent("data", 1)
	if err != nil || title != "Второй заголовок" || content != "<p>Контент 2</p>" {
		t.Fatalf("renumbered txt content = (%q, %q, %v)", title, content, err)
	}

	id3, name3, err := postSvc.SaveTxtPost("data", "Третий", "text")
	if err != nil || id3 != 2 || name3 != "2.txt" {
		t.Fatalf("SaveTxtPost after delete = (%d, %q, %v)", id3, name3, err)
	}

	// A user-customized stylesheet must never be replaced by a later save.
	if err := os.WriteFile(stylePath, []byte("/* custom */"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, _, err := postSvc.SaveTxtPost("data", "Четвёртый", "text"); err != nil {
		t.Fatalf("SaveTxtPost with custom style failed: %v", err)
	}
	customStyle, _ := os.ReadFile(stylePath)
	if string(customStyle) != "/* custom */" {
		t.Fatalf("custom style.css was overwritten: %q", string(customStyle))
	}
}
