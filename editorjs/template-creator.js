// --- Конструктор шаблонов статей ---
(function () {
    'use strict';

    const PLACEHOLDER_NAMES = [
        'TITLE', 'DATE', 'POST_ID', 'CONTENT', 'META_TAGS',
        'CUSTOM_FONTS', 'BODY_STYLE', 'CONTENT_WRAPPER_START', 'CONTENT_WRAPPER_END'
    ];

    const PLACEHOLDERS = [
        { name: 'TITLE', descKey: 'modals.tpl_ph_title_desc', descFallback: 'Заголовок статьи' },
        { name: 'DATE', descKey: 'modals.tpl_ph_date_desc', descFallback: 'Дата публикации' },
        { name: 'POST_ID', descKey: 'modals.tpl_ph_post_id_desc', descFallback: 'ID статьи' },
        { name: 'CONTENT', descKey: 'modals.tpl_ph_content_desc', descFallback: 'Содержимое статьи' },
        { name: 'META_TAGS', descKey: 'modals.tpl_ph_meta_desc', descFallback: 'SEO-метатеги' },
        { name: 'CUSTOM_FONTS', descKey: 'modals.tpl_ph_fonts_desc', descFallback: 'Пользовательские шрифты' },
        { name: 'BODY_STYLE', descKey: 'modals.tpl_ph_body_style_desc', descFallback: 'Стиль тега body' },
        { name: 'CONTENT_WRAPPER_START', descKey: 'modals.tpl_ph_wrapper_start_desc', descFallback: 'Начало обёртки контента' },
        { name: 'CONTENT_WRAPPER_END', descKey: 'modals.tpl_ph_wrapper_end_desc', descFallback: 'Конец обёртки контента' }
    ];

    const SAMPLE_IMAGE = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520" viewBox="0 0 1200 520">' +
        '<rect width="1200" height="520" fill="#d9d2c3"/>' +
        '<rect x="32" y="32" width="1136" height="456" fill="none" stroke="#4a463d" stroke-width="2"/>' +
        '<path d="M32 392 L262 232 L438 338 L604 206 L822 364 L1010 246 L1168 352 L1168 488 L32 488 Z" fill="#b7ae9b"/>' +
        '<circle cx="908" cy="136" r="52" fill="#c9bfad"/>' +
        '<text x="64" y="452" font-family="Georgia,serif" font-size="26" fill="#3c3831">Иллюстрация к статье</text>' +
        '</svg>'
    );

    const IMAGE_MODAL_MARKUP = `    <div class="image-modal" id="imageModal">
        <button class="image-modal-close" onclick="closeImageModal()" type="button">×</button>
        <button class="image-modal-nav image-modal-prev" onclick="navigateModalImage(-1)" title="Предыдущее изображение" type="button">‹</button>
        <button class="image-modal-nav image-modal-next" onclick="navigateModalImage(1)" title="Следующее изображение" type="button">›</button>
        <div class="image-modal-container" id="imageContainer">
            <img class="image-modal-content" id="modalImage" src="" alt="">
        </div>
        <div class="image-modal-toolbar">
            <button class="image-modal-btn" onclick="zoomOut()" title="Уменьшить" type="button">−</button>
            <div class="image-modal-zoom-level" id="zoomLevel">100%</div>
            <button class="image-modal-btn" onclick="zoomIn()" title="Увеличить" type="button">+</button>
            <button class="image-modal-btn" onclick="resetZoom()" title="Сбросить" type="button">⟲</button>
            <button class="image-modal-btn" onclick="downloadImage()" title="Скачать" type="button">⬇</button>
        </div>
    </div>`;

    function tplCreatorT(key, fallback, params) {
        if (typeof window.t === 'function') {
            const value = window.t(key, fallback, params);
            if (value !== undefined && value !== null) return value;
        }
        return fallback || key;
    }

    function tplCreatorEscape(str) {
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function tplCreatorDocument(opts) {
        return `<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{{TITLE}}</title>
    <meta name="post-id" content="{{POST_ID}}">
    {{META_TAGS}}
    <script>
        if (localStorage.getItem('theme') === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
        if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add('is-android');
    </script>
    <link rel="stylesheet" href="assets/blog-post.css?v=1.1.0">
    <style>
{{CUSTOM_FONTS}}
.theme-toggle { position: fixed; top: 10px; right: 10px; z-index: 40; padding: 5px 10px; border: 1px solid currentColor; background: var(--bg-color, #ffffff); color: var(--text-color, #111111); font: 11px/1.2 Arial, sans-serif; cursor: pointer; opacity: .75; }
${opts.css}
    </style>
</head>
<body {{BODY_STYLE}} class="${opts.bodyClass}">
{{CONTENT_WRAPPER_START}}
    <button class="theme-toggle" onclick="toggleTheme()" type="button">Тема</button>
${opts.body}
{{CONTENT_WRAPPER_END}}
${IMAGE_MODAL_MARKUP}
    <script src="assets/blog-post.js" defer></script>
</body>
</html>`;
    }

    const PRESETS = [
        {
            key: 'web10',
            titleKey: 'modals.tpl_creator_preset_web10',
            titleFallback: 'Web 1.0',
            descKey: 'modals.tpl_creator_preset_web10_desc',
            descFallback: 'Домашняя страница начала 2000-х: рамки, плотный текст, боковая панель',
            colors: ['#2d4e7e', '#dfe7f2'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-web10',
                    css: `body.tpl-web10 { max-width: 980px !important; margin: 0 auto !important; padding: 12px !important; background-color: #dfe7f2 !important; background-image: repeating-linear-gradient(0deg, rgba(255,255,255,.45) 0 1px, transparent 1px 4px); color: #172033 !important; font: 12px/1.55 Verdana, Tahoma, Arial, sans-serif !important; }
.tpl-web10 .tpl-shell { border: 2px solid #3f5f8a; background: #ffffff; box-shadow: 4px 4px 0 #aebed3; }
.tpl-web10 .tpl-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 14px; background: #2d4e7e; color: #ffffff; border-bottom: 2px solid #9fb3cc; }
.tpl-web10 .tpl-logo { font: bold 22px/1.1 Georgia, 'Times New Roman', serif; letter-spacing: .5px; }
.tpl-web10 .tpl-slogan { font-size: 11px; color: #d7e4f5; }
.tpl-web10 .tpl-nav { background: #e9eff7; border-bottom: 1px solid #9fb3cc; padding: 6px 12px; display: flex; flex-wrap: wrap; gap: 14px; }
.tpl-web10 .tpl-nav a { color: #1c3f7a; text-decoration: underline; font-weight: bold; }
.tpl-web10 .tpl-body { display: flex; align-items: flex-start; }
.tpl-web10 .tpl-main { flex: 1; min-width: 0; padding: 16px 20px; }
.tpl-web10 .tpl-side { width: 220px; padding: 14px; border-left: 1px solid #b9c7db; background: #f2f6fb; font-size: 11.5px; }
.tpl-web10 .tpl-side h3, .tpl-web10 .tpl-box-title { margin: 12px 0 8px; font: bold 13px Georgia, serif; color: #2d4e7e; border-bottom: 1px solid #b9c7db; padding-bottom: 4px; }
.tpl-web10 .tpl-side h3:first-child { margin-top: 0; }
.tpl-web10 h1 { font: bold 24px/1.25 Georgia, 'Times New Roman', serif; color: #1b3157; border: 0; margin: 0 0 6px; padding: 0; }
.tpl-web10 .date { margin: 0 0 14px; font-size: 11px; color: #52627a; opacity: 1; display: block; }
.tpl-web10 .content { font-size: 12.5px; line-height: 1.65; margin: 0; color: #172033; }
.tpl-web10 .content a { color: #1c3f7a; }
.tpl-web10 .tpl-btn { display: inline-block; padding: 6px 12px; background: #e9eff7; border: 1px solid #3f5f8a; color: #1c3f7a !important; text-decoration: none; font-weight: bold; }
.tpl-web10 .tpl-footer { padding: 10px 14px; border-top: 1px solid #9fb3cc; background: #e9eff7; font-size: 11px; color: #4b5c75; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
@media (max-width: 760px) { .tpl-web10 .tpl-body { display: block; } .tpl-web10 .tpl-side { width: auto; border-left: 0; border-top: 1px solid #b9c7db; } }`,
                    body: `    <div class="tpl-shell">
        <div class="tpl-top">
            <div>
                <div class="tpl-logo">Домашняя страница</div>
                <div class="tpl-slogan">личный сайт • заметки • архив</div>
            </div>
            <div class="tpl-slogan">обновлено {{DATE}}</div>
        </div>
        <div class="tpl-nav">
            <a href="../blog.html">Главная</a>
            <a href="#">Архив</a>
            <a href="#">О сайте</a>
            <a href="#">Гостевая</a>
        </div>
        <div class="tpl-body">
            <div class="tpl-main">
                <h1>{{TITLE}}</h1>
                <div class="date">{{DATE}}</div>
                <article id="npblog-post-content" class="content">{{CONTENT}}</article>
                <p style="margin-top: 18px;"><a class="tpl-btn" href="../blog.html">← Все записи</a></p>
            </div>
            <div class="tpl-side">
                <h3>Заставка</h3>
                <img src="${SAMPLE_IMAGE}" alt="Заставка сайта" style="width: 100%; border: 1px solid #3f5f8a; margin-bottom: 10px;">
                <h3>О сайте</h3>
                <p>Здесь я пишу о том, что делаю, читаю и собираю. Без алгоритмов и лишнего шума.</p>
                <h3>Счётчик</h3>
                <p style="font-family: monospace; letter-spacing: 2px; color: #2d4e7e;">000142</p>
            </div>
        </div>
        <div class="tpl-footer">
            <span>© Домашняя страница</span>
            <span>Best viewed at 1024×768</span>
        </div>
    </div>`
                });
            }
        },
        {
            key: 'modern',
            titleKey: 'modals.tpl_creator_preset_modern',
            titleFallback: 'Современный блог',
            descKey: 'modals.tpl_creator_preset_modern_desc',
            descFallback: 'Тёплая журнальная типографика, обложка и широкая колонка чтения',
            colors: ['#8b4b3b', '#f7f4ee'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-modern',
                    css: `body.tpl-modern { max-width: 1120px !important; margin: 0 auto !important; padding: 0 24px 40px !important; background: #f7f4ee !important; color: #20211d !important; font: 16px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important; }
.tpl-modern .tpl-header { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding: 24px 0 18px; border-bottom: 1px solid #d8d1c3; }
.tpl-modern .tpl-brand { font: 700 18px/1 Georgia, 'Times New Roman', serif; letter-spacing: .08em; text-transform: uppercase; color: #20211d; }
.tpl-modern .tpl-nav { display: flex; gap: 18px; flex-wrap: wrap; font-size: 13px; }
.tpl-modern .tpl-nav a { color: #4a4b44; text-decoration: none; }
.tpl-modern .tpl-nav a:hover { color: #8b4b3b; }
.tpl-modern .tpl-hero { margin: 26px 0 34px; }
.tpl-modern .tpl-hero img { width: 100%; height: 300px; object-fit: cover; display: block; border-radius: 2px; border: 0; }
.tpl-modern .tpl-hero figcaption { margin-top: 8px; font-size: 12px; color: #77756c; }
.tpl-modern .tpl-article { max-width: 760px; margin: 0 auto; }
.tpl-modern h1 { margin: 0 0 14px; font: 700 42px/1.12 Georgia, 'Times New Roman', serif; border: 0; padding: 0; letter-spacing: -.02em; color: #1f201c; }
.tpl-modern .date { margin: 0 0 30px; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #8b4b3b; opacity: 1; display: block; }
.tpl-modern .content { font-size: 17px; line-height: 1.8; color: #282923; margin: 0; }
.tpl-modern .content p { margin: 0 0 1.35em; }
.tpl-modern .content a { color: #8b4b3b; text-decoration-thickness: 1px; text-underline-offset: 3px; }
.tpl-modern .content img { border: 0; border-radius: 2px; margin: 24px 0; }
.tpl-modern .tpl-actions { margin-top: 34px; padding-top: 22px; border-top: 1px solid #ded7ca; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: center; }
.tpl-modern .tpl-btn { display: inline-block; padding: 11px 18px; background: #20211d; color: #f7f4ee !important; text-decoration: none; font-size: 13px; font-weight: 600; border: 1px solid #20211d; }
.tpl-modern .tpl-btn:hover { background: #8b4b3b; border-color: #8b4b3b; }
.tpl-modern .tpl-footer { max-width: 760px; margin: 42px auto 0; padding-top: 18px; border-top: 1px solid #ded7ca; font-size: 12px; color: #7c7a71; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
@media (max-width: 640px) { .tpl-modern h1 { font-size: 32px; } .tpl-modern .tpl-hero img { height: 210px; } }`,
                    body: `    <header class="tpl-header">
        <div class="tpl-brand">Тетрадь</div>
        <nav class="tpl-nav">
            <a href="../blog.html">Статьи</a>
            <a href="#">Заметки</a>
            <a href="#">Об авторе</a>
        </nav>
    </header>
    <figure class="tpl-hero">
        <img src="${SAMPLE_IMAGE}" alt="Иллюстрация к статье">
        <figcaption>Иллюстрация к материалу</figcaption>
    </figure>
    <main class="tpl-article">
        <h1>{{TITLE}}</h1>
        <div class="date">{{DATE}}</div>
        <article id="npblog-post-content" class="content">{{CONTENT}}</article>
        <div class="tpl-actions">
            <a class="tpl-btn" href="../blog.html">Все записи</a>
            <span style="font-size: 12px; color: #7c7a71;">Материал из личного архива</span>
        </div>
    </main>
    <footer class="tpl-footer">
        <span>Тетрадь — заметки и статьи</span>
        <span>Powered by NPBlog</span>
    </footer>`
                });
            }
        },
        {
            key: 'table',
            titleKey: 'modals.tpl_creator_preset_table',
            titleFallback: 'Табличная вёрстка',
            descKey: 'modals.tpl_creator_preset_table_desc',
            descFallback: 'Классическая газетная страница на HTML-таблицах с боковой колонкой',
            colors: ['#5c2f2f', '#efe8da'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-table',
                    css: `body.tpl-table { max-width: 100% !important; margin: 0 !important; padding: 20px 12px !important; background: #e7e1d6 !important; color: #2a2824 !important; font: 14px/1.65 Georgia, 'Times New Roman', serif !important; }
.tpl-table table.tpl-layout { width: 100%; max-width: 980px; margin: 0 auto; border-collapse: collapse; background: #fffdf8; border: 1px solid #9f9685; box-shadow: 0 0 0 4px #f4f0e7; }
.tpl-table table.tpl-layout td { vertical-align: top; }
.tpl-table .tpl-masthead { background: #5c2f2f; color: #f6efe3; padding: 16px 20px; }
.tpl-table .tpl-masthead-inner { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; flex-wrap: wrap; }
.tpl-table .tpl-brand { font: 700 28px/1.1 Georgia, serif; letter-spacing: .02em; }
.tpl-table .tpl-masthead small { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: #e4d5c5; }
.tpl-table .tpl-nav-td { background: #efe8da; border-top: 1px solid #9f9685; border-bottom: 1px solid #9f9685; padding: 8px 16px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }
.tpl-table .tpl-nav-td a { color: #5c2f2f; text-decoration: none; margin-right: 16px; font-weight: bold; }
.tpl-table .tpl-content-td { padding: 24px 26px; }
.tpl-table .tpl-side-td { width: 260px; padding: 20px 18px; background: #f2ede3; border-left: 1px solid #cfc5b3; font-size: 13px; }
.tpl-table .tpl-side-td h3 { margin: 0 0 8px; font: 700 13px/1.2 Georgia, serif; letter-spacing: .08em; text-transform: uppercase; color: #5c2f2f; }
.tpl-table .tpl-side-td img { width: 100%; border: 1px solid #bdb29f; margin-bottom: 12px; display: block; }
.tpl-table .tpl-side-block { margin-bottom: 18px; }
.tpl-table h1 { font: 700 30px/1.2 Georgia, serif; border: 0; padding: 0; margin: 0 0 8px; color: #2a2824; }
.tpl-table .date { font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: #7a6f60; opacity: 1; display: block; margin: 0 0 18px; }
.tpl-table .content { margin: 0; font-size: 14px; line-height: 1.7; }
.tpl-table .tpl-btn { display: inline-block; padding: 8px 14px; background: #5c2f2f; color: #fffdf8 !important; text-decoration: none; font: bold 12px/1.2 Georgia, serif; letter-spacing: .04em; }
.tpl-table .tpl-footer-td { padding: 10px 16px; background: #5c2f2f; color: #e9dfd0; font-size: 11px; }
@media (max-width: 720px) { .tpl-table table.tpl-layout, .tpl-table table.tpl-layout tbody, .tpl-table table.tpl-layout tr, .tpl-table table.tpl-layout td { display: block; width: 100% !important; } .tpl-table .tpl-side-td { border-left: 0; border-top: 1px solid #cfc5b3; } }`,
                    body: `    <table class="tpl-layout" cellpadding="0" cellspacing="0" role="presentation">
        <tbody>
            <tr>
                <td colspan="2" class="tpl-masthead">
                    <div class="tpl-masthead-inner">
                        <span class="tpl-brand">Газета</span>
                        <small>выпуск от {{DATE}}</small>
                    </div>
                </td>
            </tr>
            <tr>
                <td colspan="2" class="tpl-nav-td">
                    <a href="../blog.html">Главная</a>
                    <a href="#">Рубрики</a>
                    <a href="#">Архив</a>
                    <a href="#">Контакты</a>
                </td>
            </tr>
            <tr>
                <td class="tpl-content-td">
                    <h1>{{TITLE}}</h1>
                    <div class="date">{{DATE}}</div>
                    <article id="npblog-post-content" class="content">{{CONTENT}}</article>
                    <p style="margin-top: 22px;"><a class="tpl-btn" href="../blog.html">← К списку статей</a></p>
                </td>
                <td class="tpl-side-td">
                    <div class="tpl-side-block">
                        <h3>Иллюстрация</h3>
                        <img src="${SAMPLE_IMAGE}" alt="Иллюстрация к статье">
                    </div>
                    <div class="tpl-side-block">
                        <h3>О рубрике</h3>
                        <p>Материалы для чтения за чашкой кофе: длинные тексты, заметки и разборы без спешки.</p>
                    </div>
                    <div class="tpl-side-block">
                        <h3>Популярное</h3>
                        <p><a href="#">Заметки о вёрстке</a><br><a href="#">Архив материалов</a></p>
                    </div>
                </td>
            </tr>
            <tr>
                <td colspan="2" class="tpl-footer-td">© Газета • все материалы собраны вручную</td>
            </tr>
        </tbody>
    </table>`
                });
            }
        },
        {
            key: 'grid',
            titleKey: 'modals.tpl_creator_preset_grid',
            titleFallback: 'CSS Grid / без таблиц',
            descKey: 'modals.tpl_creator_preset_grid_desc',
            descFallback: 'Семантическая вёрстка на Grid и Flex: основная колонка и боковая панель',
            colors: ['#1d5a48', '#f1f4f3'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-grid',
                    css: `body.tpl-grid { max-width: 1120px !important; margin: 0 auto !important; padding: 0 24px 36px !important; background: #f1f4f3 !important; color: #1c2522 !important; font: 15px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important; }
.tpl-grid .tpl-header { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 20px 0; border-bottom: 2px solid #1d5a48; }
.tpl-grid .tpl-brand { font-weight: 800; letter-spacing: -.02em; font-size: 20px; color: #1d5a48; }
.tpl-grid .tpl-nav { display: flex; gap: 16px; font-size: 13px; }
.tpl-grid .tpl-nav a { color: #36453f; text-decoration: none; }
.tpl-grid .tpl-nav a:hover { color: #1d5a48; }
.tpl-grid .tpl-layout { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 32px; padding: 28px 0; align-items: start; }
.tpl-grid .tpl-main { min-width: 0; }
.tpl-grid h1 { font-size: 34px; line-height: 1.18; margin: 0 0 10px; padding: 0; border: 0; letter-spacing: -.025em; color: #16201c; }
.tpl-grid .date { display: block; margin: 0 0 22px; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #1d5a48; opacity: 1; }
.tpl-grid .tpl-lead-img { width: 100%; display: block; margin: 0 0 22px; border-radius: 4px; border: 1px solid #cfdad6; }
.tpl-grid .content { font-size: 15.5px; line-height: 1.78; }
.tpl-grid .content a { color: #1d5a48; }
.tpl-grid .tpl-aside { background: #ffffff; border: 1px solid #ced9d5; border-radius: 6px; padding: 16px; font-size: 13px; }
.tpl-grid .tpl-aside h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: #1d5a48; }
.tpl-grid .tpl-aside p { margin: 0; }
.tpl-grid .tpl-btn { display: inline-block; margin-top: 8px; padding: 10px 16px; background: #1d5a48; color: #ffffff !important; text-decoration: none; border-radius: 4px; font-size: 13px; font-weight: 600; }
.tpl-grid .tpl-footer { grid-column: 1 / -1; padding-top: 16px; border-top: 1px solid #cfdad6; color: #5d6e67; font-size: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
@media (max-width: 820px) { .tpl-grid .tpl-layout { grid-template-columns: 1fr; } }`,
                    body: `    <header class="tpl-header">
        <div class="tpl-brand">Сетка</div>
        <nav class="tpl-nav">
            <a href="../blog.html">Статьи</a>
            <a href="#">Практика</a>
            <a href="#">О проекте</a>
        </nav>
    </header>
    <div class="tpl-layout">
        <main class="tpl-main">
            <h1>{{TITLE}}</h1>
            <div class="date">{{DATE}}</div>
            <img class="tpl-lead-img" src="${SAMPLE_IMAGE}" alt="Иллюстрация к статье">
            <article id="npblog-post-content" class="content">{{CONTENT}}</article>
            <p style="margin-top: 26px;"><a class="tpl-btn" href="../blog.html">← К списку статей</a></p>
        </main>
        <aside>
            <section class="tpl-aside" style="margin-bottom: 14px;">
                <h3>О материале</h3>
                <p>Практические заметки без лишней теории. Обновляется по мере проверки на реальных проектах.</p>
            </section>
            <section class="tpl-aside">
                <h3>Навигация</h3>
                <p><a href="../blog.html">Все статьи</a><br><a href="#">Архив</a></p>
            </section>
        </aside>
        <footer class="tpl-footer">
            <span>Сетка — технические заметки</span>
            <span>Свёрстано на CSS Grid</span>
        </footer>
    </div>`
                });
            }
        },
        {
            key: 'minimal',
            titleKey: 'modals.tpl_creator_preset_minimal',
            titleFallback: 'Минимализм',
            descKey: 'modals.tpl_creator_preset_minimal_desc',
            descFallback: 'Тихая книжная колонка, крупная буквица и ничего лишнего',
            colors: ['#24231f', '#fbfaf7'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-minimal',
                    css: `body.tpl-minimal { max-width: 720px !important; margin: 0 auto !important; padding: 0 24px 40px !important; background: #fbfaf7 !important; color: #24231f !important; font: 18px/1.75 Georgia, 'Times New Roman', serif !important; }
.tpl-minimal .tpl-header { padding: 34px 0 18px; border-bottom: 1px solid #1f1e1b; display: flex; justify-content: space-between; align-items: baseline; gap: 14px; }
.tpl-minimal .tpl-brand { font-size: 12px; letter-spacing: .18em; text-transform: uppercase; font-family: Arial, sans-serif; }
.tpl-minimal .tpl-nav a { color: #24231f; text-decoration: none; font-size: 12px; font-family: Arial, sans-serif; margin-left: 14px; }
.tpl-minimal main { padding-top: 38px; }
.tpl-minimal h1 { font: 400 38px/1.2 Georgia, 'Times New Roman', serif; border: 0; padding: 0; margin: 0 0 14px; letter-spacing: -.01em; }
.tpl-minimal .date { font: 12px/1.4 Arial, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #7b7569; opacity: 1; display: block; margin: 0 0 32px; }
.tpl-minimal .content { font-size: 18px; line-height: 1.78; }
.tpl-minimal .content p:first-child::first-letter { float: left; font-size: 58px; line-height: .82; padding: 4px 8px 0 0; color: #24231f; }
.tpl-minimal .content a { color: #24231f; }
.tpl-minimal .tpl-btn { display: inline-block; margin-top: 16px; padding: 8px 0; border-bottom: 1px solid #24231f; color: #24231f !important; text-decoration: none; font: 13px/1.3 Arial, sans-serif; letter-spacing: .06em; text-transform: uppercase; }
.tpl-minimal .tpl-footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid #d8d3c8; font: 12px/1.5 Arial, sans-serif; color: #7b7569; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tpl-minimal figure { margin: 28px 0; }
.tpl-minimal figure img { width: 100%; display: block; border: 1px solid #d8d3c8; }
.tpl-minimal figcaption { margin-top: 8px; font: 12px/1.45 Arial, sans-serif; color: #7b7569; }`,
                    body: `    <header class="tpl-header">
        <div class="tpl-brand">Заметки</div>
        <nav class="tpl-nav">
            <a href="../blog.html">Статьи</a>
            <a href="#">Архив</a>
        </nav>
    </header>
    <main>
        <h1>{{TITLE}}</h1>
        <div class="date">{{DATE}}</div>
        <figure>
            <img src="${SAMPLE_IMAGE}" alt="Иллюстрация к статье">
            <figcaption>Иллюстрация к материалу</figcaption>
        </figure>
        <article id="npblog-post-content" class="content">{{CONTENT}}</article>
        <p><a class="tpl-btn" href="../blog.html">← Все записи</a></p>
    </main>
    <footer class="tpl-footer">
        <span>Заметки</span>
        <span>Текст и вёрстка без лишнего</span>
    </footer>`
                });
            }
        },
        {
            key: 'terminal',
            titleKey: 'modals.tpl_creator_preset_terminal',
            titleFallback: 'Ретро-терминал',
            descKey: 'modals.tpl_creator_preset_terminal_desc',
            descFallback: 'Моноширинный текст, тёмный фон и рамки в духе старой консоли',
            colors: ['#0b100c', '#7bd88f'],
            build: function () {
                return tplCreatorDocument({
                    bodyClass: 'tpl-term',
                    css: `body.tpl-term { max-width: 1020px !important; margin: 0 auto !important; padding: 18px 18px 32px !important; background: #0b100c !important; color: #b9e4bf !important; font: 13.5px/1.65 'Courier New', Consolas, monospace !important; }
.tpl-term .tpl-frame { border: 1px solid #2f6b3c; box-shadow: inset 0 0 0 1px #152318; }
.tpl-term .tpl-bar { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 8px 12px; background: #122016; border-bottom: 1px solid #2f6b3c; color: #d9f7dd; font-size: 12px; letter-spacing: .04em; }
.tpl-term .tpl-brand { font-weight: 700; }
.tpl-term .tpl-nav { display: flex; gap: 14px; flex-wrap: wrap; padding: 8px 12px; border-bottom: 1px dashed #2f6b3c; font-size: 12px; }
.tpl-term .tpl-nav a { color: #7bd88f; text-decoration: none; }
.tpl-term .tpl-nav a:hover { text-decoration: underline; }
.tpl-term .tpl-body { display: grid; grid-template-columns: minmax(0, 1fr) 230px; gap: 0; }
.tpl-term .tpl-main { padding: 20px; min-width: 0; }
.tpl-term .tpl-side { padding: 18px 16px; border-left: 1px dashed #2f6b3c; font-size: 12px; }
.tpl-term .tpl-side h3 { margin: 0 0 8px; font-size: 12px; color: #d9f7dd; }
.tpl-term .tpl-side p { margin: 0 0 12px; }
.tpl-term h1 { margin: 0 0 8px; padding: 0; border: 0; font: 700 25px/1.3 'Courier New', Consolas, monospace; color: #d9f7dd; }
.tpl-term .date { display: block; margin: 0 0 20px; font-size: 12px; color: #6fae7d; opacity: 1; }
.tpl-term .content { font-size: 13.5px; line-height: 1.7; color: #b9e4bf; }
.tpl-term .content a { color: #7bd88f; }
.tpl-term .content pre, .tpl-term .content code { background: #111b13; border: 1px solid #2f6b3c; color: #d9f7dd; }
.tpl-term .tpl-btn { display: inline-block; margin-top: 12px; padding: 7px 12px; border: 1px solid #4e9a5f; background: #122016; color: #b9e4bf !important; text-decoration: none; font: inherit; }
.tpl-term .tpl-btn:hover { background: #1a2e20; }
.tpl-term .tpl-footer { padding: 8px 12px; border-top: 1px solid #2f6b3c; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; color: #6fae7d; font-size: 12px; }
@media (max-width: 760px) { .tpl-term .tpl-body { grid-template-columns: 1fr; } .tpl-term .tpl-side { border-left: 0; border-top: 1px dashed #2f6b3c; } }`,
                    body: `    <div class="tpl-frame">
        <div class="tpl-bar">
            <span class="tpl-brand">[ NPBLOG // ARCHIVE ]</span>
            <span>date: {{DATE}}</span>
        </div>
        <div class="tpl-nav">
            <a href="../blog.html">./index</a>
            <a href="#">./archive</a>
            <a href="#">./about</a>
        </div>
        <div class="tpl-body">
            <div class="tpl-main">
                <h1>{{TITLE}}</h1>
                <div class="date">last-modified: {{DATE}}</div>
                <article id="npblog-post-content" class="content">{{CONTENT}}</article>
                <p><a class="tpl-btn" href="../blog.html">← return to list</a></p>
            </div>
            <div class="tpl-side">
                <h3>system/notes</h3>
                <p>Статичная заметка из архива. Текст хранится рядом с файлами блога.</p>
                <h3>links</h3>
                <p><a href="../blog.html">Все статьи</a><br><a href="#">Архив</a></p>
            </div>
        </div>
        <div class="tpl-footer">
            <span>STATUS: OK</span>
            <span>Powered by NPBlog</span>
        </div>
    </div>`
                });
            }
        }
    ];

    const ADD_ELEMENTS = [
        {
            key: 'heading',
            labelKey: 'modals.tpl_creator_add_heading',
            labelFallback: 'Заголовок',
            icon: '<path d="M6 4v16M18 4v16M6 12h12"/>',
            html: '<h2>Новый подзаголовок</h2>'
        },
        {
            key: 'text',
            labelKey: 'modals.tpl_creator_add_text',
            labelFallback: 'Текст',
            icon: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="14" y2="17"/>',
            html: '<p>Текст нового абзаца. Нажмите на него в предпросмотре, чтобы изменить содержимое и оформление.</p>'
        },
        {
            key: 'image',
            labelKey: 'modals.tpl_creator_add_image',
            labelFallback: 'Изображение',
            icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
            html: '<figure class="tpl-figure" style="margin: 20px 0;"><img src="' + SAMPLE_IMAGE + '" alt="Изображение" style="max-width: 100%; height: auto; display: block;"><figcaption style="margin-top: 6px; font-size: 12px; opacity: .75;">Подпись к изображению</figcaption></figure>'
        },
        {
            key: 'banner',
            labelKey: 'modals.tpl_creator_add_banner',
            labelFallback: 'Баннер',
            icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><line x1="7" y1="10" x2="17" y2="10"/><line x1="7" y1="14" x2="13" y2="14"/>',
            html: '<div class="tpl-banner" style="margin: 20px 0; padding: 20px; background: #1f2937; color: #ffffff; border-radius: 6px;"><div style="font-size: 11px; letter-spacing: .08em; text-transform: uppercase; opacity: .75; margin-bottom: 6px;">Специальное предложение</div><h3 style="margin: 0 0 8px; color: inherit;">Заголовок баннера</h3><p style="margin: 0 0 14px; color: inherit;">Короткое описание баннера и призыв к действию.</p><a href="#" style="display: inline-block; padding: 8px 14px; background: #ffffff; color: #1f2937; text-decoration: none; font-weight: 600; border-radius: 4px;">Подробнее</a></div>'
        },
        {
            key: 'button',
            labelKey: 'modals.tpl_creator_add_button',
            labelFallback: 'Кнопка',
            icon: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
            html: '<a class="tpl-btn" href="#" style="display: inline-block; padding: 10px 18px; background: #1f2937; color: #ffffff; text-decoration: none; font-weight: 600; border-radius: 5px;">Текст кнопки</a>'
        },
        {
            key: 'box',
            labelKey: 'modals.tpl_creator_add_box',
            labelFallback: 'Блок',
            icon: '<rect x="4" y="4" width="16" height="16" rx="2"/><line x1="4" y1="9" x2="20" y2="9"/>',
            html: '<div class="tpl-box" style="margin: 18px 0; padding: 16px; border: 1px solid #c9c5bb; border-radius: 6px;"><p style="margin: 0;">Содержимое блока. Его можно заменить своим текстом или вставить внутрь другие элементы.</p></div>'
        },
        {
            key: 'divider',
            labelKey: 'modals.tpl_creator_add_divider',
            labelFallback: 'Разделитель',
            icon: '<line x1="4" y1="12" x2="20" y2="12"/>',
            html: '<hr style="border: 0; border-top: 1px solid currentColor; opacity: .35; margin: 24px 0;">'
        }
    ];

    // State
    let tplCreatorCode = '';
    let tplCreatorMode = 'visual';
    let tplCreatorSelectedEl = null;
    let tplCreatorHoverEl = null;
    let tplCreatorDirty = false;
    let tplCreatorSlugManual = false;
    let tplCreatorUiBuilt = false;
    let tplCreatorPreviewToken = 0;
    let tplCreatorPreviewReady = false;
    let tplCreatorCodePreviewTimer = null;
    let tplCreatorStatusTimer = null;

    function getTplCreatorIframe() {
        return document.getElementById('tplCreatorPreviewIframe');
    }

    function getTplCreatorIframeDoc() {
        const iframe = getTplCreatorIframe();
        try {
            return iframe && iframe.contentDocument ? iframe.contentDocument : null;
        } catch (e) {
            return null;
        }
    }

    function getTplCreatorBaseHref() {
        let rawPrefix = (typeof DATA_URL_PREFIX === 'string' && DATA_URL_PREFIX)
            ? DATA_URL_PREFIX
            : (window.DATA_URL_PREFIX || '/data/');
        let href = rawPrefix.replace(/\/+$/, '') + '/blog/';
        if (href.charAt(0) !== '/') href = '/' + href;
        try {
            href = new URL(href, window.location.href).href;
        } catch (e) {}
        return href;
    }

    function tplCreatorSlugify(value) {
        const map = {
            'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh',
            'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o',
            'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts',
            'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
        };
        const source = String(value || '').toLowerCase();
        let out = '';
        for (let i = 0; i < source.length; i++) {
            const ch = source.charAt(i);
            if (map[ch] !== undefined) out += map[ch];
            else if (/[a-z0-9_-]/.test(ch)) out += ch;
            else if (/\s/.test(ch)) out += '-';
        }
        out = out.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
        return out || 'template';
    }

    function clearTplCreatorActivePreset() {
        document.querySelectorAll('#tplCreatorPresets .tpl-creator-preset').forEach(function (btn) {
            btn.classList.remove('is-active');
        });
    }

    function setTplCreatorPresetActive(key) {
        document.querySelectorAll('#tplCreatorPresets .tpl-creator-preset').forEach(function (btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-preset') === key);
        });
    }

    function markTplCreatorDirty(scheduleStatus) {
        tplCreatorDirty = true;
        clearTplCreatorActivePreset();
        if (scheduleStatus !== false) scheduleTplCreatorStatusUpdate();
    }

    function scheduleTplCreatorStatusUpdate() {
        if (tplCreatorStatusTimer) clearTimeout(tplCreatorStatusTimer);
        tplCreatorStatusTimer = setTimeout(function () {
            tplCreatorStatusTimer = null;
            updateTplCreatorPlaceholderStatus();
        }, 350);
    }

    function buildTplCreatorUi() {
        if (tplCreatorUiBuilt) return;
        tplCreatorUiBuilt = true;

        const presetsContainer = document.getElementById('tplCreatorPresets');
        if (presetsContainer) {
            presetsContainer.innerHTML = '';
            PRESETS.forEach(function (preset) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tpl-creator-preset';
                btn.setAttribute('data-preset', preset.key);
                const title = tplCreatorT(preset.titleKey, preset.titleFallback);
                const desc = tplCreatorT(preset.descKey, preset.descFallback);
                btn.innerHTML =
                    '<span class="tpl-creator-preset-swatch" style="background: linear-gradient(135deg, ' + tplCreatorEscape(preset.colors[0]) + ' 0 50%, ' + tplCreatorEscape(preset.colors[1]) + ' 50% 100%);"></span>' +
                    '<span class="tpl-creator-preset-text">' +
                        '<span class="tpl-creator-preset-name">' + tplCreatorEscape(title) + '</span>' +
                        '<span class="tpl-creator-preset-desc">' + tplCreatorEscape(desc) + '</span>' +
                    '</span>';
                btn.addEventListener('click', function () {
                    applyTplCreatorPreset(preset.key, false);
                });
                presetsContainer.appendChild(btn);
            });
        }

        const addContainer = document.getElementById('tplCreatorAddElements');
        if (addContainer) {
            addContainer.innerHTML = '';
            ADD_ELEMENTS.forEach(function (item) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tpl-creator-add-btn';
                btn.innerHTML =
                    '<svg class="tpl-creator-add-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + item.icon + '</svg>' +
                    '<span>' + tplCreatorEscape(tplCreatorT(item.labelKey, item.labelFallback)) + '</span>';
                btn.addEventListener('click', function () {
                    addTplCreatorElement(item.key);
                });
                addContainer.appendChild(btn);
            });
        }

        const visualPlaceholders = document.getElementById('tplCreatorVisualPlaceholders');
        const codePlaceholders = document.getElementById('tplCreatorCodePlaceholders');
        PLACEHOLDERS.forEach(function (ph) {
            const makeBtn = function(codeMode) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tpl-creator-placeholder-btn';
                btn.textContent = '{{' + ph.name + '}}';
                const description = tplCreatorT(ph.descKey, ph.descFallback);
                btn.title = description;
                btn.setAttribute('aria-label', description);
                btn.addEventListener('click', function () {
                    insertTplCreatorPlaceholder(ph.name, codeMode);
                });
                return btn;
            };
            if (visualPlaceholders) visualPlaceholders.appendChild(makeBtn(false));
            if (codePlaceholders) codePlaceholders.appendChild(makeBtn(true));
        });

        bindTplCreatorInputs();
    }

    function bindTplCreatorInputs() {
        const titleInput = document.getElementById('tplCreatorTitle');
        const slugInput = document.getElementById('tplCreatorSlug');
        const descInput = document.getElementById('tplCreatorDescription');
        const codeInput = document.getElementById('tplCreatorCodeInput');

        if (titleInput) {
            titleInput.addEventListener('input', function () {
                if (!tplCreatorSlugManual && slugInput) {
                    slugInput.value = tplCreatorSlugify(this.value);
                }
                markTplCreatorDirty();
            });
        }
        if (slugInput) {
            slugInput.addEventListener('input', function () {
                tplCreatorSlugManual = true;
                markTplCreatorDirty();
            });
            slugInput.addEventListener('blur', function () {
                this.value = tplCreatorSlugify(this.value);
            });
        }
        if (descInput) {
            descInput.addEventListener('input', function () { markTplCreatorDirty(); });
        }
        if (codeInput) {
            codeInput.addEventListener('input', function () {
                tplCreatorCode = this.value;
                markTplCreatorDirty();
                updateTplCreatorPlaceholderStatus();
                if (tplCreatorCodePreviewTimer) clearTimeout(tplCreatorCodePreviewTimer);
                tplCreatorCodePreviewTimer = setTimeout(function () {
                    tplCreatorCodePreviewTimer = null;
                    if (tplCreatorMode === 'code') renderTplCreatorCodePreview();
                }, 350);
            });
            codeInput.addEventListener('keydown', function (e) {
                if (e.key === 'Tab') {
                    e.preventDefault();
                    insertTextAtCursor(this, '    ');
                }
            });
        }

        // Inspector field bindings
        const contentInput = document.getElementById('tplCreatorElContent');
        if (contentInput) {
            contentInput.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                setTplCreatorElementEditableHtml(tplCreatorSelectedEl, this.value);
                markTplCreatorDirty();
            });
        }
        const bindAttr = function(id, attr) {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                if (this.value.trim() === '') tplCreatorSelectedEl.removeAttribute(attr);
                else tplCreatorSelectedEl.setAttribute(attr, this.value);
                markTplCreatorDirty();
            });
        };
        bindAttr('tplCreatorElSrc', 'src');
        bindAttr('tplCreatorElAlt', 'alt');
        bindAttr('tplCreatorElHref', 'href');

        const targetInput = document.getElementById('tplCreatorElTarget');
        if (targetInput) {
            targetInput.addEventListener('change', function () {
                if (!tplCreatorSelectedEl) return;
                if (this.checked) {
                    tplCreatorSelectedEl.setAttribute('target', '_blank');
                    tplCreatorSelectedEl.setAttribute('rel', 'noopener noreferrer');
                } else {
                    tplCreatorSelectedEl.removeAttribute('target');
                    tplCreatorSelectedEl.removeAttribute('rel');
                }
                markTplCreatorDirty();
            });
        }

        const bindStyle = function(id, prop) {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                const value = this.value.trim();
                if (value === '') tplCreatorSelectedEl.style.removeProperty(prop);
                else tplCreatorSelectedEl.style.setProperty(prop, value);
                markTplCreatorDirty();
            });
        };
        bindStyle('tplCreatorElBg', 'background-color');
        bindStyle('tplCreatorElColor', 'color');
        bindStyle('tplCreatorElFontSize', 'font-size');
        bindStyle('tplCreatorElPadding', 'padding');
        bindStyle('tplCreatorElRadius', 'border-radius');

        const bgImageInput = document.getElementById('tplCreatorElBgImage');
        if (bgImageInput) {
            bgImageInput.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                let value = this.value.trim();
                if (value === '') {
                    tplCreatorSelectedEl.style.removeProperty('background-image');
                } else if (!/^url\(/i.test(value) && !/^none$/i.test(value)) {
                    value = 'url("' + value.replace(/"/g, '\\"') + '")';
                }
                tplCreatorSelectedEl.style.setProperty('background-image', value);
                markTplCreatorDirty();
            });
        }

        const alignSelect = document.getElementById('tplCreatorElAlign');
        if (alignSelect) {
            alignSelect.addEventListener('change', function () {
                if (!tplCreatorSelectedEl) return;
                if (this.value === '') tplCreatorSelectedEl.style.removeProperty('text-align');
                else tplCreatorSelectedEl.style.textAlign = this.value;
                markTplCreatorDirty();
            });
        }

        const classInput = document.getElementById('tplCreatorElClass');
        if (classInput) {
            classInput.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                const classes = this.value.split(/\s+/).filter(function (c) {
                    return c && c !== 'np-tpl-selected' && c !== 'np-tpl-hover';
                });
                if (classes.length === 0) {
                    tplCreatorSelectedEl.removeAttribute('class');
                } else {
                    tplCreatorSelectedEl.className = classes.join(' ');
                }
                tplCreatorSelectedEl.classList.add('np-tpl-selected');
                markTplCreatorDirty();
            });
        }

        const idInput = document.getElementById('tplCreatorElId');
        if (idInput) {
            idInput.addEventListener('input', function () {
                if (!tplCreatorSelectedEl) return;
                if (this.value.trim() === '') tplCreatorSelectedEl.removeAttribute('id');
                else tplCreatorSelectedEl.setAttribute('id', this.value.trim());
                markTplCreatorDirty();
            });
        }
    }

    function setTplCreatorTabUI(mode) {
        const visualTab = document.getElementById('tplCreatorTabVisual');
        const codeTab = document.getElementById('tplCreatorTabCode');
        const visualPane = document.getElementById('tplCreatorVisualPane');
        const codePane = document.getElementById('tplCreatorCodePane');
        const body = document.getElementById('tplCreatorBody');
        const hint = document.getElementById('tplCreatorPreviewHint');
        const isCode = mode === 'code';

        [visualTab, codeTab].forEach(function (btn) {
            if (!btn) return;
            const active = btn === (isCode ? codeTab : visualTab);
            btn.classList.toggle('is-active', active);
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (visualPane) visualPane.hidden = isCode;
        if (codePane) codePane.hidden = !isCode;
        if (body) body.classList.toggle('is-code', isCode);
        if (hint) {
            const key = isCode ? 'modals.tpl_creator_preview_code_hint' : 'modals.tpl_creator_preview_hint';
            const fallback = isCode ? 'Предпросмотр выбранного кода' : 'Кликните по элементу, чтобы выбрать его';
            hint.setAttribute('data-i18n', key);
            hint.textContent = tplCreatorT(key, fallback);
        }
    }

    function switchTplCreatorTab(tab) {
        const mode = tab === 'code' ? 'code' : 'visual';
        if (mode === tplCreatorMode) return;

        if (mode === 'code') {
            tplCreatorCode = serializeTplCreatorVisualDocument() || tplCreatorCode;
            const codeInput = document.getElementById('tplCreatorCodeInput');
            if (codeInput) codeInput.value = tplCreatorCode;
            tplCreatorMode = 'code';
            clearTplCreatorSelection();
            setTplCreatorTabUI('code');
            renderTplCreatorCodePreview();
        } else {
            const codeInput = document.getElementById('tplCreatorCodeInput');
            tplCreatorCode = codeInput ? codeInput.value : tplCreatorCode;
            tplCreatorMode = 'visual';
            setTplCreatorTabUI('visual');
            clearTplCreatorSelection();
            renderTplCreatorVisualPreview(tplCreatorCode);
        }
        updateTplCreatorPlaceholderStatus();
    }

    function hydrateTplCreatorRoot(root, doc) {
        if (!root) return;
        const nodeDoc = doc || root.ownerDocument || document;
        const walker = nodeDoc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                const parent = node.parentElement;
                if (!parent) return NodeFilter.FILTER_REJECT;
                const tag = parent.tagName;
                if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'OPTION') {
                    return NodeFilter.FILTER_REJECT;
                }
                if (parent.closest && parent.closest('.np-tpl-ph')) {
                    return NodeFilter.FILTER_REJECT;
                }
                if (!node.nodeValue || (node.nodeValue.indexOf('__NPPH_') === -1 && node.nodeValue.indexOf('{{') === -1)) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (node) {
            const re = /__NPPH_([A-Z0-9_]+)__|\{\{([A-Z0-9_]+)\}\}/g;
            const value = node.nodeValue;
            let match;
            let lastIndex = 0;
            let found = false;
            const frag = nodeDoc.createDocumentFragment();
            while ((match = re.exec(value))) {
                found = true;
                const phName = match[1] || match[2];
                if (match.index > lastIndex) {
                    frag.appendChild(nodeDoc.createTextNode(value.slice(lastIndex, match.index)));
                }
                const span = nodeDoc.createElement('span');
                span.className = 'np-tpl-ph';
                span.setAttribute('data-np-ph', phName);
                span.setAttribute('contenteditable', 'false');
                span.textContent = '{{' + phName + '}}';
                frag.appendChild(span);
                lastIndex = re.lastIndex;
            }
            if (!found) return;
            if (lastIndex < value.length) {
                frag.appendChild(nodeDoc.createTextNode(value.slice(lastIndex)));
            }
            node.parentNode.replaceChild(frag, node);
        });
    }

    function buildTplCreatorVisualSrcdoc(code) {
        let masked = String(code || '');

        // {{BODY_STYLE}} sits inside the opening <body> tag; turn it into a temporary attribute.
        masked = masked.replace(/(<body\b[^>]*?)\s*\{\{BODY_STYLE\}\}\s*([^>]*>)/i, '$1 data-np-ph-body="BODY_STYLE" $2');

        // Bare text in <head> would close head during HTML parsing, so hide META_TAGS in a comment there.
        masked = masked.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i, function (match, open, inner, close) {
            return open + inner.replace(/\{\{META_TAGS\}\}/g, '<!--__NPPH_META_TAGS__-->') + close;
        });

        // Remaining placeholders become safe tokens in text/attributes/style text.
        masked = masked.replace(/\{\{([A-Z][A-Z0-9_]*)\}\}/g, function (match, name) {
            if (name === 'BODY_STYLE') return '__NPPH_BODY_STYLE__';
            return '__NPPH_' + name + '__';
        });

        const parser = new DOMParser();
        const doc = parser.parseFromString(masked, 'text/html');

        // Prevent template scripts from running and mutating the editable preview DOM.
        doc.querySelectorAll('script').forEach(function (script) {
            const originalType = script.getAttribute('type') || '';
            script.setAttribute('data-np-original-type', originalType);
            script.setAttribute('data-np-editor-script', '1');
            script.setAttribute('type', 'text/plain');
        });

        const originalTheme = doc.documentElement.getAttribute('data-theme');
        doc.documentElement.setAttribute('data-np-original-theme', originalTheme === null ? '' : originalTheme);
        const editorTheme = document.documentElement.getAttribute('data-theme') || 'light';
        if (editorTheme === 'dark') doc.documentElement.setAttribute('data-theme', 'dark');
        else doc.documentElement.removeAttribute('data-theme');

        hydrateTplCreatorRoot(doc.body, doc);

        const head = doc.head || doc.documentElement.insertBefore(doc.createElement('head'), doc.body);
        const base = doc.createElement('base');
        base.href = getTplCreatorBaseHref();
        base.setAttribute('data-np-editor-injected', '1');
        head.insertBefore(base, head.firstChild);

        const style = doc.createElement('style');
        style.setAttribute('data-np-editor-injected', '1');
        style.textContent = `
body { min-height: 100vh; }
body:focus { outline: none; }
.np-tpl-ph {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    margin: 0 2px;
    border: 1px dashed #c07a12;
    border-radius: 4px;
    background: rgba(245, 158, 11, 0.16);
    color: inherit;
    font: 600 0.78em/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    vertical-align: baseline;
    cursor: default;
    user-select: none;
}
.np-tpl-selected { outline: 2px solid #2563eb !important; outline-offset: 2px !important; }
.np-tpl-hover { outline: 1px dashed rgba(37, 99, 235, 0.55) !important; outline-offset: 1px !important; }
img.np-tpl-selected { outline-offset: 4px !important; }
`;
        head.appendChild(style);

        if (doc.body) {
            doc.body.setAttribute('contenteditable', 'true');
            doc.body.setAttribute('spellcheck', 'false');
            doc.body.setAttribute('data-np-editor-body', '1');
        }

        return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
    }

    function serializeTplCreatorVisualDocument() {
        if (!tplCreatorPreviewReady) return tplCreatorCode;
        const iframe = getTplCreatorIframe();
        const doc = iframe && iframe.contentDocument;
        if (!doc || !doc.documentElement || !doc.body) return tplCreatorCode;

        const clone = doc.documentElement.cloneNode(true);
        const ownerDoc = clone.ownerDocument || doc;

        clone.querySelectorAll('[data-np-editor-injected]').forEach(function (el) { el.remove(); });

        // Restore template script types.
        clone.querySelectorAll('script[data-np-editor-script]').forEach(function (script) {
            const origType = script.getAttribute('data-np-original-type') || '';
            script.removeAttribute('data-np-original-type');
            script.removeAttribute('data-np-editor-script');
            if (origType) script.setAttribute('type', origType);
            else script.removeAttribute('type');
        });

        // Restore theme attribute.
        const origTheme = clone.getAttribute('data-np-original-theme');
        if (origTheme) clone.setAttribute('data-theme', origTheme);
        else clone.removeAttribute('data-theme');
        clone.removeAttribute('data-np-original-theme');

        // Unwrap placeholder chips back to plain {{PLACEHOLDER}} tokens.
        clone.querySelectorAll('.np-tpl-ph').forEach(function (span) {
            const name = span.getAttribute('data-np-ph') || '';
            const textNode = ownerDoc.createTextNode('{{' + name + '}}');
            if (span.parentNode) span.parentNode.replaceChild(textNode, span);
        });

        clone.querySelectorAll('.np-tpl-selected, .np-tpl-hover').forEach(function (el) {
            el.classList.remove('np-tpl-selected', 'np-tpl-hover');
            if (el.getAttribute('class') === '') el.removeAttribute('class');
        });

        const body = clone.querySelector('body');
        if (body) {
            body.removeAttribute('contenteditable');
            body.removeAttribute('spellcheck');
            body.removeAttribute('data-np-editor-body');
        }

        clone.querySelectorAll('*').forEach(function (el) {
            Array.from(el.attributes).forEach(function (attr) {
                if (attr.name.indexOf('data-np-editor') === 0) el.removeAttribute(attr.name);
            });
        });

        let html = '<!DOCTYPE html>\n' + clone.outerHTML;
        html = html.replace(/\s+data-np-ph-body="BODY_STYLE"\s*/g, ' {{BODY_STYLE}} ');
        html = html.replace(/<!--\s*__NPPH_META_TAGS__\s*-->/g, '{{META_TAGS}}');
        html = html.replace(/__NPPH_([A-Z0-9_]+)__/g, '{{$1}}');
        return html;
    }

    function renderTplCreatorVisualPreview(code) {
        if (tplCreatorMode !== 'visual') return;
        tplCreatorCode = code;
        const iframe = getTplCreatorIframe();
        if (!iframe) return;
        const token = ++tplCreatorPreviewToken;
        tplCreatorPreviewReady = false;
        iframe.onload = function () {
            if (token !== tplCreatorPreviewToken) return;
            tplCreatorPreviewReady = true;
            attachTplCreatorIframeHandlers();
        };
        iframe.srcdoc = buildTplCreatorVisualSrcdoc(code);
    }

    function renderTplCreatorCodePreview() {
        if (tplCreatorMode !== 'code') return;
        const iframe = getTplCreatorIframe();
        if (!iframe) return;
        const codeInput = document.getElementById('tplCreatorCodeInput');
        const code = codeInput ? codeInput.value : tplCreatorCode;
        tplCreatorCode = code;
        tplCreatorPreviewReady = false;
        ++tplCreatorPreviewToken;
        iframe.onload = null;
        let previewHtml = typeof getTemplatePreviewHtml === 'function' ? getTemplatePreviewHtml(code) : code;
        // Не исполняем скрипты шаблона в служебном предпросмотре кода: это исключает лишние запросы и побочные эффекты.
        previewHtml = previewHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
        iframe.srcdoc = previewHtml;
    }

    function findTplCreatorSelectable(node, doc) {
        let el = node && node.nodeType === 1 ? node : (node && node.parentElement);
        while (el && el !== doc.body && el !== doc.documentElement) {
            if (el.classList && el.classList.contains('np-tpl-ph')) {
                el = el.parentElement;
                continue;
            }
            const tag = el.tagName;
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'BASE') {
                el = el.parentElement;
                continue;
            }
            return el;
        }
        return null;
    }

    function attachTplCreatorIframeHandlers() {
        const iframe = getTplCreatorIframe();
        if (!iframe) return;
        let doc;
        try { doc = iframe.contentDocument; } catch (e) { return; }
        if (!doc || !doc.body) return;

        doc.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            const el = findTplCreatorSelectable(e.target, doc);
            if (el) selectTplCreatorElement(el);
        }, true);

        doc.addEventListener('mouseover', function (e) {
            const el = findTplCreatorSelectable(e.target, doc);
            if (tplCreatorHoverEl && tplCreatorHoverEl !== el) {
                tplCreatorHoverEl.classList.remove('np-tpl-hover');
            }
            if (el && el !== tplCreatorSelectedEl) {
                el.classList.add('np-tpl-hover');
                tplCreatorHoverEl = el;
            } else {
                tplCreatorHoverEl = null;
            }
        }, true);

        doc.addEventListener('mouseout', function () {
            if (tplCreatorHoverEl) {
                tplCreatorHoverEl.classList.remove('np-tpl-hover');
                tplCreatorHoverEl = null;
            }
        }, true);

        doc.addEventListener('submit', function (e) { e.preventDefault(); }, true);

        doc.addEventListener('input', function () {
            if (tplCreatorSelectedEl && tplCreatorSelectedEl.isConnected) {
                const contentInput = document.getElementById('tplCreatorElContent');
                if (contentInput) {
                    contentInput.value = getTplCreatorElementEditableHtml(tplCreatorSelectedEl);
                }
            }
            markTplCreatorDirty();
        });
    }

    function getTplCreatorElementEditableHtml(el) {
        if (!el) return '';
        const clone = el.cloneNode(true);
        clone.querySelectorAll('.np-tpl-ph').forEach(function (span) {
            const name = span.getAttribute('data-np-ph') || '';
            const textNode = document.createTextNode('{{' + name + '}}');
            if (span.parentNode) span.parentNode.replaceChild(textNode, span);
        });
        clone.querySelectorAll('.np-tpl-selected, .np-tpl-hover').forEach(function (node) {
            node.classList.remove('np-tpl-selected', 'np-tpl-hover');
        });
        return clone.innerHTML;
    }

    function setTplCreatorElementEditableHtml(el, html) {
        if (!el) return;
        const doc = el.ownerDocument || document;
        const tmp = doc.createElement('div');
        tmp.innerHTML = String(html || '');
        hydrateTplCreatorRoot(tmp, doc);
        el.innerHTML = tmp.innerHTML;
    }

    function selectTplCreatorElement(el) {
        if (!el || !el.isConnected) return;
        const doc = el.ownerDocument;
        if (tplCreatorSelectedEl && tplCreatorSelectedEl.classList) {
            tplCreatorSelectedEl.classList.remove('np-tpl-selected');
        }
        tplCreatorSelectedEl = el;
        el.classList.add('np-tpl-selected');

        const empty = document.getElementById('tplCreatorInspectorEmpty');
        const inspector = document.getElementById('tplCreatorInspector');
        if (empty) empty.hidden = true;
        if (inspector) inspector.hidden = false;

        const tagEl = document.getElementById('tplCreatorSelectedTag');
        if (tagEl) tagEl.textContent = el.tagName;

        const voidTags = ['IMG', 'HR', 'BR', 'INPUT', 'SELECT', 'TEXTAREA', 'AUDIO', 'VIDEO', 'IFRAME'];
        const contentField = document.getElementById('tplCreatorContentField');
        const contentInput = document.getElementById('tplCreatorElContent');
        if (contentField) contentField.hidden = voidTags.indexOf(el.tagName) !== -1;
        if (contentInput) contentInput.value = voidTags.indexOf(el.tagName) !== -1 ? '' : getTplCreatorElementEditableHtml(el);

        const imageFields = document.getElementById('tplCreatorImageFields');
        if (imageFields) imageFields.hidden = el.tagName !== 'IMG';
        if (el.tagName === 'IMG') {
            const srcInput = document.getElementById('tplCreatorElSrc');
            const altInput = document.getElementById('tplCreatorElAlt');
            if (srcInput) srcInput.value = el.getAttribute('src') || '';
            if (altInput) altInput.value = el.getAttribute('alt') || '';
        }

        const linkFields = document.getElementById('tplCreatorLinkFields');
        if (linkFields) linkFields.hidden = el.tagName !== 'A';
        if (el.tagName === 'A') {
            const hrefInput = document.getElementById('tplCreatorElHref');
            const targetInput = document.getElementById('tplCreatorElTarget');
            if (hrefInput) hrefInput.value = el.getAttribute('href') || '';
            if (targetInput) targetInput.checked = el.getAttribute('target') === '_blank';
        }

        const setField = function (id, value) {
            const field = document.getElementById(id);
            if (field) field.value = value || '';
        };
        setField('tplCreatorElBg', el.style.backgroundColor || '');
        const bgImage = (el.style.backgroundImage || '').replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
        setField('tplCreatorElBgImage', bgImage);
        setField('tplCreatorElColor', el.style.color || '');
        setField('tplCreatorElFontSize', el.style.fontSize || '');
        setField('tplCreatorElPadding', el.style.padding || '');
        setField('tplCreatorElRadius', el.style.borderRadius || '');
        const alignField = document.getElementById('tplCreatorElAlign');
        if (alignField) alignField.value = el.style.textAlign || '';
        const classWithoutSelection = Array.from(el.classList).filter(function (c) {
            return c !== 'np-tpl-selected' && c !== 'np-tpl-hover';
        }).join(' ');
        setField('tplCreatorElClass', classWithoutSelection);
        setField('tplCreatorElId', el.id || '');
    }

    function clearTplCreatorSelection() {
        if (tplCreatorHoverEl) {
            tplCreatorHoverEl.classList.remove('np-tpl-hover');
            tplCreatorHoverEl = null;
        }
        if (tplCreatorSelectedEl) {
            try { tplCreatorSelectedEl.classList.remove('np-tpl-selected'); } catch (e) {}
        }
        tplCreatorSelectedEl = null;
        const empty = document.getElementById('tplCreatorInspectorEmpty');
        const inspector = document.getElementById('tplCreatorInspector');
        if (empty) empty.hidden = false;
        if (inspector) inspector.hidden = true;
    }

    function selectTplCreatorParent() {
        if (!tplCreatorSelectedEl) return;
        const parent = tplCreatorSelectedEl.parentElement;
        const doc = tplCreatorSelectedEl.ownerDocument;
        if (parent && parent !== doc.body && parent !== doc.documentElement) {
            selectTplCreatorElement(parent);
        }
    }

    function duplicateTplCreatorElement() {
        if (!tplCreatorSelectedEl) return;
        const clone = tplCreatorSelectedEl.cloneNode(true);
        clone.classList.remove('np-tpl-selected', 'np-tpl-hover');
        clone.querySelectorAll('.np-tpl-selected, .np-tpl-hover').forEach(function (node) {
            node.classList.remove('np-tpl-selected', 'np-tpl-hover');
        });
        if (tplCreatorSelectedEl.parentNode) {
            tplCreatorSelectedEl.parentNode.insertBefore(clone, tplCreatorSelectedEl.nextSibling);
            selectTplCreatorElement(clone);
            markTplCreatorDirty();
        }
    }

    function deleteTplCreatorElement() {
        if (!tplCreatorSelectedEl) return;
        const parent = tplCreatorSelectedEl.parentNode;
        if (!parent) return;
        parent.removeChild(tplCreatorSelectedEl);
        clearTplCreatorSelection();
        markTplCreatorDirty();
    }

    function addTplCreatorElement(type) {
        if (tplCreatorMode !== 'visual') return;
        const doc = getTplCreatorIframeDoc();
        if (!doc || !doc.body) return;
        const def = ADD_ELEMENTS.find(function (item) { return item.key === type; });
        if (!def) return;

        const wrap = doc.createElement('div');
        wrap.innerHTML = def.html.trim();
        hydrateTplCreatorRoot(wrap, doc);
        const newEl = wrap.firstElementChild;
        if (!newEl) return;

        const containers = ['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'TD', 'TH', 'LI', 'BLOCKQUOTE', 'FIGURE'];
        let target = tplCreatorSelectedEl;
        if (target && containers.indexOf(target.tagName) !== -1) {
            target.appendChild(newEl);
        } else if (target && target.parentNode) {
            target.parentNode.insertBefore(newEl, target.nextSibling);
        } else {
            const contentRoot = doc.getElementById('npblog-post-content') || doc.body;
            if (contentRoot === doc.body) {
                const firstScript = doc.body.querySelector('script');
                if (firstScript) doc.body.insertBefore(newEl, firstScript);
                else doc.body.appendChild(newEl);
            } else {
                contentRoot.appendChild(newEl);
            }
        }
        selectTplCreatorElement(newEl);
        markTplCreatorDirty();
    }

    function insertTextAtCursor(textarea, text) {
        if (!textarea) return;
        const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
        const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
        textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
        const next = start + text.length;
        textarea.selectionStart = textarea.selectionEnd = next;
        textarea.focus();
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function insertTplCreatorPlaceholder(name, codeMode) {
        const token = '{{' + name + '}}';
        if (codeMode || tplCreatorMode === 'code') {
            const codeInput = document.getElementById('tplCreatorCodeInput');
            if (codeInput) insertTextAtCursor(codeInput, token);
            return;
        }
        if (!tplCreatorSelectedEl) {
            showNotification(tplCreatorT('modals.tpl_creator_select_hint', 'Кликните по элементу в предпросмотре, чтобы изменить его'), 'warning');
            return;
        }
        const contentField = document.getElementById('tplCreatorContentField');
        const contentInput = document.getElementById('tplCreatorElContent');
        if (!contentInput || (contentField && contentField.hidden)) {
            showNotification(tplCreatorT('modals.tpl_creator_select_hint', 'Кликните по элементу в предпросмотре, чтобы изменить его'), 'warning');
            return;
        }
        insertTextAtCursor(contentInput, token);
    }

    function updateTplCreatorPlaceholderStatus() {
        const statusEl = document.getElementById('tplCreatorPlaceholderStatus');
        if (!statusEl) return;
        const code = tplCreatorMode === 'code'
            ? (document.getElementById('tplCreatorCodeInput') || {}).value || ''
            : (serializeTplCreatorVisualDocument() || tplCreatorCode);
        const missing = PLACEHOLDER_NAMES.filter(function (name) {
            return code.indexOf('{{' + name + '}}') === -1;
        });
        if (missing.length === 0) {
            statusEl.textContent = tplCreatorT('modals.tpl_creator_status_ok', 'Все обязательные плейсхолдеры на месте');
            statusEl.classList.add('is-ok');
            statusEl.classList.remove('is-warning');
        } else {
            statusEl.textContent = tplCreatorT('modals.tpl_creator_status_missing', 'Не хватает: {list}', { list: missing.map(function (n) { return '{{' + n + '}}'; }).join(', ') });
            statusEl.classList.add('is-warning');
            statusEl.classList.remove('is-ok');
        }
    }

    function applyTplCreatorPreset(key, initial) {
        const preset = PRESETS.find(function (item) { return item.key === key; });
        if (!preset) return;
        const doApply = function () {
            tplCreatorCode = preset.build();
            setTplCreatorPresetActive(preset.key);

            const titleInput = document.getElementById('tplCreatorTitle');
            const slugInput = document.getElementById('tplCreatorSlug');
            const descInput = document.getElementById('tplCreatorDescription');
            if (initial || (titleInput && !titleInput.value.trim())) {
                if (titleInput) titleInput.value = tplCreatorT(preset.titleKey, preset.titleFallback);
            }
            if (initial || (slugInput && !slugInput.value.trim() && !tplCreatorSlugManual)) {
                if (slugInput) slugInput.value = tplCreatorSlugify(titleInput ? titleInput.value : preset.titleFallback);
            }
            if (initial || (descInput && !descInput.value.trim())) {
                if (descInput) descInput.value = tplCreatorT(preset.descKey, preset.descFallback);
            }

            clearTplCreatorSelection();
            tplCreatorDirty = !initial;

            if (tplCreatorMode === 'code') {
                const codeInput = document.getElementById('tplCreatorCodeInput');
                if (codeInput) codeInput.value = tplCreatorCode;
                renderTplCreatorCodePreview();
            } else {
                renderTplCreatorVisualPreview(tplCreatorCode);
            }
            updateTplCreatorPlaceholderStatus();
        };

        if (!initial && tplCreatorDirty && typeof showConfirm === 'function') {
            showConfirm(tplCreatorT('modals.tpl_creator_confirm_replace', 'Текущие изменения шаблона будут заменены выбранным пресетом. Продолжить?'))
                .then(function (ok) { if (ok) doApply(); });
        } else {
            doApply();
        }
    }

    function openTemplateCreator() {
        if (window.templateCreatorEnabled !== true) {
            const btn = document.querySelector('.tpl-manager-create-btn');
            if (btn) btn.style.display = 'none';
            return;
        }
        buildTplCreatorUi();
        tplCreatorCode = '';
        tplCreatorMode = 'visual';
        tplCreatorSelectedEl = null;
        tplCreatorHoverEl = null;
        tplCreatorDirty = false;
        tplCreatorSlugManual = false;

        const titleInput = document.getElementById('tplCreatorTitle');
        const slugInput = document.getElementById('tplCreatorSlug');
        const descInput = document.getElementById('tplCreatorDescription');
        const codeInput = document.getElementById('tplCreatorCodeInput');
        if (titleInput) titleInput.value = '';
        if (slugInput) slugInput.value = '';
        if (descInput) descInput.value = '';
        if (codeInput) codeInput.value = '';
        clearTplCreatorSelection();
        setTplCreatorTabUI('visual');

        if (window.Modal) {
            Modal.open('#templateCreatorDialog');
        } else {
            const dialog = document.getElementById('templateCreatorDialog');
            if (dialog) { dialog.style.display = 'flex'; dialog.classList.add('is-active', 'show'); }
        }

        applyTplCreatorPreset('modern', true);
    }

    function closeTemplateCreator() {
        const finishClose = function () {
            tplCreatorDirty = false;
            if (window.Modal) {
                Modal.close('#templateCreatorDialog');
            } else {
                const dialog = document.getElementById('templateCreatorDialog');
                if (dialog) { dialog.style.display = 'none'; dialog.classList.remove('is-active', 'show'); }
            }
            const iframe = getTplCreatorIframe();
            if (iframe) iframe.srcdoc = '';
            tplCreatorPreviewReady = false;
            clearTplCreatorSelection();
        };
        if (tplCreatorDirty && typeof showConfirm === 'function') {
            showConfirm(tplCreatorT('modals.tpl_creator_confirm_close', 'В шаблоне есть несохранённые изменения. Закрыть без сохранения?'))
                .then(function (ok) { if (ok) finishClose(); });
        } else {
            finishClose();
        }
    }

    function createTemplateFromCreator() {
        const titleInput = document.getElementById('tplCreatorTitle');
        const slugInput = document.getElementById('tplCreatorSlug');
        const descInput = document.getElementById('tplCreatorDescription');
        const codeInput = document.getElementById('tplCreatorCodeInput');

        const title = titleInput ? titleInput.value.trim() : '';
        let slug = slugInput ? slugInput.value.trim() : '';
        const description = descInput ? descInput.value.trim() : '';
        const code = tplCreatorMode === 'code'
            ? (codeInput ? codeInput.value : tplCreatorCode)
            : (serializeTplCreatorVisualDocument() || tplCreatorCode);

        if (!title) {
            showNotification(tplCreatorT('modals.tpl_creator_err_title', 'Укажите название шаблона'), 'warning');
            if (titleInput) titleInput.focus();
            return;
        }
        slug = slug.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
        if (!slug) {
            showNotification(tplCreatorT('modals.tpl_creator_err_slug', 'Укажите имя файла латиницей'), 'warning');
            if (slugInput) slugInput.focus();
            return;
        }
        if (!code || !code.trim()) {
            showNotification(tplCreatorT('modals.tpl_creator_err_code', 'Код шаблона пуст'), 'warning');
            return;
        }
        const missing = PLACEHOLDER_NAMES.filter(function (name) {
            return code.indexOf('{{' + name + '}}') === -1;
        });
        if (missing.length > 0) {
            showNotification(tplCreatorT('modals.tpl_creator_missing_alert', 'В шаблоне не хватает плейсхолдеров: {list}', { list: missing.join(', ') }), 'error');
            updateTplCreatorPlaceholderStatus();
            return;
        }

        const btn = document.getElementById('tplCreatorCreateBtn');
        if (btn) btn.disabled = true;
        const headers = typeof getTemplateRequestHeaders === 'function'
            ? getTemplateRequestHeaders()
            : { 'Content-Type': 'application/json' };

        fetch('/create_template.php', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                name: slug,
                title: title,
                description: description,
                code: code
            })
        })
            .then(function (res) { return res.json(); })
            .then(function (data) {
                if (btn) btn.disabled = false;
                if (data && data.success) {
                    tplCreatorDirty = false;
                    showNotification(tplCreatorT('modals.tpl_creator_saved', 'Шаблон «{name}» создан', { name: data.name || slug }), 'success');
                    if (window.Modal) Modal.close('#templateCreatorDialog');
                    else {
                        const dialog = document.getElementById('templateCreatorDialog');
                        if (dialog) { dialog.style.display = 'none'; dialog.classList.remove('is-active', 'show'); }
                    }
                    const iframe = getTplCreatorIframe();
                    if (iframe) iframe.srcdoc = '';
                    tplCreatorPreviewReady = false;
                    clearTplCreatorSelection();
                    if (typeof openTemplateManager === 'function') openTemplateManager();
                } else {
                    if (data && data.missing && data.missing.length) {
                        showNotification(tplCreatorT('modals.tpl_creator_missing_alert', 'В шаблоне не хватает плейсхолдеров: {list}', { list: data.missing.join(', ') }), 'error');
                    } else {
                        showNotification((data && data.error) ? data.error : tplCreatorT('modals.tpl_creator_save_error', 'Не удалось создать шаблон'), 'error');
                    }
                    updateTplCreatorPlaceholderStatus();
                }
            })
            .catch(function (err) {
                if (btn) btn.disabled = false;
                console.error('Template creator save error:', err);
                showNotification(tplCreatorT('modals.tpl_creator_save_error', 'Не удалось создать шаблон'), 'error');
            });
    }

    window.openTemplateCreator = openTemplateCreator;
    window.closeTemplateCreator = closeTemplateCreator;
    window.switchTplCreatorTab = switchTplCreatorTab;
    window.selectTplCreatorParent = selectTplCreatorParent;
    window.duplicateTplCreatorElement = duplicateTplCreatorElement;
    window.deleteTplCreatorElement = deleteTplCreatorElement;
    window.createTemplateFromCreator = createTemplateFromCreator;
})();
