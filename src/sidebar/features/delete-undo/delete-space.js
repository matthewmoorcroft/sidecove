import { Logger } from '../../../shared/logger.js';
import { LocalStorage } from '../../../shared/localstorage.js';
import { spaceForActivation } from '../../../shared/space-membership.js';
import { reopenClosedTabs } from '../../../shared/reopen-tabs.js';
import { keepFolder, remakeFolder } from './bookmark-tree-undo.js';

// Delete Space: its bookmark folder and its registry entry go, and its open tabs close. A toast
// then offers Undo, which brings the space back with the same id, colour and icon (so Archived
// still knows it), makes its bookmark folder again, and reopens its tabs in its tab list; its
// favorites come back as favorites. `d` is what the panel gives it to work with.
export async function deleteSpace(spaceId, d) {
    Logger.log('Deleting space:', spaceId);
    const space = d.spaces().find(s => s.id === spaceId);
    if (!space) return;
    d.editorSessions.dispose('folder-pending', spaceId);
    d.editorSessions.dispose('space', spaceId);
    const folderToDelete = await d.getSpaceBookmarkFolder(space);
    const kept = await keepSpace(space, folderToDelete.id, d.spaces());
    await chrome.bookmarks.removeTree(folderToDelete.id);
    await LocalStorage.removeSpaceRegistryEntry(folderToDelete.id);
    // Close live tabs owned by the deleted space.
    const { perSpacePinnedFavorites = false } = await chrome.storage.sync.get('perSpacePinnedFavorites');
    const ownedTabs = (await chrome.tabs.query({})).filter(
        t => spaceForActivation(d.spaces(), t.id, perSpacePinnedFavorites)?.id === spaceId
    );

    // Remove space from array
    d.setSpaces(d.spaces().filter(s => s.id !== spaceId));
    await d.saveSpaces();
    if (ownedTabs.length) await chrome.tabs.remove(ownedTabs.map(t => t.id));

    // Remove space element from DOM
    const spaceElement = document.querySelector(`[data-space-id="${spaceId}"]`);
    if (spaceElement) {
        d.disposeEditorsInElement(spaceElement);
        spaceElement.remove();
    }

    // If this was the active space, switch to another space
    if (d.activeSpaceId() === spaceId && d.spaces().length > 0) {
        await d.setActiveSpace(d.spaces()[0].id);
    }

    // Save changes
    d.saveSpaces();
    await d.updateSpaceSwitcher();
    if (kept) d.showUndoToast(`Deleted space "${space.name}".`, () => bringBack(kept, d));
}

// What Undo needs: the space, its bookmark folder, its registry entry and its open tabs' pages.
async function keepSpace(space, folderId, spaces) {
    try {
        const tabs = new Map((await chrome.tabs.query({})).map(tab => [tab.id, tab]));
        return {
            space: structuredClone(space),
            folder: await keepFolder(chrome, folderId),
            entry: (await LocalStorage.getSpaceRegistry())[folderId] || null,
            index: spaces.indexOf(space),
            tabs: space.temporaryTabs
                .map(id => tabs.get(id))
                .filter(tab => tab?.url)
                .map(tab => ({ url: tab.url, spaceId: space.id, addedToArchive: false }))
        };
    } catch (error) {
        Logger.warn('Could not keep the space for Undo:', error);
        return null;
    }
}

async function bringBack(kept, d) {
    const { space } = kept;
    try {
        // Listed again first, under its old folder: the store gives it the new folder of the same
        // name when that appears, so it keeps its id.
        const restored = { ...space, spaceBookmarks: [], temporaryTabs: [], pinnedTabs: [] };
        const next = [...d.spaces()];
        next.splice(Math.min(kept.index, next.length), 0, restored);
        d.setSpaces(next);
        await d.saveSpaces();
        const ids = await remakeFolder(chrome, kept.folder);
        const folderId = ids.get(String(kept.folder.tree.id));
        await LocalStorage.restoreSpaceRegistryEntry(folderId, kept.entry);
        await d.adoptStoredSpaces(await d.fetchSpaces());
        // New tabs join the top of an inverted list, so reopen bottom-up to keep the order.
        const tabs = (await d.invertTabOrder()) ? [...kept.tabs].reverse() : kept.tabs;
        await reopenClosedTabs(tabs, d.windowId, {
            createTab: props => chrome.tabs.create(props),
            assignTab: d.assignTab,
            removeArchivedTab: async () => {}
        });
        await d.adoptStoredSpaces(await d.fetchSpaces());
        // The panel listed the space itself above, so adopting the store's list does not draw it.
        const shown = d.spaces().find(s => s.id === space.id);
        if (shown) d.drawSpace(shown);
        await d.updateSpaceSwitcher();
        await d.setActiveSpace(space.id);
    } catch (error) {
        Logger.error('Could not bring the space back:', error);
        alert(`Could not bring back "${space.name}": ${error.message}`);
    }
}
