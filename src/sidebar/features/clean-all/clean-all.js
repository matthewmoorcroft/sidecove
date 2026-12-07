/**
 * Clean All - clear a space's temporary tabs without losing them.
 *
 * Arc's Clear can be undone and its tabs stay in the archive. The service worker does the work,
 * in one step each (see background/pending-clean.js): Clear archives every cleared tab, and the
 * tabs leave the list at once but stay open, hidden and muted, while the Undo toast is on screen;
 * the worker closes them afterwards. Undo shows the same tabs again, which works for a local file
 * that Chrome could not reopen. The panel picks the tabs and moves you off the one you are on.
 * Chrome calls are injected so the order of operations can be tested.
 */
import { pickTabAfterClose } from '../close-tab/close-focus.js';
import { isProtectedFavorite } from '../../../shared/favorite-safety.js';
import { isUntouchedPage } from '../../../shared/new-tab-page.js';
import { PENDING_CLEAN_MESSAGE } from '../../../shared/pending-clean.js';

// An untouched New Tab has nothing worth keeping: archiving it only adds a "New tab" entry and
// opens another one. Clear, and the button that offers it, leave such tabs out.
export const clearableTabs = tabs => tabs.filter(tab => !isUntouchedPage(tab));

// What Clear closes: the tabs left once favorites, which it never closes, and untouched New Tabs
// are out. The Clear button and Clear itself both use this, so the button never offers nothing.
export const closableTabs = (tabs, { protectedIds, bindings, favoriteUrlKeys }) =>
    clearableTabs(tabs.filter(tab => !isProtectedFavorite(tab, protectedIds, bindings, favoriteUrlKeys)));

// The tab being shown must not be one that is about to disappear from the list. Move to the
// one a close would have shown next, or to a New Tab when none is left.
export async function stepOffClearedTabs(
    clearedIds,
    { activeTabId, displayOrder, openTabIds, activateTab, openNewTab }
) {
    if (!clearedIds.has(activeTabId)) return;
    const open = new Set(await openTabIds());
    const isOpen = id => open.has(id) && !clearedIds.has(id);
    const target = pickTabAfterClose(displayOrder, activeTabId, isOpen) ?? displayOrder.find(isOpen);
    if (target === undefined) await openNewTab();
    else await activateTab(target);
}

// A tab with no address cannot go into Archived, so Clear leaves it open and listed.
const archivable = tabs => tabs.filter(tab => tab.url);

// `records`: what the worker archived and hid, for the toast's Undo.
export async function clearTabs(tabs, spaceId, spaceOrder, api) {
    const clearing = archivable(tabs);
    if (!clearing.length) return null;
    await stepOffClearedTabs(new Set(clearing.map(tab => tab.id)), api);
    const {
        records = [],
        batchId,
        closeAt,
        spaces
    } = await api.startPendingClean({
        spaceId,
        tabIds: clearing.map(tab => tab.id),
        order: spaceOrder
    });
    if (!records.length) return null;
    return { records, batchId, closeAt, spaces };
}

// Undo shows the hidden tabs again; the worker reopens any that are gone by then and takes back
// the archive entries Clear made.
export const undoClear = (records, batchId, windowId, api) => api.undoPendingClean({ batchId, records, windowId });

async function request(action, payload) {
    const response = await chrome.runtime.sendMessage({ type: PENDING_CLEAN_MESSAGE, action, ...payload });
    if (!response?.success) throw new Error(response?.error || 'Clean All is unavailable');
    return response;
}

export const startPendingClean = payload => request('start', payload);
export const undoPendingClean = ({ batchId, records, windowId }) => request('undo', { batchId, records, windowId });
