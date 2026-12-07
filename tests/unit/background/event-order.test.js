// The order the service worker's listeners run in, written down in docs/architecture/worker-events.md.
// Loading the whole worker against a fake Chrome records which module added each listener; a change
// to the order fails here, so it is made on purpose, with the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './fake-worker-chrome.js';

const STORE = 'shared/space-store-events.js';
const LINKS = 'shared/pinned-tab-links.js';
const FAVORITES = 'background/saved-favorites.js';
const COPIES = 'background/closed-window-reopen.js';
const EMPTY_TAB = 'background/close-empty-new-tab.js';
const RECENT = 'background/recent-tab.js';
const IDLE = 'background/auto-archive.js';
const CLEAN_ALL = 'background/pending-clean.js';
const WORKER = 'background/background.js';

const ORDER = {
    // The store marks a copy; the links handler reads the mark on the same event.
    'tabs.onCreated': [STORE, LINKS, FAVORITES, COPIES, EMPTY_TAB],
    'tabs.onUpdated': [STORE, LINKS, STORE, FAVORITES, EMPTY_TAB, IDLE],
    // The window-close record is made while the store still lists the tab.
    'tabs.onRemoved': [STORE, FAVORITES, RECENT, EMPTY_TAB, WORKER],
    'tabs.onReplaced': [STORE, FAVORITES, COPIES, RECENT, CLEAN_ALL, EMPTY_TAB],
    // Empty New Tab closes the tab you left after the store has recorded the switch.
    'tabs.onActivated': [STORE, COPIES, RECENT, EMPTY_TAB, IDLE],
    'tabs.onMoved': [STORE],
    'tabs.onAttached': [FAVORITES, COPIES],
    'windows.onCreated': [COPIES],
    'windows.onFocusChanged': [STORE, COPIES],
    'windows.onRemoved': [COPIES, EMPTY_TAB],
    'alarms.onAlarm': [IDLE],
    'storage.onChanged': ['shared/utils.js', STORE, FAVORITES, IDLE, 'shared/logger.js']
};

test("the worker's listeners run in the written-down order", async () => {
    const worker = await startWorker({
        tabs: [],
        local: { spaceModelVersion: 2, spaces: [] },
        session: { spaceSession: true },
        bookmarks: [{ id: 'root', parentId: '0', title: 'Sidecove' }]
    });
    const actual = {};
    for (const name of Object.keys(ORDER)) {
        const [area, event] = name.split('.');
        actual[name] = worker.chrome[area][event].origins;
    }
    assert.deepEqual(actual, ORDER);
    // Events the worker has no lifecycle listener for stay that way until this page says otherwise.
    assert.deepEqual(worker.chrome.tabs.onDetached.origins, []);
});
