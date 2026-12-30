package legacy_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLanguageEditorReadAndCreateLanguage(t *testing.T) {
	h, root := setupTestHandler(t)
	t.Cleanup(func() { os.RemoveAll(root) })

	// 1. Existing languages list falls back to embedded resources when lang/ is absent.
	w := httptest.NewRecorder()
	h.HandleGetLanguages(w, httptest.NewRequest(http.MethodGet, "/get_languages.php", nil))
	var listResp struct {
		Success   bool                     `json:"success"`
		Languages []map[string]interface{} `json:"languages"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listResp); err != nil {
		t.Fatal(err)
	}
	if !listResp.Success || len(listResp.Languages) < 2 {
		t.Fatalf("unexpected languages response: %s", w.Body.String())
	}

	// 2. Read dictionary from embedded fallback.
	w = httptest.NewRecorder()
	h.HandleGetLanguageDictionary(w, httptest.NewRequest(http.MethodGet, "/get_language_dictionary.php?code=ru", nil))
	var dictResp struct {
		Success    bool                   `json:"success"`
		Dictionary map[string]interface{} `json:"dictionary"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &dictResp); err != nil {
		t.Fatal(err)
	}
	if !dictResp.Success || dictResp.Dictionary["lang_code"] != "ru" {
		t.Fatalf("unexpected dictionary response: %s", w.Body.String())
	}

	// 3. Create a new language based on Russian.
	payload := map[string]interface{}{
		"code":   "de",
		"name":   "Deutsch",
		"smile":  "🇩🇪",
		"create": true,
		"dictionary": map[string]interface{}{
			"lang_code": "ru",
			"lang_name": "Русский",
			"common": map[string]interface{}{
				"save": "Speichern",
			},
		},
	}
	raw, _ := json.Marshal(payload)
	w = httptest.NewRecorder()
	h.HandleSaveLanguage(w, httptest.NewRequest(http.MethodPost, "/save_language.php", strings.NewReader(string(raw))))
	var saveResp map[string]interface{}
	if err := json.Unmarshal(w.Body.Bytes(), &saveResp); err != nil {
		t.Fatal(err)
	}
	if saveResp["success"] != true {
		t.Fatalf("create language failed: %s", w.Body.String())
	}

	langBytes, err := os.ReadFile(filepath.Join(root, "lang", "de.json"))
	if err != nil {
		t.Fatalf("new language file not created: %v", err)
	}
	var created map[string]interface{}
	if err := json.Unmarshal(langBytes, &created); err != nil {
		t.Fatal(err)
	}
	if created["lang_code"] != "de" || created["lang_name"] != "Deutsch" {
		t.Fatalf("dictionary metadata was not normalized: %v", created)
	}
	entriesBytes, err := os.ReadFile(filepath.Join(root, "lang", "languages.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(entriesBytes), `"code": "de"`) {
		t.Fatalf("languages.json missing new language: %s", string(entriesBytes))
	}

	// 4. Path traversal / invalid code is rejected.
	w = httptest.NewRecorder()
	h.HandleSaveLanguage(w, httptest.NewRequest(http.MethodPost, "/save_language.php", strings.NewReader(`{"code":"../evil","name":"Bad","create":true,"dictionary":{"common":{"save":"x"}}}`)))
	if strings.Contains(w.Body.String(), `"success":true`) {
		t.Fatalf("invalid language code accepted: %s", w.Body.String())
	}

	// 5. Editing existing language updates its file.
	w = httptest.NewRecorder()
	h.HandleSaveLanguage(w, httptest.NewRequest(http.MethodPost, "/save_language.php", strings.NewReader(`{"code":"de","name":"Deutsch Neu","smile":"🇩🇪","create":false,"dictionary":{"common":{"save":"Sichern"}}}`)))
	if !strings.Contains(w.Body.String(), `"success":true`) {
		t.Fatalf("update existing language failed: %s", w.Body.String())
	}
	updatedBytes, _ := os.ReadFile(filepath.Join(root, "lang", "de.json"))
	if !strings.Contains(string(updatedBytes), "Sichern") {
		t.Fatalf("language file not updated: %s", string(updatedBytes))
	}
}
