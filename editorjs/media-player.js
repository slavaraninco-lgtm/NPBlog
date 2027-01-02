// ——— Кастомный аудио/видео плеер с нативным fallback для старых браузеров ———
// Скрипт прогрессивно улучшает стандартные <audio controls> и <video controls>.
// Если браузер не поддерживает нужные API, разметка остаётся нативной.
(function (window, document) {
    'use strict';

    if (window.NPBlogMediaPlayer && window.NPBlogMediaPlayer.__installed) return;

    var SVG = {
        play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
        pause: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>',
        volume: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path></svg>',
        volumeMuted: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"></path><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>',
        fullscreen: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="8 3 3 3 3 8"></polyline><polyline points="16 3 21 3 21 8"></polyline><polyline points="8 21 3 21 3 16"></polyline><polyline points="16 21 21 21 21 16"></polyline></svg>',
        fullscreenExit: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 8 8 8 8 3"></polyline><polyline points="21 8 16 8 16 3"></polyline><polyline points="3 16 8 16 8 21"></polyline><polyline points="21 16 16 16 16 21"></polyline></svg>'
    };

    var observers = [];
    var enhanceScheduled = false;
    var enhanceTarget = null;

    function t(key, fallback) {
        if (typeof window.t === 'function') {
            var value = window.t(key, fallback);
            if (value) return value;
        }
        return fallback;
    }

    /**
     * Проверяет, можно ли безопасно заменить нативный интерфейс плеера.
     * Старые браузеры без медиа-API, MutationObserver или CSS-переменных
     * получают стандартные <audio controls> / <video controls>.
     *
     * @return {boolean}
     */
    function isSupported() {
        if (!window.HTMLMediaElement || !HTMLMediaElement.prototype) return false;
        if (typeof window.MutationObserver === 'undefined') return false;
        if (typeof document.addEventListener !== 'function' || typeof document.querySelectorAll !== 'function') return false;
        if (!document.documentElement || !document.documentElement.classList) return false;
        if (!document.documentElement.style || typeof document.documentElement.style.setProperty !== 'function') return false;
        if (!window.CSS || typeof window.CSS.supports !== 'function') return false;
        try {
            if (!window.CSS.supports('--np-media-test', '1')) return false;
        } catch (e) {
            return false;
        }
        if (!('play' in HTMLMediaElement.prototype) ||
            !('pause' in HTMLMediaElement.prototype) ||
            !('currentTime' in HTMLMediaElement.prototype)) {
            return false;
        }
        return true;
    }

    /**
     * Форматирует секунды в MM:SS или H:MM:SS.
     *
     * @param {number} seconds
     * @return {string}
     */
    function formatTime(seconds) {
        if (seconds === Infinity) return t('player.live', 'ЭФИР');
        if (!isFinite(seconds) || seconds < 0) seconds = 0;
        seconds = Math.floor(seconds);
        var hours = Math.floor(seconds / 3600);
        var minutes = Math.floor((seconds % 3600) / 60);
        var secs = seconds % 60;
        var out = (minutes < 10 ? '0' : '') + minutes + ':' + (secs < 10 ? '0' : '') + secs;
        if (hours > 0) out = hours + ':' + out;
        return out;
    }

    function getMediaTitle(media, type) {
        var title = media.getAttribute('data-title') || media.getAttribute('title') || '';
        if (!title) {
            var source = media.querySelector('source[src]');
            var src = media.getAttribute('src') || (source ? source.getAttribute('src') : '');
            if (src) {
                var clean = src.split(/[?#]/)[0];
                var parts = clean.split('/');
                title = parts[parts.length - 1] || '';
                try {
                    title = decodeURIComponent(title);
                } catch (e) {}
            }
        }
        title = title.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (!title) title = type === 'video' ? t('player.video', 'Видео') : t('player.audio', 'Аудио');
        return title;
    }

    function setButtonLabel(button, label) {
        if (!button) return;
        button.setAttribute('aria-label', label);
        button.setAttribute('title', label);
    }

    function setClass(el, className, on) {
        if (!el || !el.classList) return;
        if (on) el.classList.add(className);
        else el.classList.remove(className);
    }

    function isFullscreenElement(el) {
        return document.fullscreenElement === el ||
            document.webkitFullscreenElement === el ||
            document.mozFullScreenElement === el ||
            document.msFullscreenElement === el;
    }

    function closestByClass(el, className) {
        while (el && el.nodeType === 1) {
            if (el.classList && el.classList.contains(className)) return el;
            el = el.parentNode;
        }
        return null;
    }

    function containsNode(root, el) {
        if (!root || !el) return false;
        return root === el || (root.contains && root.contains(el));
    }

    function nodeHasMedia(node) {
        if (!node || node.nodeType !== 1) return false;
        if (node.tagName && (node.tagName.toLowerCase() === 'audio' || node.tagName.toLowerCase() === 'video')) {
            return true;
        }
        if (node.classList && node.classList.contains('np-media-player')) return true;
        return !!(node.querySelector && node.querySelector('audio, video, .np-media-player'));
    }

    /**
     * Возвращает сохранённую пользователем ширину медиа (inline style или width-атрибут).
     * Значение 100% считается шириной по умолчанию, чтобы не ломать shrink-to-fit обёрток.
     *
     * @param {HTMLMediaElement} media
     * @return {string}
     */
    function getConfiguredMediaWidth(media) {
        if (!media) return '';
        var inlineWidth = media.style && media.style.width ? String(media.style.width).trim() : '';
        if (inlineWidth && inlineWidth !== '100%' && inlineWidth !== 'auto') {
            return inlineWidth;
        }
        var attrWidth = media.getAttribute ? String(media.getAttribute('width') || '').trim() : '';
        if (/^\d+(?:\.\d+)?%?$/.test(attrWidth)) {
            if (attrWidth === '100%') return '';
            return /%$/.test(attrWidth) ? attrWidth : attrWidth + 'px';
        }
        return '';
    }

    function unwrapPlayer(wrapper, restoreControls) {
        if (!wrapper || !wrapper.parentNode) return;
        var media = wrapper.querySelector('audio, video');
        if (media) {
            if (restoreControls) {
                media.controls = true;
                media.setAttribute('controls', '');
            }
            media.removeAttribute('data-np-media-enhanced');
            media.removeAttribute('data-np-media-player');
            if (media.classList) media.classList.remove('np-media-enhanced');
            if (media.classList && !media.classList.length && media.hasAttribute('class')) {
                media.removeAttribute('class');
            }
            media._npMediaPlayerBound = false;
            wrapper.parentNode.insertBefore(media, wrapper);
        }
        wrapper.parentNode.removeChild(wrapper);
    }

    function createPlayer(media) {
        if (!media || media._npMediaPlayerBound) return;
        if (closestByClass(media.parentNode, 'np-media-player')) return;
        if (!media.hasAttribute('controls')) return;

        // В редакторе медиа должно находиться в стандартной обёртке .blog-image-wrap.
        // Если её ещё нет (например, после загрузки автосохранения), создаём её заранее.
        var editor = document.getElementById('contentVisual');
        var inEditorVisual = !!(editor && containsNode(editor, media));
        if (inEditorVisual && !closestByClass(media.parentNode, 'blog-image-wrap')) {
            if (typeof window.wrapExistingEditorImages === 'function') {
                try {
                    window.wrapExistingEditorImages();
                } catch (e) {}
            }
            if (!closestByClass(media.parentNode, 'blog-image-wrap')) return;
        }

        var type = media.tagName.toLowerCase();
        var wrapper = document.createElement('div');
        wrapper.className = 'np-media-player np-media-player--' + type;
        wrapper.setAttribute('data-np-media-player', type);
        wrapper.setAttribute('contenteditable', 'false');

        // Сохраняем ранее выбранную пользователем ширину видео/аудио.
        var configuredWidth = getConfiguredMediaWidth(media);
        if (configuredWidth) {
            wrapper.style.width = configuredWidth;
            wrapper.style.maxWidth = '100%';
        }

        var progressHtml = '<div class="np-media-progress" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
            '<div class="np-media-progress-buffer"></div>' +
            '<div class="np-media-progress-fill"></div>' +
            '<div class="np-media-progress-thumb"></div>' +
        '</div>';
        var timesHtml = '<div class="np-media-times"><span class="np-media-current">0:00</span><span class="np-media-sep">/</span><span class="np-media-duration">0:00</span></div>';
        var volumeHtml = '<div class="np-media-volume-wrap">' +
            '<button type="button" class="np-media-btn np-media-mute-btn" aria-label="' + t('player.mute', 'Выключить звук') + '">' + SVG.volume + '</button>' +
            '<input type="range" class="np-media-volume" min="0" max="1" step="0.01" value="1">' +
        '</div>';

        var playBtn;
        var bigPlayBtn = null;
        var controls;
        var progressEl;
        var currentEl;
        var durationEl;

        try {
            if (type === 'video') {
                var stage = document.createElement('div');
                stage.className = 'np-media-video-stage';
                media.parentNode.insertBefore(wrapper, media);
                stage.appendChild(media);
                bigPlayBtn = document.createElement('button');
                bigPlayBtn.type = 'button';
                bigPlayBtn.className = 'np-media-big-play';
                bigPlayBtn.innerHTML = SVG.play;
                stage.appendChild(bigPlayBtn);
                wrapper.appendChild(stage);

                controls = document.createElement('div');
                controls.className = 'np-media-controls';
                controls.innerHTML =
                    '<button type="button" class="np-media-btn np-media-play-btn">' + SVG.play + '</button>' +
                    progressHtml +
                    timesHtml +
                    volumeHtml +
                    '<button type="button" class="np-media-btn np-media-fullscreen-btn">' + SVG.fullscreen + '</button>';
                wrapper.appendChild(controls);
            } else {
                media.parentNode.insertBefore(wrapper, media);
                controls = document.createElement('div');
                controls.className = 'np-media-audio-controls';
                controls.innerHTML =
                    '<button type="button" class="np-media-btn np-media-play-btn">' + SVG.play + '</button>' +
                    '<div class="np-media-audio-main">' +
                        '<div class="np-media-title"></div>' +
                        '<div class="np-media-audio-progress-row">' + progressHtml + timesHtml + '</div>' +
                    '</div>' +
                    volumeHtml;
                wrapper.appendChild(controls);
                wrapper.appendChild(media);
                var titleEl = controls.querySelector('.np-media-title');
                if (titleEl) titleEl.textContent = getMediaTitle(media, type);
            }
        } catch (e) {
            if (wrapper.parentNode) {
                unwrapPlayer(wrapper, true);
            }
            console.error('Media player init error:', e);
            return;
        }

        media.controls = false;
        media.removeAttribute('controls');
        media.setAttribute('data-np-media-enhanced', type);
        if (media.classList) media.classList.add('np-media-enhanced');
        media._npMediaPlayerBound = true;
        wrapper.__npPlayerBound = true;

        playBtn = controls.querySelector('.np-media-play-btn');
        progressEl = controls.querySelector('.np-media-progress');
        currentEl = controls.querySelector('.np-media-current');
        durationEl = controls.querySelector('.np-media-duration');
        var bufferEl = progressEl ? progressEl.querySelector('.np-media-progress-buffer') : null;
        var fillEl = progressEl ? progressEl.querySelector('.np-media-progress-fill') : null;
        var thumbEl = progressEl ? progressEl.querySelector('.np-media-progress-thumb') : null;
        var muteBtn = controls.querySelector('.np-media-mute-btn');
        var volumeInput = controls.querySelector('.np-media-volume');
        var fullscreenBtn = controls.querySelector('.np-media-fullscreen-btn');

        setButtonLabel(playBtn, t('player.play', 'Воспроизвести'));
        if (bigPlayBtn) setButtonLabel(bigPlayBtn, t('player.play', 'Воспроизвести'));
        if (muteBtn) setButtonLabel(muteBtn, t('player.mute', 'Выключить звук'));
        if (fullscreenBtn) setButtonLabel(fullscreenBtn, t('player.fullscreen', 'Полный экран'));
        if (progressEl) progressEl.setAttribute('aria-label', t('player.seek', 'Позиция воспроизведения'));
        if (volumeInput) {
            volumeInput.setAttribute('aria-label', t('player.volume', 'Громкость'));
            var initialVolume = (media.muted || media.volume === 0) ? 0 : media.volume;
            volumeInput.value = initialVolume;
        }

        function updatePlayUi(playing) {
            setClass(wrapper, 'is-playing', playing);
            if (playBtn) {
                playBtn.innerHTML = playing ? SVG.pause : SVG.play;
                setButtonLabel(playBtn, playing ? t('player.pause', 'Пауза') : t('player.play', 'Воспроизвести'));
            }
            if (bigPlayBtn) {
                setButtonLabel(bigPlayBtn, playing ? t('player.pause', 'Пауза') : t('player.play', 'Воспроизвести'));
            }
        }

        function updateVolumeUi() {
            var muted = media.muted || media.volume === 0;
            if (muteBtn) {
                muteBtn.innerHTML = muted ? SVG.volumeMuted : SVG.volume;
                setButtonLabel(muteBtn, muted ? t('player.unmute', 'Включить звук') : t('player.mute', 'Выключить звук'));
            }
            if (volumeInput) {
                volumeInput.value = muted ? 0 : media.volume;
            }
        }

        function updateTimes() {
            var current = media.currentTime || 0;
            if (currentEl) currentEl.textContent = formatTime(current);
            if (durationEl) durationEl.textContent = formatTime(media.duration);
        }

        function updateProgressFromMedia() {
            var duration = media.duration;
            var current = media.currentTime || 0;
            var ratio = (isFinite(duration) && duration > 0) ? Math.min(1, Math.max(0, current / duration)) : 0;
            if (fillEl) fillEl.style.width = (ratio * 100) + '%';
            if (thumbEl) thumbEl.style.left = (ratio * 100) + '%';
            if (progressEl) {
                progressEl.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
                progressEl.setAttribute('aria-valuetext', formatTime(current) + ' / ' + formatTime(duration));
            }
            if (isFinite(duration) && duration > 0 && media.buffered && media.buffered.length > 0) {
                var bufferedEnd = 0;
                for (var i = 0; i < media.buffered.length; i++) {
                    if (media.buffered.start(i) <= current && media.buffered.end(i) >= current) {
                        bufferedEnd = media.buffered.end(i);
                        break;
                    }
                }
                if (bufferedEnd && bufferEl) {
                    bufferEl.style.width = (Math.min(1, bufferedEnd / duration) * 100) + '%';
                }
            }
            updateTimes();
        }

        function updatePlayerLabels() {
            var playing = wrapper.classList && wrapper.classList.contains('is-playing');
            if (playBtn) {
                setButtonLabel(playBtn, playing ? t('player.pause', 'Пауза') : t('player.play', 'Воспроизвести'));
            }
            if (bigPlayBtn) {
                setButtonLabel(bigPlayBtn, playing ? t('player.pause', 'Пауза') : t('player.play', 'Воспроизвести'));
            }
            var muted = media.muted || media.volume === 0;
            if (muteBtn) {
                setButtonLabel(muteBtn, muted ? t('player.unmute', 'Включить звук') : t('player.mute', 'Выключить звук'));
            }
            if (fullscreenBtn) {
                var fs = isFullscreenElement(wrapper) || isFullscreenElement(media);
                setButtonLabel(fullscreenBtn, fs ? t('player.exit_fullscreen', 'Выйти из полноэкранного режима') : t('player.fullscreen', 'Полный экран'));
            }
            if (progressEl) progressEl.setAttribute('aria-label', t('player.seek', 'Позиция воспроизведения'));
            if (volumeInput) volumeInput.setAttribute('aria-label', t('player.volume', 'Громкость'));
            updateTimes();
        }

        wrapper.__npUpdateLabels = updatePlayerLabels;

        function togglePlay() {
            if (media.paused || media.ended) {
                try {
                    var promise = media.play();
                    if (promise && typeof promise.catch === 'function') {
                        promise.catch(function () {});
                    }
                } catch (e) {}
            } else {
                media.pause();
            }
        }

        if (playBtn) playBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            togglePlay();
        });

        if (bigPlayBtn) bigPlayBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            togglePlay();
        });

        if (type === 'video' && !inEditorVisual) {
            media.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                togglePlay();
            });
        }

        // Не даём клавишам внутри плеера запускать обработчики contenteditable-редактора.
        wrapper.addEventListener('keydown', function (e) {
            if (e.stopPropagation) e.stopPropagation();
        });

        media.addEventListener('play', function () {
            var allMedia = document.querySelectorAll('audio, video');
            for (var i = 0; i < allMedia.length; i++) {
                var other = allMedia[i];
                if (other !== media && other._npMediaPlayerBound && !other.paused) {
                    other.pause();
                }
            }
            updatePlayUi(true);
        });
        media.addEventListener('pause', function () { updatePlayUi(false); });
        media.addEventListener('ended', function () {
            updatePlayUi(false);
            updateProgressFromMedia();
        });
        media.addEventListener('loadedmetadata', function () {
            updateTimes();
            updateVolumeUi();
            updateProgressFromMedia();
        });
        media.addEventListener('durationchange', function () {
            updateTimes();
            updateProgressFromMedia();
        });
        media.addEventListener('timeupdate', function () {
            if (wrapper.__npSeeking) return;
            updateProgressFromMedia();
        });
        media.addEventListener('progress', function () {
            if (!wrapper.__npSeeking) updateProgressFromMedia();
        });
        media.addEventListener('volumechange', updateVolumeUi);
        media.addEventListener('error', function () {
            setClass(wrapper, 'is-error', true);
        });

        if (muteBtn) muteBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (media.muted || media.volume === 0) {
                media.muted = false;
                if (media.volume === 0) media.volume = 1;
            } else {
                media.muted = true;
            }
            updateVolumeUi();
        });

        if (volumeInput) {
            volumeInput.addEventListener('input', function () {
                var value = parseFloat(this.value);
                if (isNaN(value)) value = 1;
                media.volume = value;
                if (value > 0 && media.muted) media.muted = false;
                updateVolumeUi();
            });
            volumeInput.addEventListener('click', function (e) { e.stopPropagation(); });
            volumeInput.addEventListener('mousedown', function (e) { e.stopPropagation(); });
            volumeInput.addEventListener('touchstart', function (e) { e.stopPropagation(); }, false);
        }

        // Перемотка по полосе прогресса (мышь + касания + клавиатура).
        function getSeekRatio(e) {
            if (!progressEl) return 0;
            var rect = progressEl.getBoundingClientRect();
            if (!rect.width) return 0;
            var clientX = e.clientX;
            if (e.touches && e.touches.length) clientX = e.touches[0].clientX;
            else if (e.changedTouches && e.changedTouches.length) clientX = e.changedTouches[0].clientX;
            return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        }

        function applySeekRatio(ratio) {
            if (!isFinite(media.duration) || media.duration <= 0) return;
            var newTime = ratio * media.duration;
            try {
                media.currentTime = newTime;
            } catch (e) {}
            if (currentEl) currentEl.textContent = formatTime(newTime);
            if (fillEl) fillEl.style.width = (ratio * 100) + '%';
            if (thumbEl) thumbEl.style.left = (ratio * 100) + '%';
        }

        if (progressEl) {
            var onSeekMove = function (e) {
                if (!wrapper.__npSeeking) return;
                if (e.cancelable) e.preventDefault();
                applySeekRatio(getSeekRatio(e));
            };
            var onSeekEnd = function (e) {
                if (!wrapper.__npSeeking) return;
                if (e && e.type === 'touchend') applySeekRatio(getSeekRatio(e));
                wrapper.__npSeeking = false;
                setClass(wrapper, 'is-seeking', false);
                document.removeEventListener('mousemove', onSeekMove, false);
                document.removeEventListener('mouseup', onSeekEnd, false);
                document.removeEventListener('touchmove', onSeekMove, false);
                document.removeEventListener('touchend', onSeekEnd, false);
            };
            var onSeekStart = function (e) {
                if (e.type === 'mousedown' && e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                wrapper.__npSeeking = true;
                setClass(wrapper, 'is-seeking', true);
                applySeekRatio(getSeekRatio(e));
                document.addEventListener('mousemove', onSeekMove, false);
                document.addEventListener('mouseup', onSeekEnd, false);
                document.addEventListener('touchmove', onSeekMove, false);
                document.addEventListener('touchend', onSeekEnd, false);
            };
            progressEl.addEventListener('mousedown', onSeekStart, false);
            progressEl.addEventListener('touchstart', onSeekStart, false);
            progressEl.addEventListener('click', function (e) { e.stopPropagation(); });
            progressEl.addEventListener('keydown', function (e) {
                var key = e.key || e.keyCode;
                var step = 5;
                if (key === 'ArrowLeft' || key === 37) {
                    e.preventDefault();
                    applySeekRatio(Math.max(0, ((media.currentTime || 0) - step) / (media.duration || 1)));
                } else if (key === 'ArrowRight' || key === 39) {
                    e.preventDefault();
                    applySeekRatio(Math.min(1, ((media.currentTime || 0) + step) / (media.duration || 1)));
                } else if (key === 'Home' || key === 36) {
                    e.preventDefault();
                    applySeekRatio(0);
                } else if (key === 'End' || key === 35) {
                    e.preventDefault();
                    applySeekRatio(1);
                }
            });
        }

        // Полноэкранный режим для видео.
        if (fullscreenBtn) {
            var requestFs = wrapper.requestFullscreen || wrapper.webkitRequestFullscreen || wrapper.mozRequestFullScreen || wrapper.msRequestFullscreen || media.webkitEnterFullscreen;
            if (!requestFs) {
                fullscreenBtn.style.display = 'none';
            } else {
                fullscreenBtn.addEventListener('click', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isFullscreenElement(wrapper) || isFullscreenElement(media)) {
                        if (document.exitFullscreen) document.exitFullscreen();
                        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
                        else if (document.mozCancelFullScreen) document.mozCancelFullScreen();
                        else if (document.msExitFullscreen) document.msExitFullscreen();
                    } else if (wrapper.requestFullscreen) {
                        var fsPromise = wrapper.requestFullscreen();
                        if (fsPromise && typeof fsPromise.catch === 'function') fsPromise.catch(function () {});
                    } else if (wrapper.webkitRequestFullscreen) {
                        wrapper.webkitRequestFullscreen();
                    } else if (wrapper.mozRequestFullScreen) {
                        wrapper.mozRequestFullScreen();
                    } else if (wrapper.msRequestFullscreen) {
                        wrapper.msRequestFullscreen();
                    } else if (media.webkitEnterFullscreen) {
                        media.webkitEnterFullscreen();
                    }
                });
            }
            var onFsChange = function () {
                var fs = isFullscreenElement(wrapper) || isFullscreenElement(media);
                setClass(wrapper, 'is-fullscreen', fs);
                if (fullscreenBtn) {
                    fullscreenBtn.innerHTML = fs ? SVG.fullscreenExit : SVG.fullscreen;
                    setButtonLabel(fullscreenBtn, fs ? t('player.exit_fullscreen', 'Выйти из полноэкранного режима') : t('player.fullscreen', 'Полный экран'));
                }
                // Скрываем редакторский оверлей на время полноэкранного режима,
                // чтобы он не пытался измерять обёртку медиа вне потока.
                if (typeof window.hideGlobalMediaOverlay === 'function') {
                    try { window.hideGlobalMediaOverlay(); } catch (e) {}
                }
            };
            document.addEventListener('fullscreenchange', onFsChange);
            document.addEventListener('webkitfullscreenchange', onFsChange);
            document.addEventListener('mozfullscreenchange', onFsChange);
            document.addEventListener('MSFullscreenChange', onFsChange);
        }

        updatePlayUi(!media.paused);
        updateVolumeUi();
        updateTimes();
        updateProgressFromMedia();
        updatePlayerLabels();
    }

    function enhanceAll(root) {
        if (!isSupported()) return;
        root = root || document;
        if (!root.querySelectorAll) root = document;

        var existingWrappers = root.querySelectorAll('.np-media-player');
        for (var w = 0; w < existingWrappers.length; w++) {
            if (!existingWrappers[w].__npPlayerBound) {
                unwrapPlayer(existingWrappers[w], true);
            }
        }

        var mediaList = root.querySelectorAll('audio[controls], video[controls], audio.np-media-enhanced, video.np-media-enhanced');
        for (var i = 0; i < mediaList.length; i++) {
            var media = mediaList[i];
            if (media._npMediaPlayerBound) continue;
            createPlayer(media);
        }
    }

    function scheduleEnhance(root) {
        enhanceTarget = root || null;
        if (enhanceScheduled) return;
        enhanceScheduled = true;
        setTimeout(function () {
            enhanceScheduled = false;
            var target = enhanceTarget;
            enhanceTarget = null;
            enhanceAll(target || document);
        }, 40);
    }

    function attachObserver(root) {
        if (typeof MutationObserver === 'undefined') return;
        var target = root && root.nodeType === 1 ? root : (root === document ? document.body : null);
        if (!target) return;
        for (var i = 0; i < observers.length; i++) {
            if (observers[i].__npTarget === target) return;
        }
        var observer = new MutationObserver(function (mutations) {
            for (var m = 0; m < mutations.length; m++) {
                var added = mutations[m].addedNodes;
                if (!added || !added.length) continue;
                for (var n = 0; n < added.length; n++) {
                    if (nodeHasMedia(added[n])) {
                        scheduleEnhance(root);
                        return;
                    }
                }
            }
        });
        observer.__npTarget = target;
        observer.observe(target, { childList: true, subtree: true });
        observers.push(observer);
    }

    /**
     * Превращает разметку плеера обратно в стандартные <audio controls>/<video controls>.
     * Используется перед сохранением, автосохранением и созданием снимков истории.
     *
     * @param {HTMLElement} root
     */
    function cleanForSave(root) {
        if (!root || !root.querySelectorAll) return;
        var wrappers = root.querySelectorAll('.np-media-player');
        for (var i = wrappers.length - 1; i >= 0; i--) {
            unwrapPlayer(wrappers[i], true);
        }
        var mediaList = root.querySelectorAll('audio, video');
        for (var j = 0; j < mediaList.length; j++) {
            mediaList[j].removeAttribute('data-np-media-enhanced');
            mediaList[j].removeAttribute('data-np-media-player');
            if (mediaList[j].classList) mediaList[j].classList.remove('np-media-enhanced');
            if (mediaList[j].classList && !mediaList[j].classList.length && mediaList[j].hasAttribute('class')) {
                mediaList[j].removeAttribute('class');
            }
            mediaList[j]._npMediaPlayerBound = false;
        }
    }

    /**
     * Возвращает HTML-строку без runtime-обёрток плеера, не меняя живой DOM.
     *
     * @param {HTMLElement} root
     * @return {string}
     */
    function serialize(root) {
        if (!root) return '';
        if (!root.querySelector || !root.querySelector('.np-media-player')) {
            return root.innerHTML;
        }
        var clone = root.cloneNode(true);
        cleanForSave(clone);
        return clone.innerHTML;
    }

    function getDefaultRoot() {
        var editor = document.getElementById('contentVisual');
        if (editor) return editor;
        var article = document.getElementById('npblog-post-content');
        if (article) return article;
        return document;
    }

    function init(root) {
        if (!isSupported()) return;
        root = root || getDefaultRoot();
        enhanceAll(root);
        attachObserver(root);
    }

    if (typeof window.addEventListener === 'function') {
        window.addEventListener('npblog:langchange', function () {
            var players = document.querySelectorAll('.np-media-player');
            for (var i = 0; i < players.length; i++) {
                if (typeof players[i].__npUpdateLabels === 'function') {
                    players[i].__npUpdateLabels();
                }
            }
        });
    }

    window.NPBlogMediaPlayer = {
        __installed: true,
        supports: isSupported,
        init: init,
        enhanceAll: enhanceAll,
        scheduleEnhance: scheduleEnhance,
        cleanForSave: cleanForSave,
        serialize: serialize
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { init(); }, false);
    } else {
        init();
    }
})(window, document);
