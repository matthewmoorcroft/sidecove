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
