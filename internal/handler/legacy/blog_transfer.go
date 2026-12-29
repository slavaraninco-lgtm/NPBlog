package legacy

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	maxBlogArchiveEntries      = 50000
	maxBlogImportUploadBytes   = int64(1 << 30) // 1 GB
	maxBlogImportExtractedSize = int64(2 << 30) // 2 GB
)

// Blog archives are user content, so executable/server configuration files are
// rejected even if a crafted ZIP slips them into the blog folder.
var blogTransferBlockedExtensions = map[string]bool{
	"php": true, "phtml": true, "php3": true, "php4": true, "php5": true,
	"php7": true, "php8": true, "phps": true, "phar": true, "inc": true,
	"pht": true, "cgi": true, "pl": true, "py": true, "jsp": true,
	"asp": true, "aspx": true, "exe": true, "bat": true, "sh": true,
	"cmd": true, "htaccess": true, "htpasswd": true,
}

// Extensions that are already compressed do not benefit from Deflate and can
// make large blog exports unnecessarily slow.
var blogTransferStoredExtensions = map[string]bool{
	"jpg": true, "jpeg": true, "png": true, "gif": true, "webp": true,
	"avif": true, "mp3": true, "ogg": true, "opus": true, "m4a": true,
	"mp4": true, "webm": true, "mov": true, "mkv": true, "zip": true,
	"woff": true, "woff2": true,
}

var blogFolderCleaner = regexp.MustCompile(`[^a-zA-Z0-9_-]+`)

type blogTransferItem struct {
	Path   string `json:"path"`
	Title  string `json:"title"`
	Active bool   `json:"active"`
	Exists bool   `json:"exists"`
}

// HandleGetBlogs returns configured blogs with their display titles so the
// settings UI can offer an explicit export choice.
func (l *LegacyHandler) HandleGetBlogs(w http.ResponseWriter, r *http.Request) {
	settings := l.cfg.GetSettings()
	paths := make([]string, 0, len(settings.BlogPaths)+1)
	paths = append(paths, settings.BlogPaths...)
	if len(paths) == 0 && !isPlaceholderBlogPath(settings.ActiveBlogPath) {
		paths = append(paths, settings.ActiveBlogPath)
	}

	effectiveActive := l.storage.EffectiveActiveBlog(settings)
	items := make([]blogTransferItem, 0, len(paths))
	seen := make(map[string]bool, len(paths))
	for _, rawPath := range paths {
		trimmed := strings.TrimSpace(rawPath)
		if isPlaceholderBlogPath(trimmed) {
			continue
		}
		abs := l.storage.ResolveBlogAbsPath(trimmed)
		if abs == "" || seen[abs] {
			continue
		}
		seen[abs] = true

		exists := false
		if info, err := os.Stat(abs); err == nil && info.IsDir() {
			exists = true
		}
		items = append(items, blogTransferItem{
			Path:   trimmed,
			Title:  blogDisplayTitle(abs, trimmed),
			Active: l.storage.SameBlogPath(trimmed, effectiveActive),
			Exists: exists,
		})
	}

	l.jsonResponse(w, map[string]interface{}{
		"success": true,
		"blogs":   items,
	})
}

// HandleExportBlog validates the selected blog and streams a ready-to-import
// ZIP archive. The archive contains a single root folder named after the blog.
func (l *LegacyHandler) HandleExportBlog(w http.ResponseWriter, r *http.Request) {
	requested := strings.TrimSpace(r.URL.Query().Get("blog"))
	if requested == "" {
		l.errorResponse(w, "Блог для экспорта не выбран")
		return
	}
	configured, ok := l.configuredBlogPath(requested)
	if !ok {
		l.errorResponse(w, "Блог не найден в настройках")
		return
	}
	absDir := l.storage.ResolveBlogAbsPath(configured)
	if absDir == "" || !looksLikeBlogDir(absDir) {
		l.errorResponse(w, "Каталог блога недоступен или не похож на блог NPBlog")
		return
	}

	rootName := sanitizeBlogFolderName(filepath.Base(absDir))
	if rootName == "" {
		rootName = "blog"
	}

	filename := fmt.Sprintf("npblog_%s_%s.zip", rootName, time.Now().Format("20060102_150405"))
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	// Stream the archive directly to the client. Blogs can contain large media
	// files, so an intermediate ZIP on disk would needlessly double disk usage.
	if err := l.writeBlogArchive(absDir, rootName, w); err != nil {
		log.Printf("blog export failed: %v", err)
	}
}

// HandleImportBlog accepts a ZIP archive and creates a new blog folder. Existing
// folders are never overwritten: a unique suffix is added when necessary.
func (l *LegacyHandler) HandleImportBlog(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBlogImportUploadBytes)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		l.errorResponse(w, "Не удалось прочитать архив (возможно, он слишком большой)")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		l.errorResponse(w, "ZIP-архив не выбран")
		return
	}
	defer file.Close()
	if header.Size > maxBlogImportUploadBytes {
		l.errorResponse(w, "Архив превышает допустимый размер 1 ГБ")
		return
	}

	tmpFile, err := os.CreateTemp(l.cfg.BaseDir, ".blog_import_*.zip")
	if err != nil {
		l.errorResponse(w, "Не удалось подготовить временный файл")
		return
	}
	tmpPath := tmpFile.Name()
	defer os.Remove(tmpPath)

	written, err := io.Copy(tmpFile, io.LimitReader(file, maxBlogImportUploadBytes+1))
	closeErr := tmpFile.Close()
	if err != nil || closeErr != nil || written > maxBlogImportUploadBytes {
		l.errorResponse(w, "Не удалось сохранить загруженный архив")
		return
	}

	makeActive := false
	switch strings.ToLower(strings.TrimSpace(r.FormValue("make_active"))) {
	case "1", "true", "on", "yes":
		makeActive = true
	}
	folder, title, err := l.importBlogArchive(tmpPath, header.Filename, strings.TrimSpace(r.FormValue("folder")))
	if err != nil {
		l.errorResponse(w, err.Error())
		return
	}

	if err := l.registerImportedBlog(folder, makeActive); err != nil {
		if target, pathErr := l.storage.ValidateSafePath(l.cfg.BaseDir, folder); pathErr == nil {
			_ = os.RemoveAll(target)
		}
		l.errorResponse(w, "Не удалось зарегистрировать импортированный блог: "+err.Error())
		return
	}

	if makeActive {
		http.SetCookie(w, &http.Cookie{Name: "active_blog_path", Value: "", Path: "/", MaxAge: -1})
		l.auth.UpdateSessionActiveBlog(r, folder)
	}

	l.jsonResponse(w, map[string]interface{}{
		"success":       true,
		"folder":        folder,
		"title":         title,
		"make_active":   makeActive,
		"dataUrlPrefix": "/" + folder + "/",
		"blogUrl":       "/" + folder + "/blog.html",
	})
}

func (l *LegacyHandler) configuredBlogPath(requested string) (string, bool) {
	settings := l.cfg.GetSettings()
	for _, blogPath := range settings.BlogPaths {
		if l.storage.SameBlogPath(blogPath, requested) {
			return strings.TrimSpace(blogPath), true
		}
	}
	if !isPlaceholderBlogPath(settings.ActiveBlogPath) && l.storage.SameBlogPath(settings.ActiveBlogPath, requested) {
		return strings.TrimSpace(settings.ActiveBlogPath), true
	}
	return "", false
}

func (l *LegacyHandler) writeBlogArchive(absDir, rootName string, out io.Writer) error {
	zw := zip.NewWriter(out)

	walkErr := filepath.Walk(absDir, func(current string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if info.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		rel, err := filepath.Rel(absDir, current)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		relSlash := filepath.ToSlash(rel)
		if shouldSkipBlogArchiveEntry(relSlash, info.IsDir()) {
			if info.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}

		header, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		header.Name = path.Join(rootName, relSlash)
		if info.IsDir() {
			header.Name += "/"
			header.Method = zip.Store
			_, err = zw.CreateHeader(header)
			return err
		}

		header.Method = zip.Deflate
		if blogTransferStoredExtensions[strings.ToLower(strings.TrimPrefix(filepath.Ext(relSlash), "."))] {
			header.Method = zip.Store
		}
		writer, err := zw.CreateHeader(header)
		if err != nil {
			return err
		}
		src, err := os.Open(current)
		if err != nil {
			return err
		}
		_, copyErr := io.Copy(writer, src)
		closeErr := src.Close()
		if copyErr != nil {
			return copyErr
		}
		return closeErr
	})

	if walkErr != nil {
		_ = zw.Close()
		return walkErr
	}
	return zw.Close()
}

func (l *LegacyHandler) importBlogArchive(zipPath, originalName, requestedFolder string) (folder, title string, err error) {
	archive, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", "", errors.New("не удалось открыть ZIP-архив")
	}
	defer archive.Close()

	if len(archive.File) == 0 || len(archive.File) > maxBlogArchiveEntries {
		return "", "", errors.New("архив пуст или содержит слишком много файлов")
	}

	type archiveEntry struct {
		file *zip.File
		name string
	}
	entries := make([]archiveEntry, 0, len(archive.File))
	var totalSize int64
	for _, entry := range archive.File {
		cleanName, err := validateBlogArchiveEntry(entry)
		if err != nil {
			return "", "", err
		}
		name := strings.TrimSuffix(strings.ReplaceAll(cleanName, "\\", "/"), "/")
		if name == "" || strings.HasPrefix(name, "__MACOSX/") || name == "__MACOSX" {
			continue
		}
		if !entry.FileInfo().IsDir() {
			if entry.UncompressedSize64 > uint64(maxBlogImportExtractedSize-totalSize) {
				return "", "", errors.New("распакованный размер архива превышает 2 ГБ")
			}
			totalSize += int64(entry.UncompressedSize64)
		}
		entries = append(entries, archiveEntry{file: entry, name: name})
	}
	if len(entries) == 0 {
		return "", "", errors.New("архив не содержит файлов блога")
	}

	root := ""
	singleRoot := true
	for _, item := range entries {
		if !strings.Contains(item.name, "/") {
			singleRoot = false
			break
		}
		first := strings.SplitN(item.name, "/", 2)[0]
		if root == "" {
			root = first
		} else if root != first {
			singleRoot = false
			break
		}
	}
	if !singleRoot {
		root = ""
	}

	baseFolder := strings.TrimSpace(requestedFolder)
	if baseFolder == "" {
		if root != "" {
			baseFolder = path.Base(root)
		} else {
			baseFolder = strings.TrimSuffix(filepath.Base(strings.ReplaceAll(originalName, "\\", "/")), filepath.Ext(originalName))
		}
	}
	folder = sanitizeBlogFolderName(baseFolder)
	if folder == "" {
		folder = "blog_import_" + time.Now().Format("20060102_150405")
	}

	folder, targetDir, err := l.createUniqueBlogDir(folder)
	if err != nil {
		return "", "", err
	}
	defer func() {
		if err != nil {
			_ = os.RemoveAll(targetDir)
		}
	}()

	var extractedSize int64
	for _, item := range entries {
		rel := item.name
		if root != "" {
			if rel == root {
				continue
			}
			if !strings.HasPrefix(rel, root+"/") {
				err = errors.New("архив содержит несколько корневых каталогов")
				return "", "", err
			}
			rel = strings.TrimPrefix(rel, root+"/")
		}
		if rel == "" {
			continue
		}

		target, pathErr := l.storage.ValidateSafePath(targetDir, filepath.FromSlash(rel))
		if pathErr != nil {
			err = errors.New("архив содержит недопустимый путь к файлу")
			return "", "", err
		}
		if item.file.FileInfo().IsDir() {
			if mkErr := os.MkdirAll(target, 0755); mkErr != nil {
				err = errors.New("не удалось распаковать каталог из архива")
				return "", "", err
			}
			continue
		}

		if mkErr := os.MkdirAll(filepath.Dir(target), 0755); mkErr != nil {
			err = errors.New("не удалось подготовить каталог для файла из архива")
			return "", "", err
		}
		if err = extractBlogArchiveFile(item.file, target, int64(item.file.UncompressedSize64), &extractedSize); err != nil {
			return "", "", err
		}
	}

	if !looksLikeBlogDir(targetDir) {
		err = errors.New("архив не похож на блог NPBlog (не найден blog.html)")
		return "", "", err
	}

	title = blogDisplayTitle(targetDir, folder)
	return folder, title, nil
}

func (l *LegacyHandler) createUniqueBlogDir(baseFolder string) (string, string, error) {
	baseFolder = sanitizeBlogFolderName(baseFolder)
	if baseFolder == "" {
		baseFolder = "blog_import_" + time.Now().Format("20060102_150405")
	}

	for counter := 0; counter < 10000; counter++ {
		candidate := baseFolder
		if counter > 0 {
			candidate = fmt.Sprintf("%s_%d", baseFolder, counter+1)
		}
		target, err := l.storage.ValidateSafePath(l.cfg.BaseDir, candidate)
		if err != nil {
			return "", "", errors.New("недопустимое имя папки блога")
		}
		if mkErr := os.Mkdir(target, 0755); mkErr == nil {
			return candidate, target, nil
		} else if !os.IsExist(mkErr) {
			return "", "", errors.New("не удалось создать папку для импортированного блога")
		}
	}
	return "", "", errors.New("не удалось подобрать свободное имя папки для импорта")
}

func (l *LegacyHandler) registerImportedBlog(folder string, makeActive bool) error {
	settingsPath := filepath.Join(l.cfg.BaseDir, "editor_settings.json")
	settings := make(map[string]interface{})
	if err := l.storage.SafeReadJSON(settingsPath, &settings); err != nil {
		return err
	}
	if settings == nil {
		settings = make(map[string]interface{})
	}

	paths := make([]string, 0)
	if rawList, ok := settings["blog_paths"].([]interface{}); ok {
		for _, item := range rawList {
			if str, ok := item.(string); ok && !isPlaceholderBlogPath(str) {
				paths = append(paths, strings.TrimSpace(str))
			}
		}
	} else if strList, ok := settings["blog_paths"].([]string); ok {
		for _, str := range strList {
			if !isPlaceholderBlogPath(str) {
				paths = append(paths, strings.TrimSpace(str))
			}
		}
	}

	active, _ := settings["active_blog_path"].(string)
	if len(paths) == 0 && !isPlaceholderBlogPath(active) {
		paths = append(paths, strings.TrimSpace(active))
	}
	alreadyPresent := false
	for _, existing := range paths {
		if l.storage.SameBlogPath(existing, folder) {
			alreadyPresent = true
			break
		}
	}
	if !alreadyPresent {
		paths = append(paths, folder)
	}
	settings["blog_paths"] = paths
	if makeActive || isPlaceholderBlogPath(active) {
		settings["active_blog_path"] = folder
	}

	if err := l.storage.SafeWriteJSON(settingsPath, settings); err != nil {
		return err
	}
	l.cfg.ReloadSettings()
	return nil
}

func blogDisplayTitle(absDir, fallback string) string {
	if absDir != "" {
		var settings map[string]interface{}
		if err := readJSONFile(filepath.Join(absDir, "blog-view-settings.json"), &settings); err == nil {
			if title, ok := settings["title"].(string); ok && strings.TrimSpace(title) != "" {
				return strings.TrimSpace(title)
			}
		}
	}
	if fallback != "" {
		return filepath.Base(strings.ReplaceAll(fallback, "\\", "/"))
	}
	return "Блог"
}

func readJSONFile(filePath string, out interface{}) error {
	data, err := os.ReadFile(filePath)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, out)
}

func validateBlogArchiveEntry(entry *zip.File) (string, error) {
	normalized := strings.ReplaceAll(entry.Name, "\\", "/")
	if normalized == "" || strings.ContainsRune(normalized, '\x00') || strings.HasPrefix(normalized, "/") || strings.Contains(normalized, ":") {
		return "", errors.New("архив содержит недопустимые пути к файлам")
	}
	cleanName := path.Clean(normalized)
	if cleanName == "." || cleanName == ".." || strings.HasPrefix(cleanName, "../") {
		return "", errors.New("архив содержит недопустимые пути к файлам (Zip Slip)")
	}
	if entry.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("архив содержит запрещённые символические ссылки")
	}
	if !entry.FileInfo().IsDir() {
		ext := strings.ToLower(strings.TrimPrefix(path.Ext(cleanName), "."))
		if blogTransferBlockedExtensions[ext] {
			return "", fmt.Errorf("архив содержит запрещённый исполняемый файл (.%s)", ext)
		}
	}
	return cleanName, nil
}

func extractBlogArchiveFile(entry *zip.File, target string, expectedSize int64, extractedSize *int64) error {
	if expectedSize > maxBlogImportExtractedSize-*extractedSize {
		return errors.New("распакованный размер архива превышает 2 ГБ")
	}
	reader, err := entry.Open()
	if err != nil {
		return errors.New("не удалось прочитать файл из архива")
	}
	defer reader.Close()

	dst, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return errors.New("не удалось сохранить файл из архива")
	}
	written, copyErr := io.Copy(dst, io.LimitReader(reader, expectedSize+1))
	closeErr := dst.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(target)
		return errors.New("не удалось распаковать файл из архива")
	}
	if written != expectedSize {
		_ = os.Remove(target)
		return errors.New("размер файла в архиве не совпадает с метаданными")
	}
	*extractedSize += written
	return nil
}

func sanitizeBlogFolderName(raw string) string {
	raw = strings.TrimSpace(raw)
	raw = strings.TrimSuffix(raw, ".zip")
	raw = blogFolderCleaner.ReplaceAllString(raw, "_")
	raw = strings.Trim(raw, "_-")
	if len(raw) > 64 {
		raw = raw[:64]
	}
	return raw
}

func looksLikeBlogDir(dir string) bool {
	if dir == "" {
		return false
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return false
	}
	if info, err := os.Stat(filepath.Join(dir, "blog.html")); err == nil && !info.IsDir() {
		return true
	}
	return false
}

func shouldSkipBlogArchiveEntry(relSlash string, isDir bool) bool {
	base := strings.ToLower(path.Base(relSlash))
	if isDir && base == "__macosx" {
		return true
	}
	return base == ".ds_store" || base == "thumbs.db"
}

func isPlaceholderBlogPath(value string) bool {
	trimmed := strings.TrimSpace(value)
	return trimmed == "" || trimmed == "." || trimmed == "/CHANGE/ME" || trimmed == "CHANGE/ME"
}
