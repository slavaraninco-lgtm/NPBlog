function saveToHistory(force = true, markDirty = true) {
    if (isRestoringHistory) return;

    const ve = document.getElementById('contentVisual');
    const ta = document.getElementById('content');
    if (!ve || !ta) return;

    // Сбрасываем промежуточные анимации обтекания перед созданием снимка состояния
    const animating = ve.querySelectorAll('[data-wrap-animating="true"]');
    if (animating.length > 0) {
        animating.forEach(el => {
            if (typeof el._wrapAnimCleanup === 'function') {
                el._wrapAnimCleanup();
            }
        });
    }

    // В снимок истории не попадают runtime-обёртки кастомного медиаплеера.
    const visualSnapshot = (window.NPBlogMediaPlayer && typeof window.NPBlogMediaPlayer.serialize === 'function')
        ? window.NPBlogMediaPlayer.serialize(ve)
        : ve.innerHTML;

    const currentState = {
        visual: visualSnapshot,
        code: ta.value,
        mode: editorMode,
        visualSelection: getSelectionOffsets(ve),
        codeSelection: { start: ta.selectionStart, end: ta.selectionEnd }
    };

    if (force) {
        lastActionType = 'formatting';
        cursorMoved = false;
        // Удаляем все состояния после текущего индекса
        historyStack = historyStack.slice(0, historyIndex + 1);
        historyStack.push(currentState);
        historyIndex++;

        while (historyStack.length > MAX_HISTORY_STATES) {
            historyStack.shift();
            historyIndex = Math.max(0, historyIndex - 1);
        }
        if (markDirty && typeof markEditorDirty === 'function') {
            markEditorDirty();
        }
    }

    updateUndoRedoButtons();

    // Сохраняем в файл с задержкой
    clearTimeout(historySaveTimeout);
    historySaveTimeout = setTimeout(() => {
        saveHistoryToFile();
    }, 1000);
}

function saveHistoryToFile() {
    if (window.api && window.api.history) {
        window.api.history.save('edit', `Снимок редактирования (шаг ${historyIndex})`).catch(() => {});
        return;
    }
    fetch('/api/v1/system/history', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            action: 'edit',
            details: `Снимок редактирования (шаг ${historyIndex})`
        })
    }).catch(error => {
        console.error('Ошибка сохранения истории:', error);
    });
}

function loadHistoryFromFile() {
    if (window.api && window.api.history) {
        window.api.history.list().then(list => {
            updateUndoRedoButtons();
        }).catch(error => {
            console.error('Ошибка загрузки истории:', error);
        });
        return;
    }
    fetch('/api/v1/system/history')
        .then(response => response.json())
        .then(data => {
            updateUndoRedoButtons();
        })
        .catch(error => {
            console.error('Ошибка загрузки истории:', error);
        });
}

function undoEdit() {
    if (historyIndex <= 0) return;

    historyIndex--;
    restoreHistoryState(historyStack[historyIndex]);
    updateUndoRedoButtons();
    saveHistoryToFile();
}

function redoEdit() {
    if (historyIndex >= historyStack.length - 1) return;

    historyIndex++;
    restoreHistoryState(historyStack[historyIndex]);
    updateUndoRedoButtons();
    saveHistoryToFile();
}

function restoreHistoryState(state) {
    if (!state) return;
    isRestoringHistory = true;

    const ve = document.getElementById('contentVisual');
    const ta = document.getElementById('content');

    if (ve) {
        const animating = ve.querySelectorAll('[data-wrap-animating="true"]');
        if (animating.length > 0) {
            animating.forEach(el => {
                if (typeof el._wrapAnimCleanup === 'function') {
                    el._wrapAnimCleanup();
                }
            });
        }
    }

    if (ve && state.visual !== undefined) ve.innerHTML = state.visual;
    if (ta && state.code !== undefined) ta.value = state.code;

    // Восстанавливаем обработчики для изображений, таблиц и медиа
    if (typeof wrapExistingEditorImages === 'function') wrapExistingEditorImages();
    if (typeof addColumnResizers === 'function') addColumnResizers();
    if (window.VisualEngine) window.VisualEngine.normalizeDOM(ve);

    // Восстанавливаем выделение
    if (state.mode === 'visual' && ve) {
        ve.focus();
        if (state.visualSelection) {
            setSelectionOffsets(ve, state.visualSelection.start, state.visualSelection.end);
        }
        if (window.VisualEngine) {
            window.VisualEngine.saveSelection();
            window.VisualEngine.updateActiveButtons();
        }
    } else if (ta) {
        ta.focus();
        if (state.codeSelection) {
            ta.setSelectionRange(state.codeSelection.start, state.codeSelection.end);
        }
    }

    isRestoringHistory = false;
}

function updateUndoRedoButtons() {
    const undoBtn = document.getElementById('undoBtn');
    const redoBtn = document.getElementById('redoBtn');

    if (undoBtn) {
        undoBtn.disabled = historyIndex <= 0;
        undoBtn.style.opacity = historyIndex <= 0 ? '0.4' : '1';
        undoBtn.style.cursor = historyIndex <= 0 ? 'not-allowed' : 'pointer';
    }

    if (redoBtn) {
        redoBtn.disabled = historyIndex >= historyStack.length - 1;
        redoBtn.style.opacity = historyIndex >= historyStack.length - 1 ? '0.4' : '1';
        redoBtn.style.cursor = historyIndex >= historyStack.length - 1 ? 'not-allowed' : 'pointer';
    }
}

function clearHistory() {
    historyStack = [];
    historyIndex = -1;
    updateUndoRedoButtons();

    // Очищаем файл истории
    if (window.api && window.api.history) {
        window.api.history.clear().catch(error => {
            console.error('Ошибка очистки истории:', error);
        });
        return;
    }
    fetch('/api/v1/system/history', {
        method: 'DELETE'
    }).catch(error => {
        console.error('Ошибка очистки истории:', error);
    });
}
