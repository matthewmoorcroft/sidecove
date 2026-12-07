// Every runtime message Sidecove's pages and service worker send each other, in one table, with
// who answers it. A message is named by one field: `type` (newer messages, whose `action` then
// picks the step), or `command` or `action` alone (older ones). Each listener answers only the
// names it owns here, and returns `true` only for those (see CLAUDE.md, "Messages");
// tests/unit/background/messages.test.js checks that the worker's listeners keep to this.
//
// The names are sent between the pages and the worker of one installed version, so they are not
// stored contracts; keyboard command names in manifest.json are, and are not in this table.

const WORKER = 'worker';
const PANEL = 'panel';
const OFFSCREEN = 'offscreen';

// By `type`.
export const MESSAGE_TYPES = {
    spaceStore: { name: 'spaceStore', answeredBy: WORKER },
    archive: { name: 'archive', answeredBy: WORKER },
    pendingClean: { name: 'pendingClean', answeredBy: WORKER },
    tabRecords: { name: 'tabRecords', answeredBy: WORKER },
    savedFavorites: { name: 'savedFavorites', answeredBy: WORKER },
    bookmarkOrder: { name: 'bookmarkOrder', answeredBy: WORKER },
    sidebarTour: { name: 'sidebarTour', answeredBy: WORKER },
    // Sent with `target: 'offscreen'`.
    copyToClipboard: { name: 'copyToClipboard', answeredBy: OFFSCREEN }
};

// By `command`.
export const MESSAGE_COMMANDS = {
    stepTabInSpace: { name: 'stepTabInSpace', answeredBy: WORKER },
    // The worker passes a Toggle Pin request on to the panels.
    toggleSpacePin: { name: 'toggleSpacePin', answeredBy: PANEL },
    quickPinToggle: { name: 'quickPinToggle', answeredBy: PANEL },
    switchSpace: { name: 'switchSpace', answeredBy: PANEL },
    copyCurrentUrl: { name: 'copyCurrentUrl', answeredBy: PANEL },
    PrevTabInSpace: { name: 'PrevTabInSpace', answeredBy: PANEL }
};

// By `action` alone.
export const MESSAGE_ACTIONS = {
    updateAutoArchiveSettings: { name: 'updateAutoArchiveSettings', answeredBy: WORKER },
    workerVersion: { name: 'workerVersion', answeredBy: WORKER },
    openNewTab: { name: 'openNewTab', answeredBy: WORKER },
    switchToTab: { name: 'switchToTab', answeredBy: WORKER },
    searchTabs: { name: 'searchTabs', answeredBy: WORKER },
    getRecentTabs: { name: 'getRecentTabs', answeredBy: WORKER },
    searchBookmarks: { name: 'searchBookmarks', answeredBy: WORKER },
    activatePinnedTab: { name: 'activatePinnedTab', answeredBy: WORKER },
    urlCopySuccess: { name: 'urlCopySuccess', answeredBy: PANEL },
    sidecoveBookmarksChanged: { name: 'sidecoveBookmarksChanged', answeredBy: PANEL }
};

export const ANSWERED_BY = { WORKER, PANEL, OFFSCREEN };

// Is `message` the one named `entry` (from the tables above)?
export const isMessageType = (message, entry) => message?.type === entry.name;
export const isMessageCommand = (message, entry) => message?.command === entry.name;
// An `action` alone names a message only when it has no `type`: typed messages use `action` for
// their step (an archive `restore`, a tour `stop`).
export const isMessageAction = (message, entry) => !message?.type && message?.action === entry.name;
