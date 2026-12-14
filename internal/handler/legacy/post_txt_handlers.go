package legacy

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"npblog/internal/middleware"
)

// HandleSaveTxtPost creates blog/txt/N.txt with the title on the first line and
// the article content on the following lines.
func (l *LegacyHandler) HandleSaveTxtPost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Title) == "" {
		l.errorResponse(w, "Отсутствуют необходимые данные")
		return
	}

	id, filename, err := l.post.SaveTxtPost(activeBlog, body.Title, body.Content)
	if err != nil {
		l.errorResponse(w, err.Error())
		return
	}

	_ = l.integrity.SaveHistoryAction("create_txt_post", fmt.Sprintf("Создана TXT-статья %s: %s", filename, body.Title))
	l.jsonResponse(w, map[string]interface{}{
		"success":  true,
		"id":       id,
		"filename": filename,
		"title":    strings.TrimSpace(body.Title),
	})
}

// HandleUpdateTxtPost overwrites an existing blog/txt/N.txt article.
func (l *LegacyHandler) HandleUpdateTxtPost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		ID      int    `json:"id"`
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.ID <= 0 {
		l.errorResponse(w, "Отсутствуют необходимые данные")
		return
	}
	if err := l.post.UpdateTxtPost(activeBlog, body.ID, body.Title, body.Content); err != nil {
		l.errorResponse(w, err.Error())
		return
	}

	filename := fmt.Sprintf("%d.txt", body.ID)
	_ = l.integrity.SaveHistoryAction("update_txt_post", fmt.Sprintf("Обновлена TXT-статья %s: %s", filename, body.Title))
	l.jsonResponse(w, map[string]interface{}{
		"success":  true,
		"id":       body.ID,
		"filename": filename,
		"title":    strings.TrimSpace(body.Title),
	})
}

// HandleGetTxtPostContent returns the title and content of blog/txt/N.txt.
func (l *LegacyHandler) HandleGetTxtPostContent(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	id, _ := strconv.Atoi(r.URL.Query().Get("id"))
	if id <= 0 {
		var body struct {
			ID int `json:"id"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		id = body.ID
	}
	if id <= 0 {
		l.errorResponse(w, "Не указан ID TXT-статьи")
		return
	}

	title, content, err := l.post.GetTxtPostContent(activeBlog, id)
	if err != nil {
		l.errorResponse(w, err.Error())
		return
	}
	l.jsonResponse(w, map[string]interface{}{
		"success":  true,
		"id":       id,
		"filename": fmt.Sprintf("%d.txt", id),
		"title":    title,
		"content":  content,
	})
}

// HandleDeleteTxtPost removes a TXT article and renumbers the remaining files.
func (l *LegacyHandler) HandleDeleteTxtPost(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	var body struct {
		ID int `json:"id"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.ID <= 0 {
		if idParam := r.URL.Query().Get("id"); idParam != "" {
			body.ID, _ = strconv.Atoi(idParam)
		}
	}
	if body.ID <= 0 {
		l.errorResponse(w, "Не указан ID TXT-статьи")
		return
	}

	renumbered, err := l.post.DeleteTxtPost(activeBlog, body.ID)
	if err != nil {
		l.errorResponse(w, err.Error())
		return
	}
	_ = l.integrity.SaveHistoryAction("delete_txt_post", fmt.Sprintf("Удалена TXT-статья #%d", body.ID))
	l.jsonResponse(w, map[string]interface{}{
		"success":    true,
		"renumbered": renumbered,
	})
}

// HandleGetTxtPosts returns the list of TXT articles for the manage-posts panel.
func (l *LegacyHandler) HandleGetTxtPosts(w http.ResponseWriter, r *http.Request) {
	activeBlog := middleware.GetActiveBlogPath(r)
	items, err := l.post.ListTxtPosts(activeBlog)
	if err != nil {
		l.errorResponse(w, err.Error())
		return
	}
	l.jsonResponse(w, map[string]interface{}{
		"success": true,
		"items":   items,
	})
}
