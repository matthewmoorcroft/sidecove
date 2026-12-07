import { isPracticeUrl } from './tour-practice.js';
import { getSpaceTabs } from './space-client.js';
/**
 * Utils - Shared utility functions and storage management
 *
 * Purpose: Provides common utilities and centralized settings/storage management across the extension
 * Key Functions: Settings CRUD, space data operations, default configurations
 * Architecture: Static utility class with async storage operations
 *
 * Critical Notes:
 * - Central source of truth for extension settings and defaults
 * - Handles both chrome.storage.sync (settings) and chrome.storage.local (spaces/tabs data)
 * - Used by both background script and UI components for consistent data access
 * - Settings changes automatically sync across extension contexts
 */

import { BookmarkUtils } from './bookmark-utils.js';
import { Logger } from './logger.js';
import { TAB_LINKS_KEY, TAB_NAMES_KEY, requestTabRecordChange } from './tab-records.js';

// Hosts whose pinned-tab URL key keeps the query string. Some apps use the query
// string as the page's identity (e.g. localhost:6969/?focused=<chat id>, one
// pinned tab per chat), which the default origin+pathname key collapses into a
// single pinned entry. Cached because getPinnedUrlKey is synchronous; refreshed
// from chrome.storage.sync on change.
let pinMatchFullQueryHosts = [];

// Reduce a typed or pasted entry ("localhost:6969", "http://localhost:6969/",
// "example.com:443") to the URL.host form getPinnedUrlKey compares against, or
// null when it is not a host. Shared by the options page and the cache refresh.
export function normalizePinMatchHost(entry) {
    const text = String(entry ?? '').trim();
    if (!text) return null;
    // A bare entry has no scheme; read an explicit :443 as https so URL.host drops it.
    const scheme = /:443(\/|$)/.test(text) ? 'https' : 'http';
    try {
        return new URL(text.includes('://') ? text : `${scheme}://${text}`).host || null;
    } catch {
        return null;
    }
}

export async function refreshPinMatchFullQueryHosts() {
    try {
        const result = await chrome.storage.sync.get({ pinMatchFullQueryHosts: [] });
        if (Array.isArray(result.pinMatchFullQueryHosts)) {
            pinMatchFullQueryHosts = result.pinMatchFullQueryHosts.map(normalizePinMatchHost).filter(Boolean);
        }
    } catch {
        // Storage unavailable (unit tests, offscreen contexts); keep the cached list.
    }
}

if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    refreshPinMatchFullQueryHosts();
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes.pinMatchFullQueryHosts) refreshPinMatchFullQueryHosts();
    });
}

const Utils = {
    async focusTab(tabId) {
        const tab = await chrome.tabs.update(tabId, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        return tab;
    },

    processBookmarkFolder: async function (folder, spaceId) {
        const bookmarks = [];
        const items = await chrome.bookmarks.getChildren(folder.id);
        const tabs = await getSpaceTabs(spaceId);
        for (const item of items) {
            if (item.url) {
                // This is a bookmark
                const tab = tabs.find(t => t.url === item.url);
                if (tab) {
                    bookmarks.push(tab.id);
                    // Set tab name override with the bookmark's title
                    if (item.title && item.title !== tab.title) {
                        // Only override if bookmark title is present and different
                        await this.setTabNameOverride(tab.id, tab.url, item.title);
                        Logger.log(`Override set for tab ${tab.id} from bookmark: ${item.title}`);
                    }
                }
            } else {
                // This is a folder, recursively process it
                const subFolderBookmarks = await this.processBookmarkFolder(item, spaceId);
                bookmarks.push(...subFolderBookmarks);
            }
        }

        return bookmarks;
    },

    // Helper function to generate UUID (If you want to move this too)
    generateUUID: function () {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = (Math.random() * 16) | 0,
                v = c == 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    },

    // Helper function to fetch favicon
    getFaviconUrl: function (u, size = '16') {
        const url = new URL(chrome.runtime.getURL('/_favicon/'));
        url.searchParams.set('pageUrl', u);
        url.searchParams.set('size', size);
        return url.toString();
    },

    // URL comparison key for pinned tabs:
    // intentionally ignore query params + hash to avoid treating benign changes (e.g. Google Docs) as "navigated away".
    // Hosts listed in the pinMatchFullQueryHosts setting keep their query string,
    // because for them the query string is the page's identity.
    getPinnedUrlKey: function (url) {
        if (!url) return '';
        // Each local lesson/run is a distinct practice tab, even though it shares a page.
        if (isPracticeUrl(url)) return url;
        try {
            const u = new URL(url);
            // A bare hostname entry matches any port on that host.
            if (pinMatchFullQueryHosts.includes(u.host) || pinMatchFullQueryHosts.includes(u.hostname)) {
                return `${u.origin}${u.pathname}${u.search}`;
            }
            return `${u.origin}${u.pathname}`;
        } catch {
            // Fallback for non-standard URLs
            return String(url).split('#')[0].split('?')[0];
        }
    },

    getSettings: async function () {
        const defaultSettings = {
            defaultSpaceName: 'Home',
            autoArchiveEnabled: false, // Default: disabled
            autoArchiveIdleMinutes: 360, // Default: 6 hours
            syncTabGroups: false,
            perSpacePinnedFavorites: false,
            showNavButtons: true, // Default: back, forward and reload buttons at the top of the sidebar
            showTabsFromAllWindows: true, // Default: each window also lists other windows' tabs and favorites
            invertTabOrder: true, // Default: enabled (new temporary tabs on top; favorites keep bookmark order)
            pinnedTabLinks: 'list', // Default: a link opened from a pinned tab opens in the tab list; 'pin' makes it a new pinned tab
            colorOverrides: null, // Default: no color overrides (these are the light-mode values)
            colorOverridesDark: null, // Default: no dark-mode color overrides
            debugLoggingEnabled: false, // Default: disabled (controls debug logging)
            showAllOpenTabsInCollapsedFolders: false, // Default: Arc behavior (only show active tab in collapsed folder)
            spaceSwitcherStyle: 'icons', // Default: Arc behavior (icons, or a dot for a space without one); 'names' shows full names
            closeEmptyNewTabs: true, // Default: enabled (a new tab left empty closes when you switch away)
            pinMatchFullQueryHosts: [] // Default: none (pinned URL keys ignore query strings, as before)
        };
        const result = await chrome.storage.sync.get(defaultSettings);
        Logger.log('Retrieved settings:', result);
        return result;
    },

    // Custom tab names, keyed by tab id. Only the worker writes them (shared/tab-records.js).
    getTabNameOverrides: async function () {
        const result = await chrome.storage.local.get(TAB_NAMES_KEY);
        return result[TAB_NAMES_KEY] || {};
    },

    setTabNameOverride: async function (tabId, url, name) {
        if (!tabId || !url || !name) return;
        try {
            // The original domain is kept in case it is needed later.
            const originalDomain = new URL(url).hostname;
            await requestTabRecordChange({ op: 'setName', tabId, name: { name, originalDomain } });
            Logger.log(`Override set for tab ${tabId}: ${name}`);
        } catch (e) {
            Logger.error('Error setting override - invalid URL?', url, e);
        }
    },

    removeTabNameOverride: async function (tabId) {
        if (!tabId) return;
        await requestTabRecordChange({ op: 'removeName', tabId });
    },

    // --- Pinned (Space Bookmark) Tab State ---
    // Tracks the original "pinned/bookmark URL" for a pinned tab, even if the user navigates away.
    // Keyed by ephemeral tabId (per session) which is sufficient for Arc-like "Back to Pinned URL".
    // Only the worker writes them (shared/tab-records.js), one change at a time, so two pages
    // binding favorites at once cannot drop each other's links (B10).
    getPinnedTabStates: async function () {
        const result = await chrome.storage.local.get(TAB_LINKS_KEY);
        return result[TAB_LINKS_KEY] || {};
    },

    getPinnedTabState: async function (tabId) {
        if (!tabId) return null;
        const states = await this.getPinnedTabStates();
        return states[tabId] || null;
    },

    setPinnedTabState: async function (tabId, state) {
        if (!tabId || !state) return;
        await requestTabRecordChange({ op: 'setLink', tabId, link: state });
    },

    removePinnedTabState: async function (tabId) {
        if (!tabId) return;
        await requestTabRecordChange({ op: 'removeLink', tabId });
    },

    // Drop links whose tab id is no longer a live tab. Keyed by ephemeral tab id, this map
    // otherwise accumulates dead keys across restarts, and a reused id could inherit a stale
    // binding (B11). Called once on startup. Pass ALL live tab ids (across windows) so
    // multi-window bindings aren't wrongly pruned.
    prunePinnedTabStates: async function (validTabIds) {
        await requestTabRecordChange({ op: 'keepLinks', tabIds: validTabIds || [] });
    },

    getSpaceColor: async function (groupName) {
        const { spaces = [] } = await chrome.storage.local.get('spaces');
        return spaces.find(s => s.name === groupName)?.color || 'grey';
    },

    // Function to get if archiving is enabled
    isArchivingEnabled: async function () {
        const settings = await this.getSettings();
        return settings.autoArchiveEnabled;
    },

    setArchivingEnabled: async function (enabled) {
        const settings = await this.getSettings();
        settings.autoArchiveEnabled = enabled;
        await chrome.storage.sync.set({ autoArchiveEnabled: enabled });
    },

    setArchiveTime: async function (minutes) {
        const settings = await this.getSettings();
        settings.autoArchiveIdleMinutes = minutes;
        await chrome.storage.sync.set({ autoArchiveIdleMinutes: minutes });
    },

    // Get Arc-like positioning setting (when enabled, tabs append to end instead of syncing with Chrome)
    getUseArcLikePositioning: async function () {
        const settings = await this.getSettings();
        return settings.useArcLikePositioning;
    },

    // Set Arc-like positioning setting
    setUseArcLikePositioning: async function (enabled) {
        await chrome.storage.sync.set({ useArcLikePositioning: enabled });
    },

    getInvertTabOrder: async function () {
        const settings = await this.getSettings();
        return settings.invertTabOrder;
    },

    setInvertTabOrder: async function (enabled) {
        await chrome.storage.sync.set({ invertTabOrder: enabled });
    },

    // Helper function to adjust menu position to keep it within viewport
    adjustMenuPosition: function (menu, x, y) {
        // Ensure menu is in DOM to get dimensions
        if (!menu.isConnected) {
            Logger.warn('Menu must be in DOM to adjust position');
            return;
        }

        const rect = menu.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        let left = x;
        let top = y;

        // Check right edge
        if (left + rect.width > viewportWidth) {
            left = viewportWidth - rect.width - 5; // 5px padding
        }

        // Check bottom edge
        if (top + rect.height > viewportHeight) {
            top = viewportHeight - rect.height - 5; // 5px padding
        }

        // Check left edge (unlikely but possible)
        if (left < 0) {
            left = 5;
        }

        // Check top edge
        if (top < 0) {
            top = 5;
        }

        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
    }
};

export { Utils };
