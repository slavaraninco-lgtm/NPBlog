package config

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"npblog"
	"npblog/internal/domain"
)

// DefaultUpdateServerURL is the official NPBlog update server used when no address is configured.
const DefaultUpdateServerURL = "http://nrt.run.place:8090"

type AppConfig struct {
	Host      string
	Port      string
	BaseDir   string
	AssetsDir string
	DevMode   bool

	// PortExplicit is true when -port was passed on the command line. An explicit
	// flag always wins over the value stored in editor_settings.json so operators
	// can override the stored port (for example from a systemd unit).
	PortExplicit bool
	// FallbackPort keeps the original -port/default value. It is used when the
	// port from editor_settings.json cannot be bound at startup.
	FallbackPort string

	mu       sync.RWMutex
	Settings domain.EditorSettings
}

func LoadConfig() (*AppConfig, error) {
	hostFlag := flag.String("host", "0.0.0.0", "HTTP host to bind")
	portFlag := flag.String("port", "80", "HTTP port to bind")
	dirFlag := flag.String("dir", ".", "Root directory of NPBlog installation")
	assetsFlag := flag.String("assets-dir", "", "Directory containing web assets (defaults to dir)")
	devFlag := flag.Bool("dev", false, "Enable development mode")

	flag.Parse()

	portExplicit := false
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "port" {
			portExplicit = true
		}
	})

	absDir, err := filepath.Abs(*dirFlag)
	if err != nil {
		absDir = *dirFlag
	}

	assetsDir := *assetsFlag
	if assetsDir == "" {
		assetsDir = absDir
	} else {
		if absAssets, err := filepath.Abs(assetsDir); err == nil {
			assetsDir = absAssets
		}
	}

	cfg := &AppConfig{
		Host:         *hostFlag,
		Port:         *portFlag,
		BaseDir:      absDir,
		AssetsDir:    assetsDir,
		DevMode:      *devFlag,
		PortExplicit: portExplicit,
		FallbackPort: *portFlag,
	}

	_, _, _ = EnsureEditorSettings(absDir, npblog.EmbeddedAssets)
	cfg.ReloadSettings()

	// The editor settings port is applied only when the operator did not pass -port.
	if !cfg.PortExplicit {
		if port := cfg.Settings.ServerPort; ValidateServerPort(port) == nil {
			cfg.Port = strconv.Itoa(port)
		}
	}
	return cfg, nil
}

// EnsureEditorSettings creates editor_settings.json from editor_settings.example.json
// ONLY when editor_settings.json does not yet exist on disk. Existing files (including
// corrupt ones) are never overwritten so user configuration is preserved.
func EnsureEditorSettings(baseDir string, fallbackFS fs.FS) (bool, string, error) {
	if baseDir == "" {
		return false, "", errors.New("не указан рабочий каталог конфигурации")
	}
	settingsPath := filepath.Join(baseDir, "editor_settings.json")
	if _, err := os.Stat(settingsPath); err == nil {
		return false, "existing", nil
	} else if !os.IsNotExist(err) {
		return false, "", fmt.Errorf("не удалось проверить editor_settings.json: %w", err)
	}

	var data []byte
	var source string

	diskExample := filepath.Join(baseDir, "editor_settings.example.json")
	if raw, err := os.ReadFile(diskExample); err == nil && isValidSettingsObject(raw) {
		data = raw
		source = diskExample
	}

	if len(data) == 0 && fallbackFS != nil {
		if raw, err := fs.ReadFile(fallbackFS, "editor_settings.example.json"); err == nil && isValidSettingsObject(raw) {
			data = raw
			source = "embedded:editor_settings.example.json"
		}
	}

	if len(data) == 0 {
		return false, "", errors.New("не найден валидный шаблон конфигурации editor_settings.example.json")
	}

	if err := os.MkdirAll(baseDir, 0755); err != nil {
		return false, source, fmt.Errorf("не удалось подготовить каталог для editor_settings.json: %w", err)
	}

	// Atomically write editor_settings.json so concurrent or interrupted starts never leave partial JSON.
	tmpFile, err := os.CreateTemp(baseDir, ".editor_settings_*.tmp")
	if err != nil {
		return false, source, fmt.Errorf("не удалось создать editor_settings.json из %s: %w", source, err)
	}
	tmpName := tmpFile.Name()
	if _, err := tmpFile.Write(data); err != nil {
		_ = tmpFile.Close()
		_ = os.Remove(tmpName)
		return false, source, fmt.Errorf("ошибка записи editor_settings.json: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		_ = os.Remove(tmpName)
		return false, source, fmt.Errorf("ошибка закрытия editor_settings.json: %w", err)
	}
	_ = os.Chmod(tmpName, 0644)
	if err := os.Rename(tmpName, settingsPath); err != nil {
		_ = os.Remove(tmpName)
		return false, source, fmt.Errorf("ошибка сохранения editor_settings.json: %w", err)
	}

	return true, source, nil
}

func isValidSettingsObject(raw []byte) bool {
	var m map[string]interface{}
	return json.Unmarshal(raw, &m) == nil && m != nil
}

// ReadEditorSettingsBool читает булевый флаг из editor_settings.json без изменения
// кэшированных настроек приложения. Второе значение — удалось ли прочитать ключ.
func ReadEditorSettingsBool(baseDir, key string) (bool, bool) {
	if strings.TrimSpace(baseDir) == "" {
		return false, false
	}
	raw, err := os.ReadFile(filepath.Join(baseDir, "editor_settings.json"))
	if err != nil {
		return false, false
	}
	var m map[string]interface{}
	if err := json.Unmarshal(raw, &m); err != nil || m == nil {
		return false, false
	}
	v, ok := m[key].(bool)
	if !ok {
		return false, false
	}
	return v, true
}

func (c *AppConfig) ReloadSettings() {
	c.mu.Lock()
	defer c.mu.Unlock()

	settingsPath := filepath.Join(c.BaseDir, "editor_settings.json")
	examplePath := filepath.Join(c.BaseDir, "editor_settings.example.json")

	data, err := os.ReadFile(settingsPath)
	if err != nil {
		data, err = os.ReadFile(examplePath)
	}
	if err != nil {
		data, err = fs.ReadFile(npblog.EmbeddedAssets, "editor_settings.example.json")
	}

	var settings domain.EditorSettings
	if err == nil {
		_ = json.Unmarshal(data, &settings)
	}

	if settings.ContentWidth <= 0 {
		settings.ContentWidth = 920
	}
	if settings.AutosaveInterval <= 0 {
		settings.AutosaveInterval = 60
	}
	if settings.Language == "" {
		settings.Language = "ru"
	}
	if settings.ActiveTheme == "" {
		settings.ActiveTheme = "dark"
	}
	if strings.TrimSpace(settings.UpdateServerURL) == "" {
		settings.UpdateServerURL = DefaultUpdateServerURL
	}

	c.Settings = settings
}

func (c *AppConfig) GetSettings() domain.EditorSettings {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.Settings
}

// ValidateServerPort checks that a port can be used by the built-in HTTP server.
func ValidateServerPort(port int) error {
	if port < 1 || port > 65535 {
		return errors.New("порт должен быть целым числом от 1 до 65535")
	}
	return nil
}

// ParseServerPort accepts the JSON shapes used by the legacy and REST settings
// endpoints (number or numeric string) and returns a validated port.
func ParseServerPort(value interface{}) (int, error) {
	var port int
	switch v := value.(type) {
	case int:
		port = v
	case int64:
		port = int(v)
	case float64:
		if math.Trunc(v) != v {
			return 0, errors.New("порт должен быть целым числом")
		}
		port = int(v)
	case json.Number:
		number, err := v.Int64()
		if err != nil {
			return 0, errors.New("порт должен быть целым числом")
		}
		port = int(number)
	case string:
		number, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			return 0, errors.New("порт должен быть целым числом")
		}
		port = number
	default:
		return 0, errors.New("порт должен быть целым числом")
	}
	if err := ValidateServerPort(port); err != nil {
		return 0, err
	}
	return port, nil
}

// Unicode labels are accepted so IDN domains can be entered without punycode.
// Example: "blog.example.com" and "блог.пример.рф" are valid.
var serverDomainLabelPattern = regexp.MustCompile(`^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$`)

// NormalizeServerDomain trims spaces, drops an accidental scheme/path and
// validates the hostname. An empty value means "use the current host".
func NormalizeServerDomain(raw string) (string, error) {
	domain := strings.TrimSpace(raw)
	if domain == "" {
		return "", nil
	}

	domain = strings.ToLower(domain)
	hadScheme := false
	if strings.HasPrefix(domain, "http://") {
		domain = strings.TrimPrefix(domain, "http://")
		hadScheme = true
	} else if strings.HasPrefix(domain, "https://") {
		domain = strings.TrimPrefix(domain, "https://")
		hadScheme = true
	}
	if idx := strings.IndexAny(domain, "/?#"); idx >= 0 {
		domain = domain[:idx]
	}
	if hadScheme {
		// Allow pasting a full URL by dropping its explicit port; the dedicated
		// port field is the source of truth for the listening port.
		if idx := strings.LastIndex(domain, ":"); idx > 0 {
			if _, err := strconv.Atoi(domain[idx+1:]); err == nil {
				domain = domain[:idx]
			}
		}
	}
	domain = strings.TrimSuffix(domain, ".")

	if domain == "" || len(domain) > 253 {
		return "", errors.New("некорректное доменное имя")
	}
	if strings.ContainsAny(domain, " \t\r\n:") {
		return "", errors.New("доменное имя не должно содержать порт, пробелы или схему")
	}

	labels := strings.Split(domain, ".")
	for _, label := range labels {
		if !serverDomainLabelPattern.MatchString(label) {
			return "", errors.New("некорректное доменное имя")
		}
	}
	return domain, nil
}

// NormalizeNetworkSettings validates and normalizes server_port/server_domain
// fields in a settings update map. Other keys are left untouched.
func NormalizeNetworkSettings(updateMap map[string]interface{}) error {
	if rawPort, ok := updateMap["server_port"]; ok {
		port, err := ParseServerPort(rawPort)
		if err != nil {
			return err
		}
		updateMap["server_port"] = port
	}
	if rawDomain, ok := updateMap["server_domain"]; ok {
		domain, isString := rawDomain.(string)
		if !isString {
			return errors.New("доменное имя должно быть строкой")
		}
		normalized, err := NormalizeServerDomain(domain)
		if err != nil {
			return err
		}
		updateMap["server_domain"] = normalized
	}
	return nil
}
