import { LocalStorage } from './localstorage.js';

// Bookmark folders under the Sidecove folder are the durable space definitions, whether or not
// Chrome's tab groups are synced. The store runs this on every worker start and panel read, so a
// folder added, renamed or moved in Chrome's bookmarks is a space with that name, in that order.
// Says whether the spaces changed.
export async function discoverBookmarkSpaces(store) {
    const before = JSON.stringify(store.spaces);
    const root = await LocalStorage.getOrCreateSidecoveFolder();
    const folders = (await chrome.bookmarks.getChildren(root.id)).filter(node => !node.url);
    for (const folder of folders) {
        let space = store.spaces.find(space => space.bookmarkFolderId === folder.id);
        if (!space) {
            // Recover a missing/stale folder association without duplicating the space.
            space = store.spaces.find(
                space => space.name === folder.title && !folders.some(node => node.id === space.bookmarkFolderId)
            );
            if (space) space.bookmarkFolderId = folder.id;
            else {
                store.spaces.push(await store.makeSpace(folder.title, 'grey', folder));
                continue;
            }
        }
        space.name = folder.title;
    }
    // Bookmark folders are durable, so discovery also restores their order in the switcher.
    const rank = new Map(folders.map((folder, index) => [folder.id, index]));
    store.spaces.sort(
        (a, b) => (rank.get(a.bookmarkFolderId) ?? folders.length) - (rank.get(b.bookmarkFolderId) ?? folders.length)
    );
    return before !== JSON.stringify(store.spaces);
}
