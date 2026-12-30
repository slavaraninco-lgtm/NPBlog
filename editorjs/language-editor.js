/**
 * NPBlog Editor - Language Editor modal
 * Allows editing existing interface translations and creating new languages based on Russian.
 */
(function (window, document) {
    'use strict';

    const state = {
        languages: [],
        ruDictionary: null,
        currentCode: null,
        currentLanguage: null,
        isNew: false,
        dictionary: null,
        entries: [],
        initialValues: {},
        dirty: false,
        loadId: 0,
        listenersBound: false
    };

    function t(key, fallback, params) {
        return window.t ? window.t(key, fallback, params) : fallback;
    }

    function notify(message, type) {
        if (typeof window.showNotification === 'function') {
            window.showNotification(message, type || 'info');
        } else if (type === 'error') {
            console.error(message);
        }
    }

    function getCsrfToken() {
        const meta = document.querySelector('meta[name="csrf-token"]');
        return meta ? (meta.getAttribute('content') || '') : '';
    }

    // Escapes user/dictionary text before inserting into HTML templates.
    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function deepClone(value) {
        if (value === null || value === undefined) return value;
        try {
            return JSON.parse(JSON.stringify(value));
        } catch (e) {
            return {};
        }
    }

    async function parseJsonResponse(response) {
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            const clean = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            throw new Error(clean || ('HTTP ' + response.status));
        }
        if (!response.ok || !data || data.success === false) {
            throw new Error((data && (data.message || data.error)) || ('HTTP ' + response.status));
        }
        return data;
    }

    async function fetchLanguageList() {
        const response = await fetch('get_languages.php?t=' + Date.now(), {
            headers: { 'Accept': 'application/json' }
        });
        const data = await parseJsonResponse(response);
        return Array.isArray(data.languages) ? data.languages : [];
    }

    async function fetchLanguageDictionary(code) {
        const response = await fetch('get_language_dictionary.php?code=' + encodeURIComponent(code) + '&t=' + Date.now(), {
            headers: { 'Accept': 'application/json' }
        });
        return parseJsonResponse(response);
    }

    async function ensureRussianDictionary() {
        if (state.ruDictionary) return state.ruDictionary;
        const data = await fetchLanguageDictionary('ru');
        state.ruDictionary = data.dictionary || {};
        return state.ruDictionary;
    }

    /**
     * Flattens nested translation dictionaries into a flat row list.
     * Keys are taken from Russian first, then any extra keys from the target dictionary.
     * @param {Object} source
     * @param {Object} target
     * @returns {Array<{key: string, source: string, value: string}>}
     */
    function collectLanguageEntries(source, target) {
        const entries = [];

        function walk(src, tgt, prefix) {
            const keys = [];
            function addKeys(obj) {
                if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
                Object.keys(obj).forEach(function (key) {
                    if (keys.indexOf(key) === -1) keys.push(key);
                });
            }
            addKeys(src);
            addKeys(tgt);

            keys.forEach(function (key) {
                if (!prefix && (key === 'lang_name' || key === 'lang_code')) return;
                const path = prefix ? prefix + '.' + key : key;
                const sVal = src && Object.prototype.hasOwnProperty.call(src, key) ? src[key] : undefined;
                const tVal = tgt && Object.prototype.hasOwnProperty.call(tgt, key) ? tgt[key] : undefined;
                const sObj = sVal && typeof sVal === 'object' && !Array.isArray(sVal);
                const tObj = tVal && typeof tVal === 'object' && !Array.isArray(tVal);

                if (sObj || tObj) {
                    walk(sObj ? sVal : null, tObj ? tVal : null, path);
                } else if (typeof sVal === 'string' || typeof tVal === 'string') {
                    entries.push({
                        key: path,
                        source: typeof sVal === 'string' ? sVal : '',
                        value: typeof tVal === 'string' ? tVal : ''
                    });
                }
            });
        }

        walk(source, target, '');
        return entries;
    }

    function setNestedValue(dict, path, value) {
        if (!dict || typeof dict !== 'object' || !path) return;
        const parts = path.split('.');
        let current = dict;
        for (let i = 0; i < parts.length - 1; i++) {
            const part = parts[i];
            if (!current[part] || typeof current[part] !== 'object' || Array.isArray(current[part])) {
                current[part] = {};
            }
            current = current[part];
        }
        current[parts[parts.length - 1]] = value;
    }

    function updateDirtyUI() {
        const badge = document.getElementById('languageEditorDirty');
        if (badge) badge.style.display = state.dirty ? 'inline-flex' : 'none';
        const saveBtn = document.getElementById('languageEditorSaveBtn');
        if (saveBtn) saveBtn.classList.toggle('is-dirty', !!state.dirty);
    }

    function setLanguageEditorDirty(dirty) {
        state.dirty = !!dirty;
        updateDirtyUI();
    }

    async function confirmDiscardLanguageChanges() {
        if (!state.dirty) return true;
        const message = t('lang_editor.unsaved_confirm', 'Есть несохранённые изменения. Продолжить без сохранения?');
        if (typeof window.showConfirm === 'function') {
            return await window.showConfirm(message);
        }
        return window.confirm(message);
    }

    function renderLanguageList() {
        const list = document.getElementById('languageEditorList');
        const newBtn = document.getElementById('langEditorNewBtn');
        if (newBtn) newBtn.classList.toggle('is-active', state.isNew);
        if (!list) return;

        list.innerHTML = state.languages.map(function (lang) {
            const code = String(lang.code || '').toLowerCase();
            const isActive = !state.isNew && state.currentCode === code;
            const smile = lang.smile || '🌐';
            const name = lang.name || code.toUpperCase();
            return '<button type="button" class="lang-editor-list-item' + (isActive ? ' active' : '') + '" data-lang-code="' + escapeHtml(code) + '" onclick="selectLanguageForEditor(this.dataset.langCode)">' +
                '<span class="lang-editor-list-flag" aria-hidden="true">' + escapeHtml(smile) + '</span>' +
                '<span class="lang-editor-list-info">' +
                    '<span class="lang-editor-list-name">' + escapeHtml(name) + '</span>' +
                    '<span class="lang-editor-list-code">' + escapeHtml(code.toUpperCase()) + '</span>' +
                '</span>' +
            '</button>';
        }).join('');
    }

    function renderLanguageEditorForm() {
        const empty = document.getElementById('languageEditorEmpty');
        const form = document.getElementById('languageEditorForm');
        const codeInput = document.getElementById('langEditorCode');
        const nameInput = document.getElementById('langEditorName');
        const smileInput = document.getElementById('langEditorSmile');
        const codeHint = document.getElementById('langEditorCodeHint');
        const newNote = document.getElementById('langEditorNewNote');
        const saveBtn = document.getElementById('languageEditorSaveBtn');

        if (!form) return;
        if (empty) empty.style.display = 'none';
        form.style.display = 'flex';

        if (codeInput) {
            codeInput.disabled = !state.isNew;
            codeInput.value = state.isNew ? '' : (state.currentCode || '');
        }
        if (nameInput) {
            nameInput.value = state.isNew ? '' : ((state.currentLanguage && state.currentLanguage.name) || '');
        }
        if (smileInput) {
            smileInput.value = state.isNew ? '🌐' : ((state.currentLanguage && state.currentLanguage.smile) || '🌐');
        }
        if (codeHint) codeHint.style.display = state.isNew ? 'block' : 'none';
        if (newNote) newNote.style.display = state.isNew ? 'block' : 'none';
        if (saveBtn) {
            saveBtn.style.display = 'inline-flex';
            const key = state.isNew ? 'lang_editor.save_new_btn' : 'lang_editor.save_btn';
            const fallback = state.isNew ? 'Создать язык' : 'Сохранить язык';
            saveBtn.setAttribute('data-i18n', key);
            saveBtn.textContent = t(key, fallback);
        }
        updateDirtyUI();
    }

    function renderLanguageEditorRows() {
        const container = document.getElementById('languageEditorRows');
        if (!container) return;
        const placeholder = escapeHtml(t('lang_editor.translation_ph', 'Введите перевод...'));

        container.innerHTML = state.entries.map(function (entry) {
            const keyEsc = escapeHtml(entry.key);
            const source = entry.source || '';
            const value = entry.value || '';
            const search = (entry.key + ' ' + source + ' ' + value).toLowerCase();
            return '<div class="lang-editor-row" data-key="' + keyEsc + '" data-search="' + escapeHtml(search) + '">' +
                '<div class="lang-editor-key">' + keyEsc + '</div>' +
                '<div class="lang-editor-source">' + escapeHtml(source || '—') + '</div>' +
                '<textarea class="lang-editor-input" data-key="' + keyEsc + '" rows="2" spellcheck="false" placeholder="' + placeholder + '">' + escapeHtml(value) + '</textarea>' +
            '</div>';
        }).join('');

        updateLanguageEditorCount(state.entries.length, state.entries.length);
    }

    function updateLanguageEditorCount(shown, total) {
        const countEl = document.getElementById('langEditorCount');
        if (!countEl) return;
        countEl.textContent = t('lang_editor.showing_count', 'Показано: {shown} из {total}', { shown: String(shown), total: String(total) });
    }

    function filterLanguageEditorEntries() {
        const input = document.getElementById('langEditorSearch');
        const query = input ? input.value.trim().toLowerCase() : '';
        const rows = document.querySelectorAll('#languageEditorRows .lang-editor-row');
        let shown = 0;

        rows.forEach(function (row) {
            const matches = !query || (row.getAttribute('data-search') || '').indexOf(query) !== -1;
            row.style.display = matches ? '' : 'none';
            if (matches) shown++;
        });

        const noResults = document.getElementById('languageEditorNoResults');
        if (noResults) noResults.style.display = (rows.length > 0 && shown === 0) ? 'block' : 'none';
        updateLanguageEditorCount(shown, rows.length);
    }

    function resetLanguageEditorSearch() {
        const input = document.getElementById('langEditorSearch');
        if (input) input.value = '';
    }

    function bindLanguageEditorEvents() {
        if (state.listenersBound) return;
        state.listenersBound = true;

        const rowsContainer = document.getElementById('languageEditorRows');
        if (rowsContainer) {
            rowsContainer.addEventListener('input', function (e) {
                const input = e.target.closest ? e.target.closest('.lang-editor-input') : null;
                if (!input) return;
                const key = input.getAttribute('data-key');
                if (!key || !state.dictionary) return;
                const value = input.value;
                setNestedValue(state.dictionary, key, value);
                const row = input.closest('.lang-editor-row');
                if (row) {
                    const sourceEl = row.querySelector('.lang-editor-source');
                    const sourceText = sourceEl ? sourceEl.textContent : '';
                    row.setAttribute('data-search', (key + ' ' + sourceText + ' ' + value).toLowerCase());
                }
                setLanguageEditorDirty(true);
            });
        }

        const modal = document.getElementById('languageEditorModal');
        if (modal) {
            modal.addEventListener('modal:closed', function () {
                state.dirty = false;
                state.dictionary = null;
                state.entries = [];
                state.currentCode = null;
                state.currentLanguage = null;
                state.isNew = false;
                updateDirtyUI();
            });
        }
    }

    async function loadLanguageIntoEditor(code) {
        const requestId = ++state.loadId;
        try {
            bindLanguageEditorEvents();
            const [ruDict, response] = await Promise.all([
                ensureRussianDictionary(),
                fetchLanguageDictionary(code)
            ]);
            if (requestId !== state.loadId) return;

            const dict = response.dictionary || {};
            state.currentCode = (response.code || code || '').toLowerCase();
            state.currentLanguage = response.language || state.languages.find(function (l) { return (l.code || '').toLowerCase() === state.currentCode; }) || null;
            state.isNew = false;
            state.dictionary = deepClone(dict);
            state.entries = collectLanguageEntries(state.currentCode === 'ru' ? state.dictionary : ruDict, state.dictionary);
            state.initialValues = {};
            state.entries.forEach(function (entry) { state.initialValues[entry.key] = entry.value; });
            state.dirty = false;

            renderLanguageList();
            renderLanguageEditorForm();
            renderLanguageEditorRows();
            resetLanguageEditorSearch();
            filterLanguageEditorEntries();
        } catch (err) {
            console.error('Language editor load error:', err);
            notify(t('lang_editor.load_error', 'Не удалось загрузить язык') + ': ' + (err.message || ''), 'error');
        }
    }

    window.selectLanguageForEditor = async function (code) {
        if (!code) return;
        code = String(code).toLowerCase();
        if (!state.isNew && state.currentCode === code) return;
        if (state.dirty) {
            const proceed = await confirmDiscardLanguageChanges();
            if (!proceed) return;
        }
        await loadLanguageIntoEditor(code);
    };

    window.startCreateLanguage = async function () {
        if (state.dirty) {
            const proceed = await confirmDiscardLanguageChanges();
            if (!proceed) return;
        }
        try {
            bindLanguageEditorEvents();
            const ruDict = await ensureRussianDictionary();
            state.isNew = true;
            state.currentCode = null;
            state.currentLanguage = null;
            state.dictionary = deepClone(ruDict);
            state.dictionary.lang_name = '';
            state.dictionary.lang_code = '';
            state.entries = collectLanguageEntries(ruDict, ruDict);
            state.initialValues = {};
            state.entries.forEach(function (entry) { state.initialValues[entry.key] = entry.value; });
            state.dirty = false;

            renderLanguageList();
            renderLanguageEditorForm();
            renderLanguageEditorRows();
            resetLanguageEditorSearch();
            filterLanguageEditorEntries();

            const codeInput = document.getElementById('langEditorCode');
            if (codeInput) codeInput.focus();
        } catch (err) {
            console.error('Language editor create error:', err);
            notify(t('lang_editor.load_error', 'Не удалось загрузить язык') + ': ' + (err.message || ''), 'error');
        }
    };

    window.openLanguageEditorModal = async function () {
        bindLanguageEditorEvents();
        const modalEl = document.getElementById('languageEditorModal');
        if (window.Modal) {
            window.Modal.open('#languageEditorModal', {
                beforeClose: function () {
                    return confirmDiscardLanguageChanges();
                }
            });
        } else if (modalEl) {
            modalEl.style.display = 'flex';
            modalEl.classList.add('show');
        }

        try {
            state.languages = await fetchLanguageList();
            renderLanguageList();

            const activeCode = (window.NPBlogI18n && typeof window.NPBlogI18n.getLanguage === 'function')
                ? window.NPBlogI18n.getLanguage()
                : 'ru';
            const hasActive = state.languages.some(function (l) { return (l.code || '').toLowerCase() === activeCode; });
            const preferred = hasActive ? activeCode : ((state.languages[0] && state.languages[0].code) || '');
            if (preferred) {
                await loadLanguageIntoEditor(preferred);
            } else {
                await window.startCreateLanguage();
            }
        } catch (err) {
            console.error('Language editor list error:', err);
            notify(t('lang_editor.load_error', 'Не удалось загрузить язык') + ': ' + (err.message || ''), 'error');
        }
    };

    window.closeLanguageEditorModal = function () {
        if (window.Modal) {
            window.Modal.close('#languageEditorModal');
        } else {
            const modal = document.getElementById('languageEditorModal');
            if (modal) {
                modal.style.display = 'none';
                modal.classList.remove('show');
                state.dirty = false;
            }
        }
    };

    window.markLanguageEditorDirty = function () {
        setLanguageEditorDirty(true);
    };

    window.filterLanguageEditorEntries = filterLanguageEditorEntries;

    window.saveLanguageEditorCurrent = async function () {
        if (!state.dictionary) return;

        const codeInput = document.getElementById('langEditorCode');
        const nameInput = document.getElementById('langEditorName');
        const smileInput = document.getElementById('langEditorSmile');
        const saveBtn = document.getElementById('languageEditorSaveBtn');

        const code = (codeInput ? codeInput.value : '').trim().toLowerCase();
        const name = (nameInput ? nameInput.value : '').trim();
        const smile = ((smileInput ? smileInput.value : '').trim()) || '🌐';

        // Matches language codes: "de", "pt-br"; rejects path traversal and uppercase.
        const codePattern = /^[a-z]{2,8}(?:-[a-z0-9]{2,8})?$/;
        if (!codePattern.test(code)) {
            notify(t('lang_editor.validation_code', 'Укажите корректный код языка (2–8 латинских букв, например de или pt-br)'), 'warning');
            if (codeInput) codeInput.focus();
            return;
        }
        if (!name) {
            notify(t('lang_editor.validation_name', 'Укажите название языка'), 'warning');
            if (nameInput) nameInput.focus();
            return;
        }

        state.dictionary.lang_code = code;
        state.dictionary.lang_name = name;

        const wasNew = state.isNew;
        if (saveBtn) {
            saveBtn.classList.add('is-loading');
            saveBtn.disabled = true;
        }

        try {
            const response = await fetch('save_language.php', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-Token': getCsrfToken()
                },
                body: JSON.stringify({
                    code: code,
                    name: name,
                    smile: smile,
                    create: wasNew,
                    dictionary: state.dictionary
                })
            });
            const data = await parseJsonResponse(response);

            state.languages = Array.isArray(data.languages) ? data.languages : state.languages;
            state.currentCode = (data.language && data.language.code) ? String(data.language.code).toLowerCase() : code;
            state.currentLanguage = data.language || {
                code: code,
                name: name,
                smile: smile,
                file: code + '.json'
            };
            state.isNew = false;
            state.dirty = false;

            if (window.NPBlogI18n) {
                if (typeof window.NPBlogI18n.updateAvailableLanguages === 'function') {
                    window.NPBlogI18n.updateAvailableLanguages(state.languages);
                }
                if (typeof window.NPBlogI18n.register === 'function') {
                    window.NPBlogI18n.register(state.currentCode, state.dictionary);
                }
                if (typeof window.NPBlogI18n.getLanguage === 'function' && window.NPBlogI18n.getLanguage() === state.currentCode) {
                    window.NPBlogI18n.setLanguage(state.currentCode, false);
                }
            }

            const sourceDict = state.currentCode === 'ru' ? state.dictionary : state.ruDictionary;
            state.entries = collectLanguageEntries(sourceDict, state.dictionary);
            state.initialValues = {};
            state.entries.forEach(function (entry) { state.initialValues[entry.key] = entry.value; });

            renderLanguageList();
            renderLanguageEditorForm();
            renderLanguageEditorRows();
            filterLanguageEditorEntries();
            updateDirtyUI();

            notify(wasNew
                ? t('lang_editor.created', 'Язык успешно создан')
                : t('lang_editor.saved', 'Язык успешно сохранён'), 'success');
        } catch (err) {
            console.error('Language editor save error:', err);
            notify(t('lang_editor.save_error', 'Ошибка сохранения языка') + ': ' + (err.message || ''), 'error');
        } finally {
            if (saveBtn) {
                saveBtn.classList.remove('is-loading');
                saveBtn.disabled = false;
            }
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindLanguageEditorEvents);
    } else {
        bindLanguageEditorEvents();
    }
})(window, document);
