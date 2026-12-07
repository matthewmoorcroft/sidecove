import test from 'node:test';
import assert from 'node:assert/strict';
import { createClearedTabs } from '../../../../../src/sidebar/features/clean-all/restore-cleared-tab.js';

// The worker shows the tab and takes it out of Archived (tests/unit/background/pending-clean.test.js).
function setUp({ restored = [1] } = {}) {
    const cleared = {
        closeAt: 10_000,
        records: [
            { tabId: 1, url: 'http://a/', spaceId: 'home', addedToArchive: true },
            { tabId: 2, url: 'http://b/', spaceId: 'home', addedToArchive: false }
        ]
    };
    const asked = [];
    let clock = 0;
    const clearedTabs = createClearedTabs({
        restoreTab: async tabId => {
            asked.push(tabId);
            return { restored: restored.includes(tabId) ? [tabId] : [], spaces: ['spaces'] };
        },
        readHiddenIds: async () => [2],
        now: () => clock
    });
    clearedTabs.remember(cleared);
    return { clearedTabs, cleared, asked, setClock: value => (clock = value) };
}

test('a tab that comes back is asked of the worker, which answers with the spaces', async () => {
    const { clearedTabs, asked } = setUp();
    assert.deepEqual(await clearedTabs.restore(1), ['spaces']);
    assert.deepEqual(asked, [1]);
});

test('a tab that was not waiting to close is left alone', async () => {
    const { clearedTabs, cleared } = setUp({ restored: [] });
    assert.equal(await clearedTabs.restore(1), null);
    assert.equal(cleared.records.length, 2);
});

test('records of a Clear past its Undo window are dropped when the next one is remembered', async () => {
    const { clearedTabs, cleared, setClock } = setUp({ restored: [1, 2, 3] });
    setClock(20_000);
    const next = {
        closeAt: 30_000,
        records: [{ tabId: 3, url: 'http://c/', spaceId: 'home', addedToArchive: true }]
    };
    clearedTabs.remember(next);
    await clearedTabs.restore(1);
    assert.equal(cleared.records.length, 2);
    await clearedTabs.restore(3);
    assert.deepEqual(next.records, []);
});

test('a tab that came back is no longer listed for the toast’s Undo to reopen', async () => {
    const { clearedTabs, cleared } = setUp();
    await clearedTabs.restore(1);
    assert.deepEqual(
        cleared.records.map(record => record.tabId),
        [2]
    );
});

test('hidden tabs are the ones the service worker holds as hidden', async () => {
    const { clearedTabs } = setUp();
    assert.equal(await clearedTabs.isHidden(2), true);
    assert.equal(await clearedTabs.isHidden(1), false);
});

test("a tab Chrome swapped while hidden comes back under its new id, and the toast's Undo knows it", async () => {
    const { clearedTabs, cleared, asked } = setUp({ restored: [11] });
    clearedTabs.replaced(11, 1);
    assert.equal(cleared.records[0].tabId, 11);
    assert.deepEqual(await clearedTabs.restore(11), ['spaces']);
    assert.deepEqual(asked, [11]);
    assert.deepEqual(
        cleared.records.map(record => record.tabId),
        [2]
    );
    // A swap of a tab Clear is not hiding changes nothing.
    clearedTabs.replaced(30, 3);
    assert.deepEqual(
        cleared.records.map(record => record.tabId),
        [2]
    );
});
