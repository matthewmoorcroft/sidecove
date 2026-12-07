// Today's tab lifecycle behaviour, pinned through the whole service worker: each test loads
// background.js against a fake Chrome and drives it with Chrome's events, so every handler the
// worker registers runs, in the order it registers them. These record what the worker does now,
// so a restructure that changes it shows up here first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, settle, spacesOf } from './fake-worker-chrome.js';
import { AUTO_ARCHIVE_ALARM_NAME } from '../../../src/background/auto-archive.js';

const HOUR = 60 * 60 * 1000;
const ROOT = { id: 'root', parentId: '0', title: 'Sidecove' };
const folder = (id, title, index = 0) => ({ id, parentId: 'root', title, index });
const space = (id, { temporaryTabs = [], spaceBookmarks = [], pinnedTabs = [] } = {}) => ({
    id,
    spaceUuid: id,
    uuid: id,
    name: id,
    color: 'blue',
    bookmarkFolderId: `folder-${id}`,
    spaceBookmarks,
    temporaryTabs,
    pinnedTabs
});
const tab = (id, url, extra = {}) => ({ id, windowId: 1, index: id, url, title: url, groupId: -1, ...extra });

test('two quick tab switches both refresh their idle time, so auto-archive then closes neither', async () => {
    const idle = Date.now() - 7 * HOUR;
    const worker = await startWorker({
        tabs: [
            tab(1, 'https://one.test/'),
            tab(2, 'https://two.test/'),
            tab(3, 'https://three.test/', { active: true })
        ],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [1, 2, 3] })],
            tabLastActivity: { 1: idle, 2: idle, 3: Date.now() }
        },
        session: { spaceSession: true },
        sync: { autoArchiveEnabled: true, autoArchiveIdleMinutes: 360 },
        bookmarks: [ROOT, folder('folder-a', 'a')]
    });

    // A glance at tab 1, then tab 2, then back to tab 3, faster than the worker saves.
    const events = worker.chrome.tabs;
    events.onActivated.emit({ tabId: 1, windowId: 1 });
    events.onActivated.emit({ tabId: 2, windowId: 1 });
    events.onActivated.emit({ tabId: 3, windowId: 1 });
    await settle();

    const activity = worker.local.tabLastActivity;
    assert.ok(activity[1] > idle, 'tab 1 kept its old idle time');
    assert.ok(activity[2] > idle, 'tab 2 kept its old idle time');

    worker.chrome.alarms.onAlarm.emit({ name: AUTO_ARCHIVE_ALARM_NAME });
    await settle();
    assert.deepEqual(worker.removed, []);
    assert.deepEqual((await spacesOf(worker))[0].temporaryTabs, [1, 2, 3]);
});

test('the same alarm archives and closes a tab that stayed idle', async () => {
    const idle = Date.now() - 7 * HOUR;
    const worker = await startWorker({
        tabs: [tab(1, 'https://one.test/'), tab(3, 'https://three.test/', { active: true })],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [1, 3] })],
            tabLastActivity: { 1: idle, 3: Date.now() }
        },
        session: { spaceSession: true },
        sync: { autoArchiveEnabled: true, autoArchiveIdleMinutes: 360 },
        bookmarks: [ROOT, folder('folder-a', 'a')]
    });
    worker.chrome.alarms.onAlarm.emit({ name: AUTO_ARCHIVE_ALARM_NAME });
    await settle();
    assert.deepEqual(worker.removed, [1]);
    assert.deepEqual(
        worker.local.archivedTabs.map(t => [t.url, t.spaceId]),
        [['https://one.test/', 'a']]
    );
});

// A space with one pinned tab (tab 1, bound to bookmark b1, the active tab) and one ordinary
// tab (tab 2), with links from pinned tabs set to become pinned tabs.
const pinnedTabSpace = () => ({
    tabs: [tab(1, 'https://pinned.test/', { index: 0, active: true }), tab(2, 'https://plain.test/', { index: 1 })],
    local: {
        spaceModelVersion: 2,
        spaces: [space('a', { spaceBookmarks: [1], temporaryTabs: [2] })],
        pinnedTabStatesById: { 1: { pinnedUrl: 'https://pinned.test/', bookmarkId: 'b1' } }
    },
    session: { spaceSession: true },
    sync: { pinnedTabLinks: 'pin' },
    bookmarks: [
        ROOT,
        folder('folder-a', 'a'),
        { id: 'b1', parentId: 'folder-a', title: 'Pinned', url: 'https://pinned.test/', index: 0 }
    ]
});
const pinsIn = worker =>
    [...worker.chrome.bookmarks.nodes.values()].filter(n => n.parentId === 'folder-a').map(n => n.url);

// Handler order: the store files a new tab, and marks a copy, before the links-from-pinned-tabs
// handler reads it on the same tabs.onCreated (space-store-events.js registers the store first).
test('on one new tab, the store files it before the pinned-link handler reads it: a link is pinned, a copy is not', async () => {
    const worker = await startWorker(pinnedTabSpace());
    const { tabs } = worker.chrome;

    // A link opened from the pinned tab: Chrome reports it before it has an address.
    const link = tab(6, '', { index: 2, openerTabId: 1, pendingUrl: 'https://link.test/' });
    delete link.url;
    worker.tabs.push(link);
    tabs.onCreated.emit(structuredClone(link));
    await settle();
    link.url = 'https://link.test/';
    tabs.onUpdated.emit(6, { url: link.url }, structuredClone(link));
    await settle();
    assert.deepEqual(pinsIn(worker), ['https://pinned.test/', 'https://link.test/']);
    assert.deepEqual((await spacesOf(worker))[0].spaceBookmarks, [1, 6]);

    // A duplicate of tab 2, made while the pinned tab is the active one: Chrome puts the copy
    // right of tab 2, on its address, but names the active tab as its opener.
    const copy = tab(7, 'https://plain.test/', { index: 2, openerTabId: 1 });
    worker.tabs.find(t => t.id === 6).index = 3;
    worker.tabs.push(copy);
    tabs.onCreated.emit(structuredClone(copy));
    await settle();
    tabs.onUpdated.emit(7, { status: 'complete' }, { ...structuredClone(copy), status: 'complete' });
    await settle();
    assert.deepEqual(pinsIn(worker), ['https://pinned.test/', 'https://link.test/']);
    const [home] = await spacesOf(worker);
    assert.deepEqual(home.spaceBookmarks, [1, 6]);
    // The copy is an ordinary tab, directly beneath the tab it copies (the list is stored newest first).
    assert.deepEqual(home.temporaryTabs, [7, 2]);
});

// Every place in storage that holds the tab id, as 'area.path'.
function placesOf(worker, id) {
    const found = [];
    const walk = (value, path) => {
        if (value === id) found.push(path);
        if (!value || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value)) {
            const at = Array.isArray(value) ? `${path}[]` : `${path}.${key}`;
            if (!Array.isArray(value) && key === String(id)) found.push(at);
            walk(child, at);
        }
    };
    walk(worker.local, 'local');
    walk(worker.session, 'session');
    return [...new Set(found)].sort();
}

test('tab swap inventory: which saved records follow a tab Chrome swaps for another', async () => {
    const OLD = 4242;
    const NEW = 5353;
    const worker = await startWorker({
        tabs: [
            tab(OLD, 'https://swapped.test/', { index: 0 }),
            tab(2, 'https://other.test/', { index: 1, active: true })
        ],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [OLD, 2] })],
            pinnedTabStatesById: { [OLD]: { pinnedUrl: 'https://swapped.test/', bookmarkId: 'b1' } },
            tabNameOverridesById: { [OLD]: { name: 'My name', originalDomain: 'swapped.test' } },
            tabLastActivity: { [OLD]: Date.now() }
        },
        session: { spaceSession: true },
        bookmarks: [ROOT, folder('folder-a', 'a')]
    });
    // Using the tab puts it in the records kept while it is in use.
    worker.chrome.tabs.onActivated.emit({ tabId: OLD, windowId: 1 });
    await settle();
    worker.chrome.tabs.onActivated.emit({ tabId: 2, windowId: 1 });
    await settle();
    const before = placesOf(worker, OLD);

    // Chrome swaps the tab (a prerendered page, say): the new id takes the old one's place.
    worker.tabs.find(t => t.id === OLD).id = NEW;
    worker.chrome.tabs.onReplaced.emit(NEW, OLD);
    await settle();

    assert.deepEqual(before, [
        'local.pinnedTabStatesById.4242',
        'local.spaceTabSnapshot[].tabId',
        'local.spaces[].temporaryTabs[]',
        'local.tabLastActivity.4242',
        'local.tabNameOverridesById.4242',
        'session.reopenWindows.1.layouts.a[]',
        'session.reopenWindows.1.tabs[].tabId'
    ]);
    // Every record follows the swap, so the new tab keeps its name, its link to the favourite
    // and its idle time.
    assert.deepEqual(placesOf(worker, OLD), []);
    assert.deepEqual(
        placesOf(worker, NEW),
        before.map(place => place.replace(String(OLD), String(NEW)))
    );
    assert.deepEqual(worker.local.tabNameOverridesById[NEW], { name: 'My name', originalDomain: 'swapped.test' });
    assert.deepEqual(worker.local.pinnedTabStatesById[NEW], { pinnedUrl: 'https://swapped.test/', bookmarkId: 'b1' });
});

// With the side panel open, the panel files an unpinned tab under the space it shows
// (sidebar.js). With no panel, only the worker hears the unpin, and it files it the same way.
test('unpinning a top-bar favorite with no panel open files it in the space shown in its window', async () => {
    const worker = await startWorker({
        tabs: [
            tab(1, 'https://shared.test/', { index: 0, pinned: true }),
            tab(2, 'https://shown.test/', { index: 1, active: true })
        ],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [2] }), space('b', { pinnedTabs: [1] })]
        },
        // Space a is the one shown in the window.
        session: { spaceSession: true, activeSpaces: { 1: 'a' }, lastActiveSpace: 'a' },
        bookmarks: [ROOT, folder('folder-a', 'a', 0), folder('folder-b', 'b', 1)]
    });
    assert.equal(worker.messages.length, 0);

    const unpinned = worker.tabs.find(t => t.id === 1);
    unpinned.pinned = false;
    worker.chrome.tabs.onUpdated.emit(1, { pinned: false }, structuredClone(unpinned));
    await settle();

    const [a, b] = await spacesOf(worker);
    assert.deepEqual([a.id, a.temporaryTabs, a.pinnedTabs], ['a', [2, 1], []]);
    assert.deepEqual([b.id, b.temporaryTabs, b.pinnedTabs], ['b', [], []]);
});

test('a tab pinned in Chrome stays in its space, and with no space shown in its window an unpin keeps it there', async () => {
    const worker = await startWorker({
        tabs: [tab(1, 'https://own.test/', { index: 0 }), tab(2, 'https://other.test/', { index: 1, active: true })],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [2] }), space('b', { temporaryTabs: [1] })]
        },
        session: { spaceSession: true },
        bookmarks: [ROOT, folder('folder-a', 'a', 0), folder('folder-b', 'b', 1)]
    });
    const pinned = worker.tabs.find(t => t.id === 1);
    pinned.pinned = true;
    worker.chrome.tabs.onUpdated.emit(1, { pinned: true }, structuredClone(pinned));
    await settle();
    assert.deepEqual((await spacesOf(worker))[1].pinnedTabs, [1]);
    pinned.pinned = false;
    worker.chrome.tabs.onUpdated.emit(1, { pinned: false }, structuredClone(pinned));
    await settle();
    const [a, b] = await spacesOf(worker);
    assert.deepEqual([a.temporaryTabs, b.temporaryTabs, b.pinnedTabs], [[2], [1], []]);
});

// Chrome installs an update while the browser runs (once the worker is idle). It clears session
// storage, but every tab keeps its id, so the store keeps each tab where it was saved
// (restore-records.js sameSessionAs).
test('an update with empty session storage brings each tab back in its space and section, with its name and favorite link', async () => {
    const record = (tabId, spaceId, section, order, url, extra = {}) => ({
        tabId,
        spaceId,
        section,
        order,
        url,
        windowId: 1,
        index: tabId - 1,
        ...extra
    });
    const favoriteLink = { pinnedUrl: 'https://favorite.test/', bookmarkId: 'b3' };
    const name = { name: 'Renamed', originalDomain: 'two.test' };
    const worker = await startWorker({
        tabs: [
            tab(1, 'https://one.test/', { index: 0 }),
            tab(2, 'https://two.test/', { index: 1 }),
            tab(3, 'https://favorite.test/', { index: 2, active: true }),
            tab(4, 'https://four.test/', { index: 3 })
        ],
        // What the version before the update saved.
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [1, 2], spaceBookmarks: [3] }), space('b', { temporaryTabs: [4] })],
            spaceTabSnapshot: [
                record(1, 'a', 'temporaryTabs', 0, 'https://one.test/'),
                record(2, 'a', 'temporaryTabs', 1, 'https://two.test/', { nameOverride: name }),
                record(3, 'a', 'spaceBookmarks', 0, 'https://favorite.test/', { pinnedState: favoriteLink }),
                record(4, 'b', 'temporaryTabs', 0, 'https://four.test/')
            ],
            pinnedTabStatesById: { 3: favoriteLink },
            tabNameOverridesById: { 2: name },
            tabLastActivity: { 1: 1, 2: 2, 3: 3, 4: 4 },
            archivedTabs: [{ url: 'https://archived.test/', name: 'Archived', spaceId: 'a', archivedAt: 1 }]
        },
        session: {},
        bookmarks: [
            ROOT,
            folder('folder-a', 'a', 0),
            folder('folder-b', 'b', 1),
            { id: 'b3', parentId: 'folder-a', title: 'Favorite', url: 'https://favorite.test/', index: 0 }
        ]
    });

    const [a, b] = await spacesOf(worker);
    assert.deepEqual([a.id, a.temporaryTabs, a.spaceBookmarks, b.id, b.temporaryTabs], ['a', [1, 2], [3], 'b', [4]]);
    assert.deepEqual(worker.local.pinnedTabStatesById, { 3: favoriteLink });
    assert.deepEqual(worker.local.tabNameOverridesById, { 2: name });
    assert.deepEqual(
        worker.local.archivedTabs.map(t => t.url),
        ['https://archived.test/']
    );
    // Idle times start again, as after a restart.
    assert.deepEqual(Object.keys(worker.local.tabLastActivity ?? {}), []);
});

// Sends a message as a panel does and waits for the worker's answer.
function ask(worker, message) {
    return new Promise((resolve, reject) => {
        const claims = worker.chrome.runtime.onMessage.emit(message, {}, reply =>
            reply?.success ? resolve(reply) : reject(new Error(reply?.error))
        );
        if (!claims.includes(true)) reject(new Error(`No listener answered ${message.type}`));
    });
}

test('two panels and the worker changing favorite links and names at once all keep their change', async () => {
    const worker = await startWorker({
        tabs: [
            tab(1, 'https://one.test/', { active: true }),
            tab(2, 'https://two.test/'),
            tab(3, 'https://three.test/')
        ],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [1, 2, 3] })],
            pinnedTabStatesById: { 3: { pinnedUrl: 'https://three.test/', bookmarkId: 'b3' } }
        },
        session: { spaceSession: true },
        bookmarks: [ROOT, folder('folder-a', 'a')]
    });
    const link = { pinnedUrl: 'https://one.test/', bookmarkId: 'b1' };
    const name = { name: 'Two', originalDomain: 'two.test' };
    await Promise.all([
        ask(worker, { type: 'tabRecords', changes: [{ op: 'setLink', tabId: 1, link }] }),
        ask(worker, { type: 'tabRecords', changes: [{ op: 'setName', tabId: 2, name }] }),
        // The user switches tab at the same moment, which the worker records as an idle time.
        Promise.resolve(worker.chrome.tabs.onActivated.emit({ tabId: 2, windowId: 1 }))
    ]);
    await settle();
    assert.deepEqual(worker.local.pinnedTabStatesById, {
        1: link,
        3: { pinnedUrl: 'https://three.test/', bookmarkId: 'b3' }
    });
    assert.deepEqual(worker.local.tabNameOverridesById, { 2: name });
    assert.ok(worker.local.tabLastActivity[2] > 0);
});

test('closing a tab clears its name and idle time and leaves its favorite link to the panel', async () => {
    const worker = await startWorker({
        tabs: [tab(1, 'https://one.test/', { active: true }), tab(2, 'https://two.test/')],
        local: {
            spaceModelVersion: 2,
            spaces: [space('a', { temporaryTabs: [1, 2] })],
            pinnedTabStatesById: { 2: { pinnedUrl: 'https://two.test/', bookmarkId: 'b2' } },
            tabNameOverridesById: { 2: { name: 'Two', originalDomain: 'two.test' } },
            tabLastActivity: { 1: Date.now(), 2: Date.now() }
        },
        session: { spaceSession: true },
        bookmarks: [ROOT, folder('folder-a', 'a')]
    });
    await worker.chrome.tabs.remove(2);
    await settle();
    assert.deepEqual(Object.keys(worker.local.tabLastActivity), ['1']);
    assert.deepEqual(worker.local.tabNameOverridesById, {});
    assert.deepEqual(worker.local.pinnedTabStatesById, { 2: { pinnedUrl: 'https://two.test/', bookmarkId: 'b2' } });
});

// The same page open twice, in two spaces. The user then swapped the two tabs in Chrome's tab
// strip; a move saves nothing, so the snapshot still has each at its old place.
const twoSpacesOnePage = ({ ids = [1, 2], windowId = 1 } = {}) => ({
    tabs: [
        tab(ids[1], 'https://same.test/', { index: 0, windowId }),
        tab(ids[0], 'https://same.test/', { index: 1, windowId, active: true })
    ],
    local: {
        spaceModelVersion: 2,
        spaces: [space('a', { temporaryTabs: [1] }), space('b', { temporaryTabs: [2] })],
        spaceTabSnapshot: [
            {
                tabId: 1,
                spaceId: 'a',
                section: 'temporaryTabs',
                order: 0,
                url: 'https://same.test/',
                windowId: 1,
                index: 0,
                nameOverride: { name: 'In a', originalDomain: 'same.test' }
            },
            {
                tabId: 2,
                spaceId: 'b',
                section: 'temporaryTabs',
                order: 0,
                url: 'https://same.test/',
                windowId: 1,
                index: 1
            }
        ],
        tabNameOverridesById: { 1: { name: 'In a', originalDomain: 'same.test' } },
        tabLastActivity: { 1: 1, 2: 2 }
    },
    session: {},
    bookmarks: [ROOT, folder('folder-a', 'a', 0), folder('folder-b', 'b', 1)]
});

test('an update while Chrome runs keeps every tab in its own space by its id, with its name; idle times start again', async () => {
    const worker = await startWorker(twoSpacesOnePage());
    const [a, b] = await spacesOf(worker);
    // Matched again by address and place, as at a restart, each would take the other's space.
    assert.deepEqual([a.temporaryTabs, b.temporaryTabs], [[1], [2]]);
    assert.deepEqual(worker.local.tabNameOverridesById, { 1: { name: 'In a', originalDomain: 'same.test' } });
    assert.ok(!(1 in worker.local.tabLastActivity) || worker.local.tabLastActivity[1] > 1);
    assert.ok(!(2 in worker.local.tabLastActivity));
});

test('after a restart, with new tab and window ids, tabs are matched again by address and place', async () => {
    const worker = await startWorker(twoSpacesOnePage({ ids: [11, 12], windowId: 5 }));
    const [a, b] = await spacesOf(worker);
    // Each tab takes the record of the place it is in now.
    assert.deepEqual([a.temporaryTabs, b.temporaryTabs], [[12], [11]]);
    assert.deepEqual(worker.local.tabNameOverridesById, { 12: { name: 'In a', originalDomain: 'same.test' } });
});
