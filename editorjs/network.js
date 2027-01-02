let managePostsViewType = 'posts';
let deleteTargetType = 'post';

function toggleManagePosts() {
    const managePanel = document.getElementById('managePosts');
    managePanel.classList.toggle('active');

    if (managePanel.classList.contains('active')) {
        if (typeof updateBlogSelectorUI === 'function' && window.allBlogPaths) {
            updateBlogSelectorUI(window.allBlogPaths, window.currentActiveBlogPath);
        }
        const filter = document.getElementById('managePostsTypeFilter');
        if (filter) {
            managePostsViewType = filter.value === 'txt' ? 'txt' : 'posts';
        }
        loadPosts();
    } else {
        // Очищаем и сворачиваем поиск при закрытии панели
        closePostsSearch();
    }
}

function onManagePostsTypeChange(value) {
    managePostsViewType = value === 'txt' ? 'txt' : 'posts';
    const searchInput = document.getElementById('postsSearchInput');
    if (searchInput && searchInput.value) {
        searchInput.value = '';
    }
    loadPosts();
}

function loadPosts() {
    if (managePostsViewType === 'txt') {
        loadTxtPosts();
        return;
    }
    const fetchArticles = (window.api && window.api.posts)
        ? window.api.posts.list()
        : fetch('/api/v1/posts').then(r => r.json()).then(d => d.data || d);

    fetchArticles
        .then(posts => {
            const postsList = document.getElementById('postsList');
            if (!posts || posts.length === 0) {
                postsList.innerHTML = '<p class="manage-posts-empty">' + (window.t ? window.t('header.manage_posts_empty', 'Пока нет статей') : 'Пока нет статей') + '</p>';
                return;
            }
            const escapeHtml = function (str) {
                if (!str) return '';
                var div = document.createElement('div');
                div.textContent = str;
                return div.innerHTML;
            };

            // Сортируем статьи: сначала закрепленные, затем по ID в обратном порядке (новые первыми)
            const sortedPosts = [...posts].sort((a, b) => {
                const pinA = a.pinned ? 1 : 0;
                const pinB = b.pinned ? 1 : 0;
                if (pinA !== pinB) {
                    return pinB - pinA;
                }
                return (b.id || 0) - (a.id || 0);
            });
            const btnEdit = window.t ? window.t('header.manage_posts_edit', 'Изменить') : 'Изменить';
            const btnExtra = window.t ? window.t('header.manage_posts_extra', 'Дополнительно') : 'Дополнительно';
            const btnDelete = window.t ? window.t('header.manage_posts_delete', 'Удалить') : 'Удалить';
            const btnPreview = window.t ? window.t('header.manage_posts_preview', 'Просмотреть') : 'Просмотреть';
            const previewTitle = window.t ? window.t('header.manage_posts_preview_title', 'Открыть статью в новой вкладке') : 'Открыть статью в новой вкладке';
            const titlePin = window.t ? window.t('header.manage_posts_pin', 'Закрепить статью') : 'Закрепить статью';
            const titleUnpin = window.t ? window.t('header.manage_posts_unpin', 'Открепить статью') : 'Открепить статью';
            const blogUrlPrefix = String(window.DATA_URL_PREFIX || '/data/').replace(/\/?$/, '/');

            postsList.innerHTML = '<ul class="post-list">' +
                sortedPosts.map(post => {
                    const isPinned = !!post.pinned;
                    const pinTitle = isPinned ? titleUnpin : titlePin;
                    const postFilename = post.filename || ('post-' + post.id + '.html');
                    const previewUrl = blogUrlPrefix + 'blog/' + encodeURIComponent(postFilename);
                    return `
                        <li class="post-item ${isPinned ? 'is-pinned' : ''}" data-post-id="${post.id}">
                            <div class="post-item-top-actions">
                                <a class="post-preview-btn" href="${escapeHtml(previewUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(previewTitle)}" aria-label="${escapeHtml(btnPreview)}">
                                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                        <circle cx="12" cy="12" r="3"></circle>
                                    </svg>
                                </a>
                                <button type="button" class="post-pin-btn ${isPinned ? 'pinned' : ''}"
                                    onclick="togglePinPost(${post.id}, event)"
                                    title="${escapeHtml(pinTitle)}"
                                    aria-label="${escapeHtml(pinTitle)}">
                                    <svg width="17" height="17" viewBox="0 0 24 24" fill="${isPinned ? '#f59e0b' : 'none'}" stroke="${isPinned ? '#f59e0b' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                                    </svg>
                                </button>
                            </div>
                            <div class="post-item-title">${escapeHtml(post.title)}</div>
                            <span class="post-item-date">${escapeHtml(post.date)}</span>
                            <div class="post-item-actions">
                                <button type="button" class="edit-btn" onclick="editPost(${post.id})">${btnEdit}</button>
                                <button type="button" class="additional-btn" onclick="openAdditionalSettings(${post.id}, '${escapeHtml(post.title)}')">${btnExtra}</button>
                                <button type="button" class="delete-btn" onclick="deletePost(${post.id})">${btnDelete}</button>
                            </div>
                        </li>
                    `;
                }).join('') +
                '</ul>';
        })
        .catch(error => {
            console.error('Ошибка загрузки статей:', error);
            const postsList = document.getElementById('postsList');
            postsList.innerHTML = '<p class="manage-posts-empty">' + (window.t ? window.t('header.manage_posts_empty', 'Пока нет статей') : 'Пока нет статей') + '</p>';
        });
}

function loadTxtPosts() {
    fetch('/get_txt_posts.php', { headers: { 'Accept': 'application/json' } })
        .then(response => response.json())
        .then(data => {
            const postsList = document.getElementById('postsList');
            if (!postsList) return;
            const items = (data && data.success && Array.isArray(data.items)) ? data.items : [];
            if (items.length === 0) {
                postsList.innerHTML = '<p class="manage-posts-empty">' + (window.t ? window.t('header.manage_posts_empty_txt', 'Пока нет TXT-статей') : 'Пока нет TXT-статей') + '</p>';
                return;
            }
            const btnEdit = window.t ? window.t('header.manage_posts_edit', 'Изменить') : 'Изменить';
            const btnDelete = window.t ? window.t('header.manage_posts_delete', 'Удалить') : 'Удалить';
            postsList.innerHTML = '<ul class="post-list">' +
                items.map(item => {
                    const filename = item.filename || (item.id + '.txt');
                    const meta = filename + (item.date ? ' · ' + item.date : '');
                    return `
                        <li class="post-item" data-txt-id="${item.id}">
                            <div class="post-item-title">${escapeHtml(item.title || filename)}</div>
                            <span class="post-item-date">${escapeHtml(meta)}</span>
                            <div class="post-item-actions">
                                <button type="button" class="edit-btn" onclick="editTxtPost(${item.id})">${btnEdit}</button>
                                <button type="button" class="delete-btn" onclick="deleteTxtPost(${item.id})">${btnDelete}</button>
                            </div>
                        </li>
                    `;
                }).join('') +
                '</ul>';
        })
        .catch(error => {
            console.error('Ошибка загрузки TXT-статей:', error);
            const postsList = document.getElementById('postsList');
            if (postsList) {
                postsList.innerHTML = '<p class="manage-posts-empty">' + (window.t ? window.t('header.manage_posts_empty_txt', 'Пока нет TXT-статей') : 'Пока нет TXT-статей') + '</p>';
            }
        });
}

function applyLoadedPostContent(title, content) {
    document.getElementById('title').value = title || '';

    let isMarkdown = false;
    let mdContent = '';
    if (content && content.includes('id="markdown-source"')) {
        const match = content.match(/id="markdown-source"\s+data-base64="([^"]*)"/);
        if (match && match[1]) {
            try {
                mdContent = decodeURIComponent(escape(atob(match[1])));
                isMarkdown = true;
            } catch (e) {
                console.error('Error decoding markdown', e);
            }
        }
    }

    if (isMarkdown) {
        window.enableMarkdown = true;
        document.body.classList.add('markdown-mode');
        const enableMarkdownCheck = document.getElementById('enableMarkdown');
        if (enableMarkdownCheck) enableMarkdownCheck.checked = true;

        document.getElementById('content').value = mdContent;
        const ve = document.getElementById('contentVisual');
        if (ve) {
            ve.contentEditable = 'true';
            if (editorMode === 'visual') {
                ve.innerHTML = parseMarkdownToHtml(mdContent);
            }
        }
    } else if (window.enableMarkdown) {
        document.getElementById('content').value = content || '';
        const ve = document.getElementById('contentVisual');
        if (ve) {
            ve.contentEditable = 'true';
            if (editorMode === 'visual') {
                ve.innerHTML = parseMarkdownToHtml(content || '');
            }
        }
    } else {
        window.enableMarkdown = false;
        document.body.classList.remove('markdown-mode');
        const enableMarkdownCheck = document.getElementById('enableMarkdown');
        if (enableMarkdownCheck) enableMarkdownCheck.checked = false;

        const editedContent = formatHTML(content);
        document.getElementById('content').value = editedContent;
        const ve = document.getElementById('contentVisual');
        if (ve) {
            ve.contentEditable = 'true';
            if (editorMode === 'visual') {
                ve.innerHTML = editedContent;
                wrapExistingEditorImages();
                addColumnResizers();
                if (typeof window.refreshAllFormulasInEditor === 'function') {
                    window.refreshAllFormulasInEditor(ve);
                }
            }
        }
    }

    if (editorMode === 'visual' && !window.enableMarkdown) {
        setTimeout(() => {
            const ve = document.getElementById('contentVisual');
            if (!ve) return;
            const codeBlocks = ve.querySelectorAll('.code-block');
            codeBlocks.forEach(block => {
                if (block.scrollHeight > 400) {
                    block.style.maxHeight = '400px';
                } else {
                    block.style.maxHeight = 'none';
                }
            });
        }, 100);
    }
}

function finishPostLoadIntoEditor() {
    const editLabel = window.t ? window.t('common.save_changes', 'Сохранить изменения') : 'Сохранить изменения';
    const submitButton = document.getElementById('submitButton');
    if (submitButton) {
        submitButton.textContent = editLabel;
        submitButton.classList.add('editing');
    }
    const floatingSaveBtn = document.getElementById('floatingSaveBtn');
    if (floatingSaveBtn) {
        floatingSaveBtn.textContent = editLabel;
        floatingSaveBtn.classList.add('editing');
    }
    toggleManagePosts();
    document.getElementById('blogForm').scrollIntoView();

    clearHistory();
    if (typeof saveToHistory === 'function') {
        saveToHistory(true, false);
    }
    isEditorDirty = false;
    if (typeof updateAutosaveBadge === 'function') {
        updateAutosaveBadge('✓ Сохранено');
    }
}

function fetchPostForEditor(endpoint, postId) {
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    return fetch(endpoint, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ id: postId })
    }).then(async response => {
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            throw new Error(clean || `Ошибка сервера (HTTP ${response.status})`);
        }
        return data;
    });
}

function editPost(postId) {
    fetchPostForEditor('/get_post_content.php', postId)
        .then(data => {
            if (data.success) {
                applyLoadedPostContent(data.title, data.content);
                currentEditId = postId;
                currentEditTxtId = null;
                finishPostLoadIntoEditor();
            } else {
                showNotification('Ошибка: ' + (data.message || data.error || 'Неизвестная ошибка'), 'error');
            }
        })
        .catch(error => {
            console.error('Ошибка загрузки статьи:', error);
            showNotification('Ошибка при загрузке статьи: ' + error.message, 'error');
        });
}

function editTxtPost(txtId) {
    fetchPostForEditor('/get_post_txt_content.php', txtId)
        .then(data => {
            if (data.success) {
                applyLoadedPostContent(data.title, data.content || '');
                currentEditTxtId = txtId;
                currentEditId = null;
                finishPostLoadIntoEditor();
            } else {
                showNotification('Ошибка: ' + (data.message || data.error || 'Неизвестная ошибка'), 'error');
            }
        })
        .catch(error => {
            console.error('Ошибка загрузки TXT-статьи:', error);
            showNotification((window.t ? window.t('notifications.txt_load_error', 'Ошибка при загрузке TXT-статьи') : 'Ошибка при загрузке TXT-статьи') + ': ' + error.message, 'error');
        });
}

let deletePostId = null;

/**
 * Управление виджетом поиска статей в панели управления (раскрывающийся как в blog.html)
 */
function openPostsSearch() {
    const widget = document.getElementById('postsSearchWidget');
    const input = document.getElementById('postsSearchInput');
    if (widget && !widget.classList.contains('open')) {
        widget.classList.add('open');
        setTimeout(() => {
            if (input) input.focus();
        }, 120);
    }
}

function closePostsSearch() {
    const widget = document.getElementById('postsSearchWidget');
    const input = document.getElementById('postsSearchInput');
    if (widget && widget.classList.contains('open')) {
        widget.classList.remove('open');
        if (input && input.value !== '') {
            input.value = '';
            filterPosts();
        }
    } else if (input && input.value !== '') {
        input.value = '';
        filterPosts();
    }
}

function togglePostsSearch(event) {
    if (event) event.stopPropagation();
    const widget = document.getElementById('postsSearchWidget');
    if (widget && widget.classList.contains('open')) {
        const input = document.getElementById('postsSearchInput');
        if (input) input.focus();
    } else {
        openPostsSearch();
    }
}

function closeOrClearPostsSearch(event) {
    if (event) event.stopPropagation();
    const input = document.getElementById('postsSearchInput');
    if (input && input.value !== '') {
        input.value = '';
        filterPosts();
        input.focus();
    } else {
        closePostsSearch();
    }
}

document.addEventListener('DOMContentLoaded', function () {
    const postsSearchWidget = document.getElementById('postsSearchWidget');
    if (postsSearchWidget) {
        postsSearchWidget.addEventListener('click', function (e) {
            if (!this.classList.contains('open')) {
                openPostsSearch();
            }
        });
    }
});

document.addEventListener('click', function (e) {
    const widget = document.getElementById('postsSearchWidget');
    const input = document.getElementById('postsSearchInput');
    if (!widget || !widget.classList.contains('open')) return;
    if (!widget.contains(e.target) && (!input || !input.value.trim())) {
        closePostsSearch();
    }
});

document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
        const widget = document.getElementById('postsSearchWidget');
        if (widget && widget.classList.contains('open')) {
            closePostsSearch();
        }
    }
});

function filterPosts() {
    const searchInput = document.getElementById('postsSearchInput');
    const searchTerm = searchInput.value.toLowerCase().trim();
    const postItems = document.querySelectorAll('.post-item');

    let visibleCount = 0;

    postItems.forEach(item => {
        const title = item.querySelector('.post-item-title').textContent.toLowerCase();
        const date = item.querySelector('.post-item-date').textContent.toLowerCase();

        if (title.includes(searchTerm) || date.includes(searchTerm)) {
            item.style.display = '';
            visibleCount++;
        } else {
            item.style.display = 'none';
        }
    });

    // Показываем сообщение если ничего не найдено
    const postsList = document.getElementById('postsList');
    let emptyMessage = postsList.querySelector('.search-empty-message');

    if (visibleCount === 0 && searchTerm !== '') {
        if (!emptyMessage) {
            emptyMessage = document.createElement('p');
            emptyMessage.className = 'manage-posts-empty search-empty-message';
            emptyMessage.textContent = 'Ничего не найдено';
            postsList.appendChild(emptyMessage);
        }
    } else if (emptyMessage) {
        emptyMessage.remove();
    }
}

function deletePost(postId) {
    deletePostId = postId;
    deleteTargetType = 'post';
    if (window.Modal) {
        Modal.open('#deleteConfirmOverlay');
    } else {
        const overlay = document.getElementById('deleteConfirmOverlay');
        if (overlay) overlay.classList.add('show');
    }
}

function deleteTxtPost(txtId) {
    deletePostId = txtId;
    deleteTargetType = 'txt';
    if (window.Modal) {
        Modal.open('#deleteConfirmOverlay');
    } else {
        const overlay = document.getElementById('deleteConfirmOverlay');
        if (overlay) overlay.classList.add('show');
    }
}

function closeDeleteConfirm() {
    if (window.Modal) {
        Modal.close('#deleteConfirmOverlay');
    } else {
        const overlay = document.getElementById('deleteConfirmOverlay');
        if (overlay) overlay.classList.remove('show');
    }
    deletePostId = null;
    deleteTargetType = 'post';
}

function confirmDelete() {
    if (!deletePostId) return;
    const targetId = deletePostId;
    const isTxt = deleteTargetType === 'txt';
    const endpoint = isTxt ? '/delete_post_txt.php' : '/delete_post.php';
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';

    fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken
        },
        body: JSON.stringify({ id: targetId })
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                let message;
                if (isTxt) {
                    message = data.renumbered
                        ? (window.t ? window.t('notifications.txt_deleted_renumbered', 'TXT-статья удалена, нумерация обновлена') : 'TXT-статья удалена, нумерация обновлена')
                        : (window.t ? window.t('notifications.txt_deleted', 'TXT-статья удалена') : 'TXT-статья удалена');
                    if (currentEditTxtId === targetId) {
                        currentEditTxtId = null;
                    }
                } else {
                    message = data.renumbered
                        ? 'Статья удалена, нумерация обновлена'
                        : 'Статья успешно удалена';
                }
                showNotification(message, 'success');
                loadPosts();
                closeDeleteConfirm();
            } else {
                const errorMsg = data.error || data.message || (isTxt
                    ? (window.t ? window.t('notifications.txt_delete_error', 'Ошибка при удалении TXT-статьи') : 'Ошибка при удалении TXT-статьи')
                    : 'Ошибка при удалении статьи');
                showNotification(errorMsg, 'error');
            }
        })
        .catch(error => {
            console.error('Ошибка удаления:', error);
            showNotification(isTxt
                ? (window.t ? window.t('notifications.txt_delete_error', 'Ошибка при удалении TXT-статьи') : 'Ошибка при удалении TXT-статьи')
                : 'Ошибка при удалении статьи', 'error');
        });
}

function togglePinPost(postId, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    fetch('/toggle_pin_post.php', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ id: postId })
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                const msg = data.pinned
                    ? (window.t ? window.t('header.manage_posts_pinned_success', 'Статья закреплена') : 'Статья закреплена')
                    : (window.t ? window.t('header.manage_posts_unpinned_success', 'Статья откреплена') : 'Статья откреплена');
                if (typeof showNotification === 'function') {
                    showNotification(msg, 'success');
                }
                loadPosts();
            } else {
                if (typeof showNotification === 'function') {
                    showNotification(data.error || 'Ошибка при изменении закрепления', 'error');
                }
            }
        })
        .catch(error => {
            console.error('Ошибка togglePinPost:', error);
            if (typeof showNotification === 'function') {
                showNotification('Ошибка при изменении закрепления', 'error');
            }
        });
}
window.togglePinPost = togglePinPost;

// Обработчик отправки формы
document.getElementById('modeVisualBtn').addEventListener('click', function () { setMode('visual'); });
document.getElementById('modeCodeBtn').addEventListener('click', function () { setMode('code'); });
setMode('visual');

function handleSubmit(e) {
    if (e) e.preventDefault();
    if (isSavingArticle) return;

    const titleInput = document.getElementById('title');
    const title = titleInput.value.trim();

    if (window.activeMediaUploadsCount && window.activeMediaUploadsCount > 0) {
        showNotification(window.t ? window.t('notifications.drag_drop_wait_uploads', 'Пожалуйста, дождитесь завершения загрузки файлов перед сохранением') : 'Пожалуйста, дождитесь завершения загрузки файлов перед сохранением', 'warning');
        return;
    }

    if (!title) {
        showNotification('Пожалуйста, введите заголовок статьи', 'error');
        titleInput.focus();
        return;
    }

    toggleSaveFormatMenu();
}

let saveFormatMenuCloseTimer = null;

/**
 * Открывает выпадающее меню выбора формата сохранения прямо из кнопки «Сохранить».
 */
function openSaveFormatMenu() {
    const wrap = document.getElementById('saveMenuWrap');
    const btn = document.getElementById('submitButton');
    if (!wrap) return;
    if (saveFormatMenuCloseTimer) {
        clearTimeout(saveFormatMenuCloseTimer);
        saveFormatMenuCloseTimer = null;
    }
    wrap.classList.remove('is-closing');
    wrap.classList.add('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'true');
}

/**
 * Закрывает меню выбора формата с обратной анимацией сворачивания в кнопку.
 */
function closeSaveFormatMenu() {
    const wrap = document.getElementById('saveMenuWrap');
    const btn = document.getElementById('submitButton');
    if (!wrap || !wrap.classList.contains('is-open')) return;
    wrap.classList.remove('is-open');
    wrap.classList.add('is-closing');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (saveFormatMenuCloseTimer) clearTimeout(saveFormatMenuCloseTimer);
    saveFormatMenuCloseTimer = setTimeout(() => {
        wrap.classList.remove('is-closing');
        saveFormatMenuCloseTimer = null;
    }, 300);
}

function toggleSaveFormatMenu() {
    const wrap = document.getElementById('saveMenuWrap');
    if (!wrap) return;
    if (wrap.classList.contains('is-open')) {
        closeSaveFormatMenu();
    } else {
        openSaveFormatMenu();
    }
}

// Сохраняем прежнее имя для совместимости с внешними вызовами.
function closeSaveFormatModal() {
    closeSaveFormatMenu();
}

function chooseSavePostFormat(format) {
    closeSaveFormatMenu();
    saveArticleWithFormat(format === 'txt' ? 'txt' : 'post');
}

function saveArticleWithFormat(format) {
    if (isSavingArticle) return;
    format = format === 'txt' ? 'txt' : 'post';

    const titleInput = document.getElementById('title');
    const title = titleInput.value.trim();

    if (window.activeMediaUploadsCount && window.activeMediaUploadsCount > 0) {
        showNotification(window.t ? window.t('notifications.drag_drop_wait_uploads', 'Пожалуйста, дождитесь завершения загрузки файлов перед сохранением') : 'Пожалуйста, дождитесь завершения загрузки файлов перед сохранением', 'warning');
        return;
    }

    if (!title) {
        showNotification('Пожалуйста, введите заголовок статьи', 'error');
        titleInput.focus();
        return;
    }

    const ta = document.getElementById('content');
    const ve = document.getElementById('contentVisual');

    let content;
    if (window.enableMarkdown) {
        if (editorMode === 'visual') {
            const visualHtml = (window.NPBlogMediaPlayer && typeof window.NPBlogMediaPlayer.serialize === 'function')
                ? window.NPBlogMediaPlayer.serialize(ve)
                : ve.innerHTML;
            ta.value = convertHtmlToMarkdown(visualHtml);
        }
        const rawMarkdown = ta.value;
        const base64Markdown = btoa(unescape(encodeURIComponent(rawMarkdown)));
        content = parseMarkdownToHtml(rawMarkdown) + `\n<script type="text/markdown" id="markdown-source" data-base64="${base64Markdown}"></script>`;
    } else if (editorMode === 'visual') {
        // Очищаем контент от элементов интерфейса редактора
        content = cleanContentForSave(ve.innerHTML);
        ta.value = content;
    } else {
        content = ta.value;
    }

    const submitButton = document.getElementById('submitButton');
    const floatingSaveBtn = document.getElementById('floatingSaveBtn');

    if (window.saveStatusTimer) {
        clearTimeout(window.saveStatusTimer);
        window.saveStatusTimer = null;
    }

    isSavingArticle = true;

    const savingLabel = window.t ? window.t('header.btn_saving', 'Сохранение') : 'Сохранение';
    const savingContent = `<span class="btn-spinner" aria-hidden="true"></span><span>${savingLabel}</span>`;

    if (submitButton) {
        submitButton.disabled = true;
        submitButton.classList.remove('is-saved');
        submitButton.classList.add('is-saving');
        submitButton.setAttribute('data-i18n', 'header.btn_saving');
        submitButton.innerHTML = savingContent;
    }
    if (floatingSaveBtn) {
        floatingSaveBtn.disabled = true;
        floatingSaveBtn.classList.remove('is-saved');
        floatingSaveBtn.classList.add('is-saving');
        floatingSaveBtn.setAttribute('data-i18n', 'header.btn_saving');
        floatingSaveBtn.innerHTML = savingContent;
    }

    let endpoint;
    let data;
    if (format === 'txt') {
        endpoint = currentEditTxtId ? '/update_post_txt.php' : '/save_post_txt.php';
        data = { title: title, content: content };
        if (currentEditTxtId) { data.id = currentEditTxtId; }
    } else {
        endpoint = currentEditId ? '/update_post.php' : '/save_post.php';
        data = { title: title, content: content };
        if (currentEditId) { data.id = currentEditId; }
    }
    fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    })
        .then(async (response) => {
            let payload;
            try { payload = await response.json(); } catch (_) { payload = null; }
            if (!response.ok || (payload && payload.success === false)) {
                let errorMsg = 'Ошибка сервера';
                if (payload) {
                    if (payload.message) {
                        errorMsg = payload.message;
                    } else if (payload.error) {
                        const errorMap = {
                            'filesystem_error': 'Ошибка файловой системы: проверьте путь к папке data и права доступа на запись',
                            'permission_denied': 'Нет прав на запись к указанной папке блога',
                            'csrf_error': 'Сессия устарела или недействителен CSRF-токен. Обновите страницу.',
                            'security_violation': 'Ошибка безопасности: недопустимый путь к файлу',
                            'unauthorized': 'Требуется авторизация'
                        };
                        errorMsg = errorMap[payload.error] || payload.error;
                    }
                } else {
                    errorMsg = `Ошибка сервера (HTTP ${response.status})`;
                }
                throw new Error(errorMsg);
            }

            // Очищаем локальный черновик и сбрасываем признак несохраненных изменений
            clearLocalDraft();
            isEditorDirty = false;
            const savedTxtFilename = (format === 'txt' && payload && payload.filename) ? payload.filename : '';

            // Очищаем форму
            document.getElementById('blogForm').reset();

            // Очищаем визуальный редактор
            const ve = document.getElementById('contentVisual');
            if (ve) {
                ve.innerHTML = '<p><br></p>';
            }

            // Очищаем текстовое поле
            const ta = document.getElementById('content');
            if (ta) {
                ta.value = '';
            }

            if (typeof updateAutosaveBadge === 'function') {
                updateAutosaveBadge('Ожидание контента...');
            }

            // Обновляем список статей
            loadPosts();

            currentEditId = null;
            currentEditTxtId = null;

            if (savedTxtFilename) {
                const txtSavedMsg = window.t
                    ? window.t('notifications.txt_saved', 'TXT-файл сохранён: {filename}', { filename: savedTxtFilename })
                    : ('TXT-файл сохранён: ' + savedTxtFilename);
                showNotification(txtSavedMsg, 'success');
            }

            // Очищаем историю
            clearHistory();

            // Показываем в кнопке статус "Сохранено!" на 3 секунды (кнопка остается неактивной)
            const savedLabel = window.t ? window.t('header.btn_saved', 'Сохранено!') : 'Сохранено!';
            if (submitButton) {
                submitButton.classList.remove('is-saving', 'editing');
                submitButton.classList.add('is-saved');
                submitButton.setAttribute('data-i18n', 'header.btn_saved');
                submitButton.textContent = savedLabel;
                submitButton.disabled = true;
            }
            if (floatingSaveBtn) {
                floatingSaveBtn.classList.remove('is-saving', 'editing');
                floatingSaveBtn.classList.add('is-saved');
                floatingSaveBtn.setAttribute('data-i18n', 'header.btn_saved');
                floatingSaveBtn.textContent = savedLabel;
                floatingSaveBtn.disabled = true;
            }

            window.saveStatusTimer = setTimeout(() => {
                const saveLabel = window.t ? window.t('header.btn_save', 'Сохранить') : 'Сохранить';
                if (submitButton) {
                    submitButton.classList.remove('is-saved');
                    submitButton.setAttribute('data-i18n', 'header.btn_save');
                    submitButton.textContent = saveLabel;
                    submitButton.disabled = false;
                }
                if (floatingSaveBtn) {
                    floatingSaveBtn.classList.remove('is-saved');
                    floatingSaveBtn.setAttribute('data-i18n', 'header.btn_save');
                    floatingSaveBtn.textContent = saveLabel;
                    floatingSaveBtn.disabled = false;
                }
                isSavingArticle = false;
                window.saveStatusTimer = null;
            }, 3000);
        })
        .catch((err) => {
            isSavingArticle = false;
            const msg = err && err.message ? err.message : 'Ошибка при сохранении статьи';
            showNotification(msg, 'error');

            const isEditing = !!(currentEditId || currentEditTxtId);
            const restoreLabel = isEditing
                ? (window.t ? window.t('common.save_changes', 'Сохранить изменения') : 'Сохранить изменения')
                : (window.t ? window.t('header.btn_save', 'Сохранить') : 'Сохранить');

            if (submitButton) {
                submitButton.classList.remove('is-saving', 'is-saved');
                if (isEditing) {
                    submitButton.classList.add('editing');
                    submitButton.setAttribute('data-i18n', 'common.save_changes');
                } else {
                    submitButton.classList.remove('editing');
                    submitButton.setAttribute('data-i18n', 'header.btn_save');
                }
                submitButton.textContent = restoreLabel;
                submitButton.disabled = false;
            }
            if (floatingSaveBtn) {
                floatingSaveBtn.classList.remove('is-saving', 'is-saved');
                if (isEditing) {
                    floatingSaveBtn.classList.add('editing');
                    floatingSaveBtn.setAttribute('data-i18n', 'common.save_changes');
                } else {
                    floatingSaveBtn.classList.remove('editing');
                    floatingSaveBtn.setAttribute('data-i18n', 'header.btn_save');
                }
                floatingSaveBtn.textContent = restoreLabel;
                floatingSaveBtn.disabled = false;
            }
        });
}

document.getElementById('blogForm').addEventListener('submit', handleSubmit);
document.getElementById('submitButton').addEventListener('click', handleSubmit);

// Закрытие меню формата сохранения по клику вне его и по Escape.
document.addEventListener('click', function (e) {
    const wrap = document.getElementById('saveMenuWrap');
    if (wrap && wrap.classList.contains('is-open') && !wrap.contains(e.target)) {
        closeSaveFormatMenu();
    }
});
document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
        const wrap = document.getElementById('saveMenuWrap');
        if (wrap && wrap.classList.contains('is-open')) {
            closeSaveFormatMenu();
            const btn = document.getElementById('submitButton');
            if (btn) btn.focus();
        }
    }
});

// Обработчики изменения размера
document.getElementById('imageSize').addEventListener('change', function (e) {
    const customInputs = document.getElementById('customSizeInputs');
    customInputs.style.display = e.target.value === 'custom' ? 'flex' : 'none';

    if (e.target.value !== 'custom') {
        document.getElementById('customWidth').value = '';
        document.getElementById('customHeight').value = '';
        document.getElementById('widthUnit').value = 'px';
        document.getElementById('heightUnit').value = 'px';
    }
});

const customFontSizeInput = document.getElementById('customFontSize');
if (customFontSizeInput) {
    customFontSizeInput.addEventListener('keypress', function (e) {
        if (e.key === 'Enter') {
            setCustomFontSize();
        }
    });
}
const fontSizeCustomMainInput = document.getElementById('fontSizeCustomMain');
if (fontSizeCustomMainInput) {
    fontSizeCustomMainInput.addEventListener('keypress', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            applyCustomFontSize('fontSizeWrapMain');
        }
    });
}

/**
 * ==============================================================================
 * Connection Monitor - Server Health & Auto-Reconnection Controller
 * ==============================================================================
 */
(function(window) {
    'use strict';

    let isConnectionLost = false;
    let heartbeatTimer = null;
    let reconnectTimer = null;
    let consecutiveFailures = 0;
    const HEARTBEAT_INTERVAL = 8000; // 8 секунд в штатном режиме
    const RECONNECT_INTERVAL = 1500; // 1.5 секунды при потере соединения
    const PING_TIMEOUT = 3000;       // 3 секунды таймаут на опрос

    async function pingServer() {
        if (!navigator.onLine) {
            return false;
        }

        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), PING_TIMEOUT) : null;

        try {
            const resp = await fetch('/api/v1/system/status?t=' + Date.now(), {
                method: 'GET',
                cache: 'no-store',
                headers: { 'Accept': 'application/json' },
                signal: controller ? controller.signal : undefined
            });
            if (timeoutId) clearTimeout(timeoutId);
            return resp.ok;
        } catch (err) {
            if (timeoutId) clearTimeout(timeoutId);
            return false;
        }
    }

    function showConnectionLostModal() {
        if (isConnectionLost) return;
        isConnectionLost = true;

        if (window.Modal) {
            window.Modal.open('#connectionLostModal');
        } else {
            const el = document.getElementById('connectionLostModal');
            if (el) {
                el.classList.add('show', 'active');
                el.style.display = 'flex';
            }
        }

        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = null;

        if (!reconnectTimer) {
            reconnectTimer = setInterval(async () => {
                const ok = await pingServer();
                if (ok) {
                    hideConnectionLostModal();
                }
            }, RECONNECT_INTERVAL);
        }
    }

    function hideConnectionLostModal() {
        if (!isConnectionLost) return;
        isConnectionLost = false;
        consecutiveFailures = 0;

        if (reconnectTimer) {
            clearInterval(reconnectTimer);
            reconnectTimer = null;
        }

        if (window.Modal) {
            window.Modal.close('#connectionLostModal');
        } else {
            const el = document.getElementById('connectionLostModal');
            if (el) {
                el.classList.remove('show', 'active');
                el.style.display = 'none';
            }
        }

        if (typeof showNotification === 'function') {
            const msg = window.t
                ? window.t('notifications.connection_restored', 'Соединение с сервером успешно восстановлено!')
                : 'Соединение с сервером успешно восстановлено!';
            showNotification(msg, 'success');
        }

        startHeartbeat();
    }

    async function checkHealth() {
        const ok = await pingServer();
        if (ok) {
            if (isConnectionLost) {
                hideConnectionLostModal();
            } else {
                consecutiveFailures = 0;
            }
        } else {
            consecutiveFailures++;
            if (consecutiveFailures >= 1) {
                showConnectionLostModal();
            }
        }
    }

    function startHeartbeat() {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(checkHealth, HEARTBEAT_INTERVAL);
    }

    window.addEventListener('offline', () => {
        showConnectionLostModal();
    });

    window.addEventListener('online', () => {
        checkHealth();
    });

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(startHeartbeat, 3000);
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(startHeartbeat, 3000);
        });
    }

    window.ConnectionMonitor = {
        isOnline: () => !isConnectionLost,
        notifyLost: () => showConnectionLostModal(),
        notifyRestored: () => hideConnectionLostModal(),
        checkNow: checkHealth
    };
})(window);

