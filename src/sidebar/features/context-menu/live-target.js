// A menu stays open while the list redraws (a tab loads, a bookmark changes), and a redraw replaces
// the rows and folders it was opened on. So a menu's actions act on the row or folder shown now,
// found by its tab id or bookmark id, and do nothing when it is no longer shown.

const byData = (doc, selector, name, value) =>
    value ? doc.querySelector(`${selector}[data-${name}=${JSON.stringify(String(value))}]`) : null;

export function liveRow(row) {
    if (row.isConnected) return row;
    const doc = row.ownerDocument;
    return (
        byData(doc, '.tab', 'tab-id', row.dataset.tabId) ?? byData(doc, '.tab', 'bookmark-id', row.dataset.bookmarkId)
    );
}

export function liveFolder(folder) {
    if (folder.isConnected) return folder;
    return byData(folder.ownerDocument, '.folder', 'bookmark-id', folder.dataset.bookmarkId);
}
