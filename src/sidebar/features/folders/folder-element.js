import { toggleOnHeaderClick } from '../folder-toggle/header-click.js';
import { Logger } from '../../../shared/logger.js';

// A folder row, built from the space template's folder template. New folders and folders read from
// bookmarks are built and wired the same way here; only how a rename is saved differs.
export function cloneFolderElement() {
    const template = document.getElementById('folderTemplate');
    const folderElement = template.content.cloneNode(true).querySelector('.folder');
    return {
        folderElement,
        header: folderElement.querySelector('.folder-header'),
        title: folderElement.querySelector('.folder-title'),
        nameInput: folderElement.querySelector('.folder-name'),
        toggle: folderElement.querySelector('.folder-toggle'),
        content: folderElement.querySelector('.folder-content')
    };
}

// Its right-click menu, its drag handles, and a click on its header to open or close it.
// `d`: `setupContextMenu`, `setupDragHandlers`, `setCollapsed`, `collapsedFolderShownTabs`.
export function wireFolder(parts, space, d) {
    const { folderElement, header, nameInput } = parts;
    d.setupContextMenu(folderElement, space);
    d.setupDragHandlers(folderElement);
    toggleOnHeaderClick(header, nameInput, () => {
        // Clear the tracked shown tabs when user manually toggles the folder (Arc behavior).
        d.collapsedFolderShownTabs.delete(folderElement);
        d.setCollapsed(folderElement, !folderElement.classList.contains('collapsed'));
    });
}

/**
 * Double-click the header to rename the folder; Enter or leaving the box saves, Escape keeps the
 * old name. The rename runs in an editor session, so Enter and blur cannot save twice.
 *
 * @param {object} parts what `cloneFolderElement` returned
 * @param {object} rename
 * @param {object} [rename.session] a session already open (a new folder is named at once)
 * @param {() => object} rename.begin opens a session for a rename started by a double-click
 * @param {() => string} rename.savedName the name saved now
 * @param {(name: string) => Promise<void>} rename.save saves a new name
 * @param {boolean} rename.lockWhenDone makes the box read-only again once the edit ends
 * @param {boolean} rename.showSavedOnError shows the saved name again when saving fails
 * @param {object} rename.editorSessions the panel's editor sessions
 */
export function wireFolderRename(
    { header, title, nameInput, toggle },
    { session = null, begin, savedName, save, lockWhenDone, showSavedOnError, editorSessions }
) {
    let current = session;
    header.addEventListener('dblclick', e => {
        // Prevent dblclick on folder toggle button from triggering rename
        if (e.target === toggle) return;

        title.style.display = 'none';
        nameInput.style.display = 'inline-block';
        nameInput.readOnly = false;
        nameInput.disabled = false;
        if (!current) current = begin();
        nameInput.select();
        nameInput.focus();
    });

    const finish = async keep => {
        const editing = current;
        if (!editing) return;
        const newName = nameInput.value.trim();
        try {
            await editorSessions.complete(editing, async () => {
                if (keep && newName && newName !== savedName()) await save(newName);
                nameInput.value = savedName();
                if (lockWhenDone) {
                    nameInput.readOnly = true;
                    nameInput.disabled = true;
                }
                nameInput.style.display = 'none';
                title.textContent = savedName();
                title.style.display = 'inline';
            });
        } catch (error) {
            if (showSavedOnError) {
                nameInput.value = savedName();
                title.textContent = savedName();
                nameInput.style.display = 'none';
                title.style.display = 'inline';
            } else {
                Logger.error('Error updating folder name:', error);
            }
            alert(error.message);
        } finally {
            if (current === editing) current = null;
        }
    };

    nameInput.addEventListener('blur', () => finish(true));
    nameInput.addEventListener('keydown', async e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            await finish(true);
            nameInput.blur();
        } else if (e.key === 'Escape') {
            await finish(false);
            nameInput.blur();
        }
    });
}
