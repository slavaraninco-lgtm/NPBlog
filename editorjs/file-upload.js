// ——— Функции для загрузки файлов ———

let fileInsertStart = null;
let fileInsertEnd = null;

function openFileUploadDialog() {
    if (typeof editorMode !== 'undefined' && editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            fileInsertStart = ta.selectionStart;
            fileInsertEnd = ta.selectionEnd;
        }
    } else {
        if (window.VisualEngine && typeof window.VisualEngine.saveSelection === 'function') {
            window.VisualEngine.saveSelection();
        } else if (typeof saveSelection === 'function') {
            saveSelection();
        }
    }

    if (window.Modal) {
        Modal.open('#fileUploadDialog');
    } else {
        const dlg = document.getElementById('fileUploadDialog');
        if (dlg) dlg.style.display = 'block';
    }

    // Инициализируем Drag & Drop
    initDragDrop();

    // Загружаем сохраненное состояние галочки из localStorage
    const savedState = localStorage.getItem('insertAsHyperlink');
    if (savedState !== null) {
        const chk = document.getElementById('insertAsHyperlink');
        if (chk) chk.checked = savedState === 'true';
    }

    loadDocumentsList();
    closeMoreMenu();
}

let isDragDropInitialized = false;

function initDragDrop() {
    if (isDragDropInitialized) return;
    const dropzone = document.getElementById('fileDropzone');
    if (!dropzone) return;

    // Предотвращаем дефолтное поведение для drag events
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropzone.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    // Подсветка зоны при перетаскивании
    ['dragenter', 'dragover'].forEach(eventName => {
        dropzone.addEventListener(eventName, () => {
            dropzone.classList.add('drag-over');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropzone.addEventListener(eventName, () => {
            dropzone.classList.remove('drag-over');
        }, false);
    });

    // Обработка сброшенного файла
    dropzone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            const fileNameEl = document.getElementById('documentFileName');
            if (fileNameEl) {
                fileNameEl.textContent = files[0].name;
                fileNameEl.style.display = 'block';
            }
            uploadDocument(files[0]);
        }
    }, false);

    isDragDropInitialized = true;
}

function handleFileSelect(input) {
    if (input.files && input.files[0]) {
        const file = input.files[0];
        const fileNameEl = document.getElementById('documentFileName');
        if (fileNameEl) {
            fileNameEl.textContent = file.name;
            fileNameEl.style.display = 'block';
        }
        uploadDocument(file);
    }
}

function closeFileUploadDialog() {
    if (window.Modal) {
        Modal.close('#fileUploadDialog');
    } else {
        const dlg = document.getElementById('fileUploadDialog');
        if (dlg) dlg.style.display = 'none';
    }
}

function closeMoreMenu() {
    var dropdown = document.getElementById('moreMenuDropdown');
    if (dropdown) {
        dropdown.classList.remove('show');
    }
}

function formatFileSize(bytes) {
    if (bytes === 0) return '0 Б';
    const k = 1024;
    const sizes = ['Б', 'КБ', 'МБ', 'ГБ'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

/**
 * Возвращает SVG-иконку для карточки файла в списке загруженных документов.
 * @param {string} type
 * @returns {string}
 */
function getFileUploadIconSvg(type) {
    const open = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    const icons = {
        image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
        video: '<path d="m23 7-7 5 7 5V7Z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
        archive: '<path d="M21 8v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><rect x="2" y="4" width="20" height="4" rx="1"/><path d="M10 12h4"/>',
        pdf: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
        document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/>',
        code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>'
    };
    return open + (icons[type] || icons.file) + '</svg>';
}

function loadDocumentsList() {
    const listFetch = (window.api && window.api.media)
        ? window.api.media.listDocuments()
        : fetch('/api/v1/media/documents').then(r => r.json()).then(d => (d.files || (d.data && d.data.files) || []));

    Promise.resolve(listFetch)
        .then(files => {
            const listContainer = document.getElementById('fileUploadList');
            if (!listContainer) return;

            if (Array.isArray(files) && files.length > 0) {
                listContainer.innerHTML = '';
                files.forEach(file => {
                    const item = document.createElement('div');
                    item.className = 'file-upload-item';

                    const info = document.createElement('div');
                    info.className = 'file-upload-item-info';
                    info.onclick = () => insertFileButton(file.name, file.url, file.size);

                    const ext = file.name.split('.').pop().toLowerCase();
                    let iconType = 'file';
                    let iconBg = 'rgba(96, 125, 139, 0.1)';
                    let iconColor = 'rgb(96, 125, 139)';

                    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
                        iconType = 'image';
                        iconBg = 'rgba(76, 175, 80, 0.1)';
                        iconColor = 'rgb(76, 175, 80)';
                    } else if (['mp3', 'wav', 'ogg'].includes(ext)) {
                        iconType = 'audio';
                        iconBg = 'rgba(244, 67, 54, 0.1)';
                        iconColor = 'rgb(244, 67, 54)';
                    } else if (['mp4', 'webm', 'avi', 'mov'].includes(ext)) {
                        iconType = 'video';
                        iconBg = 'rgba(156, 39, 176, 0.1)';
                        iconColor = 'rgb(156, 39, 176)';
                    } else if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
                        iconType = 'archive';
                        iconBg = 'rgba(255, 152, 0, 0.1)';
                        iconColor = 'rgb(255, 152, 0)';
                    } else if (['pdf'].includes(ext)) {
                        iconType = 'pdf';
                        iconBg = 'rgba(229, 57, 53, 0.1)';
                        iconColor = 'rgb(229, 57, 53)';
                    } else if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) {
                        iconType = 'document';
                        iconBg = 'rgba(0, 150, 136, 0.1)';
                        iconColor = 'rgb(0, 150, 136)';
                    } else if (['html', 'css', 'js', 'php', 'json', 'py', 'sh'].includes(ext)) {
                        iconType = 'code';
                        iconBg = 'rgba(33, 150, 243, 0.1)';
                        iconColor = 'rgb(33, 150, 243)';
                    }

                    const iconSpan = document.createElement('span');
                    iconSpan.className = 'file-upload-item-icon';
                    iconSpan.style.background = iconBg;
                    iconSpan.style.color = iconColor;
                    iconSpan.innerHTML = getFileUploadIconSvg(iconType);
                    info.appendChild(iconSpan);

                    const textDiv = document.createElement('div');
                    textDiv.className = 'file-upload-item-text';

                    const name = document.createElement('div');
                    name.className = 'file-upload-item-name';
                    name.textContent = file.name;
                    name.title = file.name;

                    const meta = document.createElement('div');
                    meta.className = 'file-upload-item-meta';

                    const formattedSize = formatFileSize(file.size);
                    const formattedDate = file.mtime ? new Date(file.mtime * 1000).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    }) : '';

                    meta.textContent = formattedSize + (formattedDate ? ' • ' + formattedDate : '');

                    textDiv.appendChild(name);
                    textDiv.appendChild(meta);
                    info.appendChild(textDiv);

                    const actionsDiv = document.createElement('div');
                    actionsDiv.className = 'file-upload-item-actions';

                    const insertBtn = document.createElement('button');
                    insertBtn.type = 'button';
                    insertBtn.className = 'file-upload-item-btn insert';
                    insertBtn.textContent = window.t ? window.t('common.insert', 'Вставить') : 'Вставить';
                    insertBtn.onclick = (e) => {
                        e.stopPropagation();
                        insertFileButton(file.name, file.url, file.size);
                    };

                    const deleteBtn = document.createElement('button');
                    deleteBtn.type = 'button';
                    deleteBtn.className = 'file-upload-item-btn delete';
                    deleteBtn.textContent = window.t ? window.t('common.delete', 'Удалить') : 'Удалить';
                    deleteBtn.onclick = (e) => {
                        e.stopPropagation();
                        deleteDocument(file.path);
                    };

                    actionsDiv.appendChild(insertBtn);
                    actionsDiv.appendChild(deleteBtn);

                    item.appendChild(info);
                    item.appendChild(actionsDiv);
                    listContainer.appendChild(item);
                });
            } else {
                listContainer.innerHTML = '<div class="file-upload-empty">' + (window.t ? window.t('modals.file_none_uploaded', 'Нет загруженных файлов') : 'Нет загруженных файлов') + '</div>';
            }
        })
        .catch(error => {
            console.error('Ошибка загрузки списка файлов:', error);
            document.getElementById('fileUploadList').innerHTML = '<div class="file-upload-empty">' + (window.t ? window.t('modals.file_load_error', 'Ошибка загрузки списка') : 'Ошибка загрузки списка') + '</div>';
        });
}

/**
 * Загружает документ через общий endpoint и возвращает данные для вставки в статью.
 * @param {File} file
 * @returns {Promise<Object>}
 */
async function uploadDocumentFile(file) {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('upload_document.php', {
        method: 'POST',
        body: formData
    });
    const text = await response.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch (error) {
        const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(clean || ('HTTP ' + response.status));
    }
    if (!data.success) {
        throw new Error(data.error || 'Не удалось загрузить файл');
    }
    return data;
}

function uploadDocument(fileToUpload = null) {
    const fileInput = document.getElementById('documentFile');
    const file = fileToUpload || (fileInput ? fileInput.files[0] : null);

    if (!file) {
        showNotification(window.t ? window.t('notifications.file_select_upload', 'Выберите файл для загрузки') : 'Выберите файл для загрузки', 'error');
        return;
    }

    // Отображаем анимацию загрузки в зоне
    const dropzone = document.getElementById('fileDropzone');
    const dropzoneText = dropzone ? dropzone.querySelector('.dropzone-text') : null;
    let originalText = '';
    if (dropzoneText) {
        originalText = dropzoneText.textContent;
        const uploadingText = window.t ? window.t('notifications.file_uploading_param', `Загрузка "${file.name}"...`, { name: file.name }) : `Загрузка "${file.name}"...`;
        dropzoneText.innerHTML = '<span class="loading-spinner"></span>';
        dropzoneText.appendChild(document.createTextNode(' ' + uploadingText));
    }

    return uploadDocumentFile(file)
        .then(data => {
            showNotification(window.t ? window.t('notifications.file_uploaded', 'Файл успешно загружен') : 'Файл успешно загружен', 'success');
            if (fileInput) fileInput.value = '';
            const fileNameEl = document.getElementById('documentFileName');
            if (fileNameEl) {
                fileNameEl.textContent = window.t ? window.t('modals.file_none', 'Файл не выбран') : 'Файл не выбран';
            }
            loadDocumentsList();
            return data;
        })
        .catch(error => {
            console.error('Ошибка:', error);
            const errorText = error.message || (window.t ? window.t('notifications.file_upload_network_error', 'Ошибка загрузки файла') : 'Ошибка загрузки файла');
            showNotification(window.t ? window.t('notifications.file_upload_error_param', 'Ошибка загрузки: {error}', { error: errorText }) : 'Ошибка загрузки: ' + errorText, 'error');
            return null;
        })
        .finally(() => {
            if (dropzoneText) {
                dropzoneText.textContent = originalText;
            }
        });
}

function deleteDocument(filePath) {
    showConfirm(window.t ? window.t('notifications.confirm_delete_file', 'Удалить этот файл?') : 'Удалить этот файл?').then(result => {
        if (!result) return;
        const filename = filePath.split('/').pop().split('\\').pop();

        const delAction = (window.api && window.api.media)
            ? window.api.media.deleteDocument(filename)
            : fetch(`/api/v1/media/documents/${encodeURIComponent(filename)}`, { method: 'DELETE' }).then(r => r.json());

        Promise.resolve(delAction)
            .then(data => {
                showNotification(window.t ? window.t('notifications.file_deleted', 'Файл удален') : 'Файл удален', 'success');
                loadDocumentsList();
            })
            .catch(error => {
                console.error('Ошибка:', error);
                showNotification(window.t ? window.t('notifications.file_delete_network_error', 'Ошибка удаления файла') : 'Ошибка удаления файла', 'error');
            });
    });
}

/**
 * Вставляет существующую карточку документа в статью.
 * Позиция и отключение действий диалога нужны для асинхронного drag & drop.
 * @param {string} fileName
 * @param {string} filePath
 * @param {number} fileSize
 * @param {Object} [options]
 * @returns {number} Длина вставленного текста в режиме кода
 */
function insertFileButton(fileName, filePath, fileSize, options = {}) {
    // Преобразуем путь к файлу, добавляя / в начало если его нет
    if (!filePath.startsWith('/')) {
        filePath = '/' + filePath;
    }

    const mode = options.mode || (typeof editorMode !== 'undefined' ? editorMode : 'visual');
    const closeDialog = options.closeDialog !== false;
    const notify = options.notify !== false;
    const chk = document.getElementById('insertAsHyperlink');
    const insertAsHyperlink = typeof options.insertAsHyperlink === 'boolean' ? options.insertAsHyperlink : (chk ? chk.checked : false);

    // Создаем стандартную структуру медиа-обертки для кнопки скачивания файла
    const alignWrap = document.createElement('div');
    alignWrap.className = 'blog-image-align-wrap';
    alignWrap.style.textAlign = 'left';

    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'blog-image-wrap';
    mediaWrap.style.display = 'inline-block';

    const fileButton = document.createElement('a');
    fileButton.href = filePath;
    fileButton.className = 'blog-file-button';
    fileButton.target = '_blank';
    fileButton.setAttribute('download', fileName);
    fileButton.contentEditable = 'false';
    fileButton.style.setProperty('font-family', 'Arial, sans-serif', 'important');
    fileButton.style.setProperty('-webkit-font-smoothing', 'antialiased', 'important');
    fileButton.style.setProperty('-moz-osx-font-smoothing', 'grayscale', 'important');
    fileButton.style.setProperty('text-rendering', 'optimizeLegibility', 'important');

    const icon = document.createElement('div');
    icon.className = 'blog-file-icon';
    icon.textContent = '📥';

    const info = document.createElement('div');
    info.className = 'blog-file-info';

    const name = document.createElement('div');
    name.className = 'blog-file-name';
    name.textContent = fileName;

    const size = document.createElement('div');
    size.className = 'blog-file-size';
    size.textContent = formatFileSize(fileSize);

    info.appendChild(name);
    info.appendChild(size);
    fileButton.appendChild(icon);
    fileButton.appendChild(info);

    mediaWrap.appendChild(fileButton);
    alignWrap.appendChild(mediaWrap);

    // Поддержка режима кода
    if (mode === 'code') {
        const ta = document.getElementById('content');
        let insertedLength = 0;
        if (ta) {
            const range = options.codeRange || {};
            const start = (range.start !== null && range.start !== undefined) ? range.start : ((fileInsertStart !== null && fileInsertStart !== undefined) ? fileInsertStart : ((typeof ta.selectionStart === 'number') ? ta.selectionStart : ta.value.length));
            const end = (range.end !== null && range.end !== undefined) ? range.end : ((fileInsertEnd !== null && fileInsertEnd !== undefined) ? fileInsertEnd : ((typeof ta.selectionEnd === 'number') ? ta.selectionEnd : start));

            let insertText = '';
            if (insertAsHyperlink) {
                if (window.enableMarkdown) {
                    insertText = `[${fileName}](${filePath})`;
                } else {
                    insertText = `<a href="${filePath}" download="${fileName}" target="_blank">${fileName}</a>`;
                }
            } else {
                insertText = '\n' + alignWrap.outerHTML + '\n';
            }

            ta.focus();
            ta.value = ta.value.substring(0, start) + insertText + ta.value.substring(end);
            ta.selectionStart = ta.selectionEnd = start + insertText.length;
            insertedLength = insertText.length;
            if (typeof triggerInputEvent === 'function') triggerInputEvent(ta);
        }
        if (typeof saveToHistory === 'function') saveToHistory();
        if (closeDialog) closeFileUploadDialog();
        if (notify) showNotification(window.t ? window.t('notifications.file_added', 'Файл добавлен в статью') : 'Файл добавлен в статью', 'success');
        return insertedLength;
    }

    const ve = document.getElementById('contentVisual');

    if (insertAsHyperlink) {
        // Вставляем как простую гиперссылку в текущую позицию каретки
        if (!options.dropRange && window.VisualEngine && typeof window.VisualEngine.restoreFocus === 'function') {
            window.VisualEngine.restoreFocus();
        } else if (ve) {
            ve.focus();
        }

        const link = document.createElement('a');
        link.href = filePath;
        link.textContent = fileName;
        link.target = '_blank';
        link.setAttribute('download', fileName);

        const sel = window.getSelection();
        const saved = options.dropRange || (window.VisualEngine && window.VisualEngine.savedRange) || window.savedRange || (typeof window.getSavedRange === 'function' ? window.getSavedRange() : null) || (typeof savedRange !== 'undefined' ? savedRange : null);
        let range = (saved && ve && ve.contains(saved.commonAncestorContainer)) ? saved : ((sel && sel.rangeCount > 0 && ve && ve.contains(sel.getRangeAt(0).commonAncestorContainer)) ? sel.getRangeAt(0) : null);

        if (!range || !ve || !ve.contains(range.commonAncestorContainer)) {
            if (ve) {
                ve.appendChild(link);
                const space = document.createTextNode('\u00A0');
                ve.appendChild(space);
                range = document.createRange();
                range.setStartAfter(space);
                range.collapse(true);
            }
        } else {
            range.deleteContents();
            range.insertNode(link);
            const space = document.createTextNode('\u00A0');
            if (link.nextSibling) {
                link.parentNode.insertBefore(space, link.nextSibling);
            } else {
                link.parentNode.appendChild(space);
            }
            range.setStartAfter(space);
            range.collapse(true);
        }

        if (sel && range) {
            sel.removeAllRanges();
            sel.addRange(range);
        }
        if (window.VisualEngine && typeof window.VisualEngine.saveSelection === 'function') {
            window.VisualEngine.saveSelection();
        }
    } else {
        // Асинхронный ответ заменяет только свой placeholder: удалённый блок не должен появиться снова.
        const placeholder = options.uploadId && ve ? ve.querySelector('[data-upload-id="' + options.uploadId + '"]') : null;
        if (options.uploadId && !placeholder) return 0;
        if (placeholder) {
            placeholder.insertAdjacentHTML('beforebegin', alignWrap.outerHTML);
            placeholder.parentNode.removeChild(placeholder);
        } else if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
            window.VisualEngine.insertBlockMedia(alignWrap.outerHTML, options.dropRange || null);
        } else if (typeof insertImageBlockAtCaret === 'function') {
            insertImageBlockAtCaret(alignWrap.outerHTML);
        } else if (ve) {
            ve.appendChild(alignWrap);
        }
    }

    if (typeof markEditorDirty === 'function') markEditorDirty();
    if (typeof saveToHistory === 'function') saveToHistory();
    if (closeDialog) closeFileUploadDialog();
    if (notify) showNotification(window.t ? window.t('notifications.file_added', 'Файл добавлен в статью') : 'Файл добавлен в статью', 'success');
    return 0;
}

