import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showFavoriteIconMenu } from '../../../../../src/sidebar/features/pinned-favorites/favorite-icon-menu.js';

const event = { pageX: 12, pageY: 34 };

// A fake chrome.tabs holding one live tab, and a ui that records what the menu showed and did.
function setup({ tab = { id: 7, url: 'https://example.com/a', mutedInfo: { muted: false } } } = {}) {
    const calls = [];
    let live = tab && { ...tab };
    const chrome = {
        tabs: {
            get: async id => {
                if (!live || id !== live.id) throw new Error('No tab with that id');
                return { ...live };
            },
            update: async (id, change) => calls.push(['update', id, change]),
            duplicate: async id => calls.push(['duplicate', id]),
            remove: async id => calls.push(['remove', id])
        }
    };
    const shown = [];
    const ui = {
        showMenu: (x, y, entries) => shown.push({ x, y, entries }),
        copyText: async text => (calls.push(['copy', text]), true),
        showCopied: () => calls.push(['copied'])
    };
    return { chrome, ui, calls, shown, setUrl: url => (live.url = url), close: () => (live = null) };
}

const labels = entries => entries.map(entry => (entry === 'separator' ? '-' : entry.label));
const choose = (entries, label) => entries.find(entry => entry.label === label).action();

test('an open favorite in the top bar shows its menu where it was right-clicked', async () => {
    const { chrome, ui, shown } = setup();
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, chrome, ui });
    assert.equal(shown.length, 1);
    assert.deepEqual([shown[0].x, shown[0].y], [12, 34]);
    assert.deepEqual(labels(shown[0].entries), [
        'Copy Link',
        '-',
        'Mute Tab',
        '-',
        'Duplicate Tab',
        '-',
        'Close Tab',
        'Remove from Favorites'
    ]);
});

test('Mute Tab follows the tab as it is when the menu opens', async () => {
    const { chrome, ui, shown, calls } = setup({ tab: { id: 7, url: 'https://a.test/', mutedInfo: { muted: true } } });
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, chrome, ui });
    await choose(shown[0].entries, 'Unmute Tab');
    assert.deepEqual(calls, [['update', 7, { muted: false }]]);
});

test('each item acts on the favorite’s tab; Remove from Favorites unpins it', async () => {
    const { chrome, ui, shown, calls } = setup();
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, chrome, ui });
    for (const label of ['Duplicate Tab', 'Close Tab', 'Remove from Favorites']) await choose(shown[0].entries, label);
    assert.deepEqual(calls, [
        ['duplicate', 7],
        ['remove', 7],
        ['update', 7, { pinned: false }]
    ]);
});

test('Copy Link copies the page the tab shows now', async () => {
    const { chrome, ui, shown, calls, setUrl } = setup();
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, chrome, ui });
    setUrl('https://example.com/b');
    await choose(shown[0].entries, 'Copy Link');
    assert.deepEqual(calls, [['copy', 'https://example.com/b'], ['copied']]);
});

test('a favorite whose tab is in another window is not duplicated from here', async () => {
    const { chrome, ui, shown } = setup();
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: true, chrome, ui });
    assert.deepEqual(labels(shown[0].entries), [
        'Copy Link',
        '-',
        'Mute Tab',
        '-',
        'Close Tab',
        'Remove from Favorites'
    ]);
});

test('no menu opens once another gesture has replaced it, or when the tab has gone', async () => {
    const replaced = setup();
    await showFavoriteIconMenu(event, () => false, { tabId: 7, otherWindow: false, ...replaced });
    assert.equal(replaced.shown.length, 0);
    const gone = setup();
    gone.close();
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, ...gone });
    assert.equal(gone.shown.length, 0);
});

test('a failing item is caught, so it never reaches the page', async () => {
    const { chrome, ui, shown } = setup();
    chrome.tabs.remove = async () => {
        throw new Error('Tab is being dragged');
    };
    await showFavoriteIconMenu(event, () => true, { tabId: 7, otherWindow: false, chrome, ui });
    await assert.doesNotReject(choose(shown[0].entries, 'Close Tab'));
});
