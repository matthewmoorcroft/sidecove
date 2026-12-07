import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { INVARIANT_BREAKS, checkInvariant, onePopupOpen, spaceListsAreWhole } from '../../../src/shared/invariants.js';

const manifest = extra => ({ runtime: { getManifest: () => ({ version: '1.0.0', ...extra }) } });

afterEach(() => {
    delete globalThis[INVARIANT_BREAKS];
    delete globalThis.chrome;
});

test('a store build with debug logging off checks nothing', () => {
    globalThis.chrome = manifest({ update_url: 'https://clients2.google.com/service/update2/crx' });
    assert.equal(
        checkInvariant('never checked', () => assert.fail('checked')),
        true
    );
    assert.equal(globalThis[INVARIANT_BREAKS], undefined);
});

test('an unpacked build checks, and keeps each break for the end-to-end suite', () => {
    globalThis.chrome = manifest();
    assert.equal(
        checkInvariant('holds', () => false),
        true
    );
    assert.equal(
        checkInvariant('broken', () => ({ open: 2 })),
        false
    );
    assert.equal(
        checkInvariant('broken again', () => true),
        false
    );
    assert.deepEqual(globalThis[INVARIANT_BREAKS], [
        { name: 'broken', details: { open: 2 } },
        { name: 'broken again', details: null }
    ]);
});

test('each tab is listed once, in one space and one section, and no hidden tab is listed', () => {
    const space = (id, lists) => ({ id, spaceBookmarks: [], temporaryTabs: [], pinnedTabs: [], ...lists });
    assert.equal(
        spaceListsAreWhole([space('a', { temporaryTabs: [1, 2] }), space('b', { pinnedTabs: [3] })], [4]),
        false
    );
    assert.deepEqual(spaceListsAreWhole([space('a', { temporaryTabs: [1], spaceBookmarks: [1] })]), {
        listedTwice: [{ tabId: 1, in: ['a.spaceBookmarks', 'a.temporaryTabs'] }],
        hiddenListed: []
    });
    assert.deepEqual(
        spaceListsAreWhole([space('a', { temporaryTabs: [1] }), space('b', { temporaryTabs: [1] })], new Set([1])),
        {
            listedTwice: [{ tabId: 1, in: ['a.temporaryTabs', 'b.temporaryTabs'] }],
            hiddenListed: [1]
        }
    );
});

test('one popup open holds, two do not', () => {
    assert.equal(onePopupOpen([]), false);
    assert.equal(onePopupOpen([{}]), false);
    assert.deepEqual(onePopupOpen([{}, {}]), { open: 2 });
});
