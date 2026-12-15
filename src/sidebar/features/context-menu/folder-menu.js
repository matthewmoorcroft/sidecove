import { Logger } from '../../../shared/logger.js';
import { showMenu } from '../../dom-manager.js';
import { findFolderSwap, folderMenuEntries, folderMoveEntries, folderRenameEntries } from './folder-menu-entries.js';
import { liveFolder } from './live-target.js';
import { keepFolder, remakeFolder } from '../delete-undo/bookmark-tree-undo.js';

// The right-click menu of a folder in a space. It goes through showMenu like every other menu, so
// it replaces any open popup, stays inside the panel and closes by the same rule. It is built
// after reading the bookmark tree, so it opens only if no later gesture came first.
// `deps` carries what lives in sidebar.js: chrome, spaces, space, getSpaceBookmarkFolder,
// canCreateFolder, createNewFolder, showFolderIconPicker, moveToSpace and deleteFolder.
export async function showFolderMenu(folderElement, x, y, isCurrent, deps) {
    const { chrome } = deps;
    // Read the row's place before the first await: a redraw during the reads below takes the row
    // out of the list, and a detached row has no space and no parent folder.
    const currentSpaceId = folderElement.closest('.space')?.dataset.spaceId;
    const parentFolderId = folderElement.parentElement?.closest('.folder')?.dataset.bookmarkId;
    const folderId = folderElement.dataset.bookmarkId;
    const spaceFolder = await deps.getSpaceBookmarkFolder(deps.space);
    const canCreate = Boolean(folderId) && (await deps.canCreateFolder(spaceFolder.id, folderId));
    const parentId = String(parentFolderId || spaceFolder.id);
    // Folders render in bookmark order whatever the invert setting.
    const siblings = await chrome.bookmarks.getChildren(parentId);
    if (!isCurrent()) return;

    const move = offset => async () => {
        try {
            const swap = findFolderSwap(await chrome.bookmarks.getChildren(parentId), folderId, offset);
            if (swap) await chrome.bookmarks.move(swap.id, { parentId, index: swap.index });
        } catch (error) {
            Logger.error('Error moving folder:', error);
        }
    };
    const entries = folderMenuEntries({
        canCreate,
        canMoveUp: Boolean(findFolderSwap(siblings, folderId, -1)),
        canMoveDown: Boolean(findFolderSwap(siblings, folderId, 1)),
        hasId: Boolean(folderId),
        // The same inline editor a double-click on the folder's name opens.
        renameEntries: folderRenameEntries({
            folderId,
            onRename: whenShown(folderElement, folder =>
                folder
                    .querySelector(':scope > .folder-header')
                    ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
            )
        }),
        // The whole folder moves, as when it is dropped on a space chip, and you follow it.
        moveEntries: folderMoveEntries({
            spaces: deps.spaces,
            currentSpaceId,
            onMove: deps.moveToSpace
        }),
        actions: {
            newFolder: whenShown(folderElement, folder => deps.createNewFolder(folder.closest('.space'), folder)),
            moveUp: move(-1),
            moveDown: move(1),
            changeIcon: whenShown(folderElement, folder => deps.showFolderIconPicker(folder)),
            deleteFolder: () => deps.deleteFolder(liveFolder(folderElement) ?? folderElement, folderId)
        }
    });
    // The list may redraw under the open menu; the actions follow the folder (live-target.js).
    showMenu(x, y, entries);
}

const whenShown = (folderElement, action) => () => {
    const folder = liveFolder(folderElement);
    if (folder) return action(folder);
};

// Delete Folder: after a confirm, the bookmark folder and everything in it go, with the stored
// icons of it and of the folders inside it, and a toast offers Undo, which makes it all again in
// its place. `deps` carries chrome, confirm, removeFolderIcons, editorSessions,
// disposeEditorsInElement, updateFolderPlaceholder, updatePinnedSectionPlaceholders, and for the
// Undo showUndoToast, getLinks and setLink (favorite links) and alert.
export async function deleteFolder(folderElement, folderId, deps) {
    if (!deps.confirm('Are you sure you want to delete this folder and all its contents?')) return;
    if (folderId) {
        const kept = await keepFolder(deps.chrome, folderId).catch(error => {
            Logger.warn('Could not keep the folder for Undo:', error);
            return null;
        });
        const links = kept ? await deps.getLinks() : {};
        await deps.chrome.bookmarks.removeTree(folderId);
        if (kept) offerUndo(kept, links, deps);
    }
    const removedIds = [folderElement, ...folderElement.querySelectorAll('.folder')].map(
        element => element.dataset.bookmarkId
    );
    deps.removeFolderIcons(deps.chrome.storage.local, removedIds).catch(error =>
        Logger.error('Could not remove folder icons', error)
    );
    deps.editorSessions.dispose('folder', folderId);
    const parentFolder = folderElement.parentElement.closest('.folder');
    deps.disposeEditorsInElement(folderElement);
    folderElement.remove();
    if (parentFolder) deps.updateFolderPlaceholder(parentFolder);
    deps.updatePinnedSectionPlaceholders();
}

function offerUndo(kept, links, deps) {
    const name = kept.tree.title || 'Untitled';
    deps.showUndoToast(`Deleted folder "${name}".`, async () => {
        try {
            await remakeFolder(deps.chrome, kept, { links, setLink: deps.setLink });
        } catch (error) {
            Logger.error('Could not bring the folder back:', error);
            deps.alert(`Could not bring back "${name}": ${error.message}`);
        }
    });
}
