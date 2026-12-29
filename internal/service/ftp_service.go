package service

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jlaffaye/ftp"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
	"npblog/internal/config"
)

type FtpCredentials struct {
	Server          string `json:"ftpServer"`
	Protocol        string `json:"ftpProtocol"` // ftp | ftps | sftp
	Port            int    `json:"ftpPort"`
	Username        string `json:"ftpUsername"`
	Password        string `json:"ftpPassword,omitempty"`
	RemoteDir       string `json:"ftpDirectory"`
	Ssl             int    `json:"ftpSsl,omitempty"`
	SkipExisting    int    `json:"ftpSkipExisting,omitempty"`
	InsecureTLS     int    `json:"ftpInsecureTls,omitempty"`
	InsecureHostKey int    `json:"ftpInsecureHostKey,omitempty"`
	SavedAt         string `json:"saved_at,omitempty"`
}

func (c *FtpCredentials) UnmarshalJSON(data []byte) error {
	type Alias FtpCredentials
	aux := &struct {
		DirAlt string `json:"ftpRemoteDir"`
		*Alias
	}{
		Alias: (*Alias)(c),
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	if c.RemoteDir == "" && aux.DirAlt != "" {
		c.RemoteDir = aux.DirAlt
	}
	return nil
}

type FtpStreamCallback func(eventType string, data interface{})

type FtpService struct {
	cfg     *config.AppConfig
	storage *StorageService
}

func NewFtpService(cfg *config.AppConfig, storage *StorageService) *FtpService {
	return &FtpService{
		cfg:     cfg,
		storage: storage,
	}
}

// LoadCredentials загружает сохраненные параметры подключения из ftp.json
func (f *FtpService) LoadCredentials() (*FtpCredentials, error) {
	credsFile := filepath.Join(f.cfg.BaseDir, "ftp.json")
	var creds FtpCredentials
	if err := f.storage.SafeReadJSON(credsFile, &creds); err != nil {
		return nil, err
	}
	creds.Password = ""
	return &creds, nil
}

// SaveCredentials сохраняет параметры подключения в ftp.json
func (f *FtpService) SaveCredentials(creds *FtpCredentials) error {
	credsFile := filepath.Join(f.cfg.BaseDir, "ftp.json")
	creds.Password = ""
	creds.SavedAt = time.Now().Format("2006-01-02 15:04:05")
	return f.storage.SafeWriteJSON(credsFile, creds)
}

// ResetCredentials удаляет файл ftp.json
func (f *FtpService) ResetCredentials() error {
	credsFile := filepath.Join(f.cfg.BaseDir, "ftp.json")
	return os.Remove(credsFile)
}

// validateRemoteHost блокирует попытки подключения к локальным и приватным адресам (защита от SSRF)
func validateRemoteHost(server string) error {
	trimmed := strings.TrimSpace(server)
	if trimmed == "" {
		return errors.New("адрес сервера не может быть пустым")
	}
	if strings.EqualFold(trimmed, "localhost") {
		return errors.New("подключение к локальным адресам (localhost) запрещено в целях безопасности")
	}

	ips, err := net.LookupIP(trimmed)
	if err != nil {
		return fmt.Errorf("не удалось разрешить адрес сервера '%s': %w", trimmed, err)
	}
	if len(ips) == 0 {
		return fmt.Errorf("не найдены IP-адреса для сервера '%s'", trimmed)
	}

	for _, ip := range ips {
		if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
			return fmt.Errorf("подключение к локальным или приватным сетевым адресам (%s) запрещено в целях безопасности", ip.String())
		}
	}
	return nil
}

func (f *FtpService) getSSHHostKeyCallback(host string, port int, creds *FtpCredentials) (ssh.HostKeyCallback, error) {
	if creds != nil && creds.InsecureHostKey == 1 {
		return ssh.InsecureIgnoreHostKey(), nil
	}

	dataDir := filepath.Join(f.cfg.BaseDir, "data")
	_ = os.MkdirAll(dataDir, 0755)
	knownHostsPath := filepath.Join(dataDir, "known_hosts")

	if _, err := os.Stat(knownHostsPath); os.IsNotExist(err) {
		if err := os.WriteFile(knownHostsPath, []byte{}, 0600); err != nil {
			return nil, fmt.Errorf("не удалось создать known_hosts: %w", err)
		}
	}

	kh, err := knownhosts.New(knownHostsPath)
	if err != nil {
		return nil, fmt.Errorf("ошибка чтения known_hosts: %w", err)
	}

	addr := fmt.Sprintf("%s:%d", host, port)

	return func(hostname string, remote net.Addr, key ssh.PublicKey) error {
		err := kh(addr, remote, key)
		if err == nil {
			return nil
		}
		var keyErr *knownhosts.KeyError
		if errors.As(err, &keyErr) {
			if len(keyErr.Want) > 0 {
				return fmt.Errorf("ВНИМАНИЕ: отпечаток SSH-ключа сервера %s изменился! Возможно MITM-перехват соединения: %w", addr, err)
			}
			// Хост ранее неизвестен: Trust-On-First-Use (TOFU) - сохраняем публичный ключ в known_hosts
			line := knownhosts.Line([]string{knownhosts.Normalize(addr)}, key)
			fHandle, fErr := os.OpenFile(knownHostsPath, os.O_APPEND|os.O_WRONLY|os.O_CREATE, 0600)
			if fErr == nil {
				defer fHandle.Close()
				_, _ = fHandle.WriteString(line + "\n")
			}
			return nil
		}
		return err
	}, nil
}

// TestConnection проверяет соединение с удаленным сервером
func (f *FtpService) TestConnection(creds *FtpCredentials) error {
	if err := validateRemoteHost(creds.Server); err != nil {
		return err
	}

	if creds.Protocol == "sftp" {
		client, err := f.connectSFTP(creds)
		if err != nil {
			return err
		}
		defer client.Close()
		return nil
	}

	client, err := f.connectFTP(creds)
	if err != nil {
		return err
	}
	defer client.Quit()
	return nil
}

func (f *FtpService) connectFTP(creds *FtpCredentials) (*ftp.ServerConn, error) {
	return f.connectFTPWithContext(context.Background(), creds)
}

func (f *FtpService) connectFTPWithContext(ctx context.Context, creds *FtpCredentials) (*ftp.ServerConn, error) {
	if err := validateRemoteHost(creds.Server); err != nil {
		return nil, err
	}

	port := creds.Port
	if port <= 0 {
		port = 21
	}
	addr := fmt.Sprintf("%s:%d", creds.Server, port)

	var conn *ftp.ServerConn
	var err error
	dialOptions := []ftp.DialOption{ftp.DialWithTimeout(15 * time.Second), ftp.DialWithContext(ctx)}

	if creds.Protocol == "ftps" || creds.Ssl == 1 {
		tlsConfig := &tls.Config{
			InsecureSkipVerify: false,
			ServerName:         creds.Server,
		}
		if creds.InsecureTLS == 1 {
			tlsConfig.InsecureSkipVerify = true
		}
		dialOptions = append(dialOptions, ftp.DialWithTLS(tlsConfig))
	}

	conn, err = ftp.Dial(addr, dialOptions...)
	if err != nil {
		return nil, fmt.Errorf("ошибка подключения к FTP: %w", err)
	}

	if err := conn.Login(creds.Username, creds.Password); err != nil {
		_ = conn.Quit()
		return nil, fmt.Errorf("ошибка авторизации FTP: %w", err)
	}

	return conn, nil
}

func (f *FtpService) connectSFTP(creds *FtpCredentials) (*sftp.Client, error) {
	if err := validateRemoteHost(creds.Server); err != nil {
		return nil, err
	}

	port := creds.Port
	if port <= 0 {
		port = 22
	}

	hostKeyCallback, err := f.getSSHHostKeyCallback(creds.Server, port, creds)
	if err != nil {
		return nil, err
	}

	sshConfig := &ssh.ClientConfig{
		User: creds.Username,
		Auth: []ssh.AuthMethod{
			ssh.Password(creds.Password),
		},
		HostKeyCallback: hostKeyCallback,
		Timeout:         15 * time.Second,
	}

	addr := fmt.Sprintf("%s:%d", creds.Server, port)
	conn, err := ssh.Dial("tcp", addr, sshConfig)
	if err != nil {
		return nil, fmt.Errorf("ошибка подключения к SSH: %w", err)
	}

	client, err := sftp.NewClient(conn)
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("ошибка инициализации SFTP: %w", err)
	}

	return client, nil
}

func (f *FtpService) ftpMkdirAll(conn *ftp.ServerConn, remoteDir string) error {
	remoteDir = path.Clean(strings.ReplaceAll(remoteDir, "\\", "/"))
	if remoteDir == "/" || remoteDir == "." || remoteDir == "" {
		return nil
	}
	isAbs := strings.HasPrefix(remoteDir, "/")
	parts := strings.Split(strings.Trim(remoteDir, "/"), "/")
	cur := ""
	for _, part := range parts {
		if part == "" {
			continue
		}
		if cur == "" {
			if isAbs {
				cur = "/" + part
			} else {
				cur = part
			}
		} else {
			cur += "/" + part
		}
		_ = conn.MakeDir(cur)
	}
	return nil
}

type fileUploadItem struct {
	localPath  string
	relPath    string
	remotePath string
	remoteDir  string
	size       int64
	// content is used for generated files (for example, a fallback txt/style.css)
	// that do not need a real file on disk.
	content []byte
}

// ftpContextReader stops io.Copy/Stor as soon as the request context is
// canceled. Without it a long file upload would keep reading until EOF even
// after the user pressed "Stop".
type ftpContextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r *ftpContextReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(p)
}

// collectTxtUploadItems собирает TXT-статьи из blog/txt и style.css для режима "txt".
// TXT-файлы уходят в /blog/ на удаленном сервере, style.css — в его корень.
func (f *FtpService) collectTxtUploadItems(localDataDir, remoteBase string, ctx context.Context) ([]fileUploadItem, int64, error) {
	txtDir := filepath.Join(localDataDir, "blog", "txt")
	dirInfo, err := os.Stat(txtDir)
	if err != nil || !dirInfo.IsDir() {
		return nil, 0, errors.New("папка blog/txt не найдена в выбранном блоге")
	}

	entries, err := os.ReadDir(txtDir)
	if err != nil {
		return nil, 0, errors.New("не удалось прочитать папку blog/txt")
	}

	type txtFile struct {
		id   int
		name string
		size int64
	}
	files := make([]txtFile, 0)
	for _, entry := range entries {
		if ctx.Err() != nil {
			return nil, 0, ctx.Err()
		}
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !strings.EqualFold(filepath.Ext(name), ".txt") {
			continue
		}
		match := txtPostNameRe.FindStringSubmatch(name)
		if len(match) < 2 {
			continue
		}
		id, convErr := strconv.Atoi(match[1])
		if convErr != nil || id <= 0 {
			continue
		}
		info, infoErr := entry.Info()
		if infoErr != nil {
			continue
		}
		files = append(files, txtFile{id: id, name: name, size: info.Size()})
	}
	if len(files) == 0 {
		return nil, 0, errors.New("в папке blog/txt нет TXT-файлов для загрузки")
	}
	sort.Slice(files, func(i, j int) bool {
		if files[i].id != files[j].id {
			return files[i].id < files[j].id
		}
		return files[i].name < files[j].name
	})

	remoteBlogDir := remoteBase + "/blog"
	items := make([]fileUploadItem, 0, len(files)+1)
	var totalBytes int64
	for _, file := range files {
		items = append(items, fileUploadItem{
			localPath:  filepath.Join(txtDir, file.name),
			relPath:    "blog/" + file.name,
			remotePath: remoteBlogDir + "/" + file.name,
			remoteDir:  remoteBlogDir,
			size:       file.size,
		})
		totalBytes += file.size
	}

	mediaItems, mediaBytes, mediaErr := f.collectTxtMediaItems(localDataDir, remoteBase, ctx)
	if mediaErr != nil {
		return nil, 0, mediaErr
	}
	items = append(items, mediaItems...)
	totalBytes += mediaBytes

	styleRemote := remoteBase + "/style.css"
	stylePath := filepath.Join(txtDir, "style.css")
	if styleInfo, statErr := os.Stat(stylePath); statErr == nil && !styleInfo.IsDir() {
		items = append(items, fileUploadItem{
			localPath:  stylePath,
			relPath:    "style.css",
			remotePath: styleRemote,
			remoteDir:  path.Dir(styleRemote),
			size:       styleInfo.Size(),
		})
		totalBytes += styleInfo.Size()
	} else {
		// Always deliver a stylesheet even if the local file was deleted.
		fallback := []byte(txtArticleStyleCSS)
		items = append(items, fileUploadItem{
			relPath:    "style.css",
			remotePath: styleRemote,
			remoteDir:  path.Dir(styleRemote),
			size:       int64(len(fallback)),
			content:    fallback,
		})
		totalBytes += int64(len(fallback))
	}

	return items, totalBytes, nil
}

// collectTxtMediaItems собирает папки с медиа (изображения, видео, документы,
// шрифты, смайлы, фоны) для TXT-режима. Они загружаются в папку блога на
// удаленном сервере, чтобы абсолютные ссылки вида /data/uploads/... работали.
func (f *FtpService) collectTxtMediaItems(localDataDir, remoteBase string, ctx context.Context) ([]fileUploadItem, int64, error) {
	mediaDirs := []string{"uploads", "files", "fonts", "smiles", "backgrounds"}
	remoteFolderName := filepath.Base(localDataDir)
	items := make([]fileUploadItem, 0)
	var totalBytes int64

	for _, dir := range mediaDirs {
		localDir := filepath.Join(localDataDir, dir)
		info, err := os.Stat(localDir)
		if err != nil || !info.IsDir() {
			continue
		}
		remoteDirBase := remoteBase + "/" + remoteFolderName + "/" + dir
		walkErr := filepath.Walk(localDir, func(current string, fi os.FileInfo, walkErr error) error {
			if walkErr != nil || fi == nil {
				return walkErr
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if fi.Mode()&os.ModeSymlink != 0 {
				if fi.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if fi.IsDir() {
				return nil
			}
			name := strings.ToLower(fi.Name())
			if name == ".ds_store" || name == "thumbs.db" {
				return nil
			}
			rel, relErr := filepath.Rel(localDir, current)
			if relErr != nil {
				return nil
			}
			relSlash := filepath.ToSlash(rel)
			remotePath := remoteDirBase + "/" + relSlash
			items = append(items, fileUploadItem{
				localPath:  current,
				relPath:    remoteFolderName + "/" + dir + "/" + relSlash,
				remotePath: remotePath,
				remoteDir:  path.Dir(remotePath),
				size:       fi.Size(),
			})
			totalBytes += fi.Size()
			return nil
		})
		if walkErr != nil {
			if ctx.Err() != nil {
				return nil, 0, ctx.Err()
			}
			return nil, 0, fmt.Errorf("ошибка сканирования медиа %s: %w", dir, walkErr)
		}
	}

	return items, totalBytes, nil
}

// UploadBlogStream сохраняет обратную совместимость: загружает весь блог.
func (f *FtpService) UploadBlogStream(ctx context.Context, creds *FtpCredentials, blogToUpload string, callback FtpStreamCallback) error {
	return f.UploadBlogStreamMode(ctx, creds, blogToUpload, "full", callback)
}

// UploadBlogStreamMode выполняет потоковую синхронизацию по FTP/FTPS/SFTP с SSE-уведомлениями.
// uploadMode: "full" — весь блог, "txt" — TXT-статьи в /blog/ и style.css в корень.
func (f *FtpService) UploadBlogStreamMode(ctx context.Context, creds *FtpCredentials, blogToUpload, uploadMode string, callback FtpStreamCallback) error {
	uploadMode = strings.ToLower(strings.TrimSpace(uploadMode))
	if uploadMode != "txt" {
		uploadMode = "full"
	}
	protocol := strings.ToLower(strings.TrimSpace(creds.Protocol))
	if protocol == "" {
		protocol = "ftp"
	}
	port := creds.Port
	if port <= 0 {
		if protocol == "sftp" {
			port = 22
		} else {
			port = 21
		}
	}
	creds.Protocol = protocol
	creds.Port = port

	localDataDir := f.storage.GetDataPath(blogToUpload, "")
	fi, err := os.Stat(localDataDir)
	if err != nil || !fi.IsDir() {
		msg := fmt.Sprintf("Папка блога не найдена: %s", filepath.Base(localDataDir))
		callback("error", map[string]interface{}{"message": msg})
		return errors.New(msg)
	}
	remoteFolderName := filepath.Base(localDataDir)

	remoteBase := "/" + strings.Trim(strings.TrimSpace(creds.RemoteDir), "/")
	if remoteBase == "/" {
		remoteBase = ""
	}
	remoteBlogDir := remoteBase + "/" + remoteFolderName

	var items []fileUploadItem
	var totalBytes int64

	if uploadMode == "txt" {
		var collectErr error
		items, totalBytes, collectErr = f.collectTxtUploadItems(localDataDir, remoteBase, ctx)
		if collectErr != nil {
			if ctx.Err() != nil {
				callback("log", map[string]interface{}{
					"message": "⏹ Передача остановлена пользователем",
					"level":   "warning",
				})
				return ctx.Err()
			}
			callback("error", map[string]interface{}{"message": collectErr.Error()})
			return collectErr
		}
	} else {
		walkErr := filepath.Walk(localDataDir, func(p string, info os.FileInfo, err error) error {
			if err != nil || info == nil {
				return nil
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			name := strings.ToLower(info.Name())
			if info.IsDir() {
				if name == ".git" || name == "node_modules" || name == ".svn" {
					return filepath.SkipDir
				}
				return nil
			}
			if name == ".ds_store" || name == "thumbs.db" || name == ".gitignore" {
				return nil
			}

			subRel, relErr := filepath.Rel(localDataDir, p)
			if relErr != nil {
				return nil
			}
			subSlash := filepath.ToSlash(subRel)
			relPath := remoteFolderName + "/" + subSlash
			remotePath := remoteBlogDir + "/" + subSlash
			remoteDir := path.Dir(remotePath)

			items = append(items, fileUploadItem{
				localPath:  p,
				relPath:    relPath,
				remotePath: remotePath,
				remoteDir:  remoteDir,
				size:       info.Size(),
			})
			totalBytes += info.Size()
			return nil
		})

		if walkErr != nil {
			if ctx.Err() != nil {
				callback("log", map[string]interface{}{
					"message": "⏹ Передача остановлена пользователем",
					"level":   "warning",
				})
				return ctx.Err()
			}
			callback("error", map[string]interface{}{"message": "Ошибка сканирования файлов блога: " + walkErr.Error()})
			return walkErr
		}
	}

	totalFiles := len(items)
	if totalFiles == 0 {
		message := "В выбранной папке блога нет файлов для загрузки"
		if uploadMode == "txt" {
			message = "В папке blog/txt нет TXT-файлов для загрузки"
		}
		callback("error", map[string]interface{}{"message": message})
		return errors.New("no files to upload")
	}
	if uploadMode == "txt" {
		callback("log", map[string]interface{}{
			"message": fmt.Sprintf("Режим TXT: статьи → %s/, style.css → %s, медиа → %s/%s/", remoteBase+"/blog", remoteBase+"/style.css", remoteBase, remoteFolderName),
			"level":   "info",
		})
	}

	protoLabel := "FTP"
	if creds.Protocol == "sftp" {
		protoLabel = "SFTP"
	} else if creds.Ssl == 1 || creds.Protocol == "ftps" {
		protoLabel = "FTPS"
	}

	callback("log", map[string]interface{}{
		"message": fmt.Sprintf("Подключение к %s серверу %s:%d...", protoLabel, creds.Server, creds.Port),
		"level":   "info",
	})

	var sftpClient *sftp.Client
	var ftpConn *ftp.ServerConn

	if creds.Protocol == "sftp" {
		sftpClient, err = f.connectSFTP(creds)
		if err != nil {
			if ctx.Err() != nil {
				callback("log", map[string]interface{}{
					"message": "⏹ Передача остановлена пользователем",
					"level":   "warning",
				})
				return ctx.Err()
			}
			callback("error", map[string]interface{}{
				"message": "Не удалось подключиться к SFTP серверу: " + err.Error(),
			})
			return err
		}
		defer sftpClient.Close()
		// Closing the SFTP client unblocks a pending Create/Write when the user
		// stops the upload; the context reader alone cannot interrupt a blocked
		// remote write.
		sftpDone := make(chan struct{})
		defer close(sftpDone)
		go func() {
			select {
			case <-ctx.Done():
				_ = sftpClient.Close()
			case <-sftpDone:
			}
		}()
	} else {
		ftpConn, err = f.connectFTPWithContext(ctx, creds)
		if err != nil {
			if ctx.Err() != nil {
				callback("log", map[string]interface{}{
					"message": "⏹ Передача остановлена пользователем",
					"level":   "warning",
				})
				return ctx.Err()
			}
			callback("error", map[string]interface{}{
				"message": "Не удалось подключиться или авторизоваться на FTP сервере: " + err.Error(),
			})
			return err
		}
		defer ftpConn.Quit()
	}

	callback("log", map[string]interface{}{
		"message": fmt.Sprintf("Успешное подключение и авторизация на %s!", protoLabel),
		"level":   "success",
	})

	callback("progress", map[string]interface{}{
		"total":         totalFiles,
		"current":       0,
		"percent":       0,
		"currentFile":   "Подготовка к передаче...",
		"uploadedBytes": int64(0),
		"totalBytes":    totalBytes,
	})

	callback("log", map[string]interface{}{
		"message": fmt.Sprintf("Найдено файлов для анализа/загрузки: %d (%s)", totalFiles, formatBytes(totalBytes)),
		"level":   "info",
	})

	uploadedCount := 0
	failedCount := 0
	uploadedBytes := int64(0)
	createdDirs := make(map[string]bool)

	for _, item := range items {
		select {
		case <-ctx.Done():
			callback("log", map[string]interface{}{
				"message": "⚠️ Передача прервана пользователем",
				"level":   "warning",
			})
			return ctx.Err()
		default:
		}

		currentPercent := 0
		if totalFiles > 0 {
			currentPercent = int(float64(uploadedCount) / float64(totalFiles) * 100)
		}

		callback("file_start", map[string]interface{}{
			"total":         totalFiles,
			"current":       uploadedCount + 1,
			"percent":       currentPercent,
			"file":          item.relPath,
			"size":          item.size,
			"sizeFormatted": formatBytes(item.size),
		})

		// Умная синхронизация: пропускать файлы с совпадающим размером
		if creds.SkipExisting == 1 {
			matched := false
			if creds.Protocol == "sftp" {
				if rfi, statErr := sftpClient.Stat(item.remotePath); statErr == nil {
					if rfi.Size() == item.size {
						matched = true
					}
				}
			} else {
				if rSize, sizeErr := ftpConn.FileSize(item.remotePath); sizeErr == nil {
					if rSize == item.size {
						matched = true
					}
				}
			}

			if matched {
				uploadedCount++
				uploadedBytes += item.size
				pct := int(float64(uploadedCount) / float64(totalFiles) * 100)
				callback("progress", map[string]interface{}{
					"total":         totalFiles,
					"current":       uploadedCount,
					"percent":       pct,
					"currentFile":   item.relPath,
					"action":        "skip",
					"uploadedBytes": uploadedBytes,
					"totalBytes":    totalBytes,
				})
				callback("log", map[string]interface{}{
					"message": fmt.Sprintf("⚡ Пропущен (размер совпадает): %s", item.relPath),
					"level":   "info",
					"file":    item.relPath,
				})
				time.Sleep(10 * time.Millisecond)
				continue
			}
		}

		callback("log", map[string]interface{}{
			"message": fmt.Sprintf("Загрузка: %s (%s)", item.relPath, formatBytes(item.size)),
			"level":   "info",
			"file":    item.relPath,
		})

		if !createdDirs[item.remoteDir] {
			if creds.Protocol == "sftp" {
				_ = sftpClient.MkdirAll(item.remoteDir)
			} else {
				_ = f.ftpMkdirAll(ftpConn, item.remoteDir)
			}
			createdDirs[item.remoteDir] = true
		}

		var uploadErr error
		for attempt := 1; attempt <= 2; attempt++ {
			var lf *os.File
			var reader io.Reader
			if item.content != nil {
				reader = bytes.NewReader(item.content)
			} else {
				lf, uploadErr = os.Open(item.localPath)
				if uploadErr != nil {
					break
				}
				reader = lf
			}

			if creds.Protocol == "sftp" {
				rf, createErr := sftpClient.Create(item.remotePath)
				if createErr != nil {
					uploadErr = createErr
				} else {
					_, uploadErr = io.Copy(rf, &ftpContextReader{ctx: ctx, reader: reader})
					_ = rf.Close()
				}
			} else {
				uploadErr = ftpConn.Stor(item.remotePath, &ftpContextReader{ctx: ctx, reader: reader})
			}
			if lf != nil {
				_ = lf.Close()
			}

			if ctx.Err() != nil {
				callback("log", map[string]interface{}{
					"message": "⏹ Передача остановлена пользователем",
					"level":   "warning",
				})
				return ctx.Err()
			}

			if uploadErr == nil {
				break
			}

			if attempt < 2 {
				callback("log", map[string]interface{}{
					"message": fmt.Sprintf("⚠️ Ошибка загрузки %s (%v). Повторная попытка...", item.relPath, uploadErr),
					"level":   "warning",
				})
				time.Sleep(300 * time.Millisecond)
			}
		}

		if uploadErr == nil {
			uploadedCount++
			uploadedBytes += item.size
			pct := int(float64(uploadedCount) / float64(totalFiles) * 100)
			callback("progress", map[string]interface{}{
				"total":         totalFiles,
				"current":       uploadedCount,
				"percent":       pct,
				"currentFile":   item.relPath,
				"action":        "upload",
				"uploadedBytes": uploadedBytes,
				"totalBytes":    totalBytes,
			})
			callback("log", map[string]interface{}{
				"message": fmt.Sprintf("✓ Загружен: %s", item.relPath),
				"level":   "success",
				"file":    item.relPath,
			})
		} else {
			failedCount++
			pct := int(float64(uploadedCount) / float64(totalFiles) * 100)
			callback("progress", map[string]interface{}{
				"total":         totalFiles,
				"current":       uploadedCount,
				"percent":       pct,
				"currentFile":   item.relPath,
				"action":        "error",
				"uploadedBytes": uploadedBytes,
				"totalBytes":    totalBytes,
			})
			callback("log", map[string]interface{}{
				"message": fmt.Sprintf("✗ Ошибка загрузки: %s (%v)", item.relPath, uploadErr),
				"level":   "error",
				"file":    item.relPath,
			})
		}

		time.Sleep(15 * time.Millisecond)
	}

	if failedCount == 0 {
		callback("complete", map[string]interface{}{
			"uploaded": uploadedCount,
			"failed":   failedCount,
			"total":    totalFiles,
			"message":  fmt.Sprintf("🎉 Загрузка успешно завершена! Обработано файлов: %d", uploadedCount),
		})
	} else {
		callback("complete", map[string]interface{}{
			"uploaded": uploadedCount,
			"failed":   failedCount,
			"total":    totalFiles,
			"message":  fmt.Sprintf("Завершено с ошибками. Загружено/пропущено: %d, ошибок: %d", uploadedCount, failedCount),
		})
	}

	return nil
}

func formatBytes(bytes int64) string {
	if bytes < 1024 {
		return fmt.Sprintf("%d B", bytes)
	}
	units := []string{"KB", "MB", "GB", "TB"}
	div := float64(1024)
	val := float64(bytes) / div
	uIdx := 0
	for val >= 1024 && uIdx < len(units)-1 {
		val /= 1024
		uIdx++
	}
	return fmt.Sprintf("%.1f %s", val, units[uIdx])
}
