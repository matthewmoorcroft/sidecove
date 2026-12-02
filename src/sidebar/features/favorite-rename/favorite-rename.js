import { Logger } from '../../../shared/logger.js';

// Renames a favorite that has no open tab. Its name is its bookmark's title, so there is no tab
// name to override: the bookmark itself is renamed. The row's own name box is used, as for an open
// tab, and an edit session holds back redraws so the box is not replaced while you type.

// The title to save, or null to keep the bookmark as it is (unchanged, or left empty).
export function favoriteTitleToSave(original, typed) {
    const title = typed.trim();
    return title && title !== original ? title : null;
}

// `bookmarks` is chrome.bookmarks; `editorSessions` the panel's EditSessionRegistry.
export function renameClosedFavorite(row, { bookmarks, editorSessions }) {
    const display = row.querySelector('.tab-title-display');
    const input = row.querySelector('.tab-title-input');
    const bookmarkId = row.dataset.bookmarkId;
    if (!display || !input || !bookmarkId) return;
    const original = display.textContent;
    const session = editorSessions.begin('favorite', bookmarkId);

    // A click in the box places the cursor; on the row it would open the favorite.
    const keepClick = event => event.stopPropagation();
    const onKey = event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        finish(event.key === 'Enter');
    };
    const onBlur = () => finish(true);
    let finished = false;
    async function finish(save) {
        if (finished) return;
        finished = true;
        input.removeEventListener('click', keepClick);
        input.removeEventListener('keydown', onKey);
        input.removeEventListener('blur', onBlur);
        const title = save ? favoriteTitleToSave(original, input.value) : null;
        input.style.display = 'none';
        display.style.display = 'inline';
        if (title) display.textContent = title;
        input.blur();
        try {
            await editorSessions.complete(session, async () => {
                if (title) await bookmarks.update(bookmarkId, { title });
            });
        } catch (error) {
            // The redraw that follows shows the bookmark's title as it is.
            Logger.warn('[FavoriteRename] Could not rename the favorite:', error);
        }
    }

    input.value = original;
    display.style.display = 'none';
    input.style.display = 'inline-block';
    input.addEventListener('click', keepClick);
    input.addEventListener('keydown', onKey);
    input.addEventListener('blur', onBlur);
    input.select();
    input.focus();
}
