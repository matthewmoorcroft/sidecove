import { registerTourMessages } from '../shared/tour-state.js';
registerTourMessages();
/**
 * Background Service Worker (Manifest V3) - Core extension orchestrator
 *
 * Purpose: Manages extension lifecycle, message passing, and system integrations
 * Key Functions: Auto-archive system, tab activity tracking, Chrome API access
 * Architecture: Service worker that handles all Chrome API calls and coordinates between content scripts
 *
 * Critical Notes:
 * - Only context with full Chrome API access (tabs, storage, etc.)
 * - Manages tab activity tracking for auto-archive functionality
 * - All content script Chrome API requests must route through here via message passing
 */

import { SpaceStore } from '../shared/space-store.js';
import { registerBookmarkListeners } from './bookmark-events.js';
import { enqueueBookmarkOperation } from './bookmark-writer.js';
import { registerSavedFavorites } from './saved-favorites.js';
import { registerClosedWindowReopen } from './closed-window-reopen.js';
import { registerTabRecords } from './tab-records.js';
import {
    MESSAGE_ACTIONS,
    MESSAGE_COMMANDS,
    MESSAGE_TYPES,
    isMessageAction,
    isMessageCommand,
    isMessageType
} from '../shared/messages.js';

registerBookmarkListeners();

const spaceStore = new SpaceStore();
spaceStore.install();
// The worker is the only writer of favorite links, custom names and idle times.
const tabRecords = registerTabRecords({ spaceStore });
registerSavedFavorites({ chrome, spaceStore });
registerClosedWindowReopen({ spaceStore });
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isMessageType(message, MESSAGE_TYPES.spaceStore)) return;
    spaceStore.dispatch(message).then(
        spaces => sendResponse({ success: true, spaces }),
        error => sendResponse({ success: false, error: error.message })
    );
    return true;
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isMessageType(message, MESSAGE_TYPES.bookmarkOrder)) return;
    enqueueBookmarkOperation(message.operation).then(
        result => sendResponse({ success: true, ...result }),
        error =>
            sendResponse({
                success: false,
                error: error.message,
                code: error.code,
                observedOrders: error.observedOrders,
                moved: error.moved
            })
    );
    return true;
});

import { Logger } from '../shared/logger.js';
import { copyCurrentTabUrlWithFallback } from './url-copy.js';
import { parseSpaceCommand, switchSpaceWithoutSidebar } from '../shared/space-navigation.js';
import { registerAutoArchive, TAB_ACTIVITY_STORAGE_KEY } from './auto-archive.js';
import { openOnboardingIfDue } from './onboarding-lifecycle.js';
import { RECENT_TAB_COMMAND, registerRecentTab } from './recent-tab.js';
import { ALL_WINDOWS_SETTING } from '../shared/saved-favorites.js';
import { stepTabInSpace as stepActiveTab } from './tab-step.js';
import { registerCloseEmptyNewTab } from './close-empty-new-tab.js';
import { registerPendingClean } from './pending-clean.js';
import { registerArchive } from './archive-writer.js';

// Helper to handle async message responses with consistent error handling
function handleAsyncMessage(handler, sendResponse, errorContext, defaultErrorData = {}) {
    (async () => {
        try {
            const result = await handler();
            sendResponse({ success: true, ...result });
        } catch (error) {
            Logger.error(`[Background] Error ${errorContext}:`, error);
            sendResponse({ success: false, error: error.message, ...defaultErrorData });
        }
    })();
    return true; // Indicates async response
}

// Most recently used tab shortcut: keeps the use order and returns the command handler.
const onRecentTabCommand = registerRecentTab({ spaceStore });

// The worker is the only writer of the archive; the panels ask it for every change.
const archive = registerArchive({ spaceStore });

// Clean All archives and hides the tabs it clears while Undo is on offer, then closes them.
registerPendingClean({ spaceStore, archive });

// A new tab left empty closes when the user switches to another tab (a setting turns this off).
registerCloseEmptyNewTab({ spaceStore });

// Configure Chrome side panel behavior
chrome.sidePanel
    .setPanelBehavior({
        openPanelOnActionClick: true
    })
    .catch(error => Logger.error(error));

// Listen for extension installation
chrome.runtime.onInstalled.addListener(openOnboardingIfDue);

// Listen for messages from the content script (sidebar)
// Do not return a Promise for unrelated messages: it can win the response race
// against the asynchronous space-store handler on Chrome versions with Promise replies.
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
    // Forward the pin toggle command to the sidebar
    if (isMessageCommand(request, MESSAGE_COMMANDS.toggleSpacePin)) {
        chrome.runtime.sendMessage({ command: MESSAGE_COMMANDS.toggleSpacePin.name, tabId: request.tabId });
    }
});

async function stepTabInSpace(direction) {
    try {
        await stepActiveTab({
            chromeApi: chrome,
            readState: async () => {
                // On unless turned off, as the panel reads it.
                const settings = await chrome.storage.sync.get({ [ALL_WINDOWS_SETTING]: true });
                return spaceStore.run(() => ({
                    spaces: spaceStore.spaces,
                    activeSpaces: spaceStore.active,
                    perSpaceFavorites: spaceStore.perSpacePinnedFavorites,
                    invertTabOrder: spaceStore.invertTabOrder,
                    allWindows: settings[ALL_WINDOWS_SETTING] !== false
                }));
            },
            direction
        });
    } catch (error) {
        Logger.warn('[TabNavigation] Could not step to the next tab:', error);
    }
}

// Pages of the extension can ask for the same step as the shortcuts; the end-to-end tests
// use it because Chrome offers no way to press an extension shortcut.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isMessageCommand(message, MESSAGE_COMMANDS.stepTabInSpace)) return;
    stepTabInSpace(message.direction === 'prev' ? 'prev' : 'next').then(
        () => sendResponse({ success: true }),
        error => sendResponse({ success: false, error: error.message })
    );
    return true;
});

chrome.commands.onCommand.addListener(async function (command) {
    if (command === 'quickPinToggle') {
        // Send a message to the sidebar
        chrome.runtime.sendMessage({ command: 'quickPinToggle' });
    } else if (command === 'NextTabInSpace') {
        await stepTabInSpace('next');
    } else if (command === 'PrevTabInSpace') {
        await stepTabInSpace('prev');
        Logger.log('sending');
        // Send a message to the sidebar
        chrome.runtime.sendMessage({ command: 'PrevTabInSpace' });
    } else if (command === RECENT_TAB_COMMAND) {
        await onRecentTabCommand();
    } else if (command === 'copyCurrentUrl') {
        await copyCurrentTabUrlWithFallback();
    } else {
        const request = parseSpaceCommand(command);
        if (request) await switchSpaceFromCommand(request);
    }
});

// The open sidebar of the focused window switches spaces itself so its view stays in step;
// without one, the worker activates the target space's last tab directly.
async function switchSpaceFromCommand(request) {
    try {
        const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
        let handled = false;
        try {
            const response = await chrome.runtime.sendMessage({ command: 'switchSpace', windowId: window.id, request });
            handled = response?.handled === true;
        } catch {
            // No sidebar is listening.
        }
        if (!handled) {
            await switchSpaceWithoutSidebar({
                chromeApi: chrome,
                dispatch: message => spaceStore.dispatch(message),
                windowId: window.id,
                request
            });
        }
    } catch (error) {
        Logger.error('[Spaces] Could not switch space from shortcut:', error);
    }
}

// Auto-archive: the alarm and the tab activity it reads.
const { setupAutoArchiveAlarm } = registerAutoArchive(spaceStore, archive);

// A closed tab's idle time and custom name go with it.
chrome.tabs.onRemoved.addListener(tabId => tabRecords.change({ op: 'forget', tabId }).catch(Logger.warn));

// Optional: Listen for messages from options page to immediately update alarm
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (isMessageAction(message, MESSAGE_ACTIONS.updateAutoArchiveSettings)) {
        Logger.log('Received message to update auto-archive settings.');
        setupAutoArchiveAlarm();
        sendResponse({ success: true });
        return false; // Synchronous response
    } else if (isMessageAction(message, MESSAGE_ACTIONS.workerVersion)) {
        // Lets the update test tell the new worker from an old one Chrome kept running.
        sendResponse({ version: chrome.runtime.getManifest().version });
        return false; // Synchronous response
    } else if (isMessageAction(message, MESSAGE_ACTIONS.openNewTab)) {
        chrome.tabs.create({ url: message.url });
        sendResponse({ success: true });
        return false; // Synchronous response
    } else if (isMessageAction(message, MESSAGE_ACTIONS.switchToTab)) {
        return handleAsyncMessage(
            async () => {
                await chrome.tabs.update(message.tabId, { active: true });
                await chrome.windows.update(message.windowId, { focused: true });
                return {};
            },
            sendResponse,
            'switching to tab'
        );
    } else if (isMessageAction(message, MESSAGE_ACTIONS.searchTabs)) {
        return handleAsyncMessage(
            async () => {
                const tabs = await chrome.tabs.query({});
                const query = message.query?.toLowerCase() || '';
                const filteredTabs = tabs.filter(tab => {
                    if (!tab.title || !tab.url || spaceStore.hidden.has(tab.id)) return false;
                    if (!query) return true;
                    return tab.title.toLowerCase().includes(query) || tab.url.toLowerCase().includes(query);
                });
                return { tabs: filteredTabs };
            },
            sendResponse,
            'searching tabs'
        );
    } else if (isMessageAction(message, MESSAGE_ACTIONS.getRecentTabs)) {
        return handleAsyncMessage(
            async () => {
                const tabs = await chrome.tabs.query({});
                const storage = await chrome.storage.local.get([TAB_ACTIVITY_STORAGE_KEY]);
                const activityData = storage[TAB_ACTIVITY_STORAGE_KEY] || {};

                const tabsWithActivity = tabs
                    .filter(tab => tab.url && tab.title && !spaceStore.hidden.has(tab.id))
                    .map(tab => ({ ...tab, lastActivity: activityData[tab.id] || 0 }))
                    .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))
                    .slice(0, message.limit || 5);

                return { tabs: tabsWithActivity };
            },
            sendResponse,
            'getting recent tabs'
        );
    } else if (isMessageAction(message, MESSAGE_ACTIONS.searchBookmarks)) {
        return handleAsyncMessage(
            async () => {
                const bookmarks = await chrome.bookmarks.search(message.query);
                return { bookmarks: bookmarks.filter(b => b.url) };
            },
            sendResponse,
            'searching bookmarks'
        );
    } else if (isMessageAction(message, MESSAGE_ACTIONS.activatePinnedTab)) {
        // The original runtime message is already delivered to every extension
        // context, including the sidebar. A second send can duplicate activation.
        sendResponse({ success: true });
        return false; // Synchronous response
    }

    return false; // No async response needed
});
