package rest

import (
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"golang.org/x/crypto/bcrypt"
	"npblog"
	"npblog/internal/config"
	"npblog/internal/domain"
	"npblog/internal/middleware"
	"npblog/internal/service"
)

type RestHandler struct {
	cfg       *config.AppConfig
	auth      *service.AuthService
	storage   *service.StorageService
	post      *service.PostService
	draft     *service.DraftService
	backup    *service.BackupService
	media     *service.MediaService
	template  *service.TemplateService
	integrity *service.IntegrityService
	formula   *service.FormulaService
	system    *service.SystemService
}

func NewRestHandler(
	cfg *config.AppConfig,
	auth *service.AuthService,
	storage *service.StorageService,
	post *service.PostService,
	draft *service.DraftService,
	backup *service.BackupService,
	media *service.MediaService,
	template *service.TemplateService,
	integrity *service.IntegrityService,
	formula *service.FormulaService,
	system *service.SystemService,
) *RestHandler {
	return &RestHandler{
		cfg:       cfg,
		auth:      auth,
		storage:   storage,
		post:      post,
		draft:     draft,
		backup:    backup,
		media:     media,
		template:  template,
		integrity: integrity,
		formula:   formula,
		system:    system,
	}
}

func (h *RestHandler) jsonSuccess(w http.ResponseWriter, status int, message string, data interface{}, meta interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"status":  status,
		"message": message,
		"data":    data,
		"meta":    meta,
	})
}

func (h *RestHandler) jsonError(w http.ResponseWriter, status int, code, message string, details interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": false,
		"status":  status,
		"error": map[string]interface{}{
			"code":    code,
			"message": message,
			"details": details,
		},
	})
}

// --- Auth Routes ---

func (h *RestHandler) HandleLogin(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	clientIP := h.auth.GetClientIP(r)

	isLocked, remaining, _ := h.auth.GetLockoutInfo(clientIP, activeBlog)
	if isLocked {
		h.jsonError(w, http.StatusTooManyRequests, "lockout_active", "Превышен лимит попыток входа", map[string]interface{}{
			"lockout_time_remaining": remaining,
		})
		return
	}

	var body struct {
		Password   string `json:"password"`
		DeviceName string `json:"device_name"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	if !h.auth.VerifyPassword(body.Password) {
		attempts, lockoutDur := h.auth.RecordFailedLogin(clientIP, activeBlog)
		details := map[string]interface{}{
			"attempts": attempts,
		}
		if lockoutDur > 0 {
			details["lockout_time_remaining"] = lockoutDur
		}
		h.jsonError(w, http.StatusUnauthorized, "invalid_credentials", "Неверный пароль", details)
		return
	}

	h.auth.ResetLockout(clientIP, activeBlog)

	if body.DeviceName == "" {
		body.DeviceName = "REST Client"
	}
	token, err := h.auth.CreateApiToken(body.DeviceName)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Ошибка генерации токена", nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Авторизация успешна", token, nil)
}

func (h *RestHandler) HandleLogout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie("npblog_session"); err == nil {
		h.auth.DestroySession(w, cookie.Value)
	}
	h.jsonSuccess(w, http.StatusOK, "Сессия успешно завершена", nil, nil)
}

func (h *RestHandler) HandleMe(w http.ResponseWriter, r *http.Request) {
	h.jsonSuccess(w, http.StatusOK, "Информация о текущей сессии", map[string]interface{}{
		"authenticated": true,
		"active_blog":   middleware.GetActiveBlogPath(r),
	}, nil)
}

func (h *RestHandler) HandleGetSessions(w http.ResponseWriter, r *http.Request) {
	currentCookie := ""
	if cookie, err := r.Cookie("npblog_session"); err == nil {
		currentCookie = cookie.Value
	}
	sessions := h.auth.GetActiveSessions(currentCookie)
	h.jsonSuccess(w, http.StatusOK, "Список активных сессий", map[string]interface{}{
		"sessions": sessions,
	}, nil)
}

func (h *RestHandler) HandleTerminateSession(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == "" {
		h.jsonError(w, http.StatusBadRequest, "invalid_id", "ID сессии не указан", nil)
		return
	}

	currentCookie := ""
	if cookie, err := r.Cookie("npblog_session"); err == nil {
		currentCookie = cookie.Value
	}

	isCurrent := (id == currentCookie)
	success := h.auth.TerminateSession(id)
	if !success {
		h.jsonError(w, http.StatusNotFound, "not_found", "Сессия не найдена", nil)
		return
	}

	if isCurrent {
		h.auth.DestroySession(w, currentCookie)
	}

	h.jsonSuccess(w, http.StatusOK, "Сессия успешно завершена", map[string]interface{}{
		"is_current": isCurrent,
	}, nil)
}

func (h *RestHandler) HandleTerminateOtherSessions(w http.ResponseWriter, r *http.Request) {
	currentCookie := ""
	if cookie, err := r.Cookie("npblog_session"); err == nil {
		currentCookie = cookie.Value
	}

	count := h.auth.TerminateOtherSessions(currentCookie)
	h.jsonSuccess(w, http.StatusOK, "Все остальные сессии успешно завершены", map[string]interface{}{
		"terminated_count": count,
	}, nil)
}

// --- Posts Routes ---

func (h *RestHandler) HandleListPosts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	metaFile := h.storage.GetDataPath(activeBlog, "blog/posts-meta.json")
	var posts []domain.PostMeta
	_ = h.storage.SafeReadJSON(metaFile, &posts)

	h.jsonSuccess(w, http.StatusOK, "Список статей получен", posts, map[string]interface{}{
		"total": len(posts),
	})
}

func (h *RestHandler) HandleGetPost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	idStr := chi.URLParam(r, "id")
	id, _ := strconv.Atoi(idStr)

	title, content, err := h.post.GetPostContent(activeBlog, id)
	if err != nil {
		h.jsonError(w, http.StatusNotFound, "post_not_found", "Статья не найдена", nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Статья получена", map[string]interface{}{
		"id":      id,
		"title":   title,
		"content": content,
	}, nil)
}

func (h *RestHandler) HandleCreatePost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Title == "" {
		h.jsonError(w, http.StatusUnprocessableEntity, "validation_error", "Заголовок обязателен для заполнения", nil)
		return
	}

	nextID, err := h.post.SavePost(activeBlog, body.Title, body.Content)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", err.Error(), nil)
		return
	}

	h.jsonSuccess(w, http.StatusCreated, "Статья успешно создана", map[string]interface{}{
		"id":    nextID,
		"title": body.Title,
	}, nil)
}

func (h *RestHandler) HandleUpdatePost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	idStr := chi.URLParam(r, "id")
	id, _ := strconv.Atoi(idStr)

	var body struct {
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Title == "" {
		h.jsonError(w, http.StatusUnprocessableEntity, "validation_error", "Заголовок обязателен", nil)
		return
	}

	if err := h.post.UpdatePost(activeBlog, id, body.Title, body.Content); err != nil {
		h.jsonError(w, http.StatusNotFound, "post_not_found", err.Error(), nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Статья успешно обновлена", map[string]interface{}{
		"id":    id,
		"title": body.Title,
	}, nil)
}

func (h *RestHandler) HandleDeletePost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	idStr := chi.URLParam(r, "id")
	id, _ := strconv.Atoi(idStr)

	renumbered, err := h.post.DeletePost(activeBlog, id)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", err.Error(), nil)
		return
	}

	_ = h.integrity.SaveHistoryAction("delete_post", fmt.Sprintf("Удалена статья #%d", id))
	h.jsonSuccess(w, http.StatusOK, "Статья успешно удалена", map[string]interface{}{
		"renumbered": renumbered,
	}, nil)
}

// --- Formulas Route (KaTeX) ---

func (h *RestHandler) HandleRenderFormula(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Tex         string `json:"tex"`
		DisplayMode bool   `json:"displayMode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Tex == "" {
		h.jsonError(w, http.StatusBadRequest, "invalid_request", "Не передан LaTeX текст формулы", nil)
		return
	}

	res, err := h.formula.RenderKaTeX(r.Context(), body.Tex, body.DisplayMode)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "katex_render_error", err.Error(), nil)
		return
	}

	if !res.Success {
		h.jsonError(w, http.StatusUnprocessableEntity, "katex_syntax_error", res.Error, nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Формула успешно отрисована", map[string]interface{}{
		"html": res.HTML,
	}, nil)
}

// --- System Status & Integrity ---

func (h *RestHandler) HandleSystemStatus(w http.ResponseWriter, r *http.Request) {
	status := map[string]interface{}{
		"server":  "NPBlog Go Engine",
		"version": "1.0.0",
		"status":  "healthy",
	}
	if h.system != nil {
		info := h.system.GetStatus()
		status["server"] = info.Server
		status["version"] = info.Version
		status["status"] = info.Status
		status["started_at"] = info.StartedAt
		status["uptime_seconds"] = info.UptimeSeconds
		status["uptime"] = info.Uptime
	}
	h.jsonSuccess(w, http.StatusOK, "Система активна", status, nil)
}

func (h *RestHandler) HandleSystemIntegrity(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	errs, ok := h.integrity.CheckIntegrity(activeBlog)

	h.jsonSuccess(w, http.StatusOK, "Проверка целостности завершена", map[string]interface{}{
		"is_healthy": ok,
		"errors":     errs,
	}, nil)
}

// --- Blogs Routes ---

func (h *RestHandler) HandleListBlogs(w http.ResponseWriter, r *http.Request) {
	settings := h.cfg.GetSettings()
	effectiveActive := h.storage.EffectiveActiveBlog(settings)
	h.jsonSuccess(w, http.StatusOK, "Список блогов получен", map[string]interface{}{
		"blogs":           settings.BlogPaths,
		"active_blog":     effectiveActive,
		"data_url_prefix": strings.TrimSuffix(h.storage.GetDataURL(effectiveActive, ""), "/") + "/",
	}, nil)
}

// --- Autosaves Routes ---

func (h *RestHandler) HandleListAutosaves(w http.ResponseWriter, r *http.Request) {
	list, err := h.draft.GetAllAutosaves()
	if err != nil || list == nil {
		list = []domain.AutosaveData{}
	}
	h.jsonSuccess(w, http.StatusOK, "Список автосохранений получен", map[string]interface{}{
		"autosaves": list,
	}, map[string]interface{}{
		"total": len(list),
	})
}

func (h *RestHandler) HandleGetAutosave(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	data, err := h.draft.GetAutosave(id)
	if err != nil {
		h.jsonError(w, http.StatusNotFound, "autosave_not_found", "Автосохранение не найдено", nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Автосохранение получено", map[string]interface{}{
		"autosave": data,
	}, nil)
}

func (h *RestHandler) HandleCreateAutosave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID      string `json:"id"`
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	if body.Title == "" && body.Content == "" {
		h.jsonError(w, http.StatusUnprocessableEntity, "validation_error", "Нет данных для сохранения", nil)
		return
	}

	saved, err := h.draft.SaveAutosave(domain.AutosaveData{
		ID:      body.ID,
		Title:   body.Title,
		Content: body.Content,
	})
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Ошибка сохранения автосохранения", nil)
		return
	}

	h.jsonSuccess(w, http.StatusCreated, "Автосохранение выполнено", map[string]interface{}{
		"id":        saved.ID,
		"timestamp": saved.Timestamp,
		"date":      saved.Date,
	}, nil)
}

func (h *RestHandler) HandleDeleteAutosave(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	_ = h.draft.DeleteAutosave(id)
	h.jsonSuccess(w, http.StatusOK, "Автосохранение удалено", nil, nil)
}

func (h *RestHandler) HandleDeleteAllAutosaves(w http.ResponseWriter, r *http.Request) {
	deleted, _ := h.draft.DeleteAllAutosaves()
	h.jsonSuccess(w, http.StatusOK, "Все автосохранения удалены", map[string]interface{}{
		"deleted": deleted,
	}, nil)
}

// --- Drafts Routes ---

func (h *RestHandler) HandleListDrafts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	drafts, err := h.draft.GetDrafts(activeBlog)
	if err != nil || drafts == nil {
		drafts = []domain.DraftData{}
	}
	h.jsonSuccess(w, http.StatusOK, "Список черновиков получен", map[string]interface{}{
		"drafts": drafts,
	}, map[string]interface{}{
		"total": len(drafts),
	})
}

func (h *RestHandler) HandleCreateDraft(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	filename, ts, err := h.draft.SaveDraft(activeBlog, body.Title, body.Content)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Ошибка сохранения черновика", nil)
		return
	}

	h.jsonSuccess(w, http.StatusCreated, "Черновик успешно сохранен", map[string]interface{}{
		"filename":  filename,
		"timestamp": ts,
	}, nil)
}

func (h *RestHandler) HandleDeleteDraft(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	if filename == "" {
		filename = r.URL.Query().Get("filename")
	}

	_ = h.draft.DeleteDraft(activeBlog, filename)
	h.jsonSuccess(w, http.StatusOK, "Черновик успешно удален", nil, nil)
}

// --- Includes Routes ---

func (h *RestHandler) HandleListIncludes(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	items, err := h.template.GetIncludes(activeBlog)
	if err != nil || items == nil {
		items = make([]domain.IncludeMetaItem, 0)
	}
	h.jsonSuccess(w, http.StatusOK, "Список includes получен", map[string]interface{}{
		"includes": items,
		"files":    items,
	}, map[string]interface{}{
		"total": len(items),
	})
}

func (h *RestHandler) HandleCreateInclude(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Name    string `json:"name"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		h.jsonError(w, http.StatusBadRequest, "invalid_request", "Имя include обязательно", nil)
		return
	}

	filename, displayName, err := h.template.SaveInclude(activeBlog, body.Name, body.Content)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "save_error", err.Error(), nil)
		return
	}

	h.jsonSuccess(w, http.StatusCreated, "Include успешно сохранен", map[string]interface{}{
		"filename":    filename,
		"displayName": displayName,
	}, nil)
}

func (h *RestHandler) HandleGetIncludeContent(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	if filename == "" {
		filename = chi.URLParam(r, "name")
	}
	if filename == "" {
		h.jsonError(w, http.StatusBadRequest, "invalid_request", "Имя файла не указано", nil)
		return
	}

	content, err := h.template.GetIncludeContent(activeBlog, filename)
	if err != nil {
		h.jsonError(w, http.StatusNotFound, "include_not_found", "Include не найден", nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Содержимое include получено", map[string]interface{}{
		"filename": filename,
		"content":  content,
	}, nil)
}

func (h *RestHandler) HandleDeleteInclude(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	if filename == "" {
		filename = chi.URLParam(r, "name")
	}
	if filename == "" {
		h.jsonError(w, http.StatusBadRequest, "invalid_request", "Имя файла не указано", nil)
		return
	}

	if err := h.template.DeleteInclude(activeBlog, filename); err != nil {
		h.jsonError(w, http.StatusInternalServerError, "delete_error", err.Error(), nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Include успешно удален", nil, nil)
}

// --- Settings Routes ---

func (h *RestHandler) HandleGetEditorSettings(w http.ResponseWriter, r *http.Request) {
	if created, _, initErr := config.EnsureEditorSettings(h.cfg.BaseDir, npblog.EmbeddedAssets); initErr != nil {
		h.jsonError(w, http.StatusInternalServerError, "read_error", "Не удалось инициализировать настройки: "+initErr.Error(), nil)
		return
	} else if created {
		h.cfg.ReloadSettings()
	}
	settingsPath := filepath.Join(h.cfg.BaseDir, "editor_settings.json")
	var settings map[string]interface{}
	_ = h.storage.SafeReadJSON(settingsPath, &settings)
	if settings == nil {
		settings = make(map[string]interface{})
	}

	hasPassword := false
	if ph, ok := settings["password_hash"].(string); ok && ph != "" {
		hasPassword = true
	}
	delete(settings, "password_hash")
	delete(settings, "new_password")
	delete(settings, "old_password")
	settings["password_set"] = hasPassword
	settings["password_enabled"] = hasPassword
	settings["resolved_backup_path"] = h.storage.GetBackupPath("")
	settings["resolved_autosave_path"] = h.storage.GetAutosavePath("")
	settings["resolved_editor_backup_path"] = filepath.Join(h.cfg.BaseDir, "data_backup")
	settings["app_dir"] = h.cfg.BaseDir
	settings["suggested_data_path"] = filepath.Join(h.cfg.BaseDir, "data")

	effectivePort, portErr := strconv.Atoi(strings.TrimSpace(h.cfg.Port))
	if portErr != nil || config.ValidateServerPort(effectivePort) != nil {
		effectivePort = 80
	}
	storedPort := effectivePort
	if parsedPort, err := config.ParseServerPort(settings["server_port"]); err == nil {
		storedPort = parsedPort
	}
	settings["server_port"] = storedPort
	settings["resolved_server_port"] = effectivePort
	settings["server_port_managed_by_cli"] = h.cfg.PortExplicit
	if _, ok := settings["server_domain"]; !ok {
		settings["server_domain"] = ""
	}
	if rawURL, ok := settings["update_server_url"].(string); !ok || strings.TrimSpace(rawURL) == "" {
		settings["update_server_url"] = config.DefaultUpdateServerURL
	}
	if _, ok := settings["template_creator_enabled"]; !ok {
		settings["template_creator_enabled"] = false
	}

	effectiveActive := h.storage.EffectiveActiveBlog(h.cfg.GetSettings())
	settings["active_blog_path"] = effectiveActive
	settings["data_url_prefix"] = strings.TrimSuffix(h.storage.GetDataURL(effectiveActive, ""), "/") + "/"

	h.jsonSuccess(w, http.StatusOK, "Настройки редактора получены", map[string]interface{}{
		"settings": settings,
	}, nil)
}

func (h *RestHandler) HandleUpdateEditorSettings(w http.ResponseWriter, r *http.Request) {
	var updateMap map[string]interface{}
	if err := json.NewDecoder(r.Body).Decode(&updateMap); err != nil {
		h.jsonError(w, http.StatusBadRequest, "invalid_json", "Некорректный JSON", nil)
		return
	}

	if _, _, initErr := config.EnsureEditorSettings(h.cfg.BaseDir, npblog.EmbeddedAssets); initErr != nil {
		h.jsonError(w, http.StatusInternalServerError, "read_error", "Не удалось инициализировать настройки: "+initErr.Error(), nil)
		return
	}
	settingsPath := filepath.Join(h.cfg.BaseDir, "editor_settings.json")
	existingMap := make(map[string]interface{})
	existingBytes, err := os.ReadFile(settingsPath)
	if err == nil {
		if json.Unmarshal(existingBytes, &existingMap) != nil || existingMap == nil {
			h.jsonError(w, http.StatusInternalServerError, "settings_corrupted", "Настройки повреждены; сохранение отменено", nil)
			return
		}
	} else {
		h.jsonError(w, http.StatusInternalServerError, "read_error", "Не удалось прочитать настройки", nil)
		return
	}

	if err := config.NormalizeNetworkSettings(updateMap); err != nil {
		h.jsonError(w, http.StatusBadRequest, "invalid_network_settings", err.Error(), nil)
		return
	}

	// Обработка паролей
	newPassword, _ := updateMap["new_password"].(string)
	oldPassword, _ := updateMap["old_password"].(string)
	enabled, hasEnabled := updateMap["password_enabled"].(bool)
	hash, _ := existingMap["password_hash"].(string)
	pSet, hasPSet := existingMap["password_set"].(bool)
	pEn, hasPEn := existingMap["password_enabled"].(bool)
	isPasswordActive := hash != "" && ((hasPSet && pSet) || (hasPEn && pEn))

	delete(updateMap, "new_password")
	delete(updateMap, "old_password")
	delete(updateMap, "password_hash")
	delete(existingMap, "new_password")
	delete(existingMap, "old_password")

	if isPasswordActive {
		// Пароль уже активен: изменение или отключение требует проверки старого пароля
		if newPassword != "" || (hasEnabled && !enabled) {
			if !h.auth.VerifyHash(hash, oldPassword) {
				h.jsonError(w, http.StatusBadRequest, "invalid_password", "Неверный текущий пароль", nil)
				return
			}
		}
	}

	if hasEnabled && !enabled {
		hash = ""
	} else if newPassword != "" {
		encoded, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
		if err != nil {
			h.jsonError(w, http.StatusBadRequest, "password_too_long", "Не удалось установить пароль (максимум 72 байта)", nil)
			return
		}
		hash = string(encoded)
	}

	if hasEnabled && enabled && hash == "" && newPassword == "" {
		h.jsonError(w, http.StatusBadRequest, "missing_password", "Укажите новый пароль", nil)
		return
	}

	existingMap["password_hash"] = hash
	existingMap["password_set"] = (hash != "")
	existingMap["password_enabled"] = (hash != "")
	updateMap["password_set"] = (hash != "")
	updateMap["password_enabled"] = (hash != "")

	// Обработка IP Whitelist: авто-добавление текущего IP при включении
	if ipWhitelistVal, ok := updateMap["ip_whitelist_enabled"].(bool); ok {
		existingMap["ip_whitelist_enabled"] = ipWhitelistVal
		if ipWhitelistVal {
			clientIP := h.auth.GetClientIP(r)
			if clientIP != "" {
				_ = h.auth.AddAllowedIP(clientIP)
			}
		}
	}

	// Слияние остальных полей
	for k, v := range updateMap {
		if k == "bottomBar" {
			if newBB, ok := v.(map[string]interface{}); ok {
				existingBB, _ := existingMap["bottomBar"].(map[string]interface{})
				if existingBB == nil {
					existingBB = make(map[string]interface{})
				}
				for bbK, bbV := range newBB {
					existingBB[bbK] = bbV
				}
				existingMap["bottomBar"] = existingBB
				continue
			}
		}
		existingMap[k] = v
	}

	activeChanged, effectiveActive := h.storage.ReconcileBlogSettings(existingMap, updateMap)

	if err := h.storage.SafeWriteJSON(settingsPath, existingMap); err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Ошибка сохранения настроек", nil)
		return
	}

	if blogTitle, ok := updateMap["blog_title"].(string); ok && strings.TrimSpace(blogTitle) != "" {
		activeBlog := middleware.GetActiveBlogPath(r)
		bvsPath := h.storage.GetDataPath(activeBlog, "blog-view-settings.json")
		var bvs map[string]interface{}
		_ = h.storage.SafeReadJSON(bvsPath, &bvs)
		if bvs == nil {
			bvs = make(map[string]interface{})
		}
		cleanTitle := strings.TrimSpace(blogTitle)
		bvs["title"] = cleanTitle
		_ = h.storage.SafeWriteJSON(bvsPath, bvs)

		blogHTML := h.storage.GetDataPath(activeBlog, "blog.html")
		if bytes, err := os.ReadFile(blogHTML); err == nil {
			content := string(bytes)
			escaped := html.EscapeString(cleanTitle)
			reTitle := regexp.MustCompile(`(?i)<title>.*?</title>`)
			reH1 := regexp.MustCompile(`(?i)<h1>.*?</h1>`)
			content = reTitle.ReplaceAllString(content, fmt.Sprintf("<title>%s - Список статей</title>", escaped))
			content = reH1.ReplaceAllString(content, fmt.Sprintf("<h1>%s</h1>", escaped))
			_ = os.WriteFile(blogHTML, []byte(content), 0644)
		}
	}

	h.cfg.ReloadSettings()
	if _, ok := updateMap["rss_enabled"]; ok && h.cfg.GetSettings().RssEnabled {
		if err := h.post.GenerateRSS(middleware.GetActiveBlogPath(r)); err != nil {
			h.jsonError(w, http.StatusInternalServerError, "rss_generation_error", "Настройки сохранены, но не удалось создать RSS-ленту", nil)
			return
		}
	}

	if newPassword != "" {
		h.auth.ResetLockout(h.auth.GetClientIP(r), middleware.GetActiveBlogPath(r))
		_ = h.auth.CreateSession(w, r)
	}
	if activeChanged {
		http.SetCookie(w, &http.Cookie{Name: "active_blog_path", Value: "", Path: "/", MaxAge: -1})
		h.auth.UpdateSessionActiveBlog(r, effectiveActive)
	}

	sanitizedMap := make(map[string]interface{})
	for k, v := range existingMap {
		sanitizedMap[k] = v
	}
	delete(sanitizedMap, "password_hash")
	dataURLPrefix := strings.TrimSuffix(h.storage.GetDataURL(effectiveActive, ""), "/") + "/"

	h.jsonSuccess(w, http.StatusOK, "Настройки редактора обновлены", map[string]interface{}{
		"settings":         sanitizedMap,
		"active_blog_path": effectiveActive,
		"dataUrlPrefix":    dataURLPrefix,
		"blogUrl":          dataURLPrefix + "blog.html",
	}, nil)
}

func (h *RestHandler) HandleGetGlobalSettings(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	target := h.storage.GetDataPath(activeBlog, "global-settings.json")
	var settings domain.GlobalSettings
	_ = h.storage.SafeReadJSON(target, &settings)
	h.jsonSuccess(w, http.StatusOK, "Глобальные настройки получены", map[string]interface{}{
		"settings": settings,
	}, nil)
}

func (h *RestHandler) HandleUpdateGlobalSettings(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body domain.GlobalSettings
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonError(w, http.StatusBadRequest, "invalid_json", "Некорректный JSON", nil)
		return
	}

	target := h.storage.GetDataPath(activeBlog, "global-settings.json")
	if err := h.storage.SafeWriteJSON(target, body); err != nil {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Ошибка записи глобальных настроек", nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Глобальные настройки сохранены", map[string]interface{}{
		"settings": body,
	}, nil)
}

func (h *RestHandler) HandleGetBlogViewSettings(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	target := h.storage.GetDataPath(activeBlog, "blog-view-settings.json")
	var settings map[string]interface{}
	_ = h.storage.SafeReadJSON(target, &settings)
	if settings == nil {
		settings = make(map[string]interface{})
	}
	h.jsonSuccess(w, http.StatusOK, "Настройки вида блога получены", map[string]interface{}{
		"settings": settings,
	}, nil)
}

func (h *RestHandler) HandleUpdateBlogViewSettings(w http.ResponseWriter, r *http.Request) {
	var data map[string]interface{}
	if err := json.NewDecoder(r.Body).Decode(&data); err != nil {
		h.jsonError(w, http.StatusBadRequest, "invalid_json", "Некорректный JSON", nil)
		return
	}

	action, _ := data["action"].(string)
	if action == "" {
		action = "save"
	}

	var layout string
	if lVal, ok := data["layout"].(string); ok {
		lVal = strings.TrimSpace(lVal)
		if lVal == "grid" || lVal == "list" {
			layout = lVal
		}
	}

	var title string
	if tVal, ok := data["title"].(string); ok {
		title = strings.TrimSpace(tVal)
	}

	applyTitleAll := false
	if ata, ok := data["apply_title_all"]; ok {
		switch v := ata.(type) {
		case bool:
			applyTitleAll = v
		case string:
			applyTitleAll = v == "true" || v == "1"
		}
	}

	updateFile := func(blogDir string, updates map[string]interface{}) bool {
		target := h.storage.GetDataPath(blogDir, "blog-view-settings.json")
		var settings map[string]interface{}
		_ = h.storage.SafeReadJSON(target, &settings)
		if settings == nil {
			settings = make(map[string]interface{})
		}
		for k, v := range updates {
			settings[k] = v
		}
		if err := h.storage.SafeWriteJSON(target, settings); err != nil {
			return false
		}
		if newTitle, hasTitle := updates["title"].(string); hasTitle && newTitle != "" {
			blogHTML := h.storage.GetDataPath(blogDir, "blog.html")
			if bytes, err := os.ReadFile(blogHTML); err == nil {
				content := string(bytes)
				escaped := html.EscapeString(newTitle)
				reTitle := regexp.MustCompile(`(?i)<title>.*?</title>`)
				reH1 := regexp.MustCompile(`(?i)<h1>.*?</h1>`)
				content = reTitle.ReplaceAllString(content, fmt.Sprintf("<title>%s - Список статей</title>", escaped))
				content = reH1.ReplaceAllString(content, fmt.Sprintf("<h1>%s</h1>", escaped))
				_ = os.WriteFile(blogHTML, []byte(content), 0644)
			}
		}
		return true
	}

	if action == "apply_all" {
		if layout == "" && title == "" {
			h.jsonError(w, http.StatusBadRequest, "validation_error", "Нет данных для сохранения", nil)
			return
		}
		updates := make(map[string]interface{})
		if layout != "" {
			updates["layout"] = layout
		}
		if title != "" && applyTitleAll {
			updates["title"] = title
		}

		blogPaths := h.cfg.GetSettings().BlogPaths
		if len(blogPaths) == 0 {
			dp := h.cfg.GetSettings().ActiveBlogPath
			if dp == "" {
				dp = "data"
			}
			blogPaths = []string{dp}
		}

		successCount := 0
		details := make(map[string]interface{})
		for _, p := range blogPaths {
			ok := updateFile(p, updates)
			details[p] = map[string]interface{}{"success": ok}
			if ok {
				successCount++
			}
		}

		h.jsonSuccess(w, http.StatusOK, "Настройки вида блога применены для всех блогов", map[string]interface{}{
			"updated_count": successCount,
			"details":       details,
		}, nil)
		return
	}

	activeBlog := middleware.GetActiveBlogPath(r)
	updates := make(map[string]interface{})
	if layout != "" {
		updates["layout"] = layout
	}
	if title != "" {
		updates["title"] = title
	}
	for k, v := range data {
		if k != "action" && k != "apply_title_all" && k != "title" && k != "layout" {
			updates[k] = v
		}
	}

	if len(updates) == 0 {
		h.jsonError(w, http.StatusBadRequest, "validation_error", "Нет данных для сохранения", nil)
		return
	}

	if !updateFile(activeBlog, updates) {
		h.jsonError(w, http.StatusInternalServerError, "server_error", "Не удалось сохранить настройки вида блога", nil)
		return
	}

	h.jsonSuccess(w, http.StatusOK, "Настройки вида блога сохранены", map[string]interface{}{
		"settings": updates,
	}, nil)
}

func (h *RestHandler) HandleGetBlogNav(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	blogHtmlPath := h.storage.GetDataPath(activeBlog, "blog.html")
	isStandard := false
	if bytes, err := os.ReadFile(blogHtmlPath); err == nil {
		content := string(bytes)
		isStandard = strings.Contains(content, "function loadBlogViewSettings()") && strings.Contains(content, "<header>")
	}

	navFile := h.storage.GetDataPath(activeBlog, "blog-view-settings.json")
	var settings map[string]interface{}
	_ = h.storage.SafeReadJSON(navFile, &settings)
	var buttons interface{} = []interface{}{}
	if settings != nil && settings["crossBlogNav"] != nil {
		buttons = settings["crossBlogNav"]
	}

	h.jsonSuccess(w, http.StatusOK, "Настройки навигации получены", map[string]interface{}{
		"is_standard": isStandard,
		"buttons":     buttons,
	}, nil)
}

func (h *RestHandler) HandleUpdateBlogNav(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Action   string                   `json:"action"`
		Buttons  []map[string]interface{} `json:"buttons"`
		ApplyAll bool                     `json:"apply_all"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	sanitized := make([]map[string]interface{}, 0, len(body.Buttons))
	for _, b := range body.Buttons {
		u, _ := b["url"].(string)
		t, _ := b["text"].(string)
		u = strings.TrimSpace(u)
		t = strings.TrimSpace(t)
		lower := strings.ToLower(u)
		if strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "vbscript:") {
			continue
		}
		sanitized = append(sanitized, map[string]interface{}{
			"url":  u,
			"text": t,
		})
	}

	if body.Action == "apply_all" || body.ApplyAll {
		blogPaths := h.cfg.GetSettings().BlogPaths
		if len(blogPaths) == 0 {
			dp := h.cfg.GetSettings().ActiveBlogPath
			if dp == "" {
				dp = "data"
			}
			blogPaths = []string{dp}
		}
		successCount := 0
		for _, p := range blogPaths {
			t := h.storage.GetDataPath(p, "blog-view-settings.json")
			var s map[string]interface{}
			_ = h.storage.SafeReadJSON(t, &s)
			if s == nil {
				s = make(map[string]interface{})
			}
			s["crossBlogNav"] = sanitized
			if err := h.storage.SafeWriteJSON(t, s); err == nil {
				successCount++
			}
		}
		h.jsonSuccess(w, http.StatusOK, "Кнопки навигации применены для всех блогов", map[string]interface{}{
			"updated_count": successCount,
		}, nil)
		return
	}

	navFile := h.storage.GetDataPath(activeBlog, "blog-view-settings.json")
	var settings map[string]interface{}
	_ = h.storage.SafeReadJSON(navFile, &settings)
	if settings == nil {
		settings = make(map[string]interface{})
	}
	settings["crossBlogNav"] = sanitized
	_ = h.storage.SafeWriteJSON(navFile, settings)

	h.jsonSuccess(w, http.StatusOK, "Кнопки навигации сохранены", map[string]interface{}{
		"buttons": sanitized,
	}, nil)
}

// --- System & Updates Endpoints ---

func (h *RestHandler) HandleGetVersion(w http.ResponseWriter, r *http.Request) {
	v := h.system.GetVersion()
	h.jsonSuccess(w, http.StatusOK, "Версия получена", v, nil)
}

func (h *RestHandler) HandleGetChangelog(w http.ResponseWriter, r *http.Request) {
	v := h.system.GetVersion()
	h.jsonSuccess(w, http.StatusOK, "Список изменений получен", map[string]interface{}{
		"version":      v.Version,
		"dev":          v.Dev,
		"last_updated": v.LastUpdated,
		"changelog":    v.Changelog,
	}, nil)
}

func (h *RestHandler) HandleCheckAutoUpdate(w http.ResponseWriter, r *http.Request) {
	server := r.URL.Query().Get("server")
	if server == "" {
		server = r.URL.Query().Get("serverUrl")
	}
	force := r.URL.Query().Get("force") == "1" || r.URL.Query().Get("force") == "true"
	res := h.system.CheckAutoUpdate(server, force)
	h.jsonSuccess(w, http.StatusOK, "Проверка обновлений завершена", res, nil)
}

func (h *RestHandler) HandlePrepareAutoUpdate(w http.ResponseWriter, r *http.Request) {
	var body service.UpdatePrepareRequest
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonError(w, http.StatusBadRequest, "INVALID_JSON", "Некорректные параметры обновления", nil)
		return
	}
	meta, err := h.system.PrepareAutoUpdate(body)
	if err != nil {
		h.jsonError(w, http.StatusBadRequest, "UPDATE_PREPARE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Обновление подготовлено", meta, nil)
}

func (h *RestHandler) HandleApplyAutoUpdate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Token == "" {
		h.jsonError(w, http.StatusBadRequest, "INVALID_TOKEN", "Не указан токен обновления", nil)
		return
	}
	res, err := h.system.ApplyUpdate(body.Token)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "UPDATE_APPLY_ERROR", err.Error(), nil)
		return
	}
	_ = h.integrity.SaveHistoryAction("system_update", fmt.Sprintf("Обновление системы (%s), бэкап: %s", res.NewVersion, res.BackupFile))
	h.jsonSuccess(w, http.StatusOK, res.Message, res, nil)
}

func (h *RestHandler) HandleGetUpdateProgress(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	prog := h.system.GetUpdateProgress(token)
	h.jsonSuccess(w, http.StatusOK, "Прогресс обновления", prog, nil)
}

func (h *RestHandler) HandleExportPackage(w http.ResponseWriter, r *http.Request) {
	if err := h.system.ExportPackage(w); err != nil {
		h.jsonError(w, http.StatusInternalServerError, "EXPORT_ERROR", err.Error(), nil)
	}
}

func (h *RestHandler) HandleRestartServer(w http.ResponseWriter, r *http.Request) {
	if err := h.system.TriggerRestart(); err != nil {
		h.jsonError(w, http.StatusBadRequest, "RESTART_UNAVAILABLE", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Сервер перезапускается...", nil, nil)
}

func (h *RestHandler) HandleStopServer(w http.ResponseWriter, r *http.Request) {
	if err := h.system.TriggerStop(); err != nil {
		h.jsonError(w, http.StatusBadRequest, "STOP_UNAVAILABLE", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Сервер останавливается...", nil, nil)
}

func (h *RestHandler) HandleListSystemBackups(w http.ResponseWriter, r *http.Request) {
	backups := h.system.ListSystemBackups()
	h.jsonSuccess(w, http.StatusOK, "Список бэкапов редактора", map[string]interface{}{
		"backups": backups,
	}, nil)
}

func (h *RestHandler) HandleRestoreSystemBackup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Filename string `json:"filename"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.Filename == "" {
		h.jsonError(w, http.StatusBadRequest, "INVALID_FILENAME", "Файл бэкапа не указан", nil)
		return
	}
	count, err := h.system.RestoreSystemBackup(body.Filename)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "RESTORE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Система успешно восстановлена", map[string]interface{}{
		"restored_count": count,
	}, nil)
}

// --- History Endpoints ---

func (h *RestHandler) HandleGetHistory(w http.ResponseWriter, r *http.Request) {
	list, err := h.integrity.GetHistory()
	if err != nil || list == nil {
		list = []domain.HistoryAction{}
	}
	h.jsonSuccess(w, http.StatusOK, "Журнал истории получен", map[string]interface{}{
		"history": list,
	}, nil)
}

func (h *RestHandler) HandleSaveHistory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Action  string `json:"action"`
		Details string `json:"details"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.Action == "" {
		h.jsonError(w, http.StatusBadRequest, "INVALID_INPUT", "Действие не указано", nil)
		return
	}
	_ = h.integrity.SaveHistoryAction(body.Action, body.Details)
	h.jsonSuccess(w, http.StatusOK, "Действие сохранено в журнал", nil, nil)
}

func (h *RestHandler) HandleClearHistory(w http.ResponseWriter, r *http.Request) {
	_ = h.integrity.ClearHistory()
	h.jsonSuccess(w, http.StatusOK, "Журнал истории очищен", nil, nil)
}

// --- Integrity Fix Endpoint ---

func (h *RestHandler) HandleFixIntegrity(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	fixed, errs := h.integrity.FixIntegrity(activeBlog)
	h.jsonSuccess(w, http.StatusOK, "Восстановление шаблонов завершено", map[string]interface{}{
		"fixed":  fixed,
		"errors": errs,
	}, nil)
}

// --- Backups Endpoints ---

func (h *RestHandler) HandleListBackups(w http.ResponseWriter, r *http.Request) {
	backups, err := h.backup.GetAllBackups()
	if err != nil {
		backups = domain.BackupMeta{}
	}
	h.jsonSuccess(w, http.StatusOK, "Список бэкапов статей получен", map[string]interface{}{
		"backups": backups,
	}, nil)
}

func (h *RestHandler) HandleGetBackupContent(w http.ResponseWriter, r *http.Request) {
	postIDKey := r.URL.Query().Get("postId")
	backupNum, _ := strconv.Atoi(r.URL.Query().Get("backup"))
	if backupNum <= 0 {
		backupNum, _ = strconv.Atoi(r.URL.Query().Get("backupNumber"))
	}
	filename := r.URL.Query().Get("filename")
	if fn := chi.URLParam(r, "filename"); fn != "" && fn != "content" {
		filename = fn
	}
	content, err := h.backup.GetBackupFileContent(postIDKey, filename, backupNum)
	if err != nil {
		h.jsonError(w, http.StatusNotFound, "NOT_FOUND", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Содержимое бэкапа получено", map[string]interface{}{
		"content": content,
	}, nil)
}

func (h *RestHandler) HandleViewBackup(w http.ResponseWriter, r *http.Request) {
	postIDKey := r.URL.Query().Get("postId")
	backupNum, _ := strconv.Atoi(r.URL.Query().Get("backup"))
	if backupNum <= 0 {
		backupNum, _ = strconv.Atoi(r.URL.Query().Get("backupNumber"))
	}
	filename := r.URL.Query().Get("filename")
	if fn := chi.URLParam(r, "filename"); fn != "" && fn != "content" && fn != "view" {
		filename = fn
	}
	content, err := h.backup.GetBackupFileContent(postIDKey, filename, backupNum)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}

	activeBlog := middleware.GetActiveBlogPath(r)
	if blogParam := r.URL.Query().Get("blog"); blogParam != "" {
		activeBlog = blogParam
	}
	if activeBlog == "" {
		activeBlog = "data"
	}
	activeBlog = strings.Trim(filepath.Base(activeBlog), "/\\")
	baseHref := "/" + activeBlog + "/blog/"

	html := content
	if !strings.Contains(html, "<base ") && !strings.Contains(html, "<base>") {
		if strings.Contains(html, "<head>") {
			html = strings.Replace(html, "<head>", fmt.Sprintf("<head>\n    <base href=\"%s\">", baseHref), 1)
		} else if strings.Contains(html, "<head ") {
			re := regexp.MustCompile(`(?i)<head[^>]*>`)
			html = re.ReplaceAllStringFunc(html, func(m string) string {
				return fmt.Sprintf("%s\n    <base href=\"%s\">", m, baseHref)
			})
		} else {
			html = fmt.Sprintf("<base href=\"%s\">\n%s", baseHref, html)
		}
	}

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(html))
}

func (h *RestHandler) HandleRestoreBackup(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	postIDKey := r.URL.Query().Get("postId")
	filename := r.URL.Query().Get("filename")
	var backupNum int
	if bn, err := strconv.Atoi(r.URL.Query().Get("backupNumber")); err == nil {
		backupNum = bn
	}

	if r.Body != nil {
		var raw map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&raw); err == nil {
			if v, ok := raw["postId"]; ok {
				switch val := v.(type) {
				case float64:
					postIDKey = strconv.Itoa(int(val))
				case string:
					postIDKey = strings.TrimSpace(val)
				}
			}
			if v, ok := raw["filename"]; ok {
				if s, ok := v.(string); ok && s != "" {
					filename = strings.TrimSpace(s)
				}
			}
			if v, ok := raw["backupNumber"]; ok {
				switch val := v.(type) {
				case float64:
					backupNum = int(val)
				case string:
					if bn, err := strconv.Atoi(strings.TrimSpace(val)); err == nil {
						backupNum = bn
					}
				}
			}
		}
	}

	err := h.backup.RestoreBackupFile(activeBlog, postIDKey, filename, backupNum)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "RESTORE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Бэкап успешно восстановлен", nil, nil)
}

func (h *RestHandler) HandleDeleteBackup(w http.ResponseWriter, r *http.Request) {
	postIDKey := r.URL.Query().Get("postId")
	backupNum, _ := strconv.Atoi(r.URL.Query().Get("backup"))
	if backupNum <= 0 {
		backupNum, _ = strconv.Atoi(r.URL.Query().Get("backupNumber"))
	}
	filename := r.URL.Query().Get("filename")
	if fn := chi.URLParam(r, "filename"); fn != "" {
		filename = fn
	}
	err := h.backup.DeleteBackupFile(postIDKey, filename, backupNum)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "DELETE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Бэкап удален", nil, nil)
}

// --- Media & Files Endpoints ---

func (h *RestHandler) HandleListSmiles(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	smiles, err := h.media.GetSmiles(activeBlog)
	if err != nil || smiles == nil {
		smiles = map[string][]string{}
	}
	h.jsonSuccess(w, http.StatusOK, "Наборы смайлов получены", map[string]interface{}{
		"smiles": smiles,
		"sets":   smiles,
	}, nil)
}

func (h *RestHandler) HandleListDocuments(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	docs, err := h.media.GetDocuments(activeBlog)
	if err != nil || docs == nil {
		docs = []service.DocumentFileInfo{}
	}
	h.jsonSuccess(w, http.StatusOK, "Документы получены", map[string]interface{}{
		"files": docs,
	}, nil)
}

func (h *RestHandler) HandleDeleteDocument(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	err := h.media.DeleteFile(activeBlog, filepath.Join("files", filename))
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "DELETE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Документ удален", nil, nil)
}

func (h *RestHandler) HandleListAudio(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	audios, err := h.media.GetAudioFiles(activeBlog)
	if err != nil || audios == nil {
		audios = []service.MediaFileInfo{}
	}
	h.jsonSuccess(w, http.StatusOK, "Аудиофайлы получены", map[string]interface{}{
		"files": audios,
	}, nil)
}

func (h *RestHandler) HandleDeleteAudio(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	err := h.media.DeleteFile(activeBlog, filepath.Join("audio", filename))
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "DELETE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Аудиофайл удален", nil, nil)
}

func (h *RestHandler) HandleListVideo(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	videos, err := h.media.GetVideoFiles(activeBlog)
	if err != nil || videos == nil {
		videos = []service.MediaFileInfo{}
	}
	h.jsonSuccess(w, http.StatusOK, "Видеофайлы получены", map[string]interface{}{
		"files": videos,
	}, nil)
}

func (h *RestHandler) HandleDeleteVideo(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	filename := chi.URLParam(r, "filename")
	err := h.media.DeleteFile(activeBlog, filepath.Join("video", filename))
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "DELETE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Видеофайл удален", nil, nil)
}

func (h *RestHandler) HandleListCustomFonts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	fonts, err := h.media.GetCustomFonts(activeBlog)
	if err != nil || fonts == nil {
		fonts = []service.FontFileInfo{}
	}
	h.jsonSuccess(w, http.StatusOK, "Шрифты получены", map[string]interface{}{
		"fonts": fonts,
	}, nil)
}

// --- Templates Endpoints ---

func (h *RestHandler) HandleListTemplates(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	templates, current, err := h.template.GetTemplates(activeBlog)
	if err != nil || templates == nil {
		templates = []string{}
	}
	h.jsonSuccess(w, http.StatusOK, "Шаблоны оформления получены", map[string]interface{}{
		"templates": templates,
		"current":   current,
	}, nil)
}

func (h *RestHandler) HandleApplyTemplate(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		TemplateName string `json:"template_name"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.TemplateName == "" {
		h.jsonError(w, http.StatusBadRequest, "INVALID_INPUT", "Имя шаблона не указано", nil)
		return
	}
	err := h.template.ApplyTemplate(activeBlog, body.TemplateName)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "APPLY_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Шаблон успешно применен", nil, nil)
}

// --- Post Utility Endpoints ---

func (h *RestHandler) HandleRenumberPosts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Action string `json:"action"`
	}
	if r.Body != nil {
		_ = json.NewDecoder(r.Body).Decode(&body)
	}
	if body.Action == "" {
		body.Action = r.URL.Query().Get("action")
	}

	if body.Action == "check" {
		issues, err := h.post.CheckNumbering(activeBlog)
		if err != nil {
			h.jsonError(w, http.StatusInternalServerError, "CHECK_ERROR", err.Error(), nil)
			return
		}
		h.jsonSuccess(w, http.StatusOK, "Проверка нумерации завершена", map[string]interface{}{
			"needsFix": len(issues) > 0,
			"issues":   issues,
		}, nil)
		return
	}

	changes, err := h.post.RenumberPosts(activeBlog)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "RENUMBER_ERROR", err.Error(), nil)
		return
	}
	_ = h.integrity.SaveHistoryAction("renumber_posts", fmt.Sprintf("Перенумеровано статей: %d", len(changes)))
	h.jsonSuccess(w, http.StatusOK, "Статьи успешно перенумерованы", map[string]interface{}{
		"changes": changes,
	}, nil)
}

func (h *RestHandler) HandleTogglePinPost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	idStr := chi.URLParam(r, "id")
	var id int
	_, _ = fmt.Sscanf(idStr, "%d", &id)
	if id <= 0 {
		h.jsonError(w, http.StatusBadRequest, "INVALID_ID", "Некорректный ID статьи", nil)
		return
	}
	pinned, err := h.post.TogglePinPost(activeBlog, id)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "PIN_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Статус закрепления обновлен", map[string]interface{}{
		"pinned": pinned,
	}, nil)
}

func (h *RestHandler) HandleRegeneratePosts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	err := h.post.GenerateRSS(activeBlog)
	if err != nil {
		h.jsonError(w, http.StatusInternalServerError, "REGENERATE_ERROR", err.Error(), nil)
		return
	}
	h.jsonSuccess(w, http.StatusOK, "Статика блога успешно перегенерирована", nil, nil)
}
