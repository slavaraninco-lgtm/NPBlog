package legacy_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func buildBlogZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range files {
		writer, err := zw.Create(name)
		if err != nil {
			t.Fatalf("create zip entry %q: %v", name, err)
		}
		if _, err := io.WriteString(writer, content); err != nil {
			t.Fatalf("write zip entry %q: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
	return buf.Bytes()
}

func newImportBlogRequest(t *testing.T, zipData []byte, makeActive bool) *http.Request {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	filePart, err := mw.CreateFormFile("file", "blog.zip")
	if err != nil {
		t.Fatalf("create multipart file: %v", err)
	}
	if _, err := filePart.Write(zipData); err != nil {
		t.Fatalf("write multipart file: %v", err)
	}
	if makeActive {
		_ = mw.WriteField("make_active", "true")
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/import_blog.php", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return req
}

func decodeJSONResponse(t *testing.T, body []byte) map[string]interface{} {
	t.Helper()
	var result map[string]interface{}
	if err := json.Unmarshal(body, &result); err != nil {
		t.Fatalf("decode JSON response: %v (%s)", err, string(body))
	}
	return result
}

func TestExportBlogCreatesReadyArchive(t *testing.T) {
	h, root := setupTestHandler(t)
	t.Cleanup(func() { os.RemoveAll(root) })

	uploads := filepath.Join(root, "data", "uploads")
	if err := os.MkdirAll(uploads, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(uploads, "photo.bin"), []byte("image-data"), 0644); err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	h.HandleExportBlog(rec, httptest.NewRequest(http.MethodGet, "/export_blog.php?blog=data", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("export status = %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Header().Get("Content-Disposition"), "npblog_data_") {
		t.Fatalf("unexpected Content-Disposition: %q", rec.Header().Get("Content-Disposition"))
	}

	archive, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
	if err != nil {
		t.Fatalf("export is not a valid zip: %v", err)
	}
	names := make(map[string]bool)
	for _, entry := range archive.File {
		names[entry.Name] = true
	}
	for _, expected := range []string{"data/blog.html", "data/blog-view-settings.json", "data/uploads/photo.bin"} {
		if !names[expected] {
			t.Fatalf("archive is missing %s; entries: %v", expected, names)
		}
	}
}

func TestImportBlogCreatesNewBlogWithoutOverwriting(t *testing.T) {
	h, root := setupTestHandler(t)
	t.Cleanup(func() { os.RemoveAll(root) })

	zipData := buildBlogZip(t, map[string]string{
		"imported_blog/blog.html":               "<html><body>Imported</body></html>",
		"imported_blog/blog-view-settings.json": `{"title":"Imported blog"}`,
		"imported_blog/blog/posts-meta.json":    `[]`,
		"imported_blog/uploads/sample.txt":      "sample",
	})

	rec := httptest.NewRecorder()
	h.HandleImportBlog(rec, newImportBlogRequest(t, zipData, true))
	if rec.Code != http.StatusOK {
		t.Fatalf("import status = %d: %s", rec.Code, rec.Body.String())
	}
	result := decodeJSONResponse(t, rec.Body.Bytes())
	if result["success"] != true || result["folder"] != "imported_blog" || result["title"] != "Imported blog" {
		t.Fatalf("unexpected import response: %v", result)
	}
	if _, err := os.Stat(filepath.Join(root, "imported_blog", "blog.html")); err != nil {
		t.Fatalf("imported blog.html is missing: %v", err)
	}

	settingsBytes, err := os.ReadFile(filepath.Join(root, "editor_settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	var settings map[string]interface{}
	if err := json.Unmarshal(settingsBytes, &settings); err != nil {
		t.Fatal(err)
	}
	if settings["active_blog_path"] != "imported_blog" {
		t.Fatalf("active blog was not updated: %v", settings["active_blog_path"])
	}
	paths, _ := settings["blog_paths"].([]interface{})
	found := false
	for _, item := range paths {
		if item == "imported_blog" {
			found = true
		}
	}
	if !found {
		t.Fatalf("imported blog is not registered in blog_paths: %v", paths)
	}

	// Importing the same archive again must not overwrite the first blog.
	rec = httptest.NewRecorder()
	h.HandleImportBlog(rec, newImportBlogRequest(t, zipData, false))
	result = decodeJSONResponse(t, rec.Body.Bytes())
	if result["success"] != true || result["folder"] != "imported_blog_2" {
		t.Fatalf("second import did not use a unique folder: %v", result)
	}
	content, err := os.ReadFile(filepath.Join(root, "imported_blog", "uploads", "sample.txt"))
	if err != nil || string(content) != "sample" {
		t.Fatalf("first imported blog was modified: %q, %v", string(content), err)
	}
}

func TestImportBlogRejectsZipSlipAndExecutableFiles(t *testing.T) {
	h, root := setupTestHandler(t)
	t.Cleanup(func() { os.RemoveAll(root) })

	badZip := buildBlogZip(t, map[string]string{
		"../evil.txt": "evil",
	})
	rec := httptest.NewRecorder()
	h.HandleImportBlog(rec, newImportBlogRequest(t, badZip, false))
	result := decodeJSONResponse(t, rec.Body.Bytes())
	if result["success"] == true {
		t.Fatalf("zip-slip archive was accepted: %v", result)
	}
	if _, err := os.Stat(filepath.Join(root, "evil.txt")); err == nil {
		t.Fatal("zip-slip file was written outside the blog folder")
	}

	badZip = buildBlogZip(t, map[string]string{
		"bad_blog/blog.html": "<html></html>",
		"bad_blog/shell.php": "<?php echo 1; ?>",
	})
	rec = httptest.NewRecorder()
	h.HandleImportBlog(rec, newImportBlogRequest(t, badZip, false))
	result = decodeJSONResponse(t, rec.Body.Bytes())
	if result["success"] == true {
		t.Fatalf("executable archive was accepted: %v", result)
	}
	if _, err := os.Stat(filepath.Join(root, "bad_blog")); err == nil {
		t.Fatal("rejected archive left an imported folder behind")
	}
}
