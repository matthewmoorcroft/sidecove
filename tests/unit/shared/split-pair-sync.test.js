import test from 'node:test';
import assert from 'node:assert/strict';
import { alignSplitInSpaces, alignSplitPairs, alignSplitsInSpaces } from '../../../src/shared/split-pair-sync.js';

const tab = (id, index, extra = {}) => ({ id, windowId: 1, pinned: false, index, ...extra });
const byId = tabs => new Map(tabs.map(t => [t.id, t]));

test('alignSplitPairs brings a split pair separated by other tabs together', () => {
    const tabs = [tab(1, 0, { splitViewId: 10 }), tab(2, 2), tab(3, 1, { splitViewId: 10 }), tab(4, 3)];
    assert.deepEqual(alignSplitPairs([1, 2, 3, 4], byId(tabs)), [1, 3, 2, 4]);
});

test('alignSplitPairs leaves already-adjacent pairs untouched and returns the same array', () => {
    const order = [1, 2, 3, 4];
    const tabs = [tab(1, 0, { splitViewId: 10 }), tab(2, 1, { splitViewId: 10 }), tab(3, 2), tab(4, 3)];
    const result = alignSplitPairs(order, byId(tabs));
    assert.equal(result, order);
});

test('alignSplitPairs honours an explicit anchor and preserves Chrome left/right order', () => {
    // Tab 5 was opened into a split with tab 1 (to its right in Chrome), so tab 5 moves beside 1.
    const tabs = [tab(1, 0, { splitViewId: 7 }), tab(2, 2), tab(3, 3), tab(5, 1, { splitViewId: 7 })];
    assert.deepEqual(alignSplitPairs([1, 2, 3, 5], byId(tabs), { anchorTabId: 1 }), [1, 5, 2, 3]);

    // When the moved partner sits left of the anchor in Chrome (separated by tab 3), it lands before the anchor.
    const leftTabs = [tab(1, 1, { splitViewId: 7 }), tab(2, 2), tab(3, 3), tab(5, 0, { splitViewId: 7 })];
    assert.deepEqual(alignSplitPairs([2, 1, 3, 5], byId(leftTabs), { anchorTabId: 1 }), [2, 5, 1, 3]);
});

test('alignSplitPairs keeps split view ids scoped per window', () => {
    const order = [1, 2, 3];
    const tabs = [
        tab(1, 0, { windowId: 1, splitViewId: 5 }),
        tab(2, 1, { windowId: 1 }),
        tab(3, 0, { windowId: 2, splitViewId: 5 })
    ];
    assert.equal(alignSplitPairs(order, byId(tabs)), order);
});

test('alignSplitInSpaces aligns non-adjacent split tabs inside the same space', () => {
    const spaces = [{ id: 'a', temporaryTabs: [1, 2, 3], spaceBookmarks: [], pinnedTabs: [] }];
    const tabs = byId([tab(1, 0, { splitViewId: 4 }), tab(2, 2), tab(3, 1, { splitViewId: 4 })]);
    assert.equal(alignSplitInSpaces(spaces, tabs, 4, { windowId: 1 }), true);
    assert.deepEqual(spaces[0].temporaryTabs, [1, 3, 2]);
});

test('alignSplitInSpaces moves a split partner from another space into the anchor space', () => {
    const spaces = [
        { id: 'a', temporaryTabs: [1, 2], spaceBookmarks: [], pinnedTabs: [] },
        { id: 'b', temporaryTabs: [3, 4], spaceBookmarks: [], pinnedTabs: [] }
    ];
    const tabs = byId([tab(1, 0, { splitViewId: 9 }), tab(2, 2), tab(3, 1, { splitViewId: 9 }), tab(4, 3)]);
    assert.equal(alignSplitInSpaces(spaces, tabs, 9, { windowId: 1, preferredTabId: 1 }), true);
    assert.deepEqual(spaces[0].temporaryTabs, [1, 3, 2]);
    assert.deepEqual(spaces[1].temporaryTabs, [4]);
});

test('alignSplitInSpaces leaves pinned tabs and favorites alone', () => {
    const spaces = [{ id: 'a', temporaryTabs: [1], spaceBookmarks: [2], pinnedTabs: [] }];
    const tabs = byId([tab(1, 0, { splitViewId: 9 }), tab(2, 1, { splitViewId: 9 })]);
    assert.equal(alignSplitInSpaces(spaces, tabs, 9, { windowId: 1 }), false);
    assert.deepEqual(spaces[0].temporaryTabs, [1]);
    assert.deepEqual(spaces[0].spaceBookmarks, [2]);
});

test('alignSplitsInSpaces aligns each split view once per window, or only the one it is given', () => {
    const live = [
        tab(1, 0, { splitViewId: 5 }),
        tab(2, 1),
        tab(3, 2, { splitViewId: 5 }),
        tab(4, 0, { windowId: 2, splitViewId: 5 }),
        tab(5, 1, { windowId: 2 }),
        tab(6, 2, { windowId: 2, splitViewId: 5 })
    ];
    const spaces = () => [
        { id: 'a', temporaryTabs: [1, 2, 3] },
        { id: 'b', temporaryTabs: [4, 5, 6] }
    ];

    const both = spaces();
    assert.equal(alignSplitsInSpaces(both, live), true);
    assert.deepEqual(both[0].temporaryTabs, [1, 3, 2]);
    assert.deepEqual(both[1].temporaryTabs, [4, 6, 5]);

    const other = spaces();
    assert.equal(alignSplitsInSpaces(other, live, { splitViewId: 9 }), false);
    assert.deepEqual(other[0].temporaryTabs, [1, 2, 3]);
});

test('alignSplitInSpaces keeps a pair split across spaces in the space the window shows', () => {
    const spaces = () => [
        { id: 'a', temporaryTabs: [1, 2] },
        { id: 'b', temporaryTabs: [3, 4] }
    ];
    const tabs = byId([tab(1, 0, { splitViewId: 9 }), tab(2, 2), tab(3, 1, { splitViewId: 9 }), tab(4, 3)]);

    // Tab 1 sits first in Chrome, but the window shows space b, so tab 1 joins b.
    const shown = spaces();
    assert.equal(alignSplitInSpaces(shown, tabs, 9, { windowId: 1, shownSpaceId: 'b' }), true);
    assert.deepEqual(shown[0].temporaryTabs, [2]);
    assert.deepEqual(shown[1].temporaryTabs, [1, 3, 4]);

    // The tab a new tab was opened beside still decides first.
    const preferred = spaces();
    alignSplitInSpaces(preferred, tabs, 9, { windowId: 1, preferredTabId: 1, shownSpaceId: 'b' });
    assert.deepEqual(preferred[0].temporaryTabs, [1, 3, 2]);
});
