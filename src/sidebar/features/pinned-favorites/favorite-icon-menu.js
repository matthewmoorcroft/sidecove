import { Logger } from '../../../shared/logger.js';
import { tabMenuEntries } from '../context-menu/tab-menu-entries.js';

// The right-click menu of a favorite in the top bar whose tab is open, here or in another window.
// Its items come from the one tab menu layout (tab-menu-entries.js). The tab is read when the
// menu opens, so Copy Link and Mute Tab follow the page as it is now, not as it was drawn.
// A tab in another window is not duplicated from here: the copy would open in that window.
export async function showFavoriteIconMenu(event, isCurrent, { tabId, otherWindow, chrome, ui }) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !isCurrent()) return;
    const actions = {
        copyLink: async () => {
            const link = (await chrome.tabs.get(tabId).catch(() => tab)).url || tab.url;
            if (await ui.copyText(link)) ui.showCopied();
        },
        setMuted: value => chrome.tabs.update(tabId, { muted: value }),
        duplicate: otherWindow ? null : () => chrome.tabs.duplicate(tabId),
        close: () => chrome.tabs.remove(tabId),
        // Unpinning is how a favorite leaves the top bar; the saved list follows the unpin.
        removeFavorite: () => chrome.tabs.update(tabId, { pinned: false })
    };
    for (const [name, action] of Object.entries(actions)) {
        if (!action) continue;
        actions[name] = async (...args) => {
            try {
                await action(...args);
            } catch (error) {
                Logger.warn(`[FavoriteMenu] ${name} failed:`, error);
            }
        };
    }
    ui.showMenu(
        event.pageX,
        event.pageY,
        tabMenuEntries({ kind: 'favoriteBar', muted: Boolean(tab.mutedInfo?.muted), actions })
    );
}
