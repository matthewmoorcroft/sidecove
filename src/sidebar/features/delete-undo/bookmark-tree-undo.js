// Undo for Delete Folder and Delete Space: what a deleted bookmark folder held, kept so it can be
// made again in its place. Chrome gives the new folders and bookmarks new ids, so what Sidecove
// keeps by id (folder icons, open or closed folders, favorite links) moves to the new ids.
// `chromeApi` is passed in so this can be tested.

export const FOLDER_KEY_PREFIXES = ['folderIcon:', 'folderCollapsed:'];

// Every folder id in the tree, the folder itself first.
export function folderIdsIn(node) {
    return node.url ? [] : [node.id, ...(node.children || []).flatMap(folderIdsIn)];
}

// The folder's tree, and what is stored under its folders' ids.
export async function keepFolder(chromeApi, folderId) {
    const [tree] = await chromeApi.bookmarks.getSubTree(folderId);
    const keys = folderIdsIn(tree).flatMap(id => FOLDER_KEY_PREFIXES.map(prefix => `${prefix}${id}`));
    const stored = await chromeApi.storage.local.get(keys);
    return { tree, stored };
}

// Makes the tree again, in order, at `parentId` and `index`; returns old id -> new id.
export async function remakeTree(chromeApi, node, parentId = node.parentId, index = node.index) {
    const ids = new Map();
    async function make(item, parent, at) {
        const made = await chromeApi.bookmarks.create({
            parentId: parent,
            ...(at === undefined ? {} : { index: at }),
            title: item.title,
            ...(item.url ? { url: item.url } : {})
        });
        ids.set(String(item.id), made.id);
        for (const child of item.children || []) await make(child, made.id, undefined);
    }
    await make(node, parentId, index);
    return ids;
}

// What was stored under the old folder ids, under the new ones.
export function movedFolderKeys(stored, ids) {
    const moved = {};
    for (const [key, value] of Object.entries(stored || {})) {
        const prefix = FOLDER_KEY_PREFIXES.find(p => key.startsWith(p));
        const newId = prefix && ids.get(key.slice(prefix.length));
        if (newId) moved[`${prefix}${newId}`] = value;
    }
    return moved;
}

// Favorite links to the old bookmarks, now to the new ones: [tabId, link].
export function movedLinks(links, ids) {
    return Object.entries(links || {})
        .filter(([, link]) => ids.has(String(link?.bookmarkId)))
        .map(([tabId, link]) => [Number(tabId), { ...link, bookmarkId: ids.get(String(link.bookmarkId)) }]);
}

// Makes the folder again where it was, with its icons and open or closed state, and links the open
// tabs that were its favorites to the new bookmarks. Returns old id -> new id.
export async function remakeFolder(chromeApi, kept, { links = {}, setLink = async () => {} } = {}) {
    const ids = await remakeTree(chromeApi, kept.tree);
    const moved = movedFolderKeys(kept.stored, ids);
    if (Object.keys(moved).length) await chromeApi.storage.local.set(moved);
    for (const [tabId, link] of movedLinks(links, ids)) await setLink(tabId, link);
    return ids;
}
