package service

import (
	"archive/zip"
	"context"
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"npblog/internal/config"
	"npblog/updateserver"
)

const (
	maxUpdateZipBytes     int64 = 200 << 20 // 200 MB
	maxUpdateExtractBytes int64 = 350 << 20 // 350 MB
	maxUpdateEntries            = 8000
)

type SystemService struct {
	cfg       *config.AppConfig
	storage   *StorageService
	mu        sync.RWMutex
	startedAt time.Time

	// Прогресс загрузки/подготовки обновлений: token -> progress map
	progressMap sync.Map

	// Колбэки безопасного перезапуска и остановки сервера (регистрируются в main.go)
	restartFn func() error
	stopFn    func() error
}

func NewSystemService(cfg *config.AppConfig, storage *StorageService) *SystemService {
	return &SystemService{
		cfg:       cfg,
		storage:   storage,
		startedAt: time.Now(),
	}
}

// SetRestartFunc registers the server shutdown+respawn callback used after live binary updates.
func (s *SystemService) SetRestartFunc(fn func() error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.restartFn = fn
}

// SetStopFunc registers the graceful server shutdown callback used by the backend control panel.
func (s *SystemService) SetStopFunc(fn func() error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stopFn = fn
}

// TriggerRestart invokes the registered restart callback so the process boots into the newly updated binary.
func (s *SystemService) TriggerRestart() error {
	s.mu.RLock()
	fn := s.restartFn
	s.mu.RUnlock()
	if fn == nil {
		return errors.New("автоматический перезапуск недоступен в текущем режиме запуска")
	}
	return fn()
}

// TriggerStop invokes the registered graceful shutdown callback.
func (s *SystemService) TriggerStop() error {
	s.mu.RLock()
	fn := s.stopFn
	s.mu.RUnlock()
	if fn == nil {
		return errors.New("остановка сервера недоступна в текущем режиме запуска")
	}
	return fn()
}

// SystemStatus describes the current backend process state exposed through system endpoints.
type SystemStatus struct {
	Server        string `json:"server"`
	Version       string `json:"version"`
	Status        string `json:"status"`
	StartedAt     string `json:"started_at"`
	UptimeSeconds int64  `json:"uptime_seconds"`
	Uptime        string `json:"uptime"`
}

// formatSystemUptime renders a compact human-readable duration (for example "1d 02h 03m 04s").
func formatSystemUptime(d time.Duration) string {
	if d < 0 {
		d = 0
	}
	totalSeconds := int64(d / time.Second)
	days := totalSeconds / 86400
	hours := (totalSeconds % 86400) / 3600
	minutes := (totalSeconds % 3600) / 60
	seconds := totalSeconds % 60
	if days > 0 {
		return fmt.Sprintf("%dd %02dh %02dm %02ds", days, hours, minutes, seconds)
	}
	if hours > 0 {
		return fmt.Sprintf("%02dh %02dm %02ds", hours, minutes, seconds)
	}
	if minutes > 0 {
		return fmt.Sprintf("%02dm %02ds", minutes, seconds)
	}
	return fmt.Sprintf("%02ds", seconds)
}

// GetStatus returns backend process metadata including uptime since service initialization.
func (s *SystemService) GetStatus() SystemStatus {
	started := s.startedAt
	if started.IsZero() {
		started = time.Now()
	}
	uptime := time.Since(started)
	if uptime < 0 {
		uptime = 0
	}
	return SystemStatus{
		Server:        "NPBlog Go Engine",
		Version:       "1.0.0",
		Status:        "healthy",
		StartedAt:     started.Format(time.RFC3339),
		UptimeSeconds: int64(uptime / time.Second),
		Uptime:        formatSystemUptime(uptime),
	}
}

// VersionData структура version.json
type VersionData struct {
	Version     string   `json:"version"`
	Dev         bool     `json:"dev"`
	LastUpdated string   `json:"last_updated"`
	Changelog   []string `json:"changelog,omitempty"`
}

// UpdateCheckResult результат проверки обновлений с сервера обновлений NPBlog
type UpdateCheckResult struct {
	Success        bool     `json:"success"`
	HasUpdate      bool     `json:"hasUpdate"`
	CurrentVersion string   `json:"currentVersion"`
	LatestVersion  string   `json:"latestVersion,omitempty"`
	ServerURL      string   `json:"serverUrl,omitempty"`
	ReleaseID      string   `json:"releaseId,omitempty"`
	Filename       string   `json:"filename,omitempty"`
	Size           int64    `json:"size,omitempty"`
	SHA256         string   `json:"sha256,omitempty"`
	Signature      string   `json:"signature,omitempty"`
	Signed         bool     `json:"signed,omitempty"`
	PublishedAt    string   `json:"publishedAt,omitempty"`
	DownloadURL    string   `json:"downloadUrl,omitempty"`
	ArchiveURL     string   `json:"archiveUrl,omitempty"`
	Changelog      []string `json:"changelog,omitempty"`
	Message        string   `json:"message,omitempty"`
	Error          string   `json:"error,omitempty"`
}

// UpdatePrepareRequest параметры загрузки обновления с сервера обновлений
type UpdatePrepareRequest struct {
	ServerURL  string   `json:"serverUrl"`
	ArchiveURL string   `json:"archiveUrl"`
	Version    string   `json:"version"`
	ReleaseID  string   `json:"releaseId"`
	SHA256     string   `json:"sha256"`
	Signature  string   `json:"signature"`
	Changelog  []string `json:"changelog"`
}

// StagedUpdateMeta метаданные подготовленного обновления в sys_update_tmp/<token>/meta.json
type StagedUpdateMeta struct {
	Token            string   `json:"token"`
	Source           string   `json:"source"`
	NewVersion       string   `json:"newVersion,omitempty"`
	RootFolder       string   `json:"rootFolder"`
	Changelog        []string `json:"changelog,omitempty"`
	TotalFiles       int      `json:"totalFiles"`
	Files            []string `json:"files,omitempty"`
	SkippedProtected []string `json:"skippedProtected,omitempty"`
	HasBinaryUpdate  bool     `json:"hasBinaryUpdate"`
	CreatedAt        int64    `json:"createdAt"`
}

// UpdateApplyResult результат безопасного применения обновления
type UpdateApplyResult struct {
	Success             bool     `json:"success"`
	Message             string   `json:"message"`
	BackupFile          string   `json:"backupFile,omitempty"`
	UpdatedFiles        int      `json:"updatedFiles"`
	UpdatedExecutables  []string `json:"updatedExecutables,omitempty"`
	DeferredExecutables []string `json:"deferredExecutables,omitempty"`
	RestartRequired     bool     `json:"restartRequired"`
	NewVersion          string   `json:"newVersion,omitempty"`
	Error               string   `json:"error,omitempty"`
}

// GetVersion читает version.json
func (s *SystemService) GetVersion() VersionData {
	vFile := filepath.Join(s.cfg.BaseDir, "version.json")
	var v VersionData
	if err := s.storage.SafeReadJSON(vFile, &v); err != nil {
		v = VersionData{
			Version:     "2.361",
			Dev:         true,
			LastUpdated: time.Now().Format(time.RFC3339),
		}
	}
	return v
}

// GetChangelog возвращает список изменений из version.json
func (s *SystemService) GetChangelog() []string {
	return s.GetVersion().Changelog
}

func isNewerVersion(latest, current string) bool {
	parse := func(version string) ([]int, bool) {
		trimmed := strings.TrimPrefix(strings.TrimSpace(version), "v")
		trimmed = strings.TrimPrefix(trimmed, "V")
		if trimmed == "" {
			return nil, false
		}
		parts := strings.Split(trimmed, ".")
		numbers := make([]int, len(parts))
		for i, part := range parts {
			if part == "" {
				return nil, false
			}
			number, err := strconv.Atoi(part)
			if err != nil || number < 0 {
				return nil, false
			}
			numbers[i] = number
		}
		return numbers, true
	}

	latestParts, latestOK := parse(latest)
	currentParts, currentOK := parse(current)
	if !latestOK || !currentOK {
		return false
	}

	for i := 0; i < len(latestParts) || i < len(currentParts); i++ {
		latestPart, currentPart := 0, 0
		if i < len(latestParts) {
			latestPart = latestParts[i]
		}
		if i < len(currentParts) {
			currentPart = currentParts[i]
		}
		if latestPart != currentPart {
			return latestPart > currentPart
		}
	}
	return false
}

// NormalizeUpdateServerURL normalizes "ip:port", "host:port", or full http(s):// URLs into a clean base URL.
func NormalizeUpdateServerURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("не указан адрес сервера обновлений (IP:порт)")
	}
	if strings.ContainsAny(trimmed, " \t\r\n") {
		return "", errors.New("адрес сервера обновлений не должен содержать пробелы")
	}
	if !strings.Contains(trimmed, "://") {
		trimmed = "http://" + trimmed
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || strings.TrimSpace(u.Hostname()) == "" {
		return "", errors.New("некорректный адрес сервера обновлений (пример: 192.168.1.10:8090)")
	}
	u.RawQuery = ""
	u.Fragment = ""
	u.Path = strings.TrimRight(u.Path, "/")
	return strings.TrimRight(u.String(), "/"), nil
}

func isSameServerOrigin(candidate, baseURL string) bool {
	cu, errC := url.Parse(candidate)
	bu, errB := url.Parse(baseURL)
	if errC != nil || errB != nil || cu.Host == "" || bu.Host == "" {
		return false
	}
	return strings.EqualFold(cu.Scheme, bu.Scheme) && strings.EqualFold(cu.Host, bu.Host)
}

func (s *SystemService) newUpdateHTTPClient(baseURL string, timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 6 {
				return errors.New("слишком много перенаправлений от сервера обновлений")
			}
			if !isSameServerOrigin(req.URL.String(), baseURL) {
				return fmt.Errorf("запрещённое перенаправление на сторонний адрес: %s", req.URL.Host)
			}
			return nil
		},
	}
}

// CheckAutoUpdate queries the configured NPBlog Update Server for newer releases.
func (s *SystemService) CheckAutoUpdate(serverAddr string, force bool) UpdateCheckResult {
	current := s.GetVersion()
	settings := s.cfg.GetSettings()

	if strings.TrimSpace(serverAddr) == "" {
		serverAddr = settings.UpdateServerURL
	}
	if strings.TrimSpace(serverAddr) == "" {
		serverAddr = config.DefaultUpdateServerURL
	}

	res := UpdateCheckResult{
		Success:        true,
		CurrentVersion: current.Version,
	}

	baseURL, normErr := NormalizeUpdateServerURL(serverAddr)
	if normErr != nil {
		res.Success = false
		res.Error = normErr.Error()
		return res
	}
	res.ServerURL = baseURL

	cacheDir := filepath.Join(s.cfg.BaseDir, "sys_update_tmp")
	_ = os.MkdirAll(cacheDir, 0755)
	cacheKey := fmt.Sprintf("%x", md5.Sum([]byte(baseURL)))
	cacheFile := filepath.Join(cacheDir, "cache_"+cacheKey+".json")

	if !force {
		if fi, err := os.Stat(cacheFile); err == nil && time.Since(fi.ModTime()) < 10*time.Minute {
			var cached UpdateCheckResult
			if err := s.storage.SafeReadJSON(cacheFile, &cached); err == nil && cached.Success && cached.ServerURL == baseURL {
				cached.CurrentVersion = current.Version
				cached.HasUpdate = isNewerVersion(cached.LatestVersion, current.Version)
				return cached
			}
		}
	}

	client := s.newUpdateHTTPClient(baseURL, 15*time.Second)
	checkURL := fmt.Sprintf("%s/api/check?current_version=%s", baseURL, url.QueryEscape(current.Version))
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, checkURL, nil)
	if err != nil {
		res.Success = false
		res.Error = err.Error()
		return res
	}
	req.Header.Set("User-Agent", "NPBlog-Updater")
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		res.Success = false
		res.Error = "Не удалось подключиться к серверу обновлений: " + err.Error()
		return res
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		res.Success = false
		res.Error = fmt.Sprintf("Сервер обновлений вернул HTTP %d", resp.StatusCode)
		return res
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		res.Success = false
		res.Error = "Ошибка чтения ответа сервера обновлений: " + err.Error()
		return res
	}

	var srvResp struct {
		Success       bool     `json:"success"`
		LatestVersion string   `json:"latestVersion"`
		ReleaseID     string   `json:"releaseId"`
		Filename      string   `json:"filename"`
		Size          int64    `json:"size"`
		SHA256        string   `json:"sha256"`
		Signature     string   `json:"signature"`
		PublishedAt   string   `json:"publishedAt"`
		Changelog     []string `json:"changelog"`
		DownloadURL   string   `json:"downloadUrl"`
		ArchiveURL    string   `json:"archiveUrl"`
		Message       string   `json:"message"`
		Error         string   `json:"error"`
	}
	if err := json.Unmarshal(bodyBytes, &srvResp); err != nil {
		res.Success = false
		res.Error = "Некорректный JSON-ответ от сервера обновлений"
		return res
	}
	if !srvResp.Success {
		res.Success = false
		if srvResp.Error != "" {
			res.Error = srvResp.Error
		} else {
			res.Error = "Сервер обновлений сообщил об ошибке"
		}
		return res
	}

	latest := strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(srvResp.LatestVersion), "v"), "V")
	if latest == "" {
		res.LatestVersion = current.Version
		res.HasUpdate = false
		res.Message = srvResp.Message
		_ = s.storage.SafeWriteJSON(cacheFile, res)
		return res
	}

	dlURL := strings.TrimSpace(srvResp.DownloadURL)
	if dlURL == "" {
		dlURL = strings.TrimSpace(srvResp.ArchiveURL)
	}
	if dlURL != "" {
		if strings.HasPrefix(dlURL, "/") {
			dlURL = baseURL + dlURL
		} else if !isSameServerOrigin(dlURL, baseURL) && srvResp.ReleaseID != "" {
			dlURL = fmt.Sprintf("%s/api/download/%s", baseURL, url.PathEscape(srvResp.ReleaseID))
		}
	} else if srvResp.ReleaseID != "" {
		dlURL = fmt.Sprintf("%s/api/download/%s", baseURL, url.PathEscape(srvResp.ReleaseID))
	}

	res.LatestVersion = latest
	res.HasUpdate = isNewerVersion(latest, current.Version)
	res.ReleaseID = srvResp.ReleaseID
	res.Filename = srvResp.Filename
	res.Size = srvResp.Size
	res.SHA256 = srvResp.SHA256
	res.Signature = strings.TrimSpace(srvResp.Signature)
	res.Signed = res.Signature != ""
	res.PublishedAt = srvResp.PublishedAt
	res.Changelog = srvResp.Changelog
	res.DownloadURL = dlURL
	res.ArchiveURL = dlURL
	res.Message = srvResp.Message

	_ = s.storage.SafeWriteJSON(cacheFile, res)
	return res
}

// PrepareAutoUpdate downloads, verifies SHA-256, validates Zip-Slip/limits, and stages a release ZIP from the configured Update Server.
func (s *SystemService) PrepareAutoUpdate(reqData UpdatePrepareRequest) (*StagedUpdateMeta, error) {
	settings := s.cfg.GetSettings()
	serverAddr := strings.TrimSpace(reqData.ServerURL)
	if serverAddr == "" {
		serverAddr = settings.UpdateServerURL
	}
	if strings.TrimSpace(serverAddr) == "" {
		serverAddr = config.DefaultUpdateServerURL
	}
	baseURL, err := NormalizeUpdateServerURL(serverAddr)
	if err != nil {
		return nil, err
	}

	archiveURL := strings.TrimSpace(reqData.ArchiveURL)
	if archiveURL == "" && strings.TrimSpace(reqData.ReleaseID) != "" {
		archiveURL = fmt.Sprintf("%s/api/download/%s", baseURL, url.PathEscape(strings.TrimSpace(reqData.ReleaseID)))
	} else if strings.HasPrefix(archiveURL, "/") {
		archiveURL = baseURL + archiveURL
	}

	if archiveURL == "" || !isSameServerOrigin(archiveURL, baseURL) {
		return nil, errors.New("недопустимый URL архива (должен совпадать с адресом настроенного сервера обновлений)")
	}

	token := generateUpdateToken()
	s.SetUpdateProgress(token, 12, "Подключение к серверу обновлений...")

	client := s.newUpdateHTTPClient(baseURL, 120*time.Second)
	httpReq, err := http.NewRequestWithContext(context.Background(), http.MethodGet, archiveURL, nil)
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("User-Agent", "NPBlog-Updater")

	s.SetUpdateProgress(token, 28, "Скачивание архива обновления...")
	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("ошибка загрузки архива с сервера обновлений: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("не удалось скачать архив обновления (HTTP %d)", resp.StatusCode)
	}

	stageDir := s.stageDir(token)
	_ = os.RemoveAll(stageDir)
	if err := os.MkdirAll(stageDir, 0755); err != nil {
		return nil, fmt.Errorf("не удалось создать временную директорию обновления: %w", err)
	}

	zipPath := filepath.Join(stageDir, "package.zip")
	outFile, err := os.OpenFile(zipPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}

	hasher := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(outFile, hasher), io.LimitReader(resp.Body, maxUpdateZipBytes+1))
	_ = outFile.Close()
	if copyErr != nil {
		_ = os.RemoveAll(stageDir)
		return nil, fmt.Errorf("ошибка сохранения архива обновления: %w", copyErr)
	}
	if written > maxUpdateZipBytes {
		_ = os.RemoveAll(stageDir)
		return nil, errors.New("размер архива обновления превышает лимит 200 МБ")
	}

	actualSHA := hex.EncodeToString(hasher.Sum(nil))
	expectedSHA := strings.TrimSpace(reqData.SHA256)
	if expectedSHA == "" {
		expectedSHA = strings.TrimSpace(resp.Header.Get("X-Update-SHA256"))
	}
	if expectedSHA != "" && !strings.EqualFold(actualSHA, expectedSHA) {
		_ = os.RemoveAll(stageDir)
		return nil, errors.New("контрольная сумма SHA-256 загруженного архива не совпадает")
	}

	// Проверяем цифровую подпись Ed25519, если задан публичный ключ или включена обязательная проверка
	pubKey := strings.TrimSpace(settings.UpdatePublicKey)
	if pubKey != "" || settings.UpdateRequireSignature {
		sig := strings.TrimSpace(reqData.Signature)
		if sig == "" {
			sig = strings.TrimSpace(resp.Header.Get("X-Update-Signature"))
		}
		if pubKey == "" {
			_ = os.RemoveAll(stageDir)
			return nil, errors.New("включена обязательная проверка подписи, но публичный ключ Ed25519 не указан в настройках")
		}
		if vErr := updateserver.VerifySHA256Hex(pubKey, actualSHA, sig); vErr != nil {
			_ = os.RemoveAll(stageDir)
			return nil, vErr
		}
	}

	s.SetUpdateProgress(token, 58, "Проверка целостности и распаковка архива...")
	meta, err := s.stageZipFile(token, zipPath, "updateserver", reqData.Version, reqData.Changelog)
	if err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}

	s.SetUpdateProgress(token, 72, "Файлы обновления подготовлены")
	return meta, nil
}

// SetUpdateProgress сохраняет прогресс
func (s *SystemService) SetUpdateProgress(token string, percent int, message string) {
	s.progressMap.Store(token, map[string]interface{}{
		"percent": percent,
		"message": message,
		"time":    time.Now().Unix(),
	})
}

// GetUpdateProgress возвращает сохранённый прогресс
func (s *SystemService) GetUpdateProgress(token string) map[string]interface{} {
	if val, ok := s.progressMap.Load(token); ok {
		return val.(map[string]interface{})
	}
	return map[string]interface{}{
		"percent": 0,
		"message": "Ожидание...",
	}
}

func generateUpdateToken() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return fmt.Sprintf("upd_%d_%s", time.Now().Unix(), hex.EncodeToString(b))
}

func (s *SystemService) stageDir(token string) string {
	clean := regexp.MustCompile(`[^a-zA-Z0-9_-]`).ReplaceAllString(token, "")
	if clean == "" {
		clean = "invalid"
	}
	return filepath.Join(s.cfg.BaseDir, "sys_update_tmp", clean)
}

func (s *SystemService) protectedBlogPrefixes() []string {
	prefixes := []string{
		"data", "data_backup", "editor_backup", "sys_update_tmp",
		"rollback_tmp", "autosave", "backups", "uploads", "files",
		"old_back", "updateserver",
	}
	seen := make(map[string]bool)
	var res []string
	add := func(p string) {
		p = strings.ToLower(strings.Trim(strings.TrimSpace(strings.ReplaceAll(p, "\\", "/")), "/"))
		if p != "" && p != "." && !seen[p] {
			seen[p] = true
			res = append(res, p)
		}
	}
	for _, d := range prefixes {
		add(d)
	}
	settings := s.cfg.GetSettings()
	for _, bp := range settings.BlogPaths {
		if abs := s.storage.ResolveBlogAbsPath(bp); abs != "" {
			if rel, err := filepath.Rel(s.cfg.BaseDir, abs); err == nil && !strings.HasPrefix(rel, "..") {
				add(rel)
			}
		}
	}
	if settings.ActiveBlogPath != "" {
		if abs := s.storage.ResolveBlogAbsPath(settings.ActiveBlogPath); abs != "" {
			if rel, err := filepath.Rel(s.cfg.BaseDir, abs); err == nil && !strings.HasPrefix(rel, "..") {
				add(rel)
			}
		}
	}
	return res
}

// isProtectedRelPath protects user blogs, uploads, backups, settings, credentials, updateserver, and VCS metadata.
func (s *SystemService) isProtectedRelPath(relSlash string) bool {
	lower := strings.ToLower(strings.TrimPrefix(filepath.ToSlash(relSlash), "./"))
	if lower == "" || lower == "." {
		return true
	}

	if strings.HasPrefix(lower, ".git/") || lower == ".git" ||
		strings.HasPrefix(lower, ".github/") ||
		strings.HasPrefix(lower, ".vscode/") ||
		strings.HasPrefix(lower, ".idea/") ||
		strings.HasPrefix(lower, "data_") {
		return true
	}

	for _, prefix := range s.protectedBlogPrefixes() {
		if lower == prefix || strings.HasPrefix(lower, prefix+"/") {
			return true
		}
	}

	if strings.HasSuffix(lower, ".key") || strings.HasSuffix(lower, ".sig") {
		return true
	}

	protectedExact := map[string]bool{
		"editor_settings.json":   true,
		"allowed_ips.txt":        true,
		"api_tokens.json":        true,
		"ftp.json":               true,
		"sessions.json":          true,
		"history.json":           true,
		"login_lockouts.json":    true,
		"autosave-settings.json": true,
		"release_private.key":    true,
		"release_public.key":     true,
		".env":                   true,
	}
	return protectedExact[lower]
}

// PreviewUploadedUpdateZip validates, extracts, and stages an uploaded local .zip update archive.
func (s *SystemService) PreviewUploadedUpdateZip(r io.ReaderAt, size int64) (map[string]interface{}, error) {
	if size <= 0 || size > maxUpdateZipBytes {
		return nil, errors.New("некорректный размер ZIP-архива (максимум 200 МБ)")
	}

	token := generateUpdateToken()
	stageDir := s.stageDir(token)
	_ = os.RemoveAll(stageDir)
	if err := os.MkdirAll(stageDir, 0755); err != nil {
		return nil, err
	}

	zipPath := filepath.Join(stageDir, "package.zip")
	outFile, err := os.OpenFile(zipPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}
	if _, err := io.Copy(outFile, io.NewSectionReader(r, 0, size)); err != nil {
		_ = outFile.Close()
		_ = os.RemoveAll(stageDir)
		return nil, err
	}
	_ = outFile.Close()

	meta, err := s.stageZipFile(token, zipPath, "manual", "", nil)
	if err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}

	curr := s.GetVersion()
	return map[string]interface{}{
		"token":            meta.Token,
		"rootFolder":       meta.RootFolder,
		"totalFiles":       meta.TotalFiles,
		"files":            meta.Files,
		"skippedProtected": meta.SkippedProtected,
		"hasBinaryUpdate":  meta.HasBinaryUpdate,
		"currentVersion":   curr.Version,
		"newVersion":       meta.NewVersion,
	}, nil
}

func (s *SystemService) stageZipFile(token, zipPath, source, declaredVersion string, changelog []string) (*StagedUpdateMeta, error) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return nil, fmt.Errorf("некорректный ZIP-архив: %w", err)
	}
	defer zr.Close()

	if len(zr.File) > maxUpdateEntries {
		return nil, errors.New("в архиве слишком много элементов")
	}

	// Detect optional single top-level wrapper folder (e.g. "NPBlog/")
	rootFolder := ""
	commonTop := ""
	allHaveTop := true
	hasEntries := false
	for _, f := range zr.File {
		name := strings.TrimPrefix(strings.ReplaceAll(f.Name, "\\", "/"), "./")
		if name == "" || name == "." {
			continue
		}
		hasEntries = true
		slashIdx := strings.IndexByte(name, '/')
		if slashIdx <= 0 {
			allHaveTop = false
			break
		}
		top := name[:slashIdx]
		if commonTop == "" {
			commonTop = top
		} else if commonTop != top {
			allHaveTop = false
			break
		}
	}
	if hasEntries && allHaveTop && commonTop != "" && !strings.Contains(commonTop, "..") {
		rootFolder = commonTop
	}

	extractDir := filepath.Join(s.stageDir(token), "extracted")
	if err := os.MkdirAll(extractDir, 0755); err != nil {
		return nil, err
	}

	var totalExtracted int64
	var filesList []string
	var skippedList []string
	var newVersion string
	var archiveChangelog []string
	hasBinaryUpdate := false

	for _, f := range zr.File {
		if f.Mode()&os.ModeSymlink != 0 {
			return nil, errors.New("символические ссылки в архиве обновления запрещены")
		}
		rawName := strings.ReplaceAll(f.Name, "\\", "/")
		if strings.ContainsRune(rawName, 0) || strings.Contains(rawName, ":") {
			return nil, fmt.Errorf("недопустимое имя файла в архиве: %s", f.Name)
		}
		if rootFolder != "" && strings.HasPrefix(rawName, rootFolder+"/") {
			rawName = strings.TrimPrefix(rawName, rootFolder+"/")
		}
		cleanRel := filepath.ToSlash(filepath.Clean(strings.TrimPrefix(rawName, "/")))
		if cleanRel == "." || cleanRel == "" {
			continue
		}
		if strings.HasPrefix(cleanRel, "../") || cleanRel == ".." || filepath.IsAbs(cleanRel) {
			return nil, fmt.Errorf("обнаружена попытка выхода за пределы каталога (Zip-Slip): %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			continue
		}

		if s.isProtectedRelPath(cleanRel) {
			skippedList = append(skippedList, cleanRel)
			continue
		}

		destPath := filepath.Join(extractDir, filepath.FromSlash(cleanRel))
		relCheck, relErr := filepath.Rel(extractDir, destPath)
		if relErr != nil || strings.HasPrefix(relCheck, "..") {
			return nil, fmt.Errorf("небезопасный путь распаковки: %s", f.Name)
		}
		if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
			return nil, err
		}

		rc, err := f.Open()
		if err != nil {
			return nil, fmt.Errorf("ошибка чтения файла из архива (%s): %w", cleanRel, err)
		}
		out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			_ = rc.Close()
			return nil, err
		}

		n, copyErr := io.Copy(out, io.LimitReader(rc, maxUpdateExtractBytes-totalExtracted+1))
		_ = out.Close()
		_ = rc.Close()
		if copyErr != nil {
			return nil, copyErr
		}
		totalExtracted += n
		if totalExtracted > maxUpdateExtractBytes {
			return nil, errors.New("превышен максимальный размер распакованного обновления")
		}

		filesList = append(filesList, cleanRel)

		lower := strings.ToLower(cleanRel)
		if isExecutableRelPath(lower) {
			hasBinaryUpdate = true
		}
		if lower == "version.json" {
			if vBytes, rErr := os.ReadFile(destPath); rErr == nil {
				var v VersionData
				if json.Unmarshal(vBytes, &v) == nil {
					if v.Version != "" {
						newVersion = v.Version
					}
					if len(v.Changelog) > 0 {
						archiveChangelog = v.Changelog
					}
				}
			}
		}
	}

	if len(filesList) == 0 {
		return nil, errors.New("в архиве не найдено системных файлов для обновления")
	}

	if len(changelog) == 0 && len(archiveChangelog) > 0 {
		changelog = archiveChangelog
	}
	if strings.TrimSpace(declaredVersion) != "" {
		newVersion = strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(declaredVersion), "v"), "V")
	}

	meta := &StagedUpdateMeta{
		Token:            token,
		Source:           source,
		NewVersion:       newVersion,
		RootFolder:       rootFolder,
		Changelog:        changelog,
		TotalFiles:       len(filesList),
		Files:            filesList,
		SkippedProtected: skippedList,
		HasBinaryUpdate:  hasBinaryUpdate,
		CreatedAt:        time.Now().Unix(),
	}
	if err := s.storage.SafeWriteJSON(filepath.Join(s.stageDir(token), "meta.json"), meta); err != nil {
		return nil, err
	}
	return meta, nil
}

// CreateSystemBackup writes a pre-update backup ZIP of current system files into editor_backup/.
func (s *SystemService) CreateSystemBackup() (string, error) {
	backupDir := filepath.Join(s.cfg.BaseDir, "editor_backup")
	if err := os.MkdirAll(backupDir, 0755); err != nil {
		return "", err
	}

	name := fmt.Sprintf("sys_backup_%s.zip", time.Now().Format("20060102_150405"))
	targetZip := filepath.Join(backupDir, name)
	tmpZip := targetZip + ".tmp"

	f, err := os.OpenFile(tmpZip, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return "", err
	}
	zw := zip.NewWriter(f)

	baseDir := s.cfg.BaseDir
	walkErr := filepath.Walk(baseDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(baseDir, path)
		if err != nil {
			return nil
		}
		relSlash := filepath.ToSlash(rel)
		if relSlash == "." {
			return nil
		}

		lower := strings.ToLower(relSlash)
		if info.IsDir() {
			if s.isProtectedRelPath(relSlash) || lower == "node_modules" || lower == "dist" {
				return filepath.SkipDir
			}
			return nil
		}
		if strings.HasSuffix(lower, ".zip") || strings.Contains(lower, ".old") || strings.HasSuffix(lower, ".new") || s.isProtectedRelPath(relSlash) {
			return nil
		}

		hdr, err := zip.FileInfoHeader(info)
		if err != nil {
			return nil
		}
		hdr.Name = relSlash
		hdr.Method = zip.Deflate
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		src, err := os.Open(path)
		if err != nil {
			return nil
		}
		_, _ = io.Copy(w, src)
		_ = src.Close()
		return nil
	})

	_ = zw.Close()
	_ = f.Close()
	if walkErr != nil {
		_ = os.Remove(tmpZip)
		return "", walkErr
	}
	if err := os.Rename(tmpZip, targetZip); err != nil {
		_ = os.Remove(tmpZip)
		return "", err
	}
	return name, nil
}

// ApplyUpdate creates a pre-update system backup, applies staged system files with transactional rollback,
// atomically swaps root/running executables (staging .new on strict locks), and updates version.json.
func (s *SystemService) ApplyUpdate(token string) (*UpdateApplyResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if strings.TrimSpace(token) == "" {
		return nil, errors.New("не передан токен обновления")
	}

	stageDir := s.stageDir(token)
	var meta StagedUpdateMeta
	if err := s.storage.SafeReadJSON(filepath.Join(stageDir, "meta.json"), &meta); err != nil {
		return nil, errors.New("подготовленное обновление не найдено или устарело")
	}

	extractDir := filepath.Join(stageDir, "extracted")
	if _, err := os.Stat(extractDir); err != nil {
		return nil, errors.New("распакованные файлы обновления отсутствуют")
	}

	s.SetUpdateProgress(token, 78, "Создание резервной копии системы...")
	backupFile, err := s.CreateSystemBackup()
	if err != nil {
		return nil, fmt.Errorf("не удалось создать бэкап перед обновлением: %w", err)
	}

	s.SetUpdateProgress(token, 86, "Безопасная установка системных файлов...")
	updatedFiles := 0
	var rootBins []string
	var deferredSwapBins []string

	type rollbackItem struct {
		path    string
		existed bool
		prevRaw []byte
	}
	var appliedNonBinaries []rollbackItem
	rollbackNonBinaries := func() {
		for i := len(appliedNonBinaries) - 1; i >= 0; i-- {
			item := appliedNonBinaries[i]
			if item.existed {
				_ = s.storage.SafeWriteFile(item.path, item.prevRaw)
			} else {
				_ = os.Remove(item.path)
			}
		}
	}

	var deferredBinaries []struct {
		rel  string
		src  string
		dest string
	}

	for _, relSlash := range meta.Files {
		if s.isProtectedRelPath(relSlash) || strings.EqualFold(relSlash, "version.json") {
			continue
		}
		srcPath := filepath.Join(extractDir, filepath.FromSlash(relSlash))
		destPath, safeErr := s.storage.ValidateSafePath(s.cfg.BaseDir, relSlash)
		if safeErr != nil {
			continue
		}

		if isExecutableRelPath(relSlash) {
			deferredBinaries = append(deferredBinaries, struct {
				rel  string
				src  string
				dest string
			}{rel: relSlash, src: srcPath, dest: destPath})
			continue
		}

		raw, readErr := os.ReadFile(srcPath)
		if readErr != nil {
			rollbackNonBinaries()
			return nil, fmt.Errorf("ошибка чтения файла обновления %s: %w", relSlash, readErr)
		}

		prevRaw, prevErr := os.ReadFile(destPath)
		existed := prevErr == nil
		if writeErr := s.storage.SafeWriteFile(destPath, raw); writeErr != nil {
			rollbackNonBinaries()
			return nil, fmt.Errorf("ошибка обновления файла %s: %w", relSlash, writeErr)
		}
		appliedNonBinaries = append(appliedNonBinaries, rollbackItem{
			path:    destPath,
			existed: existed,
			prevRaw: prevRaw,
		})
		updatedFiles++
	}

	s.SetUpdateProgress(token, 94, "Обновление исполняемых файлов...")
	updatedBinSet := make(map[string]bool)
	for _, b := range deferredBinaries {
		raw, readErr := os.ReadFile(b.src)
		if readErr != nil || len(raw) == 0 {
			return nil, fmt.Errorf("ошибка чтения исполняемого файла %s", b.rel)
		}
		deferred, repErr := atomicReplaceBinary(b.dest, raw)
		if repErr != nil {
			return nil, fmt.Errorf("ошибка обновления исполняемого файла %s: %w", b.rel, repErr)
		}
		updatedBinSet[b.dest] = true
		rootBins = append(rootBins, b.rel)
		if deferred {
			deferredSwapBins = append(deferredSwapBins, b.dest)
		}
		updatedFiles++
	}

	syncedRel, deferredSynced, err := s.syncCurrentOSRootBinary(extractDir, updatedBinSet)
	if err != nil {
		return nil, err
	}
	if syncedRel != "" {
		rootBins = append(rootBins, syncedRel)
	}
	deferredSwapBins = append(deferredSwapBins, deferredSynced...)

	// Записываем актуальную версию в version.json
	v := s.GetVersion()
	if meta.NewVersion != "" {
		v.Version = strings.TrimPrefix(strings.TrimPrefix(meta.NewVersion, "v"), "V")
	}
	if len(meta.Changelog) > 0 {
		v.Changelog = meta.Changelog
	}
	v.LastUpdated = time.Now().UTC().Format(time.RFC3339)
	_ = s.storage.SafeWriteJSON(filepath.Join(s.cfg.BaseDir, "version.json"), v)

	s.clearUpdateCache()
	_ = os.RemoveAll(stageDir)
	s.cfg.ReloadSettings()

	s.SetUpdateProgress(token, 100, "Обновление успешно завершено")

	return &UpdateApplyResult{
		Success:             true,
		Message:             "Система безопасно обновлена. Пользовательские данные сохранены.",
		BackupFile:          backupFile,
		UpdatedFiles:        updatedFiles,
		UpdatedExecutables:  rootBins,
		DeferredExecutables: deferredSwapBins,
		RestartRequired:     len(rootBins) > 0 || len(deferredSwapBins) > 0,
		NewVersion:          v.Version,
	}, nil
}

func isExecutableRelPath(relSlash string) bool {
	lower := strings.ToLower(relSlash)
	return lower == "npblog.exe" || lower == "npblog" ||
		strings.HasPrefix(lower, "dist/npblog")
}

func (s *SystemService) syncCurrentOSRootBinary(extractDir string, alreadyUpdated map[string]bool) (string, []string, error) {
	var distCandidates []string
	rootName := "npblog"
	if runtime.GOOS == "windows" {
		rootName = "npblog.exe"
		if runtime.GOARCH == "386" {
			distCandidates = []string{"dist/npblog-windows-386.exe", "npblog.exe", "dist/npblog.exe"}
		} else {
			distCandidates = []string{"npblog.exe", "dist/npblog.exe"}
		}
	} else if runtime.GOARCH == "arm64" {
		distCandidates = []string{"npblog", "dist/npblog-linux-arm64", "dist/npblog-linux-amd64"}
	} else if runtime.GOARCH == "386" {
		distCandidates = []string{"dist/npblog-linux-386", "npblog"}
	} else {
		distCandidates = []string{"npblog", "dist/npblog-linux-amd64"}
	}

	var matchedBytes []byte
	for _, cand := range distCandidates {
		p := filepath.Join(extractDir, filepath.FromSlash(cand))
		if b, err := os.ReadFile(p); err == nil && len(b) > 0 {
			matchedBytes = b
			break
		}
	}
	if len(matchedBytes) == 0 {
		return "", nil, nil
	}

	var deferredList []string
	rootTarget := filepath.Join(s.cfg.BaseDir, rootName)
	updatedRoot := false
	if !alreadyUpdated[rootTarget] {
		deferred, err := atomicReplaceBinary(rootTarget, matchedBytes)
		if err != nil {
			return "", nil, fmt.Errorf("ошибка синхронизации корневого %s: %w", rootName, err)
		}
		updatedRoot = true
		if deferred {
			deferredList = append(deferredList, rootTarget)
		}
	}

	// Если текущий запущенный бинарник лежит по нестандартному пути в том же BaseDir, обновим и его
	if curExe, err := os.Executable(); err == nil && curExe != "" {
		if !alreadyUpdated[curExe] && !samePathCI(curExe, rootTarget) {
			rel, relErr := filepath.Rel(s.cfg.BaseDir, curExe)
			if relErr == nil && !strings.HasPrefix(rel, "..") {
				if deferred, err := atomicReplaceBinary(curExe, matchedBytes); err == nil {
					if !updatedRoot {
						updatedRoot = true
					}
					if deferred {
						deferredList = append(deferredList, curExe)
					}
				}
			}
		}
	}

	if updatedRoot {
		return rootName, deferredList, nil
	}
	return "", deferredList, nil
}

func samePathCI(a, b string) bool {
	ca := filepath.Clean(a)
	cb := filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(ca, cb)
	}
	return ca == cb
}

// atomicReplaceBinary replaces an executable even while it is running on Windows/Linux using .new/.old swaps.
// If the running OS blocks renaming the active binary directly, it keeps <targetPath>.new and returns deferred=true.
func atomicReplaceBinary(targetPath string, raw []byte) (deferred bool, err error) {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return false, err
	}

	newPath := targetPath + ".new"
	if err := os.WriteFile(newPath, raw, 0755); err != nil {
		return false, err
	}

	if _, err := os.Stat(targetPath); os.IsNotExist(err) {
		if err := os.Rename(newPath, targetPath); err != nil {
			_ = os.Remove(newPath)
			return false, err
		}
		return false, nil
	}

	oldPath := fmt.Sprintf("%s.old.%d", targetPath, time.Now().UnixNano())
	if err := os.Rename(targetPath, oldPath); err != nil {
		// На Windows при жёсткой блокировке без FILE_SHARE_DELETE оставляем .new для замены при рестарте
		return true, nil
	}

	if err := os.Rename(newPath, targetPath); err != nil {
		_ = os.Rename(oldPath, targetPath)
		_ = os.Remove(newPath)
		return false, err
	}

	// На Linux удалится сразу; на Windows заблокированный .old уберет CleanupOldBinaries при следующем старте
	_ = os.Remove(oldPath)
	return false, nil
}

// CleanupOldBinaries removes leftover .old.* and stale .new artifacts from prior live binary updates.
func CleanupOldBinaries(baseDir string) {
	if baseDir == "" {
		return
	}
	for _, dir := range []string{baseDir, filepath.Join(baseDir, "dist")} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			name := e.Name()
			if strings.Contains(name, ".old.") || strings.HasSuffix(name, ".old") {
				_ = os.Remove(filepath.Join(dir, name))
				continue
			}
			// Если остался неподхваченный .new — пробуем применить при старте, если оригинала нет, или очистить
			if strings.HasSuffix(name, ".new") {
				fullNew := filepath.Join(dir, name)
				orig := strings.TrimSuffix(fullNew, ".new")
				if _, err := os.Stat(orig); os.IsNotExist(err) {
					_ = os.Rename(fullNew, orig)
				} else {
					_ = os.Remove(fullNew)
				}
			}
		}
	}
}

func (s *SystemService) clearUpdateCache() {
	cacheDir := filepath.Join(s.cfg.BaseDir, "sys_update_tmp")
	entries, err := os.ReadDir(cacheDir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if !e.IsDir() && strings.HasPrefix(e.Name(), "cache_") && strings.HasSuffix(e.Name(), ".json") {
			_ = os.Remove(filepath.Join(cacheDir, e.Name()))
		}
	}
}

// ExportPackage упаковывает систему в ZIP архив (исключая данные пользователя и updateserver)
func (s *SystemService) ExportPackage(w http.ResponseWriter) error {
	curr := s.GetVersion()
	cleanVer := regexp.MustCompile(`[^a-zA-Z0-9._-]`).ReplaceAllString(curr.Version, "_")
	zipFilename := fmt.Sprintf("npblog_update_v%s.zip", cleanVer)

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", zipFilename))
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")

	zw := zip.NewWriter(w)
	defer zw.Close()

	baseDir := s.cfg.BaseDir
	return filepath.Walk(baseDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(baseDir, path)
		if err != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if rel == "." {
			return nil
		}

		lower := strings.ToLower(rel)
		if info.IsDir() {
			if s.isProtectedRelPath(rel) || strings.HasPrefix(lower, "node_modules") || strings.HasPrefix(lower, "dist") {
				return filepath.SkipDir
			}
			return nil
		}

		if strings.HasSuffix(lower, ".zip") || strings.Contains(lower, ".old") || strings.HasSuffix(lower, ".new") || s.isProtectedRelPath(rel) {
			return nil
		}

		header, err := zip.FileInfoHeader(info)
		if err != nil {
			return nil
		}
		header.Name = rel
		header.Method = zip.Deflate

		writer, err := zw.CreateHeader(header)
		if err != nil {
			return nil
		}

		file, err := os.Open(path)
		if err != nil {
			return nil
		}
		defer file.Close()

		_, _ = io.Copy(writer, file)
		return nil
	})
}

// SystemBackupItem информация о бэкапе редактора
type SystemBackupItem struct {
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	Time     int64  `json:"time"`
}

// ListSystemBackups возвращает список бэкапов из editor_backup/
func (s *SystemService) ListSystemBackups() []SystemBackupItem {
	dir := filepath.Join(s.cfg.BaseDir, "editor_backup")
	var result []SystemBackupItem

	entries, err := os.ReadDir(dir)
	if err != nil {
		return []SystemBackupItem{}
	}

	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(strings.ToLower(e.Name()), ".zip") {
			fi, err := e.Info()
			if err == nil {
				result = append(result, SystemBackupItem{
					Filename: e.Name(),
					Size:     fi.Size(),
					Time:     fi.ModTime().Unix(),
				})
			}
		}
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].Time > result[j].Time
	})

	return result
}

// RestoreSystemBackup восстанавливает систему из архива editor_backup/
func (s *SystemService) RestoreSystemBackup(filename string) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cleanName := filepath.Base(filename)
	backupPath := filepath.Join(s.cfg.BaseDir, "editor_backup", cleanName)

	r, err := zip.OpenReader(backupPath)
	if err != nil {
		return 0, fmt.Errorf("не удалось открыть архив бэкапа: %w", err)
	}
	defer r.Close()

	restoredCount := 0
	baseDir := s.cfg.BaseDir

	for _, f := range r.File {
		if f.FileInfo().IsDir() || f.Mode()&os.ModeSymlink != 0 {
			continue
		}
		relSlash := filepath.ToSlash(filepath.Clean(f.Name))
		targetPath, err := s.storage.ValidateSafePath(baseDir, relSlash)
		if err != nil {
			continue
		}

		// Защита пользовательских данных и исходников/исполняемых при откате из старого системного бэкапа
		relLower := strings.ToLower(relSlash)
		if s.isProtectedRelPath(relSlash) ||
			strings.HasPrefix(relLower, "cmd/") ||
			strings.HasPrefix(relLower, "internal/") ||
			strings.HasPrefix(relLower, "api/") ||
			strings.HasPrefix(relLower, "updateserver/") ||
			strings.HasSuffix(relLower, ".exe") ||
			strings.HasSuffix(relLower, ".go") ||
			relLower == "go.mod" ||
			relLower == "go.sum" {
			continue
		}

		rc, err := f.Open()
		if err != nil {
			continue
		}
		raw, readErr := io.ReadAll(rc)
		_ = rc.Close()
		if readErr != nil {
			continue
		}
		if s.storage.SafeWriteFile(targetPath, raw) == nil {
			restoredCount++
		}
	}

	return restoredCount, nil
}

// PreviewUpdateZip сохраняет backward compatibility wrapper для анализа ZIP.
func (s *SystemService) PreviewUpdateZip(r io.ReaderAt, size int64) (map[string]interface{}, error) {
	return s.PreviewUploadedUpdateZip(r, size)
}
