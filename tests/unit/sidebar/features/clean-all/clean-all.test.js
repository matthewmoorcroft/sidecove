import test from 'node:test';
import assert from 'node:assert/strict';
import {
    clearableTabs,
    closableTabs,
    clearTabs,
    stepOffClearedTabs,
    undoClear
} from '../../../../../src/sidebar/features/clean-all/clean-all.js';

// The worker archives, hides and closes (tests/unit/background/pending-clean.test.js); the panel
// picks the tabs, moves off the one shown, and asks once.
function fakes({ activeTabId = 99, openIds = [1, 2, 3, 98, 99], displayOrder = [98, 1, 2, 3] } = {}) {
    const calls = [];
    return {
        calls,
        api: {
            activeTabId,
            displayOrder,
            openTabIds: async () => openIds,
            activateTab: async id => calls.push(['activate', id]),
            openNewTab: async () => calls.push(['new tab']),
            startPendingClean: async payload => {
                calls.push(['clean', payload]);
                if (startError) throw startError;
                const records = payload.tabIds.map(tabId => ({ tabId, url: `u${tabId}`, spaceId: payload.spaceId }));
                return { batchId: 'batch-1', closeAt: 8500, spaces: [], records: nothingArchived ? [] : records };
            },
            undoPendingClean: async request => {
                calls.push(['undo', request]);
                return { restored: [], reopened: [], spaces: [] };
            }
        }
    };
}
let startError = null;
let nothingArchived = false;

const tabs = [
    { id: 1, url: 'https://a.example/', title: 'A' },
    { id: 2, url: 'file:///Users/me/list.html', title: '' },
    { id: 3, url: 'https://c.example/', title: 'C' }
];

test('Clean All asks the worker once, with the tabs in list order, and reports what it cleared', async () => {
    const { calls, api } = fakes();
    const result = await clearTabs(tabs, 'home', [98, 1, 2, 3], api);
    assert.deepEqual(calls, [['clean', { spaceId: 'home', tabIds: [1, 2, 3], order: [98, 1, 2, 3] }]]);
    assert.equal(result.batchId, 'batch-1');
    assert.equal(result.closeAt, 8500);
    assert.deepEqual(
        result.records.map(r => r.tabId),
        [1, 2, 3]
    );
});

test('when the worker cannot clear the tabs, the panel has nothing to take back', async () => {
    const { calls, api } = fakes();
    startError = new Error('worker unavailable');
    try {
        await assert.rejects(clearTabs(tabs, 'home', [1, 2, 3], api), /worker unavailable/);
    } finally {
        startError = null;
    }
    assert.deepEqual(
        calls.map(c => c[0]),
        ['clean']
    );
});

test('Clean All with nothing to clear does nothing', async () => {
    const { calls, api } = fakes();
    assert.equal(await clearTabs([], 'home', [], api), null);
    assert.deepEqual(calls, []);
});

test('a tab with no address is left open and listed, and the rest are cleared', async () => {
    const { calls, api } = fakes();
    await clearTabs([...tabs, { id: 4, url: '' }], 'home', [98, 1, 2, 3, 4], api);
    assert.deepEqual(calls, [['clean', { spaceId: 'home', tabIds: [1, 2, 3], order: [98, 1, 2, 3, 4] }]]);
    calls.length = 0;
    assert.equal(await clearTabs([{ id: 4, url: '' }], 'home', [], api), null);
    assert.deepEqual(calls, []);
});

test('a Clear the worker archived nothing of shows no Undo', async () => {
    const { api } = fakes();
    nothingArchived = true;
    try {
        assert.equal(await clearTabs(tabs, 'home', [], api), null);
    } finally {
        nothingArchived = false;
    }
});

test('the tab being shown moves to the next one down the list before its row is hidden', async () => {
    const { calls, api } = fakes({ activeTabId: 2 });
    await clearTabs([tabs[1]], 'home', [98, 1, 2, 3], api);
    assert.deepEqual(
        calls.map(c => c[0]),
        ['activate', 'clean']
    );
    assert.deepEqual(calls[0], ['activate', 3]);
});

test('with every other tab cleared too it goes to the one above, or to a New Tab when none is left', async () => {
    const above = fakes({ activeTabId: 3, openIds: [1, 2, 3, 98], displayOrder: [98, 1, 2, 3] });
    await stepOffClearedTabs(new Set([1, 2, 3]), above.api);
    assert.deepEqual(above.calls, [['activate', 98]]);

    const none = fakes({ activeTabId: 3, openIds: [1, 2, 3], displayOrder: [1, 2, 3] });
    await stepOffClearedTabs(new Set([1, 2, 3]), none.api);
    assert.deepEqual(none.calls, [['new tab']]);
});

test('a tab that stays shown is left alone', async () => {
    const { calls, api } = fakes({ activeTabId: 99 });
    await stepOffClearedTabs(new Set([1, 2, 3]), api);
    assert.deepEqual(calls, []);
});

test('Undo asks the worker once, with the records and the window to reopen any tab that is gone in', async () => {
    const { calls, api } = fakes();
    const { records } = await clearTabs(tabs, 'home', [], api);
    calls.length = 0;
    await undoClear(records, 'batch-1', 7, api);
    assert.deepEqual(calls, [['undo', { batchId: 'batch-1', records, windowId: 7 }]]);
});

test('Clear leaves untouched New Tabs out, whatever they are still loading', () => {
    const tabs = [
        { id: 1, url: 'chrome://newtab/' },
        { id: 2, url: '', pendingUrl: 'chrome://new-tab-page/' },
        { id: 3, url: 'https://example.com/' },
        { id: 4, url: 'chrome://newtab/', pendingUrl: 'https://example.com/next' }
    ];
    assert.deepEqual(
        clearableTabs(tabs).map(tab => tab.id),
        [3, 4]
    );
});

test('Clear and Clean All leave Sidecove’s own settings and setup-guide tabs open', () => {
    globalThis.chrome = { runtime: { getURL: path => `chrome-extension://sidecove/${path}` } };
    try {
        const own = [
            { id: 1, url: 'chrome-extension://sidecove/options.html' },
            { id: 2, url: 'chrome-extension://sidecove/installation-onboarding.html' }
        ];
        const page = { id: 3, url: 'https://page.test/' };
        const context = { protectedIds: new Set(), bindings: {}, favoriteUrlKeys: new Set() };
        assert.deepEqual(closableTabs([...own, page], context), [page]);
    } finally {
        delete globalThis.chrome;
    }
});

test('Clear offers nothing when only favorites and untouched New Tabs are left', () => {
    const newTab = { id: 2, url: 'chrome://newtab/' };
    const favorite = { id: 1, url: 'https://fav.test/' };
    const page = { id: 3, url: 'https://page.test/' };
    const context = { protectedIds: new Set([1]), bindings: {}, favoriteUrlKeys: new Set() };
    assert.deepEqual(closableTabs([favorite, newTab], context), []);
    assert.deepEqual(closableTabs([favorite, newTab, page], context), [page]);
    const bound = { id: 4, url: 'https://bound.test/' };
    assert.deepEqual(closableTabs([bound], { ...context, bindings: { 4: { bookmarkId: 'b' } } }), []);
});
