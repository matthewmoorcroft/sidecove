import { moveToSpaceEntries } from './space-menu-entries.js';

// The "Rename Folder" entry, worded like the tab menu's "Rename Tab" and, like it, first among the
// entries that edit the item. A folder still being created has no bookmark yet, so it has no entry.
export function folderRenameEntries({ folderId, onRename }) {
    return folderId && onRename ? [{ label: 'Rename Folder', action: onRename }] : [];
}

// The "Move to Space" entry in a folder's menu. It is left out when there is no other space to
// move to, so the menu never shows an entry that opens nothing.
export function folderMoveEntries({ spaces, currentSpaceId, onMove }) {
    const submenu = moveToSpaceEntries({ spaces, currentSpaceId, onMove });
    return submenu.length ? [{ label: 'Move to Space', submenu }] : [];
}

// Moving a folder one place up (-1) or down (1) among its siblings, as one bookmark move. Chrome
// reads a same-parent move index before removing the node, so moving to index + 1 is a no-op;
// the swap moves the later sibling to the earlier index instead. Null when there is no neighbour.
export function findFolderSwap(siblings, folderId, offset) {
    const folderIndex = siblings.findIndex(sibling => String(sibling.id) === String(folderId));
    const neighborIndex = folderIndex + offset;
    if (folderIndex === -1 || neighborIndex < 0 || neighborIndex >= siblings.length) return null;
    return {
        id: siblings[Math.max(folderIndex, neighborIndex)].id,
        index: Math.min(folderIndex, neighborIndex)
    };
}

// A folder's right-click menu, as showMenu entries. A folder drawn without its bookmark id offers
// Delete Folder only.
export function folderMenuEntries({
    canCreate,
    canMoveUp,
    canMoveDown,
    hasId,
    renameEntries = [],
    moveEntries = [],
    actions
}) {
    return [
        ...(hasId ? renameEntries : []),
        ...(hasId && canCreate ? [{ label: 'New Folder', action: actions.newFolder }] : []),
        ...(canMoveUp ? [{ label: 'Move Up', action: actions.moveUp }] : []),
        ...(canMoveDown ? [{ label: 'Move Down', action: actions.moveDown }] : []),
        ...(hasId ? [{ label: 'Change Folder Icon…', action: actions.changeIcon }] : []),
        ...(hasId ? moveEntries : []),
        { label: 'Delete Folder', action: actions.deleteFolder }
    ];
}
