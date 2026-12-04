// Marks the active tab's row in the panel. When that tab is half of a split view, the other
// half is on screen beside it too, so its row gets split-active.
import { syncSplitActiveState } from '../split-view/split-rows.js';

export function activateTabInDOM(tabId) {
    // Remove active class from all tabs and pinned favicons
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active', 'split-active'));
    document.querySelectorAll('.pinned-favicon').forEach(f => f.classList.remove('active'));

    // If there's a tab element with this ID, mark it active (and its visible split partner, if any)
    const targetTab = document.querySelector(`[data-tab-id="${tabId}"]`);
    if (targetTab) {
        targetTab.classList.add('active');
        syncSplitActiveState(document, targetTab);
    }
}

/**
 * Clear active state from all tabs and pinned favicons
 */
export function clearAllActiveStates() {
    document.querySelectorAll('.tab, .pinned-favicon').forEach(el => el.classList.remove('active', 'split-active'));
}
