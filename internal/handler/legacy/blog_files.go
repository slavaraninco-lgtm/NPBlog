package legacy

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"npblog"
	"npblog/internal/assets"
)

// initializeBlog copies only presentation files into the newly created, empty directory.
func (l *LegacyHandler) initializeBlog(target, title string) error {
	source := filepath.Join(l.cfg.BaseDir, "data")
	for _, rel := range []string{"blog.html", "blog/template_post.html", "blog/assets", "blog/templates"} {
		origin := filepath.Join(source, filepath.FromSlash(rel))
		if _, statErr := os.Stat(origin); os.IsNotExist(statErr) {
			if fallbackErr := l.writeFallbackPresentation(target, rel); fallbackErr == nil {
				continue
			}
			return statErr
		}
		if err := filepath.Walk(origin, func(path string, info os.FileInfo, err error) error {
			if err != nil {
				return err
			}
			if info.Mode()&os.ModeSymlink != 0 {
				return nil
			}
			relative, err := filepath.Rel(source, path)
			if err != nil {
				return err
			}
			dest := filepath.Join(target, relative)
			if info.IsDir() {
				return os.MkdirAll(dest, 0755)
			}
			content, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			return l.storage.SafeWriteFile(dest, content)
		}); err != nil {
			return err
		}
	}
	return l.storage.SafeWriteJSON(filepath.Join(target, "blog-view-settings.json"), map[string]string{"title": title})
}

func (l *LegacyHandler) writeFallbackPresentation(target, rel string) error {
	hfs := assets.NewHybridFS(l.cfg.AssetsDir, npblog.EmbeddedAssets)
	switch rel {
	case "blog.html":
		data, err := hfs.ReadFile("web/blog/blog.html")
		if err != nil {
			return err
		}
		return l.storage.SafeWriteFile(filepath.Join(target, "blog.html"), data)
	case "blog/assets":
		for _, assetName := range []string{"blog-post.css", "blog-post.js"} {
			if data, err := hfs.ReadFile("web/blog/assets/" + assetName); err == nil {
				if writeErr := l.storage.SafeWriteFile(filepath.Join(target, "blog", "assets", assetName), data); writeErr != nil {
					return writeErr
				}
			}
		}
		return nil
	case "blog/template_post.html", "blog/templates":
		return os.MkdirAll(filepath.Join(target, "blog", "templates"), 0755)
	default:
		return os.ErrNotExist
	}
}

func (l *LegacyHandler) blogCandidatePaths() []string {
	settings := l.cfg.GetSettings()
	raw := make([]string, 0, len(settings.BlogPaths)+2)
	if effective := l.storage.EffectiveActiveBlog(settings); effective != "" {
		raw = append(raw, effective)
	}
	raw = append(raw, settings.BlogPaths...)
	raw = append(raw, "data")

	seen := make(map[string]bool, len(raw))
	paths := make([]string, 0, len(raw))
	for _, p := range raw {
		trimmed := strings.TrimSpace(p)
		if trimmed == "" || trimmed == "." || trimmed == "/CHANGE/ME" || trimmed == "CHANGE/ME" {
			continue
		}
		resolved := trimmed
		if !filepath.IsAbs(resolved) {
			resolved = filepath.Join(l.cfg.BaseDir, resolved)
		}
		resolved = filepath.Clean(resolved)
		if seen[resolved] {
			continue
		}
		seen[resolved] = true
		paths = append(paths, resolved)
	}
	return paths
}

func (l *LegacyHandler) serveFallbackBlogAsset(w http.ResponseWriter, r *http.Request, rel string) bool {
	cleanRel := strings.TrimPrefix(filepath.ToSlash(filepath.Clean(rel)), "/")
	if cleanRel == "" || cleanRel == "." || strings.HasPrefix(cleanRel, "..") {
		return false
	}

	var diskCandidates []string
	var hybridRel string

	switch {
	case cleanRel == "blog.html":
		diskCandidates = []string{filepath.Join(l.cfg.BaseDir, "data", "blog.html")}
		hybridRel = "web/blog/blog.html"
	case cleanRel == "blog/assets/blog-post.css":
		diskCandidates = []string{filepath.Join(l.cfg.BaseDir, "data", "blog", "assets", "blog-post.css")}
		hybridRel = "web/blog/assets/blog-post.css"
	case cleanRel == "blog/assets/blog-post.js":
		diskCandidates = []string{filepath.Join(l.cfg.BaseDir, "data", "blog", "assets", "blog-post.js")}
		hybridRel = "web/blog/assets/blog-post.js"
	case strings.HasPrefix(cleanRel, "blog/assets/katex/"):
		sub := strings.TrimPrefix(cleanRel, "blog/assets/katex/")
		if safeSub, err := l.storage.ValidateSafePath(filepath.Join(l.cfg.BaseDir, "data", "blog", "assets", "katex"), sub); err == nil {
			diskCandidates = []string{safeSub}
		}
		hybridRel = "assets/katex/" + sub
	default:
		return false
	}

	for _, diskPath := range diskCandidates {
		if info, err := os.Stat(diskPath); err == nil && info.Mode().IsRegular() {
			http.ServeFile(w, r, diskPath)
			return true
		}
	}

	if hybridRel != "" {
		hfs := assets.NewHybridFS(l.cfg.AssetsDir, npblog.EmbeddedAssets)
		return hfs.ServeHTTP(w, r, hybridRel)
	}
	return false
}

// HandleBlogFile resolves public URLs for registered blogs, including blogs added after startup.
func (l *LegacyHandler) HandleBlogFile(w http.ResponseWriter, r *http.Request) {
	parts := strings.SplitN(strings.TrimPrefix(r.URL.Path, "/"), "/", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		http.NotFound(w, r)
		return
	}

	matchedBlog := false
	for _, root := range l.blogCandidatePaths() {
		if filepath.Base(root) != parts[0] {
			continue
		}
		target, err := l.storage.ValidateSafePath(root, parts[1])
		if err != nil {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		matchedBlog = true

		resolvedRoot, err := filepath.EvalSymlinks(root)
		if err != nil {
			continue
		}
		resolvedTarget, err := filepath.EvalSymlinks(target)
		if err != nil {
			continue
		}
		relative, err := filepath.Rel(resolvedRoot, resolvedTarget)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		info, err := os.Stat(resolvedTarget)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		http.ServeFile(w, r, resolvedTarget)
		return
	}

	if matchedBlog && l.serveFallbackBlogAsset(w, r, parts[1]) {
		return
	}
	http.NotFound(w, r)
}
