import { MESSAGE_ACTIONS, MESSAGE_COMMANDS, isMessageAction, isMessageCommand } from '../../../shared/messages.js';
import { Logger } from '../../../shared/logger.js';
import { showUrlCopyToast } from '../../dom-manager.js';

// The panel's answers to Toggle Pin (the shortcut and the worker's forwarded request), the
// copy-URL fallback, and a request to open a pinned tab. `getActiveSpaceId` is read each time, so
// the space shown now decides, not the one shown when the panel started.
export function setupQuickPinListener(
    moveTabToSpace,
    moveTabToPinned,
    moveTabToTemp,
    getActiveSpaceId,
    setActiveSpaceFunc,
    activatePinnedTabByURL
) {
    chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
        if (
            isMessageCommand(request, MESSAGE_COMMANDS.quickPinToggle) ||
            isMessageCommand(request, MESSAGE_COMMANDS.toggleSpacePin)
        ) {
            Logger.log(`[QuickPin] Received command: ${request.command}`, { request });
            chrome.storage.local.get('spaces', function (result) {
                const spaces = result.spaces || [];
                Logger.log('[QuickPin] Loaded spaces from storage:', spaces);

                const getTabAndToggle = async tabToToggle => {
                    const sidebarWindow = await chrome.windows.getCurrent();
                    if (tabToToggle?.windowId !== sidebarWindow.id) return;
                    if (!tabToToggle) {
                        Logger.error('[QuickPin] No tab found to toggle.');
                        return;
                    }
                    Logger.log('[QuickPin] Toggling pin state for tab:', tabToToggle);

                    const spaceWithTempTab = spaces.find(space => space.temporaryTabs.includes(tabToToggle.id));

                    if (spaceWithTempTab) {
                        Logger.log(
                            `[QuickPin] Tab ${tabToToggle.id} is a temporary tab in space "${spaceWithTempTab.name}". Pinning it.`
                        );
                        await moveTabToPinned(spaceWithTempTab, tabToToggle);
                    } else {
                        const spaceWithBookmark = spaces.find(space => space.spaceBookmarks.includes(tabToToggle.id));

                        if (spaceWithBookmark) {
                            Logger.log(
                                `[QuickPin] Tab ${tabToToggle.id} is a bookmarked tab in space "${spaceWithBookmark.name}". Unpinning it.`
                            );
                            await moveTabToTemp(spaceWithBookmark, tabToToggle);
                        } else {
                            Logger.warn(
                                `[QuickPin] Tab ${tabToToggle.id} not found in any space as temporary or bookmarked.`
                            );
                        }
                    }
                };

                if (request.command === 'quickPinToggle') {
                    Logger.log('[QuickPin] Handling quickPinToggle for active tab.');
                    chrome.tabs.query({ active: true, lastFocusedWindow: true }, function (tabs) {
                        getTabAndToggle(tabs[0]);
                    });
                } else if (request.command === 'toggleSpacePin' && request.tabId) {
                    Logger.log(`[QuickPin] Handling toggleSpacePin for tabId: ${request.tabId}`);
                    chrome.tabs.get(request.tabId, function (tab) {
                        getTabAndToggle(tab);
                    });
                }
            });
        } else if (isMessageCommand(request, MESSAGE_COMMANDS.copyCurrentUrl)) {
            // SIDEBAR FALLBACK: Handle URL copy when sidebar is focused
            Logger.log(`[URLCopy] Sidebar fallback - copying URL: ${request.url}`);

            // Use clipboard API to copy the URL
            if (navigator.clipboard && request.url) {
                navigator.clipboard
                    .writeText(request.url)
                    .then(() => {
                        Logger.log(`[URLCopy] Sidebar fallback succeeded: ${request.url}`);
                        showUrlCopyToast(); // Show success toast
                        sendResponse({ success: true });
                    })
                    .catch(err => {
                        Logger.error('[URLCopy] Sidebar fallback failed:', err);
                        sendResponse({ success: false, error: err.message });
                    });
            } else {
                Logger.error('[URLCopy] Sidebar fallback failed: navigator.clipboard not available or no URL');
                sendResponse({ success: false, error: 'Clipboard API not available' });
            }
            return true; // Indicate async response
        } else if (isMessageAction(request, MESSAGE_ACTIONS.urlCopySuccess)) {
            // Show toast when the background copies the URL through its offscreen document
            Logger.log('[URLCopy] Received success message from background script');
            showUrlCopyToast();
            sendResponse({ success: true });
            return false; // Synchronous response
        } else if (isMessageAction(request, MESSAGE_ACTIONS.activatePinnedTab)) {
            Logger.log('[Sidebar] Activating pinned tab:', request);

            // Switch to the space if needed
            // The space shown now, not the one shown when the panel started.
            if (request.spaceId && getActiveSpaceId() !== request.spaceId) {
                Logger.log('[Sidebar] Switching to space:', request.spaceId, request.spaceName);
                setActiveSpaceFunc(request.spaceId);
            }

            // Use the utility function to handle pinned tab activation
            activatePinnedTabByURL(request.bookmarkUrl, request.spaceId, request.spaceName, request.bookmarkId || null);
        }
    });
}
