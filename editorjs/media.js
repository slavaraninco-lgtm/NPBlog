function addLink() {
    var urlInput = document.getElementById('linkUrl');
    var textInput = document.getElementById('linkText');
    urlInput.value = 'https://';
    if (editorMode === 'code') {
        var ta = document.getElementById('content');
        linkInsertStart = ta.selectionStart;
        linkInsertEnd = ta.selectionEnd;
        textInput.value = ta.value.substring(linkInsertStart, linkInsertEnd).trim();
    } else {
        textInput.value = document.getSelection().toString().trim();
    }
    if (window.Modal) {
        Modal.open('#linkDialog');
    } else {
        const dlg = document.getElementById('linkDialog');
        if (dlg) dlg.style.display = 'block';
    }
    urlInput.focus();
    if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(function (text) {
            if (text && (text = text.trim())) {
                if (!/^https?:\/\//i.test(text)) text = 'https://' + text.replace(/^\/+/, '');
                urlInput.value = text;
            }
        }).catch(function () { });
    }
}

function closeLinkDialog() {
    if (window.Modal) {
        Modal.close('#linkDialog');
    } else {
        const dlg = document.getElementById('linkDialog');
        if (dlg) dlg.style.display = 'none';
    }
    document.getElementById('linkUrl').value = '';
    document.getElementById('linkText').value = '';
}

function insertLinkFromDialog() {
    var url = document.getElementById('linkUrl').value.trim();
    if (!url) {
        showNotification('Введите URL ссылки', 'warning');
        return;
    }
    var linkText = document.getElementById('linkText').value.trim();

    if (window.enableMarkdown && editorMode === 'code') {
        var ta = document.getElementById('content');
        var start = linkInsertStart;
        var end = linkInsertEnd;
        var selectedText = ta.value.substring(start, end);
        var text = linkText || selectedText || 'ссылка';
        var link = '[' + text + '](' + url + ')';
        ta.value = ta.value.substring(0, start) + link + ta.value.substring(end);
        ta.focus();
    } else if (editorMode === 'code') {
        var ta = document.getElementById('content');
        var start = linkInsertStart;
        var end = linkInsertEnd;
        var selectedText = ta.value.substring(start, end);
        var text = linkText || selectedText || 'ссылка';
        var link = '<a href="' + url + '">' + text + '</a>';
        ta.value = ta.value.substring(0, start) + link + ta.value.substring(end);
        ta.focus();
    } else {
        var text = linkText || (savedRange ? savedRange.toString() : '') || 'ссылка';
        var html = '<a href="' + url + '">' + text + '</a>';
        insertHtmlAtCaret(html);
    }
    saveToHistory();
    closeLinkDialog();
}

// Функции для работы с изображениями
let selectedImageFiles = [];
let isImageDragDropInitialized = false;

/**
 * Возвращает обязательные заголовки для запросов изменения медиа.
 *
 * @return {Object<string, string>}
 */
function getMediaRequestHeaders() {
    const headers = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    };
    const meta = document.querySelector('meta[name="csrf-token"]');
    const csrfToken = (meta && meta.getAttribute('content')) || window.CSRF_TOKEN || '';
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    return headers;
}

function initImageDragDrop() {
    if (isImageDragDropInitialized) return;
    const dropzone = document.getElementById('imageDropzone');
    if (!dropzone) return;

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropzone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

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

    dropzone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            Array.from(files).forEach(file => {
                if (file.type.startsWith('image/')) {
                    selectedImageFiles.push(file);
                }
            });
            renderImagePreviews();
            checkInsertGalleryVisibility();
        }
    }, false);

    isImageDragDropInitialized = true;
}

function renderImagePreviews() {
    const previewContainer = document.getElementById('imageFilesPreview');
    const dropzoneText = document.getElementById('imageDropzoneText');
    if (!previewContainer) return;

    if (selectedImageFiles.length === 0) {
        previewContainer.style.display = 'none';
        previewContainer.innerHTML = '';
        if (dropzoneText) {
            dropzoneText.textContent = 'Выберите изображения или перетащите их сюда';
        }
        return;
    }

    previewContainer.style.display = 'grid';
    previewContainer.innerHTML = '';
    if (dropzoneText) {
        dropzoneText.textContent = `Выбрано изображений: ${selectedImageFiles.length}`;
    }

    selectedImageFiles.forEach((file, index) => {
        const reader = new FileReader();
        const thumbnail = document.createElement('div');
        thumbnail.className = 'image-preview-thumbnail';

        const img = document.createElement('img');
        thumbnail.appendChild(img);

        const deleteBtn = document.createElement('div');
        deleteBtn.className = 'image-preview-thumbnail-delete';
        deleteBtn.innerHTML = '×';
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            selectedImageFiles.splice(index, 1);
            renderImagePreviews();
            checkInsertGalleryVisibility();
        });
        thumbnail.appendChild(deleteBtn);
        previewContainer.appendChild(thumbnail);

        reader.onload = function (e) {
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

function handleImageFileSelect(input) {
    if (input.files && input.files.length > 0) {
        const MAX_IMAGE_SIZE = 25 * 1024 * 1024; // 25 MB
        Array.from(input.files).forEach(file => {
            if (!file.type.startsWith('image/')) {
                showNotification(`Файл "${file.name}" не является изображением`, 'warning');
                return;
            }
            if (file.size > MAX_IMAGE_SIZE) {
                showNotification(`Файл "${file.name}" слишком большой (${(file.size / 1024 / 1024).toFixed(1)} МБ). Максимум 25 МБ.`, 'error');
                return;
            }
            selectedImageFiles.push(file);
        });
        renderImagePreviews();
        checkInsertGalleryVisibility();
    }
    input.value = '';
}

// Expose handleImageFileSelect to window
window.handleImageFileSelect = handleImageFileSelect;

function showImageUpload() {
    if (window.Modal) {
        Modal.open('#imageUploadDialog');
    } else {
        const dlg = document.getElementById('imageUploadDialog');
        if (dlg) dlg.style.display = 'block';
    }
    initImageDragDrop();
    checkInsertGalleryVisibility();
}

let gridTileFiles = {};

document.addEventListener('DOMContentLoaded', function () {
    const gridLayoutSelect = document.getElementById('gridLayout');
    if (gridLayoutSelect) {
        gridLayoutSelect.addEventListener('change', function () {
            if (this.value) {
                const insertGalleryChk = document.getElementById('insertGallery');
                if (insertGalleryChk) insertGalleryChk.checked = false;
            }
            checkInsertGalleryVisibility();
            renderGridPreview();
        });
    }

    const insertGalleryChk = document.getElementById('insertGallery');
    if (insertGalleryChk) {
        insertGalleryChk.addEventListener('change', function () {
            if (this.checked) {
                const gridLayoutSelect = document.getElementById('gridLayout');
                if (gridLayoutSelect && gridLayoutSelect.value) {
                    gridLayoutSelect.value = '';
                    renderGridPreview();
                }
            }
        });
    }

    // Remember state of "Remove rounded corners" checkbox
    const noRadiusChk = document.getElementById('noBorderRadius');
    if (noRadiusChk) {
        noRadiusChk.checked = localStorage.getItem('noBorderRadius') === 'true';
        noRadiusChk.addEventListener('change', function () {
            localStorage.setItem('noBorderRadius', this.checked ? 'true' : 'false');
        });
    }

    function sanitizePastedHtml(html) {
        if (!html || typeof html !== 'string') return '';
        const temp = document.createElement('div');
        temp.innerHTML = html;

        // Удаляем опасные и недопустимые теги
        const forbidden = temp.querySelectorAll('script, style, link, meta, base, xml, object, embed, applet, iframe, form, input, button, select, textarea, o\\:p');
        forbidden.forEach(el => el.remove());

        // Очищаем специфический мусор Википедии: сноски-ссылки ([1], [2]), кнопки [править] и скрытые элементы
        const wikiNoise = temp.querySelectorAll('sup.reference, sup.mw-ref, span.mw-editsection, .noprint, .mw-cite-backlink');
        wikiNoise.forEach(el => el.remove());

        // Удаляем HTML-комментарии (например от Word <!--[if ...]-->)
        const removeComments = function (element) {
            for (let i = element.childNodes.length - 1; i >= 0; i--) {
                const child = element.childNodes[i];
                if (child.nodeType === Node.COMMENT_NODE) {
                    element.removeChild(child);
                } else if (child.nodeType === Node.ELEMENT_NODE) {
                    removeComments(child);
                }
            }
        };
        removeComments(temp);

        // Разворачиваем гиперссылки (<a>), сохраняя их текст и внутреннее форматирование (жирный, курсив и т.д.)
        const links = Array.from(temp.querySelectorAll('a'));
        links.forEach(link => {
            // Сохраняем специальные кнопки-виджеты блога (.custom-blog-btn)
            if (link.classList.contains('custom-blog-btn')) {
                return;
            }
            const parent = link.parentNode;
            if (!parent) return;
            while (link.firstChild) {
                parent.insertBefore(link.firstChild, link);
            }
            parent.removeChild(link);
        });

        // Очищаем атрибуты и инлайн-стили
        const allNodes = temp.querySelectorAll('*');
        allNodes.forEach(node => {
            // Удаляем обработчики событий и служебные id
            Array.from(node.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                if (name.startsWith('on') || name === 'id' || name.startsWith('data-')) {
                    node.removeAttribute(attr.name);
                }
                // Очищаем классы от стилей Word/сторонних библиотек
                if (name === 'class') {
                    const safeClasses = Array.from(node.classList).filter(c => c.startsWith('blog-') || c === 'content' || c === 'table-container' || c === 'custom-blog-btn');
                    if (safeClasses.length) {
                        node.className = safeClasses.join(' ');
                    } else {
                        node.removeAttribute('class');
                    }
                }
            });

            // Очищаем деструктивные инлайн-стили
            if (node.hasAttribute('style')) {
                const styleStr = node.getAttribute('style') || '';
                const cleanRules = styleStr.split(';')
                    .map(r => r.trim())
                    .filter(r => {
                        if (!r) return false;
                        const lower = r.toLowerCase();
                        if (lower.startsWith('mso-') || lower.startsWith('font-family') || lower.startsWith('line-height') || lower.startsWith('margin-') || lower.startsWith('padding-')) return false;
                        if (lower.includes('background') && (lower.includes('#fff') || lower.includes('#000') || lower.includes('white') || lower.includes('black') || lower.includes('transparent') || lower.includes('rgb(255') || lower.includes('rgb(0'))) return false;
                        return true;
                    });
                if (cleanRules.length) {
                    node.setAttribute('style', cleanRules.join('; '));
                } else {
                    node.removeAttribute('style');
                }
            }

            // Разворачиваем устаревшие теги <font>
            if (node.tagName === 'FONT') {
                const parent = node.parentNode;
                if (parent) {
                    while (node.firstChild) {
                        parent.insertBefore(node.firstChild, node);
                    }
                    parent.removeChild(node);
                }
            }
        });

        return temp.innerHTML.trim();
    }

    // Support inserting images and clean rich text from clipboard (Ctrl+V / Paste)
    const handlePaste = function (e) {
        const clipboardData = e.clipboardData || e.originalEvent?.clipboardData;
        if (!clipboardData) return;

        // Inside spoilers allow plain text only; never replace or remove the spoiler structure
        const visualEditorForPaste = document.getElementById('contentVisual');
        const pasteSel = window.getSelection();
        if (editorMode === 'visual' && visualEditorForPaste && pasteSel && pasteSel.rangeCount > 0) {
            const pasteRange = pasteSel.getRangeAt(0);
            if (pasteRange && pasteRange.commonAncestorContainer && visualEditorForPaste.contains(pasteRange.commonAncestorContainer)) {
                const startNode = pasteRange.startContainer;
                const startEl = startNode.nodeType === Node.ELEMENT_NODE ? startNode : startNode.parentElement;
                const spoilerBlock = startEl && startEl.closest ? startEl.closest('.spoiler-block') : null;
                const touchesStructure = !pasteRange.collapsed && typeof window.isRangeTouchingSpoilerStructure === 'function' && window.isRangeTouchingSpoilerStructure(pasteRange);
                if ((spoilerBlock && visualEditorForPaste.contains(spoilerBlock)) || touchesStructure) {
                    e.preventDefault();
                    if (touchesStructure) return;
                    const plainText = clipboardData.getData('text/plain');
                    if (plainText) {
                        try {
                            document.execCommand('insertText', false, plainText);
                        } catch (err) { }
                        if (typeof markEditorDirty === 'function') markEditorDirty();
                        if (typeof saveToHistory === 'function') saveToHistory();
                    } else if (typeof showNotification === 'function') {
                        const msg = window.t
                            ? window.t('notifications.spoiler_paste_text_only', 'Внутри сворачиваемого блока можно вставлять только текст')
                            : 'Внутри сворачиваемого блока можно вставлять только текст';
                        showNotification(msg, 'warning');
                    }
                    return;
                }
            }
        }

        const items = clipboardData.items;
        let imageItem = null;
        if (items) {
            for (const item of items) {
                if (item.type.indexOf('image') !== -1) {
                    imageItem = item;
                    break;
                }
            }
        }

        if (imageItem) {
            e.preventDefault();
            const file = imageItem.getAsFile();
            if (!file) return;

            showNotification('Загрузка изображения из буфера обмена...', 'info');

            const noBorderRadius = localStorage.getItem('noBorderRadius') === 'true';

            const formData = new FormData();
            // Explicitly set filename with proper extension to ensure backend validation passes
            const extension = file.type === 'image/jpeg' || file.type === 'image/jpg' ? 'jpg' : 'png';
            formData.append('image', file, `clipboard-${Date.now()}.${extension}`);

            fetch('/upload_image.php', {
                method: 'POST',
                body: formData
            })
                .then(res => res.json())
                .then(data => {
                    if (data.success) {
                        insertImage(data.url, '100', '', '%', '', '', noBorderRadius);
                        showNotification('Изображение успешно вставлено из буфера обмена', 'success');
                        markEditorDirty();
                    } else {
                        showNotification('Ошибка при загрузке изображения: ' + data.error, 'error');
                    }
                })
                .catch(() => {
                    showNotification('Ошибка при загрузке изображения из буфера обмена', 'error');
                });
            return;
        }

        // Smart Paste Sanitization for Visual Mode
        if (editorMode === 'visual') {
            const html = clipboardData.getData('text/html');
            if (html) {
                e.preventDefault();
                const cleanHtml = sanitizePastedHtml(html);
                if (cleanHtml) {
                    let inserted = false;
                    try {
                        inserted = document.execCommand('insertHTML', false, cleanHtml);
                    } catch (err) { }
                    if (!inserted && typeof VisualEngine !== 'undefined' && typeof VisualEngine.insertHTML === 'function') {
                        VisualEngine.insertHTML(cleanHtml);
                    }
                } else {
                    const text = clipboardData.getData('text/plain');
                    if (text) document.execCommand('insertText', false, text);
                }
                if (typeof wrapExistingEditorImages === 'function') {
                    wrapExistingEditorImages();
                }
                markEditorDirty();
                saveToHistory();
            }
        }
    };

    const visualEditor = document.getElementById('contentVisual');
    if (visualEditor) {
        visualEditor.addEventListener('paste', handlePaste);
    }
    const codeEditor = document.getElementById('content');
    if (codeEditor) {
        codeEditor.addEventListener('paste', handlePaste);
    }

    // Initialize media Drag & Drop into editor fields
    initEditorMediaDragDrop();
});

// --- Drag and Drop медиа и документов в поле статьи ---

/**
 * Инициализирует вставку изображений, видео, аудио и документов в статью через drag & drop.
 */
function initEditorMediaDragDrop() {
    const visualEditor = document.getElementById('contentVisual');
    const codeEditor = document.getElementById('content');
    const blogForm = document.getElementById('blogForm');

    if (!visualEditor && !codeEditor) return;

    function hasFiles(e) {
        if (!e.dataTransfer || !e.dataTransfer.types) return false;
        for (let i = 0; i < e.dataTransfer.types.length; i++) {
            if (e.dataTransfer.types[i] === 'Files') return true;
        }
        return false;
    }

    function isImageFile(file) {
        if (file.type && file.type.startsWith('image/')) return true;
        const ext = (file.name || '').split('.').pop().toLowerCase();
        return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].indexOf(ext) !== -1;
    }

    function isVideoFile(file) {
        if (file.type && file.type.startsWith('video/')) return true;
        if (file.type && file.type.startsWith('audio/')) return false;
        const ext = (file.name || '').split('.').pop().toLowerCase();
        return ['mp4', 'webm', 'mov', 'mkv', 'ogv', 'avi'].indexOf(ext) !== -1;
    }

    function isAudioFile(file) {
        if (file.type && file.type.startsWith('audio/')) return true;
        if (file.type && file.type.startsWith('video/')) return false;
        const ext = (file.name || '').split('.').pop().toLowerCase();
        return ['mp3', 'ogg', 'wav', 'm4a', 'aac', 'flac', 'opus', 'weba'].indexOf(ext) !== -1;
    }

    function getCaretRangeFromPoint(clientX, clientY) {
        // Media is atomic: dropping over its upper/lower half inserts beside it,
        // never inside a caption, upload card or non-editable image wrapper.
        const hit = document.elementFromPoint(clientX, clientY);
        const media = hit && hit.closest('.blog-image-align-wrap, .spoiler-block, [contenteditable="false"]');
        if (media && visualEditor.contains(media)) {
            const range = document.createRange();
            const rect = media.getBoundingClientRect();
            if (clientY < rect.top + rect.height / 2) range.setStartBefore(media);
            else range.setStartAfter(media);
            range.collapse(true);
            return range;
        }
        let caret = null;
        if (document.caretRangeFromPoint) {
            caret = document.caretRangeFromPoint(clientX, clientY);
        } else if (document.caretPositionFromPoint) {
            const pos = document.caretPositionFromPoint(clientX, clientY);
            if (pos && pos.offsetNode) {
                const range = document.createRange();
                range.setStart(pos.offsetNode, pos.offset);
                range.collapse(true);
                caret = range;
            }
        }
        if (caret && visualEditor.contains(caret.commonAncestorContainer)) return caret;

        // Editor padding can have no browser caret. Use the pointer's vertical
        // position instead of restoring an unrelated saved text selection.
        const range = document.createRange();
        range.selectNodeContents(visualEditor);
        range.collapse(false);
        for (const child of visualEditor.children) {
            const rect = child.getBoundingClientRect();
            if (clientY < rect.top + rect.height / 2) {
                range.setStartBefore(child);
                range.collapse(true);
                break;
            }
        }
        return range;
    }

    // Защита от случайного сброса файлов мимо редактора (браузер по умолчанию переходит по ссылке на файл)
    window.addEventListener('dragover', function (e) {
        if (hasFiles(e)) {
            e.preventDefault();
        }
    }, false);

    window.addEventListener('drop', function (e) {
        if (hasFiles(e)) {
            if (!e.target.closest('#contentVisual, #content, .file-dropzone, #smileDropzone, #videoDropzone, #audioDropzone')) {
                e.preventDefault();
            }
        }
    }, false);

    // 1. Визуальный редактор (#contentVisual)
    let visualDragCounter = 0;
    let visualDropRange = null;
    let visualCaretBeforeDrag = null;
    if (visualEditor) {
        visualEditor.addEventListener('dragenter', function (e) {
            if (!hasFiles(e)) return;
            if (visualDragCounter === 0) {
                const selection = window.getSelection();
                const currentRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
                const editorHadFocus = document.activeElement === visualEditor || visualEditor.contains(document.activeElement);
                visualCaretBeforeDrag = editorHadFocus && currentRange && visualEditor.contains(currentRange.commonAncestorContainer)
                    ? currentRange.cloneRange()
                    : null;
                visualDropRange = null;
            }
            visualDragCounter++;
            visualEditor.classList.add('drag-over-media');
        });

        visualEditor.addEventListener('dragover', function (e) {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';

            // Сохраняем вычисленную браузером позицию, не изменяя настоящее
            // выделение: его принудительное перемещение давало неверный range
            // при повторном сбросе после изображения.
            const range = getCaretRangeFromPoint(e.clientX, e.clientY);
            if (range && visualEditor.contains(range.commonAncestorContainer)) {
                visualDropRange = range.cloneRange();
            }
        });

        visualEditor.addEventListener('dragleave', function (e) {
            if (!hasFiles(e)) return;
            visualDragCounter--;
            if (visualDragCounter <= 0) {
                visualDragCounter = 0;
                visualDropRange = null;
                visualCaretBeforeDrag = null;
                visualEditor.classList.remove('drag-over-media');
            }
        });

        visualEditor.addEventListener('drop', function (e) {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.stopPropagation();
            visualDragCounter = 0;
            visualEditor.classList.remove('drag-over-media');

            const files = Array.from(e.dataTransfer.files || []);
            if (!files.length) return;

            // Если пользователь начал перетаскивание сразу после набора текста,
            // сохранённый текстовый курсор точнее координат внешнего drag-события.
            let dropRange = visualCaretBeforeDrag || visualDropRange || getCaretRangeFromPoint(e.clientX, e.clientY);
            if (dropRange && !visualEditor.contains(dropRange.commonAncestorContainer)) {
                dropRange = null;
            }
            visualDropRange = null;
            visualCaretBeforeDrag = null;

            handleDroppedMediaFiles(files, 'visual', dropRange);
        });
    }

    // 2. Редактор исходного кода (#content)
    let codeDragCounter = 0;
    if (codeEditor) {
        codeEditor.addEventListener('dragenter', function (e) {
            if (!hasFiles(e)) return;
            codeDragCounter++;
            codeEditor.classList.add('drag-over-media');
        });

        codeEditor.addEventListener('dragover', function (e) {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        });

        codeEditor.addEventListener('dragleave', function (e) {
            if (!hasFiles(e)) return;
            codeDragCounter--;
            if (codeDragCounter <= 0) {
                codeDragCounter = 0;
                codeEditor.classList.remove('drag-over-media');
            }
        });

        codeEditor.addEventListener('drop', function (e) {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.stopPropagation();
            codeDragCounter = 0;
            codeEditor.classList.remove('drag-over-media');

            const files = Array.from(e.dataTransfer.files || []);
            if (!files.length) return;

            handleDroppedMediaFiles(files, 'code', null);
        });
    }

    // 3. Форма статьи (#blogForm) — если перетащили в поле формы за пределами текстовых областей
    if (blogForm) {
        blogForm.addEventListener('dragover', function (e) {
            if (!hasFiles(e)) return;
            if (e.target && e.target.id === 'title') return;
            e.preventDefault();
        });

        blogForm.addEventListener('drop', function (e) {
            if (!hasFiles(e)) return;
            if (e.target && e.target.id === 'title') return;
            if (e.target === visualEditor || visualEditor?.contains(e.target) || e.target === codeEditor) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (visualEditor) visualEditor.classList.remove('drag-over-media');
            if (codeEditor) codeEditor.classList.remove('drag-over-media');

            const files = Array.from(e.dataTransfer.files || []);
            if (!files.length) return;

            const mode = (typeof editorMode !== 'undefined' && editorMode === 'code') ? 'code' : 'visual';
            handleDroppedMediaFiles(files, mode, null);
        });
    }

    /**
     * Обработка сброшенных изображений, видео, аудио и документов.
     */
    function handleDroppedMediaFiles(files, mode, dropRange) {
        if (!files.length) return;

        if (mode === 'visual') {
            const itemsToUpload = [];
            const placeholders = [];

            files.forEach(function (file) {
                const uploadId = 'media-upload-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
                const isVid = isVideoFile(file);
                const isAud = !isVid && isAudioFile(file);
                const isDocument = !isVid && !isAud && !isImageFile(file);
                const icon = isVid ? '🎬' : (isAud ? '🎵' : (isDocument ? '📄' : '🖼️'));
                const safeName = typeof escapeHtml === 'function' ? escapeHtml(file.name) : file.name;
                const placeholderHtml = '<div class="blog-image-align-wrap media-upload-placeholder" data-upload-id="' + uploadId + '" contenteditable="false" style="text-align: center; margin: 14px 0; width: 100%; clear: both;">' +
                    '<div class="media-upload-card">' +
                        '<div class="media-upload-spinner"></div>' +
                        '<div class="media-upload-info">' +
                            '<span class="media-upload-icon">' + icon + '</span>' +
                            '<span class="media-upload-text">' + safeName + '</span>' +
                        '</div>' +
                    '</div>' +
                '</div>';

                placeholders.push(placeholderHtml);

                itemsToUpload.push({ file: file, uploadId: uploadId, isVideo: isVid, isAudio: isAud, isDocument: isDocument });
            });

            // One insertion keeps the batch together even when the next block
            // is another image; no subsequent file depends on saved selection.
            const placeholderHtml = placeholders.join('');
            if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
                window.VisualEngine.insertBlockMedia(placeholderHtml, dropRange);
            } else if (typeof insertImageBlockAtCaret === 'function') {
                insertImageBlockAtCaret(placeholderHtml);
            } else if (visualEditor) {
                visualEditor.insertAdjacentHTML('beforeend', placeholderHtml);
            }

            // Запускаем загрузку каждого файла параллельно
            itemsToUpload.forEach(function (item) {
                uploadDroppedMediaFile(item.file, 'visual', item.uploadId, item.isVideo, item.isDocument, null, item.isAudio);
            });
        } else {
            // В режиме кода загружаем файлы последовательно, сохраняя порядок вставки
            (async function () {
                let insertPosition = codeEditor && typeof codeEditor.selectionStart === 'number' ? codeEditor.selectionStart : 0;
                for (const file of files) {
                    const isVid = isVideoFile(file);
                    const isAud = !isVid && isAudioFile(file);
                    const isDocument = !isVid && !isAud && !isImageFile(file);
                    const insertedLength = await uploadDroppedMediaFile(file, 'code', null, isVid, isDocument, { start: insertPosition, end: insertPosition }, isAud);
                    insertPosition += insertedLength || 0;
                }
            })();
        }
    }

    /**
     * Загрузка отдельного файла и вставка соответствующего блока в статью.
     */
    async function uploadDroppedMediaFile(file, mode, uploadId, isVideo, isDocument, codeRange, isAudio) {
        const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100 MB
        const MAX_AUDIO_SIZE = 50 * 1024 * 1024;  // 50 MB
        const MAX_IMG_SIZE = 25 * 1024 * 1024;    // 25 MB

        if (!isDocument && isVideo && file.size > MAX_VIDEO_SIZE) {
            removeUploadPlaceholder(uploadId);
            const sizeMb = (file.size / 1024 / 1024).toFixed(1);
            const msg = window.t
                ? window.t('notifications.video_too_big_param', 'Видео файл слишком большой ({size} МБ). Максимальный размер: 100 МБ.', { size: sizeMb })
                : 'Видео файл слишком большой (' + sizeMb + ' МБ). Максимальный размер: 100 МБ.';
            showNotification(msg, 'error');
            return 0;
        }

        if (!isDocument && isAudio && file.size > MAX_AUDIO_SIZE) {
            removeUploadPlaceholder(uploadId);
            const sizeMb = (file.size / 1024 / 1024).toFixed(1);
            const msg = window.t
                ? window.t('notifications.audio_too_big_param', 'Аудио файл слишком большой ({size} МБ). Максимальный размер: 50 МБ.', { size: sizeMb })
                : 'Аудио файл слишком большой (' + sizeMb + ' МБ). Максимальный размер: 50 МБ.';
            showNotification(msg, 'error');
            return 0;
        }

        if (!isDocument && !isVideo && !isAudio && file.size > MAX_IMG_SIZE) {
            removeUploadPlaceholder(uploadId);
            const sizeMb = (file.size / 1024 / 1024).toFixed(1);
            const msg = window.t
                ? window.t('notifications.file_too_big_param', 'Файл "{filename}" слишком большой ({size} МБ). Максимум 25 МБ.', { filename: file.name, size: sizeMb })
                : 'Файл "' + file.name + '" слишком большой (' + sizeMb + ' МБ). Максимум 25 МБ.';
            showNotification(msg, 'error');
            return 0;
        }

        window.activeMediaUploadsCount = (window.activeMediaUploadsCount || 0) + 1;

        if (mode === 'code') {
            const startMsg = window.t
                ? window.t('notifications.drag_drop_uploading', 'Загрузка: {filename}...', { filename: file.name })
                : 'Загрузка: ' + file.name + '...';
            showNotification(startMsg, 'info');
        }

        try {
            let data;
            if (isDocument) {
                data = await uploadDocumentFile(file);
            } else {
                const formData = new FormData();
                const endpoint = isVideo ? '/upload_video.php' : (isAudio ? '/upload_audio.php' : '/upload_image.php');
                if (isVideo) {
                    formData.append('video', file);
                } else if (isAudio) {
                    formData.append('audio', file);
                } else {
                    formData.append('image', file);
                }

                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: getMediaRequestHeaders(),
                    body: formData
                });

                const text = await response.text();
                try {
                    data = JSON.parse(text);
                } catch (jsonErr) {
                    const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                    throw new Error(clean || ('HTTP ' + response.status));
                }

                if (!data.success) {
                    throw new Error(data.error || (isVideo ? 'Не удалось загрузить видео' : (isAudio ? 'Не удалось загрузить аудио' : 'Не удалось загрузить изображение')));
                }
            }

            if (isDocument) {
                const insertedLength = insertFileButton(file.name, data.url || data.path, file.size, {
                    mode: mode,
                    uploadId: uploadId,
                    codeRange: codeRange,
                    insertAsHyperlink: false,
                    closeDialog: false,
                    notify: false
                });
                const successMsg = window.t
                    ? window.t('notifications.file_added', 'Файл добавлен в статью')
                    : 'Файл добавлен в статью';
                showNotification(successMsg, 'success');
                if (typeof loadDocumentsList === 'function') loadDocumentsList();
                return insertedLength;
            }

            if (isVideo) {
                const videoPath = data.path || ('data/files/videos/' + (data.filename || file.name));
                const fileName = data.filename || file.name;
                const insertedLength = insertUploadedMediaContent(videoPath, fileName, 'video', mode, uploadId);
                const successMsg = window.t
                    ? window.t('notifications.drag_drop_video_success', 'Видео "{filename}" успешно добавлено', { filename: file.name })
                    : 'Видео "' + file.name + '" успешно добавлено';
                showNotification(successMsg, 'success');
                if (typeof loadVideoFilesList === 'function') loadVideoFilesList();
                return insertedLength;
            }

            if (isAudio) {
                const audioPath = data.path || data.url || ('data/files/audio/' + (data.filename || file.name));
                const fileName = data.filename || file.name;
                const insertedLength = insertUploadedMediaContent(audioPath, fileName, 'audio', mode, uploadId);
                const successMsg = window.t
                    ? window.t('notifications.drag_drop_audio_success', 'Аудио "{filename}" успешно добавлено', { filename: file.name })
                    : 'Аудио "' + file.name + '" успешно добавлено';
                showNotification(successMsg, 'success');
                if (typeof loadAudioFilesList === 'function') loadAudioFilesList();
                return insertedLength;
            }

            const imgUrl = data.url;
            const insertedLength = insertUploadedMediaContent(imgUrl, file.name, 'image', mode, uploadId);
            const successMsg = window.t
                ? window.t('notifications.drag_drop_image_success', 'Изображение "{filename}" успешно добавлено', { filename: file.name })
                : 'Изображение "' + file.name + '" успешно добавлено';
            showNotification(successMsg, 'success');
            return insertedLength;
        } catch (err) {
            console.error('Drag & Drop media upload error:', err);
            removeUploadPlaceholder(uploadId);
            const errMsg = window.t
                ? window.t('notifications.error_with_param', 'Ошибка: {error}', { error: err.message || 'Ошибка сети' })
                : 'Ошибка: ' + (err.message || 'Ошибка сети');
            showNotification(errMsg, 'error');
            return 0;
        } finally {
            window.activeMediaUploadsCount = Math.max(0, (window.activeMediaUploadsCount || 1) - 1);
        }
    }

    function removeUploadPlaceholder(uploadId) {
        if (!uploadId) return;
        const ph = document.querySelector('[data-upload-id="' + uploadId + '"]');
        if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
    }

    /**
     * Вставляет загруженное медиа в статью (заменяя плейсхолдер или добавляя в textarea)
     */
    function insertUploadedMediaContent(url, fileName, type, mode, uploadId) {
        const isVid = (type === 'video');
        const isAud = (type === 'audio');
        const noBorderRadius = localStorage.getItem('noBorderRadius') === 'true';

        let videoElement = '';
        let audioElement = '';
        let mediaHtml = '';

        if (isVid) {
            let mimeType = 'video/mp4';
            const ext = (url || fileName).split(/[#?]/)[0].split('.').pop().toLowerCase();
            if (ext === 'webm') mimeType = 'video/webm';
            else if (ext === 'ogg' || ext === 'ogv') mimeType = 'video/ogg';
            else if (ext === 'mov') mimeType = 'video/quicktime';
            else if (ext === 'mkv') mimeType = 'video/x-matroska';

            videoElement = '<video controls playsinline preload="metadata" style="width: 100%; min-width: 280px; max-width: 800px; height: auto; display: block; margin: 10px auto; border-radius: 8px;"><source src="' + url + '" type="' + mimeType + '">Ваш браузер не поддерживает видео элемент.</video>';
            mediaHtml = wrapMediaWithControls(videoElement, 'video');
        } else if (isAud) {
            let mimeType = 'audio/mpeg';
            const ext = (url || fileName).split(/[#?]/)[0].split('.').pop().toLowerCase();
            if (ext === 'ogg') mimeType = 'audio/ogg';
            else if (ext === 'wav') mimeType = 'audio/wav';
            else if (ext === 'aac') mimeType = 'audio/aac';
            else if (ext === 'm4a') mimeType = 'audio/mp4';
            else if (ext === 'flac') mimeType = 'audio/flac';

            audioElement = '<audio controls preload="metadata" style="width: 100%; min-width: 280px; max-width: 600px; display: block; margin: 10px auto;"><source src="' + url + '" type="' + mimeType + '">Ваш браузер не поддерживает аудио элемент.</audio>';
            mediaHtml = wrapMediaWithControls(audioElement, 'audio');
        } else {
            const radiusStyle = noBorderRadius ? 'border-radius: 0px !important;' : 'border-radius: 8px;';
            const imgStyle = 'width: 100%; max-width: 100%; height: auto; display: block; margin: 0; ' + radiusStyle;
            const classAttr = 'blog-image' + (noBorderRadius ? ' no-radius' : '');
            const imgTag = '<img src="' + url + '" style="' + imgStyle + '" class="' + classAttr + '">';
            mediaHtml = wrapImageWithHint(imgTag, '');
        }

        const isVisualMode = (mode === 'visual' || (typeof editorMode !== 'undefined' && editorMode === 'visual'));

        if (isVisualMode) {
            const vEditor = document.getElementById('contentVisual');
            let placeholder = uploadId ? vEditor?.querySelector('[data-upload-id="' + uploadId + '"]') : null;

            if (placeholder && placeholder.parentNode) {
                placeholder.insertAdjacentHTML('beforebegin', mediaHtml);
                placeholder.parentNode.removeChild(placeholder);
            } else if (uploadId) {
                // Deleted/undone uploads must not reappear at the current caret
                // or in a different article after an asynchronous response.
                return;
            } else {
                if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
                    window.VisualEngine.insertBlockMedia(mediaHtml);
                } else if (typeof insertImageBlockAtCaret === 'function') {
                    insertImageBlockAtCaret(mediaHtml);
                } else if (vEditor) {
                    vEditor.insertAdjacentHTML('beforeend', mediaHtml);
                }
            }

            if (typeof wrapExistingEditorImages === 'function') wrapExistingEditorImages();
            if (typeof markEditorDirty === 'function') markEditorDirty();
            if (typeof saveToHistory === 'function') saveToHistory();
        } else {
            // Code mode
            const ta = document.getElementById('content');
            if (ta) {
                let codeSnippet = '';
                if (window.enableMarkdown) {
                    if (isVid) {
                        codeSnippet = '\n' + videoElement + '\n';
                    } else if (isAud) {
                        codeSnippet = '\n' + audioElement + '\n';
                    } else {
                        codeSnippet = '\n![' + (fileName || 'Изображение') + '](' + url + ')\n';
                    }
                } else {
                    const rawElement = isVid ? videoElement : (isAud ? audioElement : mediaHtml);
                    codeSnippet = '\n' + rawElement + '\n';
                }

                const cursorPos = (typeof ta.selectionStart === 'number') ? ta.selectionStart : ta.value.length;
                ta.value = ta.value.substring(0, cursorPos) + codeSnippet + ta.value.substring(cursorPos);
                ta.selectionStart = ta.selectionEnd = cursorPos + codeSnippet.length;

                if (typeof markEditorDirty === 'function') markEditorDirty();
                if (typeof saveToHistory === 'function') saveToHistory();
                return codeSnippet.length;
            }
        }
        return 0;
    }
}

function renderGridPreview() {
    const gridLayout = document.getElementById('gridLayout').value;
    const previewContainer = document.getElementById('imageGridPreviewContainer');
    const fileUploadContainer = document.getElementById('fileUploadContainer');
    const imageSource = document.querySelector('input[name="imageSource"]:checked').value;

    // Clear old files
    gridTileFiles = {};

    if (!gridLayout || imageSource !== 'file') {
        previewContainer.style.display = 'none';
        previewContainer.innerHTML = '';
        if (imageSource === 'file') {
            fileUploadContainer.style.display = 'block';
        }
        return;
    }

    // Hide standard file upload input
    fileUploadContainer.style.display = 'none';
    previewContainer.style.display = 'grid';

    const [cols, rows] = gridLayout.split('x').map(Number);
    previewContainer.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

    let html = '';
    const totalTiles = cols * rows;
    for (let i = 0; i < totalTiles; i++) {
        html += `
            <div class="grid-preview-tile" onclick="triggerTileUpload(${i})">
                <div class="grid-preview-tile-badge">${i + 1}</div>
                <div class="grid-preview-tile-content" id="tile-content-${i}">
                    <span class="grid-preview-tile-icon">➕</span>
                    <span>Плитка ${i + 1}</span>
                </div>
                <img id="tile-img-${i}" class="grid-preview-tile-img">
                <div id="tile-delete-${i}" class="grid-preview-tile-delete" onclick="clearTileImage(event, ${i})">×</div>
                <input type="file" id="tile-file-input-${i}" accept="image/*" style="display: none;" onchange="handleTileFileChange(event, ${i})">
            </div>
        `;
    }
    previewContainer.innerHTML = html;
}

window.triggerTileUpload = function (index) {
    const input = document.getElementById(`tile-file-input-${index}`);
    if (input) input.click();
};

window.clearTileImage = function (e, index) {
    e.stopPropagation();
    delete gridTileFiles[index];

    const img = document.getElementById(`tile-img-${index}`);
    const content = document.getElementById(`tile-content-${index}`);
    const delBtn = document.getElementById(`tile-delete-${index}`);
    const input = document.getElementById(`tile-file-input-${index}`);

    if (img) img.style.display = 'none';
    if (content) content.style.display = 'flex';
    if (delBtn) delBtn.style.display = 'none';
    if (input) input.value = '';
};

window.handleTileFileChange = function (e, index) {
    const file = e.target.files[0];
    if (!file) return;

    gridTileFiles[index] = file;

    const reader = new FileReader();
    reader.onload = function (evt) {
        const img = document.getElementById(`tile-img-${index}`);
        const content = document.getElementById(`tile-content-${index}`);
        const delBtn = document.getElementById(`tile-delete-${index}`);

        if (img) {
            img.src = evt.target.result;
            img.style.display = 'block';
        }
        if (content) {
            content.style.display = 'none';
        }
        if (delBtn) {
            delBtn.style.display = 'flex';
        }
    };
    reader.readAsDataURL(file);
};

document.querySelectorAll('input[name="imageSource"]').forEach(radio => {
    radio.addEventListener('change', function () {
        document.querySelectorAll('input[name="imageSource"]').forEach(r => {
            r.closest('.modal-tab-btn')?.classList.toggle('is-active', r.checked);
        });
        const isFile = this.value === 'file';
        const gridLayout = document.getElementById('gridLayout').value;

        if (isFile && gridLayout) {
            document.getElementById('fileUploadContainer').style.display = 'none';
            document.getElementById('imageGridPreviewContainer').style.display = 'grid';
        } else {
            document.getElementById('fileUploadContainer').style.display = isFile ? 'block' : 'none';
            document.getElementById('imageGridPreviewContainer').style.display = 'none';
        }

        document.getElementById('urlContainer').style.display =
            this.value === 'url' ? 'block' : 'none';

        // Обновляем видимость checkbox при переключении источника
        checkInsertGalleryVisibility();
    });
});

// Обработчик изменения URL для проверки множественности
const imageUrlInput = document.getElementById('imageUrl');
if (imageUrlInput) {
    imageUrlInput.addEventListener('input', checkInsertGalleryVisibility);
}

function checkInsertGalleryVisibility() {
    const insertGalleryContainer = document.getElementById('insertGalleryContainer');
    if (!insertGalleryContainer) return;

    const gridLayout = document.getElementById('gridLayout')?.value;

    if (gridLayout) {
        insertGalleryContainer.style.opacity = '0.4';
        insertGalleryContainer.style.pointerEvents = 'none';
        const chk = document.getElementById('insertGallery');
        if (chk) chk.checked = false;
    } else {
        insertGalleryContainer.style.opacity = '1';
        insertGalleryContainer.style.pointerEvents = 'auto';
    }
}
function processImage() {
    const imageSource = document.querySelector('input[name="imageSource"]:checked').value;
    const gridLayout = document.getElementById('gridLayout').value;
    const sizeSelect = document.getElementById('imageSize');
    const sizeValue = sizeSelect.value;
    const insertGallery = document.getElementById('insertGallery')?.checked || false;

    let width, widthUnit = 'px';
    if (sizeValue === 'custom') {
        width = document.getElementById('customWidth').value;
        widthUnit = document.getElementById('widthUnit').value;
        if (widthUnit === 'px' && width && !isNaN(width)) {
            const maxLimit = window.editorContentWidth || 920;
            if (parseInt(width) > maxLimit) {
                width = maxLimit;
            }
        }
    } else {
        const sizes = {
            small: { width: 300 },
            medium: { width: 500 },
            large: { width: 800 }
        };
        width = sizes[sizeValue].width;

        const maxLimit = window.editorContentWidth || 920;
        if (width > maxLimit) {
            width = maxLimit;
        }
    }

    const caption = document.getElementById('imageCaption').value.trim();
    const noBorderRadius = document.getElementById('noBorderRadius')?.checked || false;

    if (imageSource === 'url') {
        const urlInput = document.getElementById('imageUrl').value.trim();
        if (!urlInput) {
            showNotification('Введите URL изображения (можно несколько — каждое с новой строки или через запятую)', 'warning');
            return;
        }
        const urls = urlInput.split(/[\n,]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (urls.length === 1) {
            insertImage(urls[0], width, '', widthUnit, '', caption, noBorderRadius);
        } else {
            if (insertGallery) {
                insertImagesAsGallery(urls, caption, width, widthUnit, noBorderRadius);
            } else {
                insertImagesInGrid(urls, gridLayout, caption, width, widthUnit, noBorderRadius);
            }
            closeImageDialog();
        }
        return;
    }

    const files = [];

    if (gridLayout) {
        // Использование интерактивных плиток визуальной сетки!
        const [cols, rows] = gridLayout.split('x').map(Number);
        const totalTiles = cols * rows;
        for (let i = 0; i < totalTiles; i++) {
            if (gridTileFiles[i]) {
                files.push(gridTileFiles[i]);
            }
        }
    } else {
        // Стандартная одиночная или множественная загрузка файлов
        if (selectedImageFiles.length) {
            selectedImageFiles.forEach(file => {
                files.push(file);
            });
        }
    }

    if (!files.length) {
        showNotification('Выберите хотя бы одно изображение для загрузки', 'warning');
        return;
    }

    // Одиночный endpoint имеет стабильный контракт { success, url } и принимает
    // тот же формат, что drag & drop. Promise.all сохраняет порядок файлов.
    Promise.all(files.map(function (file) {
        const formData = new FormData();
        formData.append('image', file);
        return fetch('/upload_image.php', {
            method: 'POST',
            headers: getMediaRequestHeaders(),
            body: formData
        })
            .then(function (response) {
                return response.text().then(function (body) {
                    let data;
                    try {
                        data = JSON.parse(body);
                    } catch (error) {
                        throw new Error('HTTP ' + response.status);
                    }
                    if (!response.ok || !data.success || !data.url) {
                        throw new Error(data.error || data.message || ('HTTP ' + response.status));
                    }
                    return data.url;
                });
            });
    }))
        .then(function (urls) {
            if (urls.length === 1 && !gridLayout) {
                insertImage(urls[0], width, '', widthUnit, '', caption, noBorderRadius);
            } else {
                if (insertGallery && urls.length > 1) {
                    insertImagesAsGallery(urls, caption, width, widthUnit, noBorderRadius);
                } else {
                    insertImagesInGrid(urls, gridLayout, caption, width, widthUnit, noBorderRadius);
                }
            }
            closeImageDialog();
        })
        .catch(function (error) {
            showNotification('Ошибка при загрузке изображений: ' + error.message, 'error');
        });
}

function insertImagesInGrid(urls, layout, caption = '', width = '', widthUnit = 'px', noBorderRadius = false) {
    let html = '';
    const radiusStyle = noBorderRadius ? 'border-radius: 0px !important;' : 'border-radius: 8px;';
    const classAttr = `class="blog-image${noBorderRadius ? ' no-radius' : ''}"`;
    if (layout) {
        const [cols] = layout.split('x').map(Number);
        const className = `grid-container grid-${layout}`;

        html += `<div class="${className}" style="display: grid; grid-template-columns: repeat(${cols}, 1fr); gap: 10px;">`;
        urls.forEach(url => {
            html += wrapImageWithHint(`<img src="${url}" style="width: 100%; height: auto; display: block; margin: 0; ${radiusStyle}" ${classAttr}>`);
        });
        html += `</div>`;
        if (caption) {
            html += `<div style="text-align: center; margin-top: 8px;"><span class="caption" style="display: block; font-style: italic; font-size: 13px; opacity: 0.7;">${caption}</span></div>`;
        }
    } else {
        const imgStyle = width ? ` style="width: ${width}${widthUnit}; max-width: 100%; height: auto; display: block; margin: 0; ${radiusStyle}"` : ` style="max-width: 100%; height: auto; display: block; margin: 0; ${radiusStyle}"`;
        urls.forEach(url => {
            html += wrapImageWithHint(`<img src="${url}"${imgStyle} ${classAttr}>`, caption);
        });
    }

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const cursorPos = ta.selectionStart;
        ta.value = ta.value.substring(0, cursorPos) + html + '\n' + ta.value.substring(cursorPos);
    } else {
        insertImageBlockAtCaret(html);
    }

    closeImageDialog();
}

function insertImagesAsGallery(urls, caption = '', width = '', widthUnit = 'px', noBorderRadius = false) {
    if (!urls || urls.length === 0) return;

    const galleryId = 'gallery-' + Date.now();
    const radiusStyle = noBorderRadius ? 'border-radius: 0px !important;' : 'border-radius: 8px;';
    const widthStyle = width ? `width: ${width}${widthUnit}; max-width: 100%;` : 'max-width: 100%;';

    let galleryHtml = `<div class="image-gallery" id="${galleryId}" style="position: relative; ${widthStyle} margin: 0;">`;

    urls.forEach((url, index) => {
        const displayStyle = index === 0 ? 'display: block;' : 'display: none;';
        galleryHtml += `<img src="${url}" style="width: 100%; height: auto; ${displayStyle} margin: 0; ${radiusStyle}" class="blog-image${noBorderRadius ? ' no-radius' : ''}" data-gallery="${galleryId}" data-index="${index}">`;
    });

    if (urls.length > 1) {
        galleryHtml += `
            <button type="button" class="gallery-nav gallery-prev" onclick="event.stopPropagation(); window.navigateGallery('${galleryId}', -1);" style="position: absolute; left: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.6); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer; z-index: 10; display: flex; align-items: center; justify-content: center; user-select: none;">‹</button>
            <button type="button" class="gallery-nav gallery-next" onclick="event.stopPropagation(); window.navigateGallery('${galleryId}', 1);" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); background: rgba(0,0,0,0.6); color: white; border: none; border-radius: 50%; width: 40px; height: 40px; font-size: 20px; cursor: pointer; z-index: 10; display: flex; align-items: center; justify-content: center; user-select: none;">›</button>
            <div class="gallery-indicator" style="position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.6); color: white; padding: 5px 12px; border-radius: 12px; font-size: 12px; z-index: 10; user-select: none; pointer-events: none;">1 / ${urls.length}</div>
        `;
    }

    galleryHtml += `</div>`;

    // Оборачиваем галерею в blog-image-wrap для поддержки тулбара и изменения размера
    const wrappedHtml = wrapImageWithHint(galleryHtml, caption);

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const cursorPos = ta.selectionStart;
        ta.value = ta.value.substring(0, cursorPos) + wrappedHtml + '\n' + ta.value.substring(cursorPos);
    } else {
        insertImageBlockAtCaret(wrappedHtml);
    }

    closeImageDialog();
}

function uploadImage(file, width, height, widthUnit, heightUnit, caption) {
    const formData = new FormData();
    formData.append('image', file);
    formData.append('width', width);
    formData.append('height', height || '');
    formData.append('widthUnit', widthUnit);
    formData.append('heightUnit', heightUnit || '');
    formData.append('caption', caption || '');

    fetch('/upload_image.php', {
        method: 'POST',
        headers: getMediaRequestHeaders(),
        body: formData
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                insertImage(data.url, width, height, widthUnit, heightUnit, caption);
            } else {
                showNotification('Ошибка при загрузке изображения: ' + data.error, 'error');
            }
        })
        .catch(error => {
            showNotification('Ошибка при загрузке изображения', 'error');
        });
}

function wrapImageWithHint(imgHtml, caption = '') {
    const uniqueId = 'img-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    const captionHtml = caption ? `<span class="caption" style="display: block; text-align: center; margin-top: 8px; font-style: italic; font-size: 13px; opacity: 0.7;">${caption}</span>` : '';
    return '<div class="blog-image-align-wrap" style="text-align:left; display: block; margin: 14px 0; width: 100%; clear: both; position: relative;" data-image-id="' + uniqueId + '">' +
        '<div class="blog-image-wrap" style="position: relative; display: inline-block; max-width: 100%; vertical-align: top; text-align: center;">' + imgHtml + captionHtml + '</div></div>';
}

function wrapMediaWithControls(mediaHtml, type = 'video') {
    const uniqueId = type + '-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    return '<div class="blog-image-align-wrap" style="text-align:left; display: block; margin: 14px 0; width: 100%; clear: both; position: relative;" data-image-id="' + uniqueId + '">' +
        '<div class="blog-image-wrap" style="position: relative; display: inline-block; max-width: 100%; vertical-align: top; text-align: center;" data-media-type="' + type + '">' + mediaHtml + '</div></div>';
}

function getMediaAlignment(alignWrap) {
    if (!alignWrap) return 'left';
    var dataAlign = alignWrap.getAttribute('data-align');
    if (dataAlign) return dataAlign;

    if (alignWrap.classList.contains('align-float-left') || alignWrap.style.float === 'left') {
        return 'float-left';
    }
    if (alignWrap.classList.contains('align-float-right') || alignWrap.style.float === 'right') {
        return 'float-right';
    }
    if (alignWrap.classList.contains('align-center') || alignWrap.style.textAlign === 'center') {
        return 'center';
    }
    if (alignWrap.classList.contains('align-right') || alignWrap.style.textAlign === 'right') {
        return 'right';
    }
    return 'left';
}
window.getMediaAlignment = getMediaAlignment;

function getElementReflowRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    return el.getBoundingClientRect();
}

function applyAlignmentStylesDirect(alignWrap, align) {
    if (!alignWrap) return;

    alignWrap.classList.remove('align-float-left', 'align-float-right', 'align-center', 'align-left', 'align-right');
    alignWrap.setAttribute('data-align', align);

    if (align === 'float-left') {
        alignWrap.classList.add('align-float-left');
        alignWrap.style.display = 'block';
        alignWrap.style.float = 'left';
        alignWrap.style.clear = 'none';
        alignWrap.style.width = 'auto';
        alignWrap.style.maxWidth = '70%';
        alignWrap.style.margin = '6px 20px 14px 0';
        alignWrap.style.textAlign = 'left';
        alignWrap.style.position = 'relative';

        if (!alignWrap.nextElementSibling || alignWrap.nextElementSibling.classList.contains('blog-image-align-wrap')) {
            var p = document.createElement('p');
            p.innerHTML = '<br>';
            alignWrap.parentNode.insertBefore(p, alignWrap.nextSibling);
        }
    } else if (align === 'float-right') {
        alignWrap.classList.add('align-float-right');
        alignWrap.style.display = 'block';
        alignWrap.style.float = 'right';
        alignWrap.style.clear = 'none';
        alignWrap.style.width = 'auto';
        alignWrap.style.maxWidth = '70%';
        alignWrap.style.margin = '6px 0 14px 20px';
        alignWrap.style.textAlign = 'right';
        alignWrap.style.position = 'relative';

        if (!alignWrap.nextElementSibling || alignWrap.nextElementSibling.classList.contains('blog-image-align-wrap')) {
            var p = document.createElement('p');
            p.innerHTML = '<br>';
            alignWrap.parentNode.insertBefore(p, alignWrap.nextSibling);
        }
    } else if (align === 'center') {
        alignWrap.classList.add('align-center');
        alignWrap.style.display = 'block';
        alignWrap.style.float = 'none';
        alignWrap.style.clear = 'both';
        alignWrap.style.width = '100%';
        alignWrap.style.maxWidth = '';
        alignWrap.style.margin = '14px auto';
        alignWrap.style.textAlign = 'center';
        alignWrap.style.position = 'relative';
    } else if (align === 'right') {
        alignWrap.classList.add('align-right');
        alignWrap.style.display = 'block';
        alignWrap.style.float = 'none';
        alignWrap.style.clear = 'both';
        alignWrap.style.width = '100%';
        alignWrap.style.maxWidth = '';
        alignWrap.style.margin = '14px 0';
        alignWrap.style.textAlign = 'right';
        alignWrap.style.position = 'relative';
    } else {
        alignWrap.classList.add('align-left');
        alignWrap.setAttribute('data-align', 'left');
        alignWrap.style.display = 'block';
        alignWrap.style.float = 'none';
        alignWrap.style.clear = 'both';
        alignWrap.style.width = '100%';
        alignWrap.style.maxWidth = '';
        alignWrap.style.margin = '14px 0';
        alignWrap.style.textAlign = 'left';
        alignWrap.style.position = 'relative';
    }
}

function animateMediaAlignment(alignWrap, align, onComplete) {
    if (!alignWrap) {
        if (typeof onComplete === 'function') onComplete();
        return;
    }

    var currentAlign = getMediaAlignment(alignWrap);
    if (currentAlign === align) {
        if (typeof onComplete === 'function') onComplete();
        return;
    }

    var prefersReducedMotion = (window.disableAnimations === true) || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prefersReducedMotion) {
        applyAlignmentStylesDirect(alignWrap, align);
        if (typeof updateOverlayPosition === 'function') {
            updateOverlayPosition();
        }
        if (typeof onComplete === 'function') {
            onComplete();
        }
        return;
    }

    // Сбрасываем незавершённые анимации, если пользователь быстро переключает опции
    var ve = document.getElementById('contentVisual');
    if (ve) {
        var running = ve.querySelectorAll('[data-wrap-animating="true"]');
        for (var r = 0; r < running.length; r++) {
            if (typeof running[r]._wrapAnimCleanup === 'function') {
                running[r]._wrapAnimCleanup();
            }
        }
    }
    if (typeof alignWrap._wrapAnimCleanup === 'function') {
        alignWrap._wrapAnimCleanup();
    }

    // Определяем целевой медиа-элемент (.blog-image-wrap внутри alignWrap).
    // При выравнивании по левому/правому краю или центру alignWrap имеет width: 100%,
    // а реально перемещается именно внутренний блок .blog-image-wrap за счёт text-align.
    var mediaTarget = alignWrap.querySelector('.blog-image-wrap') || alignWrap;
    if (typeof mediaTarget._wrapAnimCleanup === 'function') {
        mediaTarget._wrapAnimCleanup();
    }

    // 1. FIRST: Запоминаем исходные координаты изображения и следующих элементов
    var imgRectBefore = mediaTarget.getBoundingClientRect();

    var siblingsToWatch = [];
    var sib = alignWrap.nextElementSibling;
    var count = 0;
    while (sib && count < 15) {
        if (sib.nodeType === Node.ELEMENT_NODE &&
            !sib.classList.contains('image-toolbar') &&
            !sib.classList.contains('image-align-dropdown') &&
            sib.id !== 'editorGlobalMediaOverlay') {
            siblingsToWatch.push(sib);
            count++;
        }
        sib = sib.nextElementSibling;
    }

    var beforeData = [];
    for (var i = 0; i < siblingsToWatch.length; i++) {
        var sEl = siblingsToWatch[i];
        beforeData.push({
            el: sEl,
            rect: getElementReflowRect(sEl)
        });
    }

    // 2. Применяем стили нового выравнивания (DOM мгновенно перестраивается)
    applyAlignmentStylesDirect(alignWrap, align);

    // 3. LAST: Считываем новые координаты после reflow
    var imgRectAfter = mediaTarget.getBoundingClientRect();
    var imgDx = imgRectBefore.left - imgRectAfter.left;
    var imgDy = imgRectBefore.top - imgRectAfter.top;

    var containerRect = ve ? ve.getBoundingClientRect() : null;

    // Гарантируем, что картинка не выходит за пределы поля редактора
    if (containerRect && (Math.abs(imgDx) > 1)) {
        if (imgRectAfter.left + imgDx < containerRect.left + 8) {
            imgDx = (containerRect.left + 8) - imgRectAfter.left;
        }
        if (imgRectAfter.right + imgDx > containerRect.right - 8) {
            imgDx = (containerRect.right - 8) - imgRectAfter.right;
        }
    }

    var siblingAnimations = [];
    for (var j = 0; j < beforeData.length; j++) {
        var item = beforeData[j];
        var rectAfter = getElementReflowRect(item.el);
        if (!item.rect || !rectAfter) continue;

        var dx = item.rect.left - rectAfter.left;
        var dy = item.rect.top - rectAfter.top;

        // Для полноразмерных блочных элементов (параграфы p, div, h1-h6, списки, цитаты)
        // горизонтальный сдвиг строго 0, чтобы текст никогда не вылетал за границы статьи.
        // Перемещение происходит строго по вертикали (dy) из позиции под картинкой в бок от картинки.
        if (!containerRect || item.el.offsetWidth >= containerRect.width - 60 || /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL)$/i.test(item.el.tagName)) {
            dx = 0;
        } else if (Math.abs(dx) > 1) {
            if (rectAfter.left + dx < containerRect.left + 8) {
                dx = (containerRect.left + 8) - rectAfter.left;
            }
            if (rectAfter.right + dx > containerRect.right - 8) {
                dx = (containerRect.right - 8) - rectAfter.right;
            }
        }

        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            siblingAnimations.push({
                el: item.el,
                dx: dx,
                dy: dy
            });
        }
    }

    var imgMoved = Math.abs(imgDx) > 1 || Math.abs(imgDy) > 1;

    // Если ничего не сдвинулось, сразу вызываем колбэк
    if (!imgMoved && siblingAnimations.length === 0) {
        if (typeof updateOverlayPosition === 'function') {
            updateOverlayPosition();
        }
        if (typeof onComplete === 'function') {
            onComplete();
        }
        return;
    }

    // 4. INVERT: Перемещаем элементы обратно на их начальные визуальные координаты
    var animatedElements = [];

    if (imgMoved) {
        mediaTarget.style.willChange = 'transform';
        mediaTarget.style.transition = 'none';
        mediaTarget.style.transform = 'translate3d(' + imgDx + 'px, ' + imgDy + 'px, 0)';
        mediaTarget.setAttribute('data-wrap-animating', 'true');
        animatedElements.push(mediaTarget);
    }

    for (var k = 0; k < siblingAnimations.length; k++) {
        var sAnim = siblingAnimations[k];
        sAnim.el.style.willChange = 'transform';
        sAnim.el.style.transition = 'none';
        sAnim.el.style.transform = 'translate3d(' + sAnim.dx + 'px, ' + sAnim.dy + 'px, 0)';
        sAnim.el.setAttribute('data-wrap-animating', 'true');
        animatedElements.push(sAnim.el);
    }

    // Принудительный reflow для регистрации браузером начальных transform
    mediaTarget.getBoundingClientRect();

    var animFrameId = null;
    var cleanupTimeout = null;

    function cleanup() {
        if (animFrameId) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
        if (cleanupTimeout) {
            clearTimeout(cleanupTimeout);
            cleanupTimeout = null;
        }

        if (mediaTarget) {
            mediaTarget.style.transition = '';
            mediaTarget.style.transform = '';
            mediaTarget.style.willChange = '';
            mediaTarget.removeAttribute('data-wrap-animating');
            delete mediaTarget._wrapAnimCleanup;
            if (mediaTarget.getAttribute('style') === '') {
                mediaTarget.removeAttribute('style');
            }
        }

        if (alignWrap && alignWrap !== mediaTarget) {
            alignWrap.style.transition = '';
            alignWrap.style.transform = '';
            alignWrap.style.willChange = '';
            alignWrap.removeAttribute('data-wrap-animating');
            delete alignWrap._wrapAnimCleanup;
        }

        for (var m = 0; m < animatedElements.length; m++) {
            var el = animatedElements[m];
            if (el && el !== mediaTarget && el !== alignWrap) {
                el.style.transition = '';
                el.style.transform = '';
                el.style.willChange = '';
                el.removeAttribute('data-wrap-animating');
                delete el._wrapAnimCleanup;
                if (el.getAttribute('style') === '') {
                    el.removeAttribute('style');
                }
            }
        }

        if (typeof updateOverlayPosition === 'function') {
            updateOverlayPosition();
        }

        if (typeof onComplete === 'function') {
            var cb = onComplete;
            onComplete = null;
            cb();
        }
    }

    mediaTarget._wrapAnimCleanup = cleanup;
    alignWrap._wrapAnimCleanup = cleanup;
    for (var n = 0; n < animatedElements.length; n++) {
        animatedElements[n]._wrapAnimCleanup = cleanup;
    }

    // 5. PLAY: Плавно анимируем к естественным координатам translate3d(0, 0, 0)
    var duration = 380;
    var easing = 'cubic-bezier(0.16, 1, 0.3, 1)';

    requestAnimationFrame(function () {
        if (imgMoved) {
            mediaTarget.style.transition = 'transform ' + duration + 'ms ' + easing;
            mediaTarget.style.transform = 'translate3d(0, 0, 0)';
        }

        for (var p = 0; p < siblingAnimations.length; p++) {
            var target = siblingAnimations[p];
            var delay = Math.min(p * 25, 120);
            target.el.style.transition = 'transform ' + duration + 'ms ' + easing + ' ' + delay + 'ms';
            target.el.style.transform = 'translate3d(0, 0, 0)';
        }
    });

    // Синхронное слежение рамки оверлея за перемещающимся изображением
    var animStartTime = performance.now();
    var animTotalDuration = duration + Math.min(siblingAnimations.length * 25, 120) + 40;

    function trackOverlayLoop() {
        if (typeof updateOverlayPosition === 'function') {
            updateOverlayPosition();
        }
        if (performance.now() - animStartTime < animTotalDuration) {
            animFrameId = requestAnimationFrame(trackOverlayLoop);
        }
    }
    animFrameId = requestAnimationFrame(trackOverlayLoop);

    cleanupTimeout = setTimeout(cleanup, animTotalDuration);
}

function applyMediaAlignment(alignWrap, align, animate, onComplete) {
    if (!alignWrap) return;

    if (animate === true) {
        animateMediaAlignment(alignWrap, align, onComplete);
    } else {
        applyAlignmentStylesDirect(alignWrap, align);
        if (typeof updateOverlayPosition === 'function') {
            updateOverlayPosition();
        }
        if (typeof onComplete === 'function') {
            onComplete();
        }
    }
}
window.applyMediaAlignment = applyMediaAlignment;

function wrapExistingEditorImages() {
    var ve = document.getElementById('contentVisual');
    if (!ve || ve.style.display === 'none') return;

    // Сначала удаляем все старые элементы управления, если они вдруг есть
    var legacyElements = ve.querySelectorAll('.image-toolbar, .image-align-dropdown, .image-size-indicator, .image-resize-handle, .blog-image-overlay');
    legacyElements.forEach(function (el) {
        el.parentNode.removeChild(el);
    });

    // Обрабатываем галереи отдельно
    var galleries = ve.querySelectorAll('.image-gallery');
    galleries.forEach(function (gallery) {
        var wrap = gallery.closest('.blog-image-wrap');
        var alignWrap = gallery.closest('.blog-image-align-wrap');

        // Если галерея не обёрнута, оборачиваем её
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'blog-image-wrap';
            wrap.setAttribute('data-media-type', 'gallery');
            gallery.parentNode.insertBefore(wrap, gallery);
            wrap.appendChild(gallery);
        } else {
            wrap.setAttribute('data-media-type', 'gallery');
        }

        wrap.style.position = 'relative';
        wrap.style.display = 'inline-block';
        wrap.style.maxWidth = '100%';
        wrap.style.verticalAlign = 'top';
        wrap.style.textAlign = 'center';

        if (!alignWrap) {
            alignWrap = document.createElement('div');
            alignWrap.className = 'blog-image-align-wrap';
            alignWrap.setAttribute('data-image-id', 'gallery-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9));
            wrap.parentNode.insertBefore(alignWrap, wrap);
            alignWrap.appendChild(wrap);
            applyMediaAlignment(alignWrap, 'left');
        } else {
            var currentAlign = getMediaAlignment(alignWrap);
            applyMediaAlignment(alignWrap, currentAlign);
        }
    });

    var imgs = ve.querySelectorAll('img.blog-image, img[src], video, audio, iframe, pre.code-block, a.custom-blog-btn');
    for (var i = 0; i < imgs.length; i++) {
        var img = imgs[i];

        // Пропускаем изображения внутри галерей
        if (img.closest('.image-gallery')) {
            continue;
        }

        // Пропускаем, если элемент является частью каких-то других управляющих структур
        if (img.closest('.image-toolbar') || img.closest('.image-align-dropdown') || img.closest('.editor-context-menu')) {
            continue;
        }

        var isImg = img.tagName.toLowerCase() === 'img';
        var type = img.classList.contains('custom-blog-btn') ? 'button' : img.tagName.toLowerCase();

        var wrap = img.closest && img.closest('.blog-image-wrap');
        var alignWrap = img.closest && img.closest('.blog-image-align-wrap');

        // 1. Если нет wrap, создаем его
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'blog-image-wrap';
            if (type !== 'img') {
                wrap.setAttribute('data-media-type', type);
            }
            img.parentNode.insertBefore(wrap, img);
            wrap.appendChild(img);
        } else {
            // Если wrap есть, но нет типа медиа
            if (type !== 'img' && !wrap.hasAttribute('data-media-type')) {
                wrap.setAttribute('data-media-type', type);
            }
        }
        wrap.style.position = 'relative';
        wrap.style.display = 'inline-block';
        wrap.style.maxWidth = '100%';
        wrap.style.verticalAlign = 'top';
        wrap.style.textAlign = 'center';

        // 2. Если нет alignWrap, создаем его
        if (!alignWrap) {
            alignWrap = document.createElement('div');
            alignWrap.className = 'blog-image-align-wrap';
            alignWrap.setAttribute('data-image-id', type + '-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9));
            wrap.parentNode.insertBefore(alignWrap, wrap);
            alignWrap.appendChild(wrap);
            applyMediaAlignment(alignWrap, 'left');
        } else {
            var currentAlign = getMediaAlignment(alignWrap);
            applyMediaAlignment(alignWrap, currentAlign);
        }

        if (type === 'img') {
            img.style.display = 'block';
            img.style.maxWidth = '100%';
            if (!img.style.height || img.style.height === 'initial') {
                img.style.height = 'auto';
            }
            img.style.margin = '0';
            if (img.classList.contains('no-radius')) {
                img.style.borderRadius = '0px';
            } else {
                img.style.borderRadius = '8px';
            }
        } else if (type === 'video') {
            img.style.display = 'block';
            img.style.maxWidth = '100%';
            img.style.height = 'auto';
        }

        if (type === 'pre' || type === 'button') {
            img.setAttribute('contenteditable', 'false');
            if (type === 'pre') {
                updateCodeBlockBadgeScroll(img);
            }
        }
    }
}

var activeTarget = null; // Текущий активный медиа-блок .blog-image-wrap
var isResizingMedia = false;
var startX, startY, startWidth, startHeight;
var currentHandle = null;

function showGlobalMediaOverlay(mediaWrap) {
    if (editorMode !== 'visual') return;
    if (!mediaWrap || typeof mediaWrap.closest !== 'function') return;

    // Пока видео развёрнуто на весь экран, редакторский оверлей не нужен:
    // родительская обёртка в этот момент может иметь нулевой размер.
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
    if (fsEl && (mediaWrap === fsEl || (mediaWrap.contains && mediaWrap.contains(fsEl)))) {
        hideGlobalMediaOverlay();
        return;
    }

    activeTarget = mediaWrap;

    var overlay = document.getElementById('editorGlobalMediaOverlay');
    if (!overlay) {
        initGlobalMediaOverlayDOM();
        overlay = document.getElementById('editorGlobalMediaOverlay');
    }

    overlay.style.display = 'block';
    updateOverlayPosition();

    // updateOverlayPosition мог скрыть оверлей (например, при нулевом размере
    // обёртки во время перехода в полноэкранный режим и обратно).
    if (!activeTarget || activeTarget !== mediaWrap) return;

    var innerMedia = mediaWrap.querySelector('img, video, audio, iframe, .blog-file-button, .blog-ascii-art, pre.code-block, a.custom-blog-btn, .image-gallery');
    var isImg = innerMedia && innerMedia.tagName.toLowerCase() === 'img';
    var isFile = innerMedia && innerMedia.classList.contains('blog-file-button');
    var isAscii = innerMedia && innerMedia.classList.contains('blog-ascii-art');
    var isCode = innerMedia && innerMedia.tagName.toLowerCase() === 'pre';
    var isBtn = innerMedia && innerMedia.classList.contains('custom-blog-btn');
    var isGallery = innerMedia && innerMedia.classList.contains('image-gallery');
    var isGrid = activeTarget.closest ? activeTarget.closest('.grid-container') !== null : false;

    var editBtn = overlay.querySelector('.image-toolbar-btn[data-action="edit"]');
    var resizeBtn = overlay.querySelector('.image-toolbar-btn[data-action="resize"]');
    var sizeIndicator = overlay.querySelector('.image-size-indicator');
    var resizeHandles = overlay.querySelectorAll('.image-resize-handle');

    // Для галереи показываем только редактирование первого изображения
    if (editBtn) editBtn.style.display = (isImg || isAscii || isCode || isBtn || isGallery) ? 'flex' : 'none';
    if (resizeBtn) resizeBtn.style.display = (isFile || isAscii || isCode || isGrid || isBtn) ? 'none' : 'flex';
    if (sizeIndicator) sizeIndicator.style.display = (isFile || isAscii || isCode || isGrid || isBtn) ? 'none' : 'block';
    resizeHandles.forEach(h => h.style.display = (isFile || isAscii || isCode || isGrid || isBtn) ? 'none' : 'block');

    var alignWrap = mediaWrap.closest('.blog-image-align-wrap');
    var align = getMediaAlignment(alignWrap);
    overlay.querySelectorAll('.image-align-option').forEach(function (opt) {
        if (opt.getAttribute('data-align') === align) {
            opt.classList.add('active');
        } else {
            opt.classList.remove('active');
        }
    });

    var dropdown = overlay.querySelector('.image-align-dropdown');
    if (dropdown) {
        dropdown.style.display = 'none';
        dropdown.classList.remove('show');
    }
    var alignBtn = overlay.querySelector('.image-toolbar-btn[data-action="align"]');
    if (alignBtn) alignBtn.classList.remove('active');
}

function hideGlobalMediaOverlay() {
    var overlay = document.getElementById('editorGlobalMediaOverlay');
    if (overlay) {
        overlay.style.display = 'none';
        var dropdown = overlay.querySelector('.image-align-dropdown');
        if (dropdown) {
            dropdown.style.display = 'none';
            dropdown.classList.remove('show');
        }
        var alignBtn = overlay.querySelector('.image-toolbar-btn[data-action="align"]');
        if (alignBtn) alignBtn.classList.remove('active');
    }
    activeTarget = null;
}

function updateOverlayPosition() {
    var overlay = document.getElementById('editorGlobalMediaOverlay');
    if (!overlay || overlay.style.display === 'none' || !activeTarget) return;

    var rect = activeTarget.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0 || !document.body.contains(activeTarget)) {
        hideGlobalMediaOverlay();
        return;
    }

    overlay.style.left = (rect.left + window.scrollX) + 'px';
    overlay.style.top = (rect.top + window.scrollY) + 'px';
    overlay.style.width = rect.width + 'px';
    overlay.style.height = rect.height + 'px';

    var innerMedia = activeTarget.querySelector('img, video, audio, iframe, .blog-file-button, .blog-ascii-art, .image-gallery');
    var sizeIndicator = overlay.querySelector('.image-size-indicator');

    if (innerMedia && sizeIndicator) {
        // Для галереи берём размер самой галереи, а не первого изображения
        var isGallery = innerMedia.classList && innerMedia.classList.contains('image-gallery');
        var w, h;

        if (isGallery) {
            w = innerMedia.offsetWidth;
            h = innerMedia.offsetHeight;
        } else {
            var sizingMedia = (innerMedia.closest && innerMedia.closest('.np-media-player')) || innerMedia;
            w = sizingMedia.offsetWidth;
            h = sizingMedia.offsetHeight;
        }

        if (innerMedia.classList.contains('blog-file-button') || innerMedia.classList.contains('blog-ascii-art')) {
            sizeIndicator.style.display = 'none';
        } else if (w && h) {
            sizeIndicator.textContent = w + ' × ' + h + ' px';
            sizeIndicator.style.display = 'block';
        } else if (w) {
            sizeIndicator.textContent = w + ' px';
            sizeIndicator.style.display = 'block';
        } else {
            sizeIndicator.style.display = 'none';
        }
    }
}

async function showImageResizeDialog(img) {
    var isGallery = img.classList && img.classList.contains('image-gallery');
    var playerWrap = !isGallery && img.closest ? img.closest('.np-media-player') : null;
    var currentWidth = (playerWrap ? playerWrap.offsetWidth : img.offsetWidth) || (img.naturalWidth || img.videoWidth || 0);
    var isAudio = img.tagName.toLowerCase() === 'audio';
    var isVideo = img.tagName.toLowerCase() === 'video';
    var label = isGallery ? 'галереи' : (isAudio ? 'плеера аудио' : (isVideo ? 'плеера видео' : 'изображения'));

    var newWidth = await showPrompt('Введите новую ширину ' + label + ' (в пикселях):', currentWidth, 'Размер ' + label);
    if (newWidth && !isNaN(newWidth) && newWidth > 0) {
        newWidth = parseInt(newWidth);
        const maxLimit = window.editorContentWidth || 920;
        if (newWidth > maxLimit) {
            newWidth = maxLimit;
        }

        if (isGallery) {
            // Для галереи изменяем размер самой галереи
            img.style.width = newWidth + 'px';
            img.style.maxWidth = '100%';

            // И обновляем размер всех изображений внутри
            var galleryImages = img.querySelectorAll('img');
            galleryImages.forEach(function (image) {
                image.style.width = '100%';
                image.style.height = 'auto';
            });
        } else if (playerWrap) {
            // Кастомный плеер масштабируется как единый блок, а ширина сохраняется
            // на самом медиа-элементе для последующей загрузки и публикации.
            playerWrap.style.width = newWidth + 'px';
            playerWrap.style.maxWidth = '100%';
            img.style.width = newWidth + 'px';
            img.style.maxWidth = '100%';
            if (isVideo) img.style.height = 'auto';
        } else {
            img.style.width = newWidth + 'px';
            if (isAudio) {
                img.style.height = '';
            } else {
                img.style.height = 'auto';
            }
        }
        updateOverlayPosition();
    }
}

function initGlobalMediaOverlayDOM() {
    if (document.getElementById('editorGlobalMediaOverlay')) return;

    var overlay = document.createElement('div');
    overlay.id = 'editorGlobalMediaOverlay';
    overlay.className = 'editor-global-media-overlay';
    overlay.style.cssText = 'display: none; position: absolute; pointer-events: none; z-index: 990;';

    var tFloatLeft = (typeof window.t === 'function') ? window.t('toolbar.align_float_left', 'Обтекание слева') : 'Обтекание слева';
    var tFloatRight = (typeof window.t === 'function') ? window.t('toolbar.align_float_right', 'Обтекание справа') : 'Обтекание справа';
    var tCenter = (typeof window.t === 'function') ? window.t('toolbar.align_center', 'По центру') : 'По центру';
    var tLeft = (typeof window.t === 'function') ? window.t('toolbar.align_left', 'По левому краю') : 'По левому краю';
    var tRight = (typeof window.t === 'function') ? window.t('toolbar.align_right', 'По правому краю') : 'По правому краю';

    overlay.innerHTML =
        '<div class="media-overlay-outline" style="position: absolute; top: 0; left: 0; right: 0; bottom: 0; box-shadow: 0 0 0 2px var(--primary-color, #4CAF50); pointer-events: none; border-radius: 8px;"></div>' +
        '<div class="image-toolbar" style="position: absolute; top: 8px; right: 8px; display: flex; gap: 4px; background: rgba(0, 0, 0, 0.75); padding: 6px; border-radius: 10px; z-index: 10; pointer-events: auto;">' +
        '    <button type="button" class="image-toolbar-btn" data-action="align" title="Выравнивание">⚏</button>' +
        '    <button type="button" class="image-toolbar-btn" data-action="resize" title="Изменить размер">⇲</button>' +
        '    <button type="button" class="image-toolbar-btn" data-action="edit" title="Редактировать">✏️</button>' +
        '    <button type="button" class="image-toolbar-btn" data-action="delete" title="Удалить">🗑</button>' +
        '</div>' +
        '<div class="image-align-dropdown" style="position: absolute; top: 48px; right: 8px; background: rgba(0, 0, 0, 0.85); border-radius: 10px; padding: 6px; display: none; flex-direction: column; gap: 4px; min-width: 200px; box-shadow: 0 8px 24px rgba(0,0,0,0.3); z-index: 20; pointer-events: auto;">' +
        '    <button type="button" class="image-align-option" data-align="float-left" title="Картинка слева, текст справа"><span>◧</span> ' + tFloatLeft + '</button>' +
        '    <button type="button" class="image-align-option" data-align="float-right" title="Картинка справа, текст слева"><span>◨</span> ' + tFloatRight + '</button>' +
        '    <button type="button" class="image-align-option" data-align="center" title="По центру (без обтекания)"><span>≡</span> ' + tCenter + '</button>' +
        '    <button type="button" class="image-align-option" data-align="left" title="По левому краю (без обтекания)"><span>◄</span> ' + tLeft + '</button>' +
        '    <button type="button" class="image-align-option" data-align="right" title="По правому краю (без обтекания)"><span>►</span> ' + tRight + '</button>' +
        '</div>' +
        '<div class="image-size-indicator" style="position: absolute; bottom: 8px; left: 8px; background: rgba(0, 0, 0, 0.75); color: #fff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-family: monospace; pointer-events: none;"></div>' +
        '<div class="image-resize-handle bottom-right" style="position: absolute; width: 12px; height: 12px; background: var(--primary-color, #4CAF50); border: 2px solid #fff; border-radius: 50%; cursor: nwse-resize; z-index: 11; bottom: -6px; right: -6px; pointer-events: auto;"></div>' +
        '<div class="image-resize-handle bottom-left" style="position: absolute; width: 12px; height: 12px; background: var(--primary-color, #4CAF50); border: 2px solid #fff; border-radius: 50%; cursor: nesw-resize; z-index: 11; bottom: -6px; left: -6px; pointer-events: auto;"></div>';

    document.body.appendChild(overlay);

    overlay.addEventListener('mousedown', function (e) {
        var handle = e.target.closest('.image-resize-handle');
        if (!handle) return;

        e.preventDefault();
        e.stopPropagation();

        isResizingMedia = true;
        currentHandle = handle;

        var innerMedia = activeTarget ? activeTarget.querySelector('img, video, audio, iframe') : null;
        if (!innerMedia) return;

        var sizingStartTarget = (innerMedia.closest && innerMedia.closest('.np-media-player')) || innerMedia;
        startX = e.clientX;
        startY = e.clientY;
        startWidth = sizingStartTarget.offsetWidth;
        startHeight = sizingStartTarget.offsetHeight;

        overlay.classList.add('selected');
        document.body.style.cursor = handle.classList.contains('bottom-right') ? 'nwse-resize' : 'nesw-resize';
    });

    overlay.addEventListener('click', function (e) {
        var toolbarBtn = e.target.closest('.image-toolbar-btn');
        if (toolbarBtn) {
            e.preventDefault();
            e.stopPropagation();

            var action = toolbarBtn.getAttribute('data-action');
            var dropdown = overlay.querySelector('.image-align-dropdown');

            if (action === 'align') {
                if (dropdown) {
                    var isOpen = dropdown.classList.contains('show') || dropdown.style.display === 'flex';
                    if (isOpen) {
                        dropdown.style.display = 'none';
                        dropdown.classList.remove('show');
                        toolbarBtn.classList.remove('active');
                    } else {
                        dropdown.style.display = 'flex';
                        dropdown.classList.add('show');
                        toolbarBtn.classList.add('active');

                        var dRect = dropdown.getBoundingClientRect();
                        if (dRect.left < 8) {
                            dropdown.style.left = '8px';
                            dropdown.style.right = 'auto';
                        } else {
                            dropdown.style.left = 'auto';
                            dropdown.style.right = '8px';
                        }
                    }
                }
            } else if (action === 'resize') {
                var innerMedia = activeTarget ? activeTarget.querySelector('img, video, audio, iframe, .image-gallery') : null;
                if (innerMedia) {
                    showImageResizeDialog(innerMedia);
                }
            } else if (action === 'edit') {
                var gallery = activeTarget ? activeTarget.querySelector('.image-gallery') : null;
                var img = null;

                if (gallery) {
                    // Для галереи редактируем первое видимое изображение
                    img = gallery.querySelector('img[style*="display: block"], img:not([style*="display: none"])');
                    if (!img) {
                        // Если нет видимого, берём первое
                        img = gallery.querySelector('img');
                    }
                } else {
                    img = activeTarget ? activeTarget.querySelector('img') : null;
                }

                var ascii = activeTarget ? activeTarget.querySelector('.blog-ascii-wrap') : null;
                var codeBlock = activeTarget ? activeTarget.querySelector('pre.code-block') : null;
                var customBtn = activeTarget ? activeTarget.querySelector('a.custom-blog-btn') : null;

                if (img) {
                    openImageEditorModal(img);
                } else if (ascii) {
                    openAsciiDrawer(ascii);
                } else if (codeBlock) {
                    openEditCodeBlockDialog(codeBlock);
                } else if (customBtn) {
                    openEditCustomButtonDialog(customBtn);
                }
            } else if (action === 'delete') {
                var innerMedia = activeTarget ? activeTarget.querySelector('img, video, audio, iframe, .blog-file-button, .blog-ascii-art, pre.code-block, a.custom-blog-btn, .image-gallery') : null;
                var isImg = innerMedia && innerMedia.tagName.toLowerCase() === 'img';
                var isVideo = innerMedia && innerMedia.tagName.toLowerCase() === 'video';
                var isIframe = innerMedia && innerMedia.tagName.toLowerCase() === 'iframe';
                var isFile = innerMedia && innerMedia.classList.contains('blog-file-button');
                var isAscii = innerMedia && innerMedia.classList.contains('blog-ascii-art');
                var isCode = innerMedia && innerMedia.tagName.toLowerCase() === 'pre';
                var isCustomBtn = innerMedia && innerMedia.classList.contains('custom-blog-btn');
                var isGallery = innerMedia && innerMedia.classList.contains('image-gallery');
                var label = isGallery ? 'галерею' : (isImg ? 'изображение' : (isVideo || isIframe ? 'видео' : (isFile ? 'файл' : (isAscii ? 'ASCII-арт' : (isCode ? 'блок кода' : (isCustomBtn ? 'кнопку со ссылкой' : 'аудио'))))));

                var targetToDelete = activeTarget;

                showConfirm('Удалить это ' + label + '?').then(result => {
                    if (!result) return;
                    if (targetToDelete) {
                        var alignWrap = targetToDelete.closest('.blog-image-align-wrap');
                        if (alignWrap) {
                            alignWrap.parentNode.removeChild(alignWrap);
                        } else {
                            targetToDelete.parentNode.removeChild(targetToDelete);
                        }
                        hideGlobalMediaOverlay();
                        saveToHistory();
                    }
                });
            }
            return;
        }

        var alignOption = e.target.closest('.image-align-option');
        if (alignOption) {
            e.preventDefault();
            e.stopPropagation();

            var align = alignOption.getAttribute('data-align');
            var alignWrap = activeTarget ? activeTarget.closest('.blog-image-align-wrap') : null;
            if (alignWrap) {
                overlay.querySelectorAll('.image-align-option').forEach(function (opt) {
                    opt.classList.remove('active');
                });
                alignOption.classList.add('active');

                var dropdown = overlay.querySelector('.image-align-dropdown');
                if (dropdown) {
                    dropdown.style.display = 'none';
                    dropdown.classList.remove('show');
                }
                var alignBtn = overlay.querySelector('.image-toolbar-btn[data-action="align"]');
                if (alignBtn) alignBtn.classList.remove('active');

                applyMediaAlignment(alignWrap, align, true, function () {
                    if (typeof saveToHistory === 'function') {
                        saveToHistory();
                    }
                    if (typeof markEditorDirty === 'function') {
                        markEditorDirty();
                    }
                });
            }
        }
    });
}

var activeSpoilerOverlayTarget = null;

function initGlobalSpoilerOverlayDOM() {
    if (document.getElementById('editorGlobalSpoilerOverlay')) return;

    var overlay = document.createElement('div');
    overlay.id = 'editorGlobalSpoilerOverlay';
    overlay.className = 'editor-global-spoiler-overlay';
    overlay.style.cssText = 'display: none; position: absolute; pointer-events: none; z-index: 991;';

    var deleteTitle = window.t ? window.t('common.delete', 'Удалить') : 'Удалить';
    overlay.innerHTML =
        '<div class="spoiler-overlay-outline"></div>' +
        '<div class="image-toolbar spoiler-toolbar">' +
        '    <button type="button" class="image-toolbar-btn" data-action="delete" title="' + deleteTitle + '" aria-label="' + deleteTitle + '">🗑</button>' +
        '</div>';

    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
        var btn = e.target.closest('.image-toolbar-btn[data-action="delete"]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();

        var target = activeSpoilerOverlayTarget;
        if (!target || !target.parentNode) return;

        var confirmMsg = window.t
            ? window.t('notifications.spoiler_delete_confirm', 'Удалить сворачиваемый блок?')
            : 'Удалить сворачиваемый блок?';
        showConfirm(confirmMsg).then(function (result) {
            if (!result) return;
            if (target.parentNode) target.parentNode.removeChild(target);
            hideGlobalSpoilerOverlay();

            var ve = document.getElementById('contentVisual');
            if (ve) {
                if (window.VisualEngine && typeof window.VisualEngine.normalizeDOM === 'function') {
                    window.VisualEngine.normalizeDOM(ve);
                }
                ve.dispatchEvent(new Event('input', { bubbles: true }));
            }
            if (typeof saveToHistory === 'function') saveToHistory();
            if (typeof markEditorDirty === 'function') markEditorDirty();
        });
    });
}

function showGlobalSpoilerOverlay(spoilerEl) {
    if (editorMode !== 'visual' || !spoilerEl) return;
    initGlobalSpoilerOverlayDOM();
    activeSpoilerOverlayTarget = spoilerEl;
    var overlay = document.getElementById('editorGlobalSpoilerOverlay');
    if (!overlay) return;
    overlay.style.display = 'block';
    updateGlobalSpoilerOverlayPosition();
}

function hideGlobalSpoilerOverlay() {
    var overlay = document.getElementById('editorGlobalSpoilerOverlay');
    if (overlay) overlay.style.display = 'none';
    activeSpoilerOverlayTarget = null;
}

function updateGlobalSpoilerOverlayPosition() {
    var overlay = document.getElementById('editorGlobalSpoilerOverlay');
    if (!overlay || overlay.style.display === 'none' || !activeSpoilerOverlayTarget) return;
    if (!document.body.contains(activeSpoilerOverlayTarget)) {
        hideGlobalSpoilerOverlay();
        return;
    }
    var rect = activeSpoilerOverlayTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
        hideGlobalSpoilerOverlay();
        return;
    }
    overlay.style.left = (rect.left + window.scrollX) + 'px';
    overlay.style.top = (rect.top + window.scrollY) + 'px';
    overlay.style.width = rect.width + 'px';
    overlay.style.height = rect.height + 'px';
}

window.hideGlobalSpoilerOverlay = hideGlobalSpoilerOverlay;
window.updateGlobalSpoilerOverlayPosition = updateGlobalSpoilerOverlayPosition;

function initImageAlignmentHandlers() {
    var ve = document.getElementById('contentVisual');
    if (!ve) return;

    initGlobalMediaOverlayDOM();
    initGlobalSpoilerOverlayDOM();

    ve.addEventListener('mouseover', function (e) {
        if (editorMode !== 'visual' || isResizingMedia) return;
        var mediaWrap = e.target.closest('.blog-image-wrap');
        if (!mediaWrap) {
            var fileBtn = e.target.closest('.blog-file-button');
            if (fileBtn) {
                // Если это старая структура файла без .blog-image-wrap,
                // используем родительский div или саму кнопку как цель
                mediaWrap = fileBtn.closest('div[style*="display: block"]') || fileBtn;
            }
        }
        if (mediaWrap) {
            showGlobalMediaOverlay(mediaWrap);
            hideGlobalSpoilerOverlay();
            return;
        }
        var spoilerBlock = e.target.closest && e.target.closest('.spoiler-block');
        if (spoilerBlock && ve.contains(spoilerBlock)) {
            showGlobalSpoilerOverlay(spoilerBlock);
        }
    });

    ve.addEventListener('click', function (e) {
        if (editorMode !== 'visual') return;

        // Предотвращаем переход по ссылкам и скачивание файлов при редактировании
        const clickedLink = e.target.closest('a');
        if (clickedLink) {
            e.preventDefault();
        }

        var mediaWrap = e.target.closest('.blog-image-wrap');
        if (!mediaWrap) {
            var fileBtn = e.target.closest('.blog-file-button');
            if (fileBtn) {
                mediaWrap = fileBtn.closest('div[style*="display: block"]') || fileBtn;
            }
        }
        if (mediaWrap) {
            showGlobalMediaOverlay(mediaWrap);
            hideGlobalSpoilerOverlay();
            return;
        }
        var spoilerBlock = e.target.closest && e.target.closest('.spoiler-block');
        if (spoilerBlock && ve.contains(spoilerBlock)) {
            showGlobalSpoilerOverlay(spoilerBlock);
        }
    });

    ve.addEventListener('toggle', function (e) {
        if (e.target && e.target.classList && e.target.classList.contains('spoiler-block')) {
            updateGlobalSpoilerOverlayPosition();
        }
    }, true);
}

document.addEventListener('mousemove', function (e) {
    if (editorMode !== 'visual') {
        hideGlobalSpoilerOverlay();
        return;
    }
    var overlay = document.getElementById('editorGlobalSpoilerOverlay');
    if (!overlay || overlay.style.display === 'none') return;

    var target = e.target;
    var insideActive = activeSpoilerOverlayTarget && activeSpoilerOverlayTarget.contains(target);
    var insideOverlay = overlay.contains(target);
    if (!insideActive && !insideOverlay) {
        var newSpoiler = target && target.closest ? target.closest('.spoiler-block') : null;
        if (newSpoiler) {
            showGlobalSpoilerOverlay(newSpoiler);
        } else {
            hideGlobalSpoilerOverlay();
        }
    }
});

window.addEventListener('scroll', updateGlobalSpoilerOverlayPosition, { capture: true, passive: true });
window.addEventListener('resize', updateGlobalSpoilerOverlayPosition);

document.addEventListener('mousemove', function (e) {
    if (isResizingMedia && activeTarget) {
        var innerMedia = activeTarget.querySelector('img, video, audio, iframe, .image-gallery');
        if (!innerMedia) return;

        e.preventDefault();

        var deltaX = e.clientX - startX;
        var deltaY = e.clientY - startY;

        if (currentHandle.classList.contains('bottom-left')) {
            deltaX = -deltaX;
        }

        var isGallery = innerMedia.classList && innerMedia.classList.contains('image-gallery');
        var isAudio = innerMedia.tagName.toLowerCase() === 'audio';
        var isIframe = innerMedia.tagName.toLowerCase() === 'iframe';
        var isVideo = innerMedia.tagName.toLowerCase() === 'video';
        var newWidth = startWidth + deltaX;

        const maxLimit = window.editorContentWidth || 920;
        if (newWidth > maxLimit) {
            newWidth = maxLimit;
        }

        if (newWidth > 50 && newWidth <= maxLimit) {
            if (isGallery) {
                // Для галереи изменяем размер самой галереи
                innerMedia.style.width = newWidth + 'px';
                innerMedia.style.maxWidth = '100%';

                // И обновляем размер всех изображений внутри
                var galleryImages = innerMedia.querySelectorAll('img');
                galleryImages.forEach(function (img) {
                    img.style.width = '100%';
                    img.style.height = 'auto';
                });
            } else {
                var resizePlayerWrap = innerMedia.closest ? innerMedia.closest('.np-media-player') : null;
                if (resizePlayerWrap) {
                    resizePlayerWrap.style.width = newWidth + 'px';
                    resizePlayerWrap.style.maxWidth = '100%';
                    innerMedia.style.width = newWidth + 'px';
                    innerMedia.style.maxWidth = '100%';
                    if (isVideo) innerMedia.style.height = 'auto';
                } else {
                    innerMedia.style.width = newWidth + 'px';
                    if (isAudio) {
                        innerMedia.style.height = '';
                    } else if (isIframe || isVideo) {
                        var aspectRatio = startHeight / startWidth;
                        var newHeight = newWidth * aspectRatio;
                        innerMedia.style.height = newHeight + 'px';
                    } else {
                        innerMedia.style.height = 'auto';
                    }
                }
            }
            updateOverlayPosition();
        }
    } else {
        if (editorMode !== 'visual') return;

        var overlay = document.getElementById('editorGlobalMediaOverlay');
        if (!overlay || overlay.style.display === 'none') return;

        var target = e.target;
        var insideActive = activeTarget && activeTarget.contains(target);
        var insideOverlay = overlay.contains(target);

        if (!insideActive && !insideOverlay) {
            var newMediaWrap = target && target.closest ? target.closest('.blog-image-wrap') : null;
            if (!newMediaWrap) {
                var fileBtn = target && target.closest ? target.closest('.blog-file-button') : null;
                if (fileBtn) {
                    newMediaWrap = fileBtn.closest('div[style*="display: block"]') || fileBtn;
                }
            }
            if (newMediaWrap) {
                showGlobalMediaOverlay(newMediaWrap);
            } else {
                var dropdown = overlay.querySelector('.image-align-dropdown');
                if (dropdown && dropdown.style.display === 'flex') {
                    return;
                }
                hideGlobalMediaOverlay();
            }
        }
    }
});

document.addEventListener('mouseup', function (e) {
    if (isResizingMedia) {
        isResizingMedia = false;
        document.body.style.cursor = '';
        var overlay = document.getElementById('editorGlobalMediaOverlay');
        if (overlay) overlay.classList.remove('selected');
        currentHandle = null;
    }
});

document.addEventListener('click', function (e) {
    if (editorMode !== 'visual') return;

    var overlay = document.getElementById('editorGlobalMediaOverlay');
    if (!overlay || overlay.style.display === 'none') return;

    var target = e.target;
    var insideActive = activeTarget && activeTarget.contains(target);
    var insideOverlay = overlay.contains(target);

    if (!insideActive && !insideOverlay) {
        hideGlobalMediaOverlay();
    }
});

window.addEventListener('scroll', updateOverlayPosition, { capture: true, passive: true });
window.addEventListener('resize', updateOverlayPosition);

// Фиксация плашки с названием языка в блоках кода (.code-block) при скролле внутри редактора
function updateCodeBlockBadgeScroll(el) {
    if (!el) return;
    el.style.setProperty('--code-scroll-x', el.scrollLeft + 'px');
    el.style.setProperty('--code-scroll-y', el.scrollTop + 'px');
}

window.addEventListener('scroll', function (e) {
    var target = e.target;
    if (target && target.classList && target.classList.contains('code-block')) {
        updateCodeBlockBadgeScroll(target);
    }
}, { capture: true, passive: true });

initImageAlignmentHandlers();

(function preventEnterInsideImageBlock() {
    var ve = document.getElementById('contentVisual');
    if (!ve) return;
    ve.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || editorMode !== 'visual') return;
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var node = sel.anchorNode;
        if (!node || !ve.contains(node)) return;
        var alignWrap = node.nodeType === Node.ELEMENT_NODE ? node.closest('.blog-image-align-wrap') : (node.parentElement && node.parentElement.closest('.blog-image-align-wrap'));
        if (!alignWrap) return;
        e.preventDefault();
        var emptyP = document.createElement('p');
        emptyP.innerHTML = '<br>';
        var next = alignWrap.nextSibling;
        var parent = alignWrap.parentNode;
        if (next) parent.insertBefore(emptyP, next);
        else parent.appendChild(emptyP);
        var range = document.createRange();
        range.setStart(emptyP, 0);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        if (typeof savedRange !== 'undefined') savedRange = range.cloneRange();
        ve.dispatchEvent(new Event('input', { bubbles: true }));
    });
})();

(function initEditorContextMenu() {
    var menu = document.getElementById('editorContextMenu');
    var contentVisual = document.getElementById('contentVisual');
    var contentTa = document.getElementById('content');
    var contextMenuImageTarget = null;
    if (!menu || !contentVisual) return;

    function hideMenu() {
        menu.classList.remove('is-open');
        contextMenuImageTarget = null;
    }
    function showMenu(x, y) {
        menu.style.left = x + 'px';
        menu.style.top = y + 'px';
        menu.classList.add('is-open');
        requestAnimationFrame(function () {
            var rect = menu.getBoundingClientRect();
            var w = window.innerWidth;
            var h = window.innerHeight;
            var left = parseFloat(menu.style.left);
            var top = parseFloat(menu.style.top);
            if (left + rect.width > w - 8) left = w - rect.width - 8;
            if (top + rect.height > h - 8) top = h - rect.height - 8;
            if (left < 8) left = 8;
            if (top < 8) top = 8;
            menu.style.left = left + 'px';
            menu.style.top = top + 'px';
        });
    }

    function onContextMenu(e) {
        var inEditor = e.target === contentVisual || contentVisual.contains(e.target) ||
            e.target === contentTa || contentTa.contains(e.target);
        if (!inEditor) return;
        e.preventDefault();
        e.stopPropagation();
        contextMenuImageTarget = null;

        // Скрываем кнопки таблицы по умолчанию
        var tableItems = menu.querySelectorAll('.table-context-item, .table-context-sep');
        tableItems.forEach(function (item) {
            item.style.display = 'none';
        });

        // Проверяем, находимся ли в таблице
        var tableRow = null;
        var tableCell = null;
        if (editorMode === 'visual' && contentVisual.contains(e.target)) {
            tableCell = e.target.closest('td, th');
            tableRow = e.target.closest('tr');
            if (tableRow && tableCell) {
                // Показываем кнопки таблицы
                tableItems.forEach(function (item) {
                    item.style.display = '';
                });
                // Сохраняем ссылку на строку и ячейку
                window.contextMenuTableRow = tableRow;
                window.contextMenuTableCell = tableCell;
            }

            var alignWrap = e.target.closest && e.target.closest('.blog-image-align-wrap');
            var imgWrap = e.target.closest && e.target.closest('.blog-image-wrap');
            var img = e.target.tagName === 'IMG' ? e.target : null;
            if (alignWrap) contextMenuImageTarget = alignWrap;
            else if (imgWrap) contextMenuImageTarget = imgWrap;
            else if (img && img.parentNode) contextMenuImageTarget = img.parentNode;
        }
        saveSelection();
        if (editorMode === 'code' && contentTa) {
            colorInsertStart = contentTa.selectionStart;
            colorInsertEnd = contentTa.selectionEnd;
        }
        showMenu(e.clientX, e.clientY);
    }

    contentVisual.addEventListener('contextmenu', onContextMenu);
    if (contentTa) contentTa.addEventListener('contextmenu', onContextMenu);

    // Обработчики для истории изменений с умной группировкой (как в MS Word)
    function handleInputHistory(inputType, data) {
        if (isRestoringHistory) return;
        const now = Date.now();
        let actionType = 'typing';

        if (inputType && inputType.startsWith('delete')) {
            actionType = 'deleting';
        } else if (inputType === 'insertFromPaste') {
            actionType = 'paste';
        }

        let startNewGroup = false;
        if (lastActionType !== actionType) {
            startNewGroup = true;
        } else if (cursorMoved) {
            startNewGroup = true;
            cursorMoved = false;
        } else if (now - lastActionTime > 1200) {
            startNewGroup = true;
        } else if (actionType === 'typing') {
            if (!data || data === ' ' || data === '\n' || data === '\r' || /[.,!?;:()\[\]{}"'+\-*/=<>#@$%^&~`|\\-]/.test(data)) {
                startNewGroup = true;
            }
        } else if (actionType === 'paste') {
            startNewGroup = true;
        }

        lastActionType = actionType;
        lastActionTime = now;

        const ve = document.getElementById('contentVisual');
        const ta = document.getElementById('content');
        if (!ve || !ta) return;

        const currentState = {
            visual: ve.innerHTML,
            code: ta.value,
            mode: editorMode,
            visualSelection: getSelectionOffsets(ve),
            codeSelection: { start: ta.selectionStart, end: ta.selectionEnd }
        };

        if (startNewGroup || historyIndex === -1) {
            historyStack = historyStack.slice(0, historyIndex + 1);
            historyStack.push(currentState);
            historyIndex++;

            while (historyStack.length > MAX_HISTORY_STATES) {
                historyStack.shift();
                historyIndex = Math.max(0, historyIndex - 1);
            }
        } else {
            historyStack[historyIndex] = currentState;
        }

        markEditorDirty();
        updateUndoRedoButtons();

        clearTimeout(historySaveTimeout);
        historySaveTimeout = setTimeout(() => {
            saveHistoryToFile();
        }, 1000);
    }

    const onCursorMove = function (e) {
        if (e.type === 'keyup') {
            const key = e.key;
            if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown' &&
                key !== 'Home' && key !== 'End' && key !== 'PageUp' && key !== 'PageDown') {
                return;
            }
        }
        cursorMoved = true;
    };

    contentVisual.addEventListener('keyup', onCursorMove);
    contentVisual.addEventListener('click', onCursorMove);
    if (contentTa) {
        contentTa.addEventListener('keyup', onCursorMove);
        contentTa.addEventListener('click', onCursorMove);
    }

    contentVisual.addEventListener('input', function (e) {
        const inputType = e.inputType || 'insertText';
        const data = e.data || '';
        handleInputHistory(inputType, data);
    });

    if (contentTa) {
        contentTa.addEventListener('input', function (e) {
            const inputType = e.inputType || 'insertText';
            const data = e.data || '';
            handleInputHistory(inputType, data);
        });
    }

    const onUndoRedoShortcut = function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) {
                redoEdit();
            } else {
                undoEdit();
            }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            redoEdit();
        }
    };

    contentVisual.addEventListener('keydown', onUndoRedoShortcut);
    if (contentTa) {
        contentTa.addEventListener('keydown', onUndoRedoShortcut);
    }


    menu.addEventListener('click', function (e) {
        var item = e.target.closest('.editor-context-item');
        if (!item || !item.dataset.cmd) return;
        e.preventDefault();
        e.stopPropagation();
        var cmd = item.dataset.cmd;
        if (cmd === 'paste' || cmd === 'copy' || cmd === 'cut' || cmd === 'delete') {
            if (cmd === 'delete' && contextMenuImageTarget && contextMenuImageTarget.parentNode) {
                contextMenuImageTarget.parentNode.removeChild(contextMenuImageTarget);
                contextMenuImageTarget = null;
            } else if (editorMode === 'visual') {
                contentVisual.focus();
                document.execCommand(cmd, false, null);
            } else {
                if (cmd === 'copy') document.execCommand('copy');
                if (cmd === 'cut') document.execCommand('cut');
                if (cmd === 'paste') document.execCommand('paste');
                if (cmd === 'delete' && contentTa) {
                    var start = colorInsertStart;
                    var end = colorInsertEnd;
                    contentTa.value = contentTa.value.substring(0, start) + contentTa.value.substring(end);
                    contentTa.focus();
                }
            }
        } else if (cmd === 'link') {
            addLink();
        } else if (cmd === 'image') {
            showImageUpload();
        } else if (cmd === 'list') {
            insertList();
        } else if (cmd === 'addRow') {
            addTableRow();
        } else if (cmd === 'deleteRow') {
            deleteTableRow();
        } else if (cmd === 'addColumn') {
            addTableColumn();
        } else if (cmd === 'deleteColumn') {
            deleteTableColumn();
        } else if (cmd === 'colorCell') {
            openCellColorDialog();
        } else if (cmd === 'deleteTable') {
            deleteTable();
        }
        hideMenu();
    });

    document.addEventListener('click', hideMenu);
    document.addEventListener('contextmenu', function (e) {
        if (!menu.contains(e.target)) hideMenu();
    });
})();

function insertImage(url, width, height, widthUnit, heightUnit, caption = '', noBorderRadius = false) {
    if (window.enableMarkdown && editorMode === 'code') {
        const mdImg = `![${caption || 'Изображение'}](${url})`;
        const ta = document.getElementById('content');
        const cursorPos = ta.selectionStart;
        ta.value = ta.value.substring(0, cursorPos) + mdImg + ta.value.substring(cursorPos);
        saveToHistory();
        closeImageDialog();
        return;
    }
    const radiusStyle = noBorderRadius ? 'border-radius: 0px !important;' : 'border-radius: 8px;';
    const imgStyle = `width: ${width}${widthUnit}; max-width: 100%; height: auto; display: block; margin: 0; ` +
        (height ? `height: ${height}${heightUnit};` : '') + radiusStyle;
    const classAttr = `blog-image${noBorderRadius ? ' no-radius' : ''}`;
    const imgTag = wrapImageWithHint(`<img src="${url}" style="${imgStyle}" class="${classAttr}">`, caption);

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const cursorPos = ta.selectionStart;
        ta.value = ta.value.substring(0, cursorPos) + imgTag + '\n' + ta.value.substring(cursorPos);
    } else {
        insertImageBlockAtCaret(imgTag);
    }
    saveToHistory();
    closeImageDialog();
}

function closeImageDialog() {
    if (window.Modal) {
        Modal.close('#imageUploadDialog');
    } else {
        const dlg = document.getElementById('imageUploadDialog');
        if (dlg) dlg.style.display = 'none';
    }
    document.getElementById('imageFile').value = '';
    document.getElementById('imageUrl').value = '';
    document.getElementById('imageCaption').value = '';
    document.getElementById('customWidth').value = '';
    document.getElementById('customHeight').value = '';
    document.getElementById('gridLayout').value = '';
    const noRadiusChk = document.getElementById('noBorderRadius');
    if (noRadiusChk) noRadiusChk.checked = localStorage.getItem('noBorderRadius') === 'true';
    const insertGalleryChk = document.getElementById('insertGallery');
    if (insertGalleryChk) insertGalleryChk.checked = false;
    const insertGalleryContainer = document.getElementById('insertGalleryContainer');
    if (insertGalleryContainer) {
        insertGalleryContainer.style.opacity = '1';
        insertGalleryContainer.style.pointerEvents = 'auto';
    }
    const fileRadio = document.querySelector('input[name="imageSource"][value="file"]');
    if (fileRadio) fileRadio.checked = true;
    document.querySelectorAll('input[name="imageSource"]').forEach(r => {
        r.closest('.modal-tab-btn')?.classList.toggle('is-active', r.value === 'file');
    });
    const fileUploadContainer = document.getElementById('fileUploadContainer');
    if (fileUploadContainer) fileUploadContainer.style.display = 'block';
    const imageGridPreviewContainer = document.getElementById('imageGridPreviewContainer');
    if (imageGridPreviewContainer) {
        imageGridPreviewContainer.style.display = 'none';
        imageGridPreviewContainer.innerHTML = '';
    }
    const urlContainer = document.getElementById('urlContainer');
    if (urlContainer) urlContainer.style.display = 'none';
    gridTileFiles = {};
    selectedImageFiles = [];
    const previewContainer = document.getElementById('imageFilesPreview');
    if (previewContainer) {
        previewContainer.style.display = 'none';
        previewContainer.innerHTML = '';
    }
    const dropzoneText = document.getElementById('imageDropzoneText');
    if (dropzoneText) {
        dropzoneText.textContent = 'Выберите изображения или перетащите их сюда';
    }
}

// Функции для работы с размером шрифта
function setFontSize(size) {
    if (!size) return;
    var sizeNum = parseInt(size, 10);
    if (isNaN(sizeNum) || sizeNum <= 0) return;
    var sizePx = sizeNum + 'px';

    if (editorMode === 'code') {
        var ta = document.getElementById('content');
        if (!ta) return;
        var start = (ta.selectionStart !== undefined && ta.selectionEnd > ta.selectionStart) ? ta.selectionStart : colorInsertStart;
        var end = (ta.selectionEnd !== undefined && ta.selectionEnd > ta.selectionStart) ? ta.selectionEnd : colorInsertEnd;
        var selectedText = ta.value.substring(start, end);
        if (selectedText) {
            var fontSpan = '<span style="font-size: ' + sizePx + ';">' + selectedText + '</span>';
            ta.value = ta.value.substring(0, start) + fontSpan + ta.value.substring(end);
            ta.selectionStart = start;
            ta.selectionEnd = start + fontSpan.length;
        } else {
            var fontSpan = '<span style="font-size: ' + sizePx + ';"></span>';
            ta.value = ta.value.substring(0, start) + fontSpan + ta.value.substring(start);
            ta.selectionStart = ta.selectionEnd = start + fontSpan.length - 7;
        }
        ta.focus();
        saveToHistory();
        return;
    }

    if (window.VisualEngine) {
        window.VisualEngine.applyInlineStyle('fontSize', sizePx);
    }

    var sizeBtn = document.getElementById('fontSizeBtn');
    if (sizeBtn) {
        sizeBtn.textContent = sizePx;
    }
}

function closeFontSizeDialog() {
    document.getElementById('fontSizeDialog').style.display = 'none';
    document.getElementById('customFontSize').value = '';
}

function setCustomFontSize() {
    const size = document.getElementById('customFontSize').value;
    if (size && size >= 8 && size <= 72) {
        setFontSize(size);
        closeFontSizeDialog();
    } else {
        showNotification('Пожалуйста, введите размер от 8 до 72 пикселей', 'warning');
    }
}

// Функции для работы с медиа
let isMediaDragDropInitialized = false;

function initMediaDragDrop() {
    if (isMediaDragDropInitialized) return;

    const videoDropzone = document.getElementById('videoDropzone');
    const audioDropzone = document.getElementById('audioDropzone');

    if (videoDropzone) {
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            videoDropzone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            }, false);
        });

        ['dragenter', 'dragover'].forEach(eventName => {
            videoDropzone.addEventListener(eventName, () => {
                videoDropzone.classList.add('drag-over');
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            videoDropzone.addEventListener(eventName, () => {
                videoDropzone.classList.remove('drag-over');
            }, false);
        });

        videoDropzone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files && files[0]) {
                uploadVideoFileDirect(files[0]);
            }
        }, false);
    }

    if (audioDropzone) {
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            audioDropzone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            }, false);
        });

        ['dragenter', 'dragover'].forEach(eventName => {
            audioDropzone.addEventListener(eventName, () => {
                audioDropzone.classList.add('drag-over');
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            audioDropzone.addEventListener(eventName, () => {
                audioDropzone.classList.remove('drag-over');
            }, false);
        });

        audioDropzone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files && files[0]) {
                uploadAudioFileDirect(files[0]);
            }
        }, false);
    }

    isMediaDragDropInitialized = true;
}

function uploadVideoFileDirect(file) {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
        showNotification('Пожалуйста, выберите видео файл', 'warning');
        return;
    }

    const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100 MB
    if (file.size > MAX_VIDEO_SIZE) {
        showNotification(`Видео файл слишком большой (${(file.size / 1024 / 1024).toFixed(1)} МБ). Максимальный размер: 100 МБ.`, 'error');
        return;
    }

    const filenameEl = document.getElementById('videoFileName');
    if (filenameEl) {
        filenameEl.textContent = `Загрузка: ${file.name}...`;
        filenameEl.style.display = 'block';
    }

    const formData = new FormData();
    formData.append('video', file);

    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const headers = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    fetch('/upload_video.php', {
        method: 'POST',
        headers: headers,
        body: formData
    })
        .then(async response => {
            const text = await response.text();
            let data;
            try {
                data = JSON.parse(text);
            } catch (e) {
                const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                throw new Error(clean || `HTTP ${response.status}`);
            }
            return data;
        })
        .then(data => {
            if (data.success) {
                showNotification('Видео файл успешно загружен', 'success');
                loadVideoFilesList();
                if (data.path) {
                    insertVideoFile(data.path, data.filename || file.name);
                }
            } else {
                showNotification('Ошибка: ' + (data.error || data.message || 'Не удалось загрузить видео'), 'error');
            }
            if (filenameEl) filenameEl.style.display = 'none';
        })
        .catch(error => {
            console.error('Ошибка:', error);
            showNotification('Ошибка загрузки видео: ' + error.message, 'error');
            if (filenameEl) filenameEl.style.display = 'none';
        });
}

function uploadAudioFileDirect(file) {
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
        showNotification('Пожалуйста, выберите аудио файл', 'warning');
        return;
    }

    const MAX_AUDIO_SIZE = 50 * 1024 * 1024; // 50 MB
    if (file.size > MAX_AUDIO_SIZE) {
        showNotification(`Аудио файл слишком большой (${(file.size / 1024 / 1024).toFixed(1)} МБ). Максимальный размер: 50 МБ.`, 'error');
        return;
    }

    const filenameEl = document.getElementById('audioFileName');
    if (filenameEl) {
        filenameEl.textContent = `Загрузка: ${file.name}...`;
        filenameEl.style.display = 'block';
    }

    const formData = new FormData();
    formData.append('audio', file);

    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const headers = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    fetch('/upload_audio.php', {
        method: 'POST',
        headers: headers,
        body: formData
    })
        .then(async response => {
            const text = await response.text();
            let data;
            try {
                data = JSON.parse(text);
            } catch (e) {
                const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                throw new Error(clean || `HTTP ${response.status}`);
            }
            return data;
        })
        .then(data => {
            if (data.success) {
                showNotification('Аудио файл успешно загружен', 'success');
                loadAudioFilesList();
                if (data.path) {
                    insertAudioFile(data.path, data.filename || file.name);
                }
            } else {
                showNotification('Ошибка: ' + (data.error || data.message || 'Не удалось загрузить аудио'), 'error');
            }
            if (filenameEl) filenameEl.style.display = 'none';
        })
        .catch(error => {
            console.error('Ошибка:', error);
            showNotification('Ошибка загрузки файла: ' + error.message, 'error');
            if (filenameEl) filenameEl.style.display = 'none';
        });
}

window.handleMediaFileChange = function (input, type) {
    if (input.files && input.files[0]) {
        if (type === 'video') {
            uploadVideoFileDirect(input.files[0]);
        } else if (type === 'audio') {
            uploadAudioFileDirect(input.files[0]);
        }
    }
    input.value = '';
};

let isMediaTabsInitialized = false;

function initMediaTabs() {
    if (isMediaTabsInitialized) return;
    const mediaTypeRadios = document.querySelectorAll('input[name="mediaType"]');
    mediaTypeRadios.forEach(radio => {
        radio.addEventListener('change', function () {
            document.querySelectorAll('input[name="mediaType"]').forEach(r => {
                r.closest('.modal-tab-btn')?.classList.toggle('is-active', r.checked);
            });
            const vUrlSec = document.getElementById('videoUrlSection');
            const vFileSec = document.getElementById('videoFileSection');
            const aMedSec = document.getElementById('audioMediaSection');
            const aStrSec = document.getElementById('audioStreamSection');
            if (vUrlSec) vUrlSec.style.display = 'none';
            if (vFileSec) vFileSec.style.display = 'none';
            if (aMedSec) aMedSec.style.display = 'none';
            if (aStrSec) aStrSec.style.display = 'none';

            if (this.value === 'video-url') {
                if (vUrlSec) vUrlSec.style.display = 'block';
            } else if (this.value === 'video-file') {
                if (vFileSec) vFileSec.style.display = 'block';
                loadVideoFilesList();
            } else if (this.value === 'audio') {
                if (aMedSec) aMedSec.style.display = 'block';
                loadAudioFilesList();
            } else if (this.value === 'audio-stream') {
                if (aStrSec) aStrSec.style.display = 'block';
            }
        });
    });
    isMediaTabsInitialized = true;
}

function showMediaDialog() {
    if (typeof editorMode !== 'undefined' && editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            window.mediaInsertStart = ta.selectionStart;
            window.mediaInsertEnd = ta.selectionEnd;
        }
    } else {
        if (window.VisualEngine && typeof window.VisualEngine.saveSelection === 'function') {
            window.VisualEngine.saveSelection();
        } else if (typeof saveSelection === 'function') {
            saveSelection();
        }
    }

    if (window.Modal) {
        Modal.open('#mediaDialog');
    } else {
        const dlg = document.getElementById('mediaDialog');
        if (dlg) dlg.style.display = 'block';
    }
    initMediaDragDrop();
    initMediaTabs();
}

function closeMediaDialog() {
    if (window.Modal) {
        Modal.close('#mediaDialog');
    } else {
        const dlg = document.getElementById('mediaDialog');
        if (dlg) dlg.style.display = 'none';
    }
    const mediaUrl = document.getElementById('mediaUrl');
    if (mediaUrl) mediaUrl.value = '';
    const videoFile = document.getElementById('videoFile');
    if (videoFile) videoFile.value = '';
    const audioFile = document.getElementById('audioFile');
    if (audioFile) audioFile.value = '';
    const audioStreamUrl = document.getElementById('audioStreamUrl');
    if (audioStreamUrl) audioStreamUrl.value = '';

    // Сбрасываем на видео URL
    const videoRadio = document.querySelector('input[name="mediaType"][value="video-url"]');
    if (videoRadio) videoRadio.checked = true;
    document.querySelectorAll('input[name="mediaType"]').forEach(r => {
        r.closest('.modal-tab-btn')?.classList.toggle('is-active', r.value === 'video-url');
    });
    const videoUrlSection = document.getElementById('videoUrlSection');
    if (videoUrlSection) videoUrlSection.style.display = 'block';
    const videoFileSection = document.getElementById('videoFileSection');
    if (videoFileSection) videoFileSection.style.display = 'none';
    const audioMediaSection = document.getElementById('audioMediaSection');
    if (audioMediaSection) audioMediaSection.style.display = 'none';
    const audioStreamSection = document.getElementById('audioStreamSection');
    if (audioStreamSection) audioStreamSection.style.display = 'none';

    const videoFileName = document.getElementById('videoFileName');
    if (videoFileName) {
        videoFileName.textContent = '';
        videoFileName.style.display = 'none';
    }
    const audioFileName = document.getElementById('audioFileName');
    if (audioFileName) {
        audioFileName.textContent = '';
        audioFileName.style.display = 'none';
    }
}

function insertMedia() {
    const checkedRadio = document.querySelector('input[name="mediaType"]:checked');
    const mediaType = checkedRadio ? checkedRadio.value : 'video-url';

    if (mediaType === 'video-url') {
        const urlInput = document.getElementById('mediaUrl');
        const url = urlInput ? urlInput.value.trim() : '';
        if (!url) {
            showNotification('Пожалуйста, введите URL видео', 'warning');
            return;
        }

        let embedCode = '';
        let mediaTagType = 'iframe';

        // Определяем тип медиа по URL
        if (url.includes('youtube.com') || url.includes('youtu.be')) {
            const youtubeId = extractYoutubeId(url);
            embedCode = `<iframe width="560" height="315" src="https://www.youtube.com/embed/${youtubeId}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
        } else if (url.includes('vimeo.com')) {
            const vimeoId = extractVimeoId(url);
            embedCode = `<iframe width="560" height="315" src="https://player.vimeo.com/video/${vimeoId}" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
        } else if (/\.(mp4|webm|ogg|ogv|mov|mkv)($|\?)/i.test(url)) {
            const ext = url.split(/[#?]/)[0].split('.').pop().toLowerCase();
            let mime = 'video/mp4';
            if (ext === 'webm') mime = 'video/webm';
            else if (ext === 'ogg' || ext === 'ogv') mime = 'video/ogg';
            else if (ext === 'mov') mime = 'video/quicktime';
            embedCode = `<video controls playsinline preload="metadata" style="width: 100%; min-width: 280px; max-width: 800px; height: auto; display: block; margin: 10px auto; border-radius: 8px;"><source src="${url}" type="${mime}">Ваш браузер не поддерживает видео элемент.</video>`;
            mediaTagType = 'video';
        } else {
            // Встраиваем как iframe
            embedCode = `<iframe width="560" height="315" src="${url}" frameborder="0" sandbox="allow-same-origin allow-scripts allow-popups" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
        }

        if (typeof editorMode !== 'undefined' && editorMode === 'code') {
            const ta = document.getElementById('content');
            if (ta) {
                const cursorPos = (typeof window.mediaInsertStart === 'number') ? window.mediaInsertStart : (ta.selectionStart !== undefined ? ta.selectionStart : ta.value.length);
                ta.value = ta.value.substring(0, cursorPos) + embedCode + '\n' + ta.value.substring(cursorPos);
            }
        } else {
            const wrapped = wrapMediaWithControls(embedCode, mediaTagType);
            if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
                window.VisualEngine.insertBlockMedia(wrapped);
            } else if (typeof insertImageBlockAtCaret === 'function') {
                insertImageBlockAtCaret(wrapped);
            } else if (typeof insertHtmlAtCaret === 'function') {
                insertHtmlAtCaret(wrapped);
            } else {
                const ve = document.getElementById('contentVisual');
                if (ve) ve.insertAdjacentHTML('beforeend', wrapped);
            }
        }

        if (typeof saveToHistory === 'function') saveToHistory();
        closeMediaDialog();
        showNotification('Видео добавлено в статью', 'success');
    } else if (mediaType === 'video-file') {
        const fileInput = document.getElementById('videoFile');
        if (fileInput && fileInput.files && fileInput.files[0]) {
            uploadVideoFileDirect(fileInput.files[0]);
        } else {
            showNotification('Пожалуйста, выберите видео файл для загрузки или нажмите «Вставить» напротив файла в списке', 'warning');
        }
    } else if (mediaType === 'audio') {
        const fileInput = document.getElementById('audioFile');
        if (fileInput && fileInput.files && fileInput.files[0]) {
            uploadAudioFileDirect(fileInput.files[0]);
        } else {
            showNotification('Пожалуйста, выберите аудио файл для загрузки или нажмите «Вставить» напротив файла в списке', 'warning');
        }
    } else if (mediaType === 'audio-stream') {
        const urlInput = document.getElementById('audioStreamUrl');
        const url = urlInput ? urlInput.value.trim() : '';
        if (!url) {
            showNotification('Пожалуйста, введите URL аудиопотока', 'warning');
            return;
        }

        const audioElement = `<audio controls preload="metadata" style="width: 100%; min-width: 280px; max-width: 600px; display: block; margin: 10px auto;"><source src="${url}">Ваш браузер не поддерживает аудио элемент.</audio>`;

        if (typeof editorMode !== 'undefined' && editorMode === 'code') {
            const ta = document.getElementById('content');
            if (ta) {
                const cursorPos = (typeof window.mediaInsertStart === 'number') ? window.mediaInsertStart : (ta.selectionStart !== undefined ? ta.selectionStart : ta.value.length);
                ta.value = ta.value.substring(0, cursorPos) + audioElement + '\n' + ta.value.substring(cursorPos);
            }
        } else {
            const wrapped = wrapMediaWithControls(audioElement, 'audio');
            if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
                window.VisualEngine.insertBlockMedia(wrapped);
            } else if (typeof insertImageBlockAtCaret === 'function') {
                insertImageBlockAtCaret(wrapped);
            } else if (typeof insertHtmlAtCaret === 'function') {
                insertHtmlAtCaret(wrapped);
            } else {
                const ve = document.getElementById('contentVisual');
                if (ve) ve.insertAdjacentHTML('beforeend', wrapped);
            }
        }

        if (typeof saveToHistory === 'function') saveToHistory();
        closeMediaDialog();
        showNotification('Аудиопоток добавлен в статью', 'success');
    }
}

function uploadAudioFile() {
    const fileInput = document.getElementById('audioFile');
    const file = fileInput ? fileInput.files[0] : null;

    if (!file) {
        showNotification('Пожалуйста, выберите аудио файл', 'warning');
        return;
    }

    uploadAudioFileDirect(file);
    fileInput.value = '';
}

function loadAudioFilesList() {
    const fetchAudios = (window.api && window.api.media)
        ? window.api.media.listAudio().then(files => ({ success: true, files }))
        : fetch('/get_audio_files.php').then(r => r.json());

    fetchAudios
        .then(data => {
            const list = document.getElementById('audioFilesList');
            if (!list) return;

            if (data.success && data.files && data.files.length > 0) {
                list.innerHTML = data.files.map(file => {
                    const safeName = (file.name || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const jsonPath = JSON.stringify(file.path || '');
                    const jsonName = JSON.stringify(file.name || '');
                    return `
                        <div style="padding: 10px 12px; margin-bottom: 8px; border: 1px solid var(--border-color); border-radius: 8px; display: flex; justify-content: space-between; align-items: center; transition: background 0.2s;" 
                             onmouseover="this.style.background='rgba(128,128,128,0.06)'" onmouseout="this.style.background='transparent'">
                            <div style="min-width: 0; flex: 1; padding-right: 10px; cursor: pointer;" onclick='insertAudioFile(${jsonPath}, ${jsonName})'>
                                <div style="color: var(--text-color); font-weight: 600; font-size: 14px; display: flex; align-items: center; gap: 6px; min-width: 0;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${safeName}</span></div>
                                <div style="color: var(--text-color); opacity: 0.6; font-size: 12px; margin-top: 2px;">${formatFileSize(file.size)}</div>
                            </div>
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <button type="button" class="modal-btn modal-btn-primary" style="padding: 5px 12px; font-size: 12px;" onclick='event.stopPropagation(); insertAudioFile(${jsonPath}, ${jsonName})'>
                                    Вставить
                                </button>
                                <button type="button" class="modal-btn modal-btn-danger" style="padding: 5px 10px; font-size: 12px;" onclick='event.stopPropagation(); deleteAudioFile(${jsonName})'>
                                    Удалить
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');
            } else {
                list.innerHTML = '<div style="color: var(--text-color); opacity: 0.6; padding: 10px; text-align: center;">Нет загруженных аудио файлов</div>';
            }
        })
        .catch(error => {
            console.error('Ошибка:', error);
            const list = document.getElementById('audioFilesList');
            if (list) list.innerHTML = '<div style="color: #f44336; padding: 10px; text-align: center;">Ошибка загрузки списка</div>';
        });
}

function insertAudioFile(filePath, fileName) {
    if (!filePath) return;

    let mimeType = 'audio/mpeg';
    const ext = filePath.split(/[#?]/)[0].split('.').pop().toLowerCase();
    if (ext === 'ogg') mimeType = 'audio/ogg';
    else if (ext === 'wav') mimeType = 'audio/wav';
    else if (ext === 'aac') mimeType = 'audio/aac';
    else if (ext === 'm4a') mimeType = 'audio/mp4';

    const audioElement = `<audio controls preload="metadata" style="width: 100%; min-width: 280px; max-width: 600px; display: block; margin: 10px auto;"><source src="${filePath}" type="${mimeType}">Ваш браузер не поддерживает аудио элемент.</audio>`;

    if (typeof editorMode !== 'undefined' && editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            const cursorPos = (typeof window.mediaInsertStart === 'number') ? window.mediaInsertStart : (ta.selectionStart !== undefined ? ta.selectionStart : ta.value.length);
            ta.value = ta.value.substring(0, cursorPos) + audioElement + '\n' + ta.value.substring(cursorPos);
        }
    } else {
        const wrappedAudioHtml = wrapMediaWithControls(audioElement, 'audio');
        if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
            window.VisualEngine.insertBlockMedia(wrappedAudioHtml);
        } else if (typeof insertImageBlockAtCaret === 'function') {
            insertImageBlockAtCaret(wrappedAudioHtml);
        } else if (typeof insertHtmlAtCaret === 'function') {
            insertHtmlAtCaret(wrappedAudioHtml);
        } else {
            const ve = document.getElementById('contentVisual');
            if (ve) ve.insertAdjacentHTML('beforeend', wrappedAudioHtml);
        }
    }

    if (typeof saveToHistory === 'function') saveToHistory();
    closeMediaDialog();
    showNotification('Аудио файл добавлен в статью', 'success');
}

function deleteAudioFile(fileName) {
    showConfirm('Удалить аудио файл?').then(result => {
        if (!result) return;

        const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
        const headers = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
        };
        if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

        fetch('/delete_audio.php', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({ filename: fileName })
        })
            .then(response => response.json())
            .then(data => {
                if (data.success) {
                    showNotification('Аудио файл удален', 'success');
                    loadAudioFilesList();
                } else {
                    showNotification('Ошибка: ' + (data.error || 'Не удалось удалить файл'), 'error');
                }
            })
            .catch(error => {
                console.error('Ошибка:', error);
                showNotification('Ошибка удаления файла', 'error');
            });
    });
}

// Функции для работы с видео файлами
function uploadVideoFile() {
    const fileInput = document.getElementById('videoFile');
    const file = fileInput ? fileInput.files[0] : null;

    if (!file) {
        showNotification('Пожалуйста, выберите видео файл', 'warning');
        return;
    }

    uploadVideoFileDirect(file);
    fileInput.value = '';
}

function loadVideoFilesList() {
    const fetchVideos = (window.api && window.api.media)
        ? window.api.media.listVideo().then(files => ({ success: true, files }))
        : fetch('/get_video_files.php').then(r => r.json());

    fetchVideos
        .then(data => {
            const list = document.getElementById('videoFilesList');
            if (!list) return;

            if (data.success && data.files && data.files.length > 0) {
                list.innerHTML = data.files.map(file => {
                    const safeName = (file.name || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    const jsonPath = JSON.stringify(file.path || '');
                    const jsonName = JSON.stringify(file.name || '');
                    return `
                        <div style="padding: 10px 12px; margin-bottom: 8px; border: 1px solid var(--border-color); border-radius: 8px; display: flex; justify-content: space-between; align-items: center; transition: background 0.2s;" 
                             onmouseover="this.style.background='rgba(128,128,128,0.06)'" onmouseout="this.style.background='transparent'">
                            <div style="min-width: 0; flex: 1; padding-right: 10px; cursor: pointer;" onclick='insertVideoFile(${jsonPath}, ${jsonName})'>
                                <div style="color: var(--text-color); font-weight: 600; font-size: 14px; display: flex; align-items: center; gap: 6px; min-width: 0;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;" aria-hidden="true"><path d="m23 7-7 5 7 5V7Z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${safeName}</span></div>
                                <div style="color: var(--text-color); opacity: 0.6; font-size: 12px; margin-top: 2px;">${formatFileSize(file.size)}</div>
                            </div>
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <button type="button" class="modal-btn modal-btn-primary" style="padding: 5px 12px; font-size: 12px;" onclick='event.stopPropagation(); insertVideoFile(${jsonPath}, ${jsonName})'>
                                    Вставить
                                </button>
                                <button type="button" class="modal-btn modal-btn-danger" style="padding: 5px 10px; font-size: 12px;" onclick='event.stopPropagation(); deleteVideoFile(${jsonName})'>
                                    Удалить
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');
            } else {
                list.innerHTML = '<div style="color: var(--text-color); opacity: 0.6; padding: 10px; text-align: center;">Нет загруженных видео файлов</div>';
            }
        })
        .catch(error => {
            console.error('Ошибка:', error);
            const list = document.getElementById('videoFilesList');
            if (list) list.innerHTML = '<div style="color: #f44336; padding: 10px; text-align: center;">Ошибка загрузки списка</div>';
        });
}

function insertVideoFile(filePath, fileName) {
    if (!filePath) return;

    let mimeType = 'video/mp4';
    const ext = filePath.split(/[#?]/)[0].split('.').pop().toLowerCase();
    if (ext === 'webm') mimeType = 'video/webm';
    else if (ext === 'ogg' || ext === 'ogv') mimeType = 'video/ogg';
    else if (ext === 'mov') mimeType = 'video/quicktime';
    else if (ext === 'mkv') mimeType = 'video/x-matroska';

    const videoElement = `<video controls playsinline preload="metadata" style="width: 100%; min-width: 280px; max-width: 800px; height: auto; display: block; margin: 10px auto; border-radius: 8px;"><source src="${filePath}" type="${mimeType}">Ваш браузер не поддерживает видео элемент.</video>`;

    if (typeof editorMode !== 'undefined' && editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            const cursorPos = (typeof window.mediaInsertStart === 'number') ? window.mediaInsertStart : (ta.selectionStart !== undefined ? ta.selectionStart : ta.value.length);
            ta.value = ta.value.substring(0, cursorPos) + videoElement + '\n' + ta.value.substring(cursorPos);
        }
    } else {
        const wrappedVideoHtml = wrapMediaWithControls(videoElement, 'video');
        if (window.VisualEngine && typeof window.VisualEngine.insertBlockMedia === 'function') {
            window.VisualEngine.insertBlockMedia(wrappedVideoHtml);
        } else if (typeof insertImageBlockAtCaret === 'function') {
            insertImageBlockAtCaret(wrappedVideoHtml);
        } else if (typeof insertHtmlAtCaret === 'function') {
            insertHtmlAtCaret(wrappedVideoHtml);
        } else {
            const ve = document.getElementById('contentVisual');
            if (ve) ve.insertAdjacentHTML('beforeend', wrappedVideoHtml);
        }
    }

    if (typeof saveToHistory === 'function') saveToHistory();
    closeMediaDialog();
    showNotification('Видео файл добавлен в статью', 'success');
}

function deleteVideoFile(fileName) {
    showConfirm('Удалить видео файл?').then(result => {
        if (!result) return;

        const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
        const headers = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
        };
        if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

        fetch('/delete_video.php', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({ filename: fileName })
        })
            .then(response => response.json())
            .then(data => {
                if (data.success) {
                    showNotification('Видео файл удален', 'success');
                    loadVideoFilesList();
                } else {
                    showNotification('Ошибка: ' + (data.error || 'Не удалось удалить файл'), 'error');
                }
            })
            .catch(error => {
                console.error('Ошибка:', error);
                showNotification('Ошибка удаления файла', 'error');
            });
    });
}

// Экспорт функций в window
window.insertVideoFile = insertVideoFile;
window.insertAudioFile = insertAudioFile;
window.deleteVideoFile = deleteVideoFile;
window.deleteAudioFile = deleteAudioFile;
window.showMediaDialog = showMediaDialog;
window.closeMediaDialog = closeMediaDialog;
window.insertMedia = insertMedia;
window.uploadVideoFile = uploadVideoFile;
window.uploadAudioFile = uploadAudioFile;
window.uploadVideoFileDirect = uploadVideoFileDirect;
window.uploadAudioFileDirect = uploadAudioFileDirect;
window.loadVideoFilesList = loadVideoFilesList;
window.loadAudioFilesList = loadAudioFilesList;

// Вспомогательные функции для извлечения ID
function extractYoutubeId(url) {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
}

function extractVimeoId(url) {
    const regExp = /vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/([^\/]*)\/videos\/|album\/(\d+)\/video\/|)(\d+)(?:$|\/|\?)/;
    const match = url.match(regExp);
    return match ? match[3] : null;
}

// Функции для работы со spoiler
// Переменная для хранения выделенного текста для spoiler
let savedSpoilerText = '';
let savedSpoilerRange = null;
let savedSpoilerCodeRange = null;
let isSpoilerDialogActive = false;

/**
 * Находит ближайший spoiler-блок вокруг узла (для защиты от вложенных спойлеров).
 * @param {Node|null} node
 * @param {HTMLElement} editor
 * @returns {HTMLElement|null}
 */
function getEnclosingSpoilerBlock(node, editor) {
    let el = node && node.nodeType === Node.ELEMENT_NODE ? node : (node ? node.parentElement : null);
    while (el && el !== editor) {
        if (el.classList && el.classList.contains('spoiler-block')) {
            return el;
        }
        el = el.parentElement;
    }
    return null;
}

/**
 * Убирает вложенные spoiler-блоки из HTML-фрагмента, чтобы не создавать двойные спойлеры.
 * @param {string} html
 * @returns {DocumentFragment}
 */
function buildSpoilerContentFragment(html) {
    const temp = document.createElement('div');
    temp.innerHTML = html || 'Содержимое блока';

    // Разворачиваем любые вложенные details.spoiler-block в их содержимое.
    Array.from(temp.querySelectorAll('.spoiler-block')).forEach(function (nested) {
        const fragment = document.createDocumentFragment();
        const nestedSummary = nested.querySelector('summary');
        if (nestedSummary && nestedSummary.textContent.trim()) {
            const titleLine = document.createElement('p');
            titleLine.textContent = nestedSummary.textContent.trim();
            fragment.appendChild(titleLine);
        }
        const nestedContent = nested.querySelector('.spoiler-content');
        if (nestedContent) {
            while (nestedContent.firstChild) fragment.appendChild(nestedContent.firstChild);
        } else {
            while (nested.firstChild) fragment.appendChild(nested.firstChild);
        }
        nested.parentNode.replaceChild(fragment, nested);
    });

    // Убираем одиночные summary/spoiler-content, попавшие в выделение частично.
    Array.from(temp.querySelectorAll('summary')).forEach(function (summary) {
        const titleLine = document.createElement('p');
        titleLine.textContent = summary.textContent.trim();
        summary.parentNode.replaceChild(titleLine, summary);
    });
    Array.from(temp.querySelectorAll('.spoiler-content')).forEach(function (contentNode) {
        const fragment = document.createDocumentFragment();
        while (contentNode.firstChild) fragment.appendChild(contentNode.firstChild);
        contentNode.parentNode.replaceChild(fragment, contentNode);
    });

    const fragment = document.createDocumentFragment();
    while (temp.firstChild) fragment.appendChild(temp.firstChild);
    return fragment;
}

/**
 * Вставляет spoiler-блок в визуальном редакторе в позицию курсора/выделения.
 * @param {HTMLElement} editor
 * @param {Range} range
 * @param {HTMLElement} detailsEl
 */
function insertSpoilerVisual(editor, range, detailsEl) {
    const hasVisualEngine = typeof VisualEngine !== 'undefined';
    const block = hasVisualEngine && VisualEngine.getClosestBlock
        ? VisualEngine.getClosestBlock(range.startContainer, editor)
        : null;

    if (!block || block === editor) {
        range.insertNode(detailsEl);
        return;
    }

    const isMediaBlock = !!block.querySelector('img, video, audio, iframe, table, hr');
    if (hasVisualEngine && VisualEngine.isEmpty(block) && !isMediaBlock) {
        block.parentNode.replaceChild(detailsEl, block);
        return;
    }

    if (hasVisualEngine && VisualEngine.isCaretAtStartOfBlock(block, range)) {
        block.parentNode.insertBefore(detailsEl, block);
        return;
    }

    if (hasVisualEngine && VisualEngine.isCaretAtEndOfBlock(block, range)) {
        block.parentNode.insertBefore(detailsEl, block.nextSibling);
        return;
    }

    // Курсор в середине строки: делим блок на до/после и вставляем спойлер между ними.
    const afterRange = document.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEndAfter(block.lastChild || block);
    const afterContent = afterRange.extractContents();

    const newBlock = block.cloneNode(false);
    newBlock.removeAttribute('id');
    if (block.className) newBlock.className = block.className;
    if (block.style.cssText) newBlock.style.cssText = block.style.cssText;
    newBlock.appendChild(afterContent);
    if (hasVisualEngine && VisualEngine.isEmpty(newBlock) && !newBlock.querySelector('img, video, audio, iframe, table, hr')) {
        newBlock.innerHTML = '<br>';
    }

    const parent = block.parentNode;
    const next = block.nextSibling;
    parent.insertBefore(detailsEl, next);
    parent.insertBefore(newBlock, next);
}

function openSpoilerDialog() {
    savedSpoilerText = '';
    savedSpoilerRange = null;
    savedSpoilerCodeRange = null;
    isSpoilerDialogActive = true;

    if (editorMode === 'visual') {
        const editor = document.getElementById('contentVisual');
        const sel = window.getSelection();
        let range = null;

        if (editor && sel && sel.rangeCount > 0) {
            const currentRange = sel.getRangeAt(0);
            if (currentRange.commonAncestorContainer && editor.contains(currentRange.commonAncestorContainer)) {
                range = currentRange.cloneRange();
            }
        }

        // Если фокус уже перешёл на кнопку панели, используем последнюю сохранённую позицию курсора.
        if (!range && editor) {
            const saved = (typeof window.getSavedRange === 'function' ? window.getSavedRange() : null) || window.savedRange;
            if (saved && saved.commonAncestorContainer && editor.contains(saved.commonAncestorContainer)) {
                range = saved.cloneRange();
            }
        }

        if (range) {
            savedSpoilerRange = range;
            const container = document.createElement('div');
            container.appendChild(range.cloneContents());
            savedSpoilerText = container.innerHTML;
            if (typeof VisualEngine !== 'undefined' && VisualEngine.saveSelection) {
                VisualEngine.saveSelection(range);
            }
        }
    } else if (editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            const start = ta.selectionStart;
            const end = ta.selectionEnd;
            savedSpoilerCodeRange = { start: start, end: end };
            savedSpoilerText = ta.value.substring(start, end);
        }
    }

    if (window.Modal) {
        Modal.open('#spoilerDialog');
    } else {
        const dlg = document.getElementById('spoilerDialog');
        if (dlg) dlg.style.display = 'block';
    }
    const titleInput = document.getElementById('spoilerTitle');
    if (titleInput) {
        titleInput.value = '';
        titleInput.focus();
    }
}

function closeSpoilerDialog() {
    isSpoilerDialogActive = false;
    if (window.Modal) {
        Modal.close('#spoilerDialog');
    } else {
        const dlg = document.getElementById('spoilerDialog');
        if (dlg) dlg.style.display = 'none';
    }
    savedSpoilerText = '';
    savedSpoilerRange = null;
    savedSpoilerCodeRange = null;
}

function insertSpoiler() {
    // Защита от повторного срабатывания (Enter + повторное нажатие/двойной клик).
    if (!isSpoilerDialogActive) return;
    isSpoilerDialogActive = false;

    const title = document.getElementById('spoilerTitle').value.trim() || 'Подробности';
    const selectedText = savedSpoilerText || 'Содержимое блока';
    const selectedRange = savedSpoilerRange ? savedSpoilerRange.cloneRange() : null;
    const codeRange = savedSpoilerCodeRange ? { start: savedSpoilerCodeRange.start, end: savedSpoilerCodeRange.end } : null;

    savedSpoilerText = '';
    savedSpoilerRange = null;
    savedSpoilerCodeRange = null;

    const detailsEl = document.createElement('details');
    detailsEl.className = 'spoiler-block';

    const summaryEl = document.createElement('summary');
    summaryEl.className = 'spoiler-title';
    summaryEl.textContent = title;

    const contentEl = document.createElement('div');
    contentEl.className = 'spoiler-content';
    const contentFragment = buildSpoilerContentFragment(selectedText);
    const blockTagNames = ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'DETAILS', 'HR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER'];
    const hasBlockChild = Array.from(contentFragment.childNodes).some(function (node) {
        return node.nodeType === Node.ELEMENT_NODE && blockTagNames.indexOf(node.tagName) !== -1;
    });
    if (hasBlockChild) {
        contentEl.appendChild(contentFragment);
    } else {
        const paragraph = document.createElement('p');
        paragraph.appendChild(contentFragment);
        contentEl.appendChild(paragraph);
    }

    detailsEl.appendChild(summaryEl);
    detailsEl.appendChild(contentEl);

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        if (ta) {
            const start = codeRange ? codeRange.start : ta.selectionStart;
            const end = codeRange ? codeRange.end : ta.selectionEnd;
            const before = ta.value.substring(0, start);
            const after = ta.value.substring(end);
            const spoilerHtml = detailsEl.outerHTML;
            ta.value = before + spoilerHtml + after;
            const newPos = start + spoilerHtml.length;
            ta.setSelectionRange(newPos, newPos);
            ta.focus();
        }
    } else {
        const editor = document.getElementById('contentVisual');
        if (!editor) {
            closeSpoilerDialog();
            return;
        }

        let range = selectedRange;
        if (!range || !range.commonAncestorContainer || !editor.contains(range.commonAncestorContainer)) {
            const sel = window.getSelection();
            const currentRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
            if (currentRange && currentRange.commonAncestorContainer && editor.contains(currentRange.commonAncestorContainer)) {
                range = currentRange.cloneRange();
            } else {
                range = null;
            }
        }

        if (range) {
            const enclosingSpoiler = getEnclosingSpoilerBlock(range.startContainer, editor);
            if (enclosingSpoiler) {
                if (!range.collapsed) range.deleteContents();
                // Не вкладываем спойлер в существующий — ставим следующим блоком.
                enclosingSpoiler.parentNode.insertBefore(detailsEl, enclosingSpoiler.nextSibling);
            } else {
                if (!range.collapsed) range.deleteContents();
                range.collapse(true);
                insertSpoilerVisual(editor, range, detailsEl);
            }
        } else {
            editor.appendChild(detailsEl);
        }

        if (typeof VisualEngine !== 'undefined') {
            VisualEngine.setCursorToEnd(contentEl.lastElementChild || contentEl);
            VisualEngine.saveSelection();
        }
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }

    if (typeof saveToHistory === 'function') saveToHistory();
    closeSpoilerDialog();
}

// Функции для работы с маркером
let savedMarkerText = '';
let savedMarkerRange = null;
let selectedMarkerStyle = 'straight';
let selectedMarkerColor = '#ffeb3b';

function openMarkerDialog() {
    savedMarkerText = '';
    savedMarkerRange = null;

    if (editorMode === 'visual') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            savedMarkerRange = range.cloneRange();
            savedMarkerText = range.toString();
        }
    } else if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        savedMarkerText = ta.value.substring(start, end);
    }

    if (!savedMarkerText) {
        showNotification(window.t ? window.t('notifications.marker_select_text', 'Выделите текст для применения маркера') : 'Выделите текст для применения маркера', 'warning');
        return;
    }

    const dlg = document.getElementById('markerDialog');
    if (window.Modal) {
        Modal.open('#markerDialog');
    } else {
        if (dlg) dlg.style.display = 'block';
    }

    const colorNames = {
        '#ffeb3b': 'yellow',
        '#4caf50': 'green',
        '#2196f3': 'blue',
        '#ff9800': 'orange',
        '#e91e63': 'pink',
        '#9c27b0': 'purple'
    };

    const updateDialogColor = (hex) => {
        if (!dlg) return;
        ['yellow', 'green', 'blue', 'orange', 'pink', 'purple'].forEach(c => {
            dlg.classList.remove('marker-color-' + c);
        });
        const name = colorNames[hex] || 'yellow';
        dlg.classList.add('marker-color-' + name);
    };

    updateDialogColor(selectedMarkerColor);

    // Добавляем обработчики на кнопки стилей
    const styleBtns = document.querySelectorAll('.marker-style-btn');
    styleBtns.forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-style') === selectedMarkerStyle);
        btn.onclick = function () {
            styleBtns.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            selectedMarkerStyle = this.getAttribute('data-style');
        };
    });

    // Добавляем обработчики на кнопки цветов
    const colorBtns = document.querySelectorAll('.marker-color-btn');
    colorBtns.forEach(btn => {
        const c = btn.getAttribute('data-color');
        btn.classList.toggle('active', c === selectedMarkerColor);
        btn.onmouseenter = function () {
            updateDialogColor(c);
        };
        btn.onmouseleave = function () {
            updateDialogColor(selectedMarkerColor);
        };
        btn.onclick = function () {
            selectedMarkerColor = c;
            colorBtns.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            updateDialogColor(c);
            insertMarker(c, selectedMarkerStyle);
        };
    });
}

function closeMarkerDialog() {
    if (window.Modal) {
        Modal.close('#markerDialog');
    } else {
        const dlg = document.getElementById('markerDialog');
        if (dlg) dlg.style.display = 'none';
    }
    savedMarkerText = '';
    savedMarkerRange = null;
}

function insertMarker(color, style) {
    if (!savedMarkerText) {
        closeMarkerDialog();
        return;
    }

    // Определяем название цвета для data-атрибута
    const colorNames = {
        '#ffeb3b': 'yellow',
        '#4caf50': 'green',
        '#2196f3': 'blue',
        '#ff9800': 'orange',
        '#e91e63': 'pink',
        '#9c27b0': 'purple'
    };
    const colorName = colorNames[color] || 'yellow';

    const markerHtml = `<mark data-marker-color="${colorName}" data-marker-style="${style}">${savedMarkerText}</mark>`;

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const before = ta.value.substring(0, start);
        const after = ta.value.substring(end);
        ta.value = before + markerHtml + after;
        // Устанавливаем курсор после маркера
        const newPos = start + markerHtml.length;
        ta.setSelectionRange(newPos, newPos);
        ta.focus();
    } else {
        if (savedMarkerRange) {
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(savedMarkerRange);
            savedMarkerRange.deleteContents();

            const temp = document.createElement('div');
            temp.innerHTML = markerHtml;
            const frag = document.createDocumentFragment();
            let node, lastNode;
            while ((node = temp.firstChild)) {
                lastNode = frag.appendChild(node);
            }
            savedMarkerRange.insertNode(frag);

            // Устанавливаем курсор после маркера
            if (lastNode) {
                const newRange = document.createRange();
                newRange.setStartAfter(lastNode);
                newRange.collapse(true);
                sel.removeAllRanges();
                sel.addRange(newRange);

                // Добавляем пробел после маркера чтобы выйти из форматирования
                const space = document.createTextNode('\u200B'); // Zero-width space
                newRange.insertNode(space);
                newRange.setStartAfter(space);
                newRange.collapse(true);
                sel.removeAllRanges();
                sel.addRange(newRange);
            }
        }
    }

    saveToHistory();
    closeMarkerDialog();
}

// Функции для работы с кодом
var editingCodeBlockTarget = null;

function insertCode() {
    editingCodeBlockTarget = null;
    const titleEl = document.getElementById('codeDialogTitle');
    if (titleEl) titleEl.textContent = window.t ? window.t('modals.code_title', 'Вставить код') : 'Вставить код';
    const submitEl = document.getElementById('codeDialogSubmitBtn');
    if (submitEl) submitEl.textContent = window.t ? window.t('modals.code_insert_btn', 'Вставить') : 'Вставить';
    const langEl = document.getElementById('codeLanguage');
    if (langEl) langEl.value = 'javascript';
    const inputEl = document.getElementById('codeInput');
    if (inputEl) inputEl.value = '';
    if (window.Modal) {
        Modal.open('#codeDialog');
    } else {
        const dlg = document.getElementById('codeDialog');
        if (dlg) dlg.style.display = 'block';
    }
    if (inputEl) inputEl.focus();
}

function openEditCodeBlockDialog(codeBlock) {
    editingCodeBlockTarget = codeBlock;
    const titleEl = document.getElementById('codeDialogTitle');
    if (titleEl) titleEl.textContent = window.t ? window.t('modals.code_edit_title', 'Редактировать код') : 'Редактировать код';
    const submitEl = document.getElementById('codeDialogSubmitBtn');
    if (submitEl) submitEl.textContent = window.t ? window.t('common.save', 'Сохранить') : 'Сохранить';

    const lang = codeBlock.getAttribute('data-language') || 'javascript';
    const langEl = document.getElementById('codeLanguage');
    if (langEl) langEl.value = lang;
    const inputEl = document.getElementById('codeInput');
    if (inputEl) inputEl.value = codeBlock.textContent;
    if (window.Modal) {
        Modal.open('#codeDialog');
    } else {
        const dlg = document.getElementById('codeDialog');
        if (dlg) dlg.style.display = 'block';
    }
    if (inputEl) inputEl.focus();
}

function closeCodeDialog() {
    if (window.Modal) {
        Modal.close('#codeDialog');
    } else {
        const dlg = document.getElementById('codeDialog');
        if (dlg) dlg.style.display = 'none';
    }
    const inputEl = document.getElementById('codeInput');
    if (inputEl) inputEl.value = '';
    editingCodeBlockTarget = null;
}

function insertCodeBlock() {
    const code = document.getElementById('codeInput').value;
    const language = document.getElementById('codeLanguage').value;

    if (code.trim() === '') {
        showNotification('Пожалуйста, введите код', 'warning');
        return;
    }

    const escapedCode = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    if (editingCodeBlockTarget) {
        editingCodeBlockTarget.setAttribute('data-language', language);
        editingCodeBlockTarget.innerHTML = escapedCode;
        editingCodeBlockTarget.setAttribute('contenteditable', 'false');
        updateCodeBlockBadgeScroll(editingCodeBlockTarget);
        const wrap = editingCodeBlockTarget.closest('.blog-image-wrap');
        if (wrap) {
            wrap.setAttribute('data-media-type', 'pre');
        }
    } else {
        if (editorMode === 'code') {
            const codeBlock = `<pre class="code-block" data-language="${language}">${escapedCode}</pre>\n`;
            const ta = document.getElementById('content');
            const cursorPos = ta.selectionStart;
            ta.value = ta.value.substring(0, cursorPos) + codeBlock + ta.value.substring(cursorPos);
        } else {
            const codeBlock = wrapMediaWithControls(`<pre class="code-block" data-language="${language}" contenteditable="false">${escapedCode}</pre>`, 'pre');
            insertImageBlockAtCaret(codeBlock);
        }
    }

    saveToHistory();
    closeCodeDialog();
}

window.insertCode = insertCode;
window.insertCodeBlock = insertCodeBlock;
window.closeCodeDialog = closeCodeDialog;
window.openEditCodeBlockDialog = openEditCodeBlockDialog;

// Функции для управления статьями
function insertImageGrid(layout) {
    const [cols, rows] = layout.split('x').map(Number);
    const gridStyle = `display: grid; grid-template-columns: repeat(${cols}, 1fr); gap: 10px;`;
    let imagesHTML = '';

    for (let i = 0; i < cols * rows; i++) {
        // Плейсхолдер для добавления реальных изображений
        imagesHTML += `<img src="" alt="Изображение ${i + 1}" style="width: 100%; height: auto;">`;
    }

    const gridHTML = `<div style="${gridStyle}">${imagesHTML}</div>`;

    if (editorMode === 'code') {
        const ta = document.getElementById('content');
        const cursorPos = ta.selectionStart;
        ta.value = ta.value.substring(0, cursorPos) + gridHTML + '\n' + ta.value.substring(cursorPos);
    } else {
        insertImageBlockAtCaret(gridHTML);
    }
}

// Прилипающая строка кнопок: при прокрутке только панель форматирования фиксируется сверху
(function () {
    var sentinel = document.getElementById('formatBarSentinel');
    var placeholder = document.getElementById('formatBarPlaceholder');
    var formatBar = document.getElementById('formatBarRow');
    var floatingSaveBtn = document.getElementById('floatingSaveBtn');
    var submitButton = document.getElementById('submitButton');
    if (!sentinel || !placeholder || !formatBar) return;
    var stickyObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (entry.isIntersecting) {
                formatBar.classList.remove('is-floating');
                placeholder.style.display = 'none';
                if (floatingSaveBtn) floatingSaveBtn.style.display = 'none';
            } else {
                var h = formatBar.offsetHeight;
                placeholder.style.height = h + 'px';
                placeholder.style.display = 'block';
                formatBar.classList.add('is-floating');
                if (floatingSaveBtn && submitButton) {
                    floatingSaveBtn.innerHTML = submitButton.innerHTML;
                    floatingSaveBtn.className = submitButton.className;
                    floatingSaveBtn.disabled = submitButton.disabled;
                    floatingSaveBtn.style.display = 'block';
                }
            }
        });
    }, { root: null, rootMargin: '0px', threshold: 0 });
    stickyObserver.observe(sentinel);
})();

// Подсветка активных кнопок при изменении выделения
document.addEventListener('selectionchange', function () {
    try {
        if (typeof editorMode !== 'undefined' && editorMode === 'visual') {
            const editor = document.getElementById('contentVisual');
            if (editor && (document.activeElement === editor || (typeof VisualEngine !== 'undefined' && VisualEngine.isInsideEditor ? VisualEngine.isInsideEditor(document.activeElement) : (document.activeElement && editor.contains && editor.contains(document.activeElement))))) {
                if (typeof saveSelection === 'function') {
                    saveSelection();
                }
            }
        }
        if (typeof updateActiveButtons === 'function') {
            updateActiveButtons();
        }
    } catch (e) { }
});

