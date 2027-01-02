package app

import (
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"
	"npblog"
	"npblog/internal/assets"
	"npblog/internal/config"
	"npblog/internal/handler/legacy"
	"npblog/internal/handler/rest"
	"npblog/internal/handler/web"
	"npblog/internal/middleware"
	"npblog/internal/service"
)

// ServerComponents holds initialized router and core services for production and automated testing.
type ServerComponents struct {
	Router         http.Handler
	Config         *config.AppConfig
	HybridFS       *assets.HybridFS
	Storage        *service.StorageService
	Auth           *service.AuthService
	Post           *service.PostService
	Draft          *service.DraftService
	Backup         *service.BackupService
	Media          *service.MediaService
	Template       *service.TemplateService
	System         *service.SystemService
	SelfTest       *service.SelfTestService
	SelfTestReport service.SelfTestReport
}

// NewServer constructs the full NPBlog HTTP router and service graph from cfg without binding a port.
func NewServer(cfg *config.AppConfig, enableLogger bool) *ServerComponents {
	hybridFS := assets.NewHybridFS(cfg.AssetsDir, npblog.EmbeddedAssets)

	storageService := service.NewStorageService(cfg)
	selfTestService := service.NewSelfTestService(cfg, storageService, hybridFS)
	selfTestReport := selfTestService.Run()

	authService := service.NewAuthService(cfg, storageService)
	postService := service.NewPostService(cfg, storageService)
	draftService := service.NewDraftService(cfg, storageService)
	backupService := service.NewBackupService(cfg, storageService)
	mediaService := service.NewMediaService(cfg, storageService)
	templateService := service.NewTemplateService(cfg, storageService)
	integrityService := service.NewIntegrityService(cfg, storageService)
	ftpService := service.NewFtpService(cfg, storageService)
	formulaService := service.NewFormulaService(cfg)
	systemService := service.NewSystemService(cfg, storageService)

	mw := middleware.NewMiddlewareManager(cfg, authService, storageService)

	editorHandler := web.NewEditorPageHandler(cfg, authService, storageService, hybridFS)
	legacyHandler := legacy.NewLegacyHandler(
		cfg, authService, storageService, postService, draftService, backupService,
		mediaService, templateService, integrityService, ftpService, systemService,
	)
	restHandler := rest.NewRestHandler(
		cfg, authService, storageService, postService, draftService, backupService,
		mediaService, templateService, integrityService, formulaService, systemService,
	)

	r := chi.NewRouter()

	if enableLogger {
		r.Use(mw.Logger)
	}
	r.Use(mw.Recovery)
	r.Use(mw.SelfTestGate(selfTestService))
	r.Use(mw.IPFilter)
	r.Use(mw.BlogContext)
	r.Use(mw.Auth)
	r.Use(mw.CSRF)

	// --- Главная страница редактора ---
	r.Get("/", editorHandler.ServeHTTP)
	r.Get("/index.php", editorHandler.ServeHTTP)

	// --- Двойная маршрутизация: Legacy *.php эндпоинты ---
	r.Post("/save_post.php", legacyHandler.HandleSavePost)
	r.Post("/update_post.php", legacyHandler.HandleUpdatePost)
	r.Post("/delete_post.php", legacyHandler.HandleDeletePost)
	r.Get("/get_post_content.php", legacyHandler.HandleGetPostContent)
	r.Post("/get_post_content.php", legacyHandler.HandleGetPostContent)
	r.Post("/save_post_txt.php", legacyHandler.HandleSaveTxtPost)
	r.Post("/update_post_txt.php", legacyHandler.HandleUpdateTxtPost)
	r.Post("/delete_post_txt.php", legacyHandler.HandleDeleteTxtPost)
	r.Get("/get_post_txt_content.php", legacyHandler.HandleGetTxtPostContent)
	r.Post("/get_post_txt_content.php", legacyHandler.HandleGetTxtPostContent)
	r.Get("/get_txt_posts.php", legacyHandler.HandleGetTxtPosts)
	r.Post("/renumber_posts.php", legacyHandler.HandleRenumberPosts)
	r.Post("/toggle_pin_post.php", legacyHandler.HandleTogglePinPost)
	r.Post("/regenerate_posts.php", legacyHandler.HandleRegeneratePosts)

	r.Post("/login.php", legacyHandler.HandleLogin)
	r.Post("/logout.php", legacyHandler.HandleLogout)
	r.Get("/get_sessions.php", legacyHandler.HandleGetSessions)
	r.Post("/get_sessions.php", legacyHandler.HandleGetSessions)
	r.Post("/terminate_session.php", legacyHandler.HandleTerminateSession)

	r.Post("/save_draft.php", legacyHandler.HandleSaveDraft)
	r.Get("/get_drafts.php", legacyHandler.HandleGetDrafts)
	r.Post("/get_drafts.php", legacyHandler.HandleGetDrafts)
	r.Post("/delete_draft.php", legacyHandler.HandleDeleteDraft)

	r.Post("/save_autosave.php", legacyHandler.HandleSaveAutosave)
	r.Get("/get_autosave.php", legacyHandler.HandleGetAutosave)
	r.Post("/get_autosave.php", legacyHandler.HandleGetAutosave)
	r.Get("/get_all_autosaves.php", legacyHandler.HandleGetAllAutosaves)
	r.Post("/get_all_autosaves.php", legacyHandler.HandleGetAllAutosaves)
	r.Post("/delete_autosave.php", legacyHandler.HandleDeleteAutosave)
	r.Get("/delete_autosave.php", legacyHandler.HandleDeleteAutosave)
	r.Post("/delete_all_autosaves.php", legacyHandler.HandleDeleteAllAutosaves)
	r.Get("/delete_all_autosaves.php", legacyHandler.HandleDeleteAllAutosaves)

	r.Get("/get_backups.php", legacyHandler.HandleGetBackups)
	r.Get("/view_backup.php", legacyHandler.HandleViewBackup)
	r.Get("/get_backup_content.php", legacyHandler.HandleGetBackupContent)
	r.Post("/get_backup_content.php", legacyHandler.HandleGetBackupContent)
	r.Post("/restore_backup.php", legacyHandler.HandleRestoreBackup)
	r.Post("/delete_backup.php", legacyHandler.HandleDeleteBackup)

	r.Post("/upload_image.php", legacyHandler.HandleUploadImage)
	r.Post("/upload_images_grid.php", legacyHandler.HandleUploadImagesGrid)
	r.Post("/save_edited_image.php", legacyHandler.HandleSaveEditedImage)
	r.Post("/upload_custom_theme.php", legacyHandler.HandleUploadCustomTheme)
	r.Get("/download_theme.php", legacy.HandleDownloadTheme(hybridFS))

	r.Get("/serve_data.php", legacyHandler.HandleServeData)
	r.Get("/serve_data.php/*", legacyHandler.HandleServeData)

	r.Get("/get_editor_settings.php", legacyHandler.HandleGetEditorSettings)
	r.Post("/get_editor_settings.php", legacyHandler.HandleGetEditorSettings)
	r.Post("/save_editor_settings.php", legacyHandler.HandleSaveEditorSettings)
	r.Post("/save_global_settings.php", legacyHandler.HandleSaveGlobalSettings)
	r.Post("/save_blog_view_settings.php", legacyHandler.HandleSaveBlogViewSettings)

	r.Get("/get_templates.php", legacyHandler.HandleGetTemplates)
	r.Post("/get_templates.php", legacyHandler.HandleGetTemplates)
	r.Post("/upload_template.php", legacyHandler.HandleUploadTemplate)
	r.Post("/save_template.php", legacyHandler.HandleSaveTemplate)
	r.Post("/create_template.php", legacyHandler.HandleCreateTemplate)
	r.Post("/delete_template.php", legacyHandler.HandleDeleteTemplate)
	r.Post("/apply_template.php", legacyHandler.HandleApplyTemplate)
	r.Get("/get_includes.php", legacyHandler.HandleGetIncludes)
	r.Post("/get_includes.php", legacyHandler.HandleGetIncludes)
	r.Post("/save_include.php", legacyHandler.HandleSaveInclude)
	r.Get("/get_include_content.php", legacyHandler.HandleGetIncludeContent)
	r.Post("/get_include_content.php", legacyHandler.HandleGetIncludeContent)
	r.Post("/delete_include.php", legacyHandler.HandleDeleteInclude)

	r.Post("/create_blog.php", legacyHandler.HandleCreateBlog)
	r.Get("/get_blogs.php", legacyHandler.HandleGetBlogs)
	r.Get("/export_blog.php", legacyHandler.HandleExportBlog)
	r.Post("/import_blog.php", legacyHandler.HandleImportBlog)
	r.Get("/check_integrity.php", legacyHandler.HandleCheckIntegrity)
	r.Post("/fix_integrity.php", legacyHandler.HandleFixIntegrity)
	r.Get("/fix_integrity.php", legacyHandler.HandleFixIntegrity)
	r.Get("/get_history.php", legacyHandler.HandleGetHistory)
	r.Post("/get_history.php", legacyHandler.HandleGetHistory)
	r.Post("/save_history.php", legacyHandler.HandleSaveHistory)
	r.Post("/clear_history.php", legacyHandler.HandleClearHistory)

	// Документы, Аудио, Видео
	r.Post("/upload_document.php", legacyHandler.HandleUploadDocument)
	r.Get("/get_documents.php", legacyHandler.HandleGetDocuments)
	r.Post("/delete_document.php", legacyHandler.HandleDeleteDocument)

	r.Post("/upload_audio.php", legacyHandler.HandleUploadAudio)
	r.Get("/get_audio_files.php", legacyHandler.HandleGetAudioFiles)
	r.Post("/delete_audio.php", legacyHandler.HandleDeleteAudio)

	r.Post("/upload_video.php", legacyHandler.HandleUploadVideo)
	r.Get("/get_video_files.php", legacyHandler.HandleGetVideoFiles)
	r.Post("/delete_video.php", legacyHandler.HandleDeleteVideo)

	// Шрифты и Смайлы
	r.Post("/upload_font.php", legacyHandler.HandleUploadFont)
	r.Get("/get_custom_fonts.php", legacyHandler.HandleGetCustomFonts)
	r.Get("/get_custom_fonts_css.php", legacyHandler.HandleGetCustomFontsCSS)

	r.Post("/upload_smiles.php", legacyHandler.HandleUploadSmiles)
	r.Get("/get_smiles.php", legacyHandler.HandleGetSmiles)
	r.Post("/delete_smile_set.php", legacyHandler.HandleDeleteSmileSet)

	// Фоны
	r.Post("/upload_background.php", legacyHandler.HandleUploadBackground)
	r.Post("/upload_blog_background.php", legacyHandler.HandleUploadBlogBackground)
	r.Post("/upload_global_background.php", legacyHandler.HandleUploadGlobalBackground)
	r.Get("/get_post_backgrounds.php", legacyHandler.HandleGetPostBackgrounds)
	r.Post("/update_post_background.php", legacyHandler.HandleUpdatePostBackground)
	r.Post("/remove_background.php", legacyHandler.HandleRemoveBackground)
	r.Post("/remove_blog_background.php", legacyHandler.HandleRemoveBlogBackground)

	// Навигация, настройки и языки
	r.Get("/get_languages.php", legacyHandler.HandleGetLanguages)
	r.Get("/get_language_dictionary.php", legacyHandler.HandleGetLanguageDictionary)
	r.Post("/save_language.php", legacyHandler.HandleSaveLanguage)
	r.Post("/save_blog_nav.php", legacyHandler.HandleSaveBlogNav)
	r.Post("/save_overlay_settings.php", legacyHandler.HandleSaveOverlaySettings)

	// FTP Синхронизация
	r.Get("/ftp.php", legacyHandler.HandleFtp)
	r.Post("/ftp.php", legacyHandler.HandleFtp)
	r.Get("/ftp_upload_stream.php", legacyHandler.HandleFtpUploadStream)
	r.Post("/ftp_upload_stream.php", legacyHandler.HandleFtpUploadStream)

	// Системные обновления и обслуживание
	r.Get("/update_system.php", legacyHandler.HandleUpdateSystem)
	r.Post("/update_system.php", legacyHandler.HandleUpdateSystem)
	r.Get("/restore_system.php", legacyHandler.HandleRestoreSystem)
	r.Post("/restore_system.php", legacyHandler.HandleRestoreSystem)
	r.Post("/remove_global_background.php", legacyHandler.HandleRemoveGlobalBackground)
	r.Post("/save_post_preview.php", legacyHandler.HandleSavePostPreview)
	r.Post("/save_autosave_settings.php", legacyHandler.HandleSaveAutosaveSettings)
	r.Post("/delete_custom_templates.php", legacyHandler.HandleDeleteCustomTemplates)
	r.Post("/regenerate_seo.php", legacyHandler.HandleRegenerateSEO)
	r.Get("/update_background_styles.php", legacyHandler.HandleUpdateBackgroundStyles)
	r.Post("/update_background_styles.php", legacyHandler.HandleUpdateBackgroundStyles)

	// --- REST API v1 маршруты ---
	r.Route("/api/v1", func(api chi.Router) {
		api.Post("/auth/login", restHandler.HandleLogin)
		api.Post("/auth/logout", restHandler.HandleLogout)
		api.Get("/auth/me", restHandler.HandleMe)
		api.Get("/auth/sessions", restHandler.HandleGetSessions)
		api.Delete("/auth/sessions/{id}", restHandler.HandleTerminateSession)
		api.Post("/auth/sessions/terminate_others", restHandler.HandleTerminateOtherSessions)

		api.Get("/blogs", restHandler.HandleListBlogs)

		api.Get("/posts", restHandler.HandleListPosts)
		api.Post("/posts", restHandler.HandleCreatePost)
		api.Post("/posts/renumber", restHandler.HandleRenumberPosts)
		api.Post("/posts/regenerate", restHandler.HandleRegeneratePosts)
		api.Get("/posts/{id}", restHandler.HandleGetPost)
		api.Put("/posts/{id}", restHandler.HandleUpdatePost)
		api.Delete("/posts/{id}", restHandler.HandleDeletePost)
		api.Post("/posts/{id}/pin", restHandler.HandleTogglePinPost)

		api.Route("/autosaves", func(sub chi.Router) {
			sub.Get("/", restHandler.HandleListAutosaves)
			sub.Post("/", restHandler.HandleCreateAutosave)
			sub.Delete("/", restHandler.HandleDeleteAllAutosaves)
			sub.Get("/{id}", restHandler.HandleGetAutosave)
			sub.Delete("/{id}", restHandler.HandleDeleteAutosave)
		})

		api.Route("/drafts", func(sub chi.Router) {
			sub.Get("/", restHandler.HandleListDrafts)
			sub.Post("/", restHandler.HandleCreateDraft)
			sub.Delete("/{filename}", restHandler.HandleDeleteDraft)
		})

		api.Route("/includes", func(sub chi.Router) {
			sub.Get("/", restHandler.HandleListIncludes)
			sub.Post("/", restHandler.HandleCreateInclude)
			sub.Get("/{filename}", restHandler.HandleGetIncludeContent)
			sub.Delete("/{filename}", restHandler.HandleDeleteInclude)
		})

		api.Route("/backups", func(sub chi.Router) {
			sub.Get("/", restHandler.HandleListBackups)
			sub.Delete("/", restHandler.HandleDeleteBackup)
			sub.Get("/view", restHandler.HandleViewBackup)
			sub.Get("/content", restHandler.HandleGetBackupContent)
			sub.Post("/restore", restHandler.HandleRestoreBackup)
			sub.Get("/{filename}", restHandler.HandleGetBackupContent)
			sub.Delete("/{filename}", restHandler.HandleDeleteBackup)
		})

		api.Route("/templates", func(sub chi.Router) {
			sub.Get("/", restHandler.HandleListTemplates)
			sub.Post("/apply", restHandler.HandleApplyTemplate)
		})

		api.Route("/media", func(sub chi.Router) {
			sub.Get("/smiles", restHandler.HandleListSmiles)
			sub.Get("/documents", restHandler.HandleListDocuments)
			sub.Delete("/documents/{filename}", restHandler.HandleDeleteDocument)
			sub.Get("/audio", restHandler.HandleListAudio)
			sub.Delete("/audio/{filename}", restHandler.HandleDeleteAudio)
			sub.Get("/video", restHandler.HandleListVideo)
			sub.Delete("/video/{filename}", restHandler.HandleDeleteVideo)
			sub.Get("/fonts", restHandler.HandleListCustomFonts)
		})

		api.Route("/settings", func(sub chi.Router) {
			sub.Get("/editor", restHandler.HandleGetEditorSettings)
			sub.Put("/editor", restHandler.HandleUpdateEditorSettings)
			sub.Get("/global", restHandler.HandleGetGlobalSettings)
			sub.Put("/global", restHandler.HandleUpdateGlobalSettings)
			sub.Get("/blog-view", restHandler.HandleGetBlogViewSettings)
			sub.Put("/blog-view", restHandler.HandleUpdateBlogViewSettings)
			sub.Get("/blog-nav", restHandler.HandleGetBlogNav)
			sub.Put("/blog-nav", restHandler.HandleUpdateBlogNav)
		})

		api.Post("/formulas/render", restHandler.HandleRenderFormula)

		api.Route("/system", func(sub chi.Router) {
			sub.Get("/status", restHandler.HandleSystemStatus)
			sub.Get("/integrity", restHandler.HandleSystemIntegrity)
			sub.Post("/integrity/fix", restHandler.HandleFixIntegrity)
			sub.Get("/version", restHandler.HandleGetVersion)
			sub.Get("/changelog", restHandler.HandleGetChangelog)
			sub.Get("/history", restHandler.HandleGetHistory)
			sub.Post("/history", restHandler.HandleSaveHistory)
			sub.Delete("/history", restHandler.HandleClearHistory)

			sub.Get("/updates/check", restHandler.HandleCheckAutoUpdate)
			sub.Post("/updates/prepare", restHandler.HandlePrepareAutoUpdate)
			sub.Post("/updates/apply", restHandler.HandleApplyAutoUpdate)
			sub.Get("/updates/progress", restHandler.HandleGetUpdateProgress)
			sub.Get("/updates/export", restHandler.HandleExportPackage)
			sub.Post("/restart", restHandler.HandleRestartServer)
			sub.Post("/stop", restHandler.HandleStopServer)
			sub.Get("/backups", restHandler.HandleListSystemBackups)
			sub.Post("/restore", restHandler.HandleRestoreSystemBackup)
		})
	})

	// --- Отдача статических файлов редактора через HybridFS ---
	staticPrefixes := []string{"/editor-style.css", "/editor-img.js", "/assets", "/editorjs", "/modals", "/lang"}
	for _, prefix := range staticPrefixes {
		pfx := prefix
		r.Get(pfx, func(w http.ResponseWriter, req *http.Request) {
			if !hybridFS.ServeHTTP(w, req, req.URL.Path) {
				http.NotFound(w, req)
			}
		})
		r.Get(pfx+"/*", func(w http.ResponseWriter, req *http.Request) {
			if !hybridFS.ServeHTTP(w, req, req.URL.Path) {
				http.NotFound(w, req)
			}
		})
	}

	// --- Переход на blog.html активного блога ---
	r.Get("/blog.html", func(w http.ResponseWriter, req *http.Request) {
		activeBlog := middleware.GetActiveBlogPath(req)
		http.Redirect(w, req, storageService.GetDataURL(activeBlog, "blog.html"), http.StatusFound)
	})

	// --- Отдача статических файлов блогов (/data/... и /{blog}/...) ---
	r.Get("/data/*", legacyHandler.HandleBlogFile)
	r.Get("/{blog}/*", legacyHandler.HandleBlogFile)

	return &ServerComponents{
		Router:         r,
		Config:         cfg,
		HybridFS:       hybridFS,
		Storage:        storageService,
		Auth:           authService,
		Post:           postService,
		Draft:          draftService,
		Backup:         backupService,
		Media:          mediaService,
		Template:       templateService,
		System:         systemService,
		SelfTest:       selfTestService,
		SelfTestReport: selfTestReport,
	}
}

// ListenAddress returns host:port string formatted for net/http.Server.
func ListenAddress(cfg *config.AppConfig) string {
	return fmt.Sprintf("%s:%s", cfg.Host, cfg.Port)
}
