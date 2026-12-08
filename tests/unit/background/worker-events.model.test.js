// A model-based test of the service worker (fast-check, a development tool only). Random sequences
// of Chrome's tab events (a tab opened, closed, switched to, swapped, pinned, unpinned, sent to a
// new address) run through the whole worker against a fake Chrome. After every step, every open
// tab is listed exactly once in one space and section, nothing closed is listed, and no idle time
// or custom name is kept for a tab that is not open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { startWorker, settle, spacesOf } from './fake-worker-chrome.js';
import { spaceListsAreWhole } from '../../../src/shared/invariants.js';

const ROOT = { id: 'root', parentId: '0', title: 'Sidecove' };
const folder = (id, index) => ({ id: `folder-${id}`, parentId: 'root', title: id, index });
const space = id => ({
    id,
    spaceUuid: id,
    uuid: id,
    name: id,
    color: 'blue',
    bookmarkFolderId: `folder-${id}`,
    spaceBookmarks: [],
    temporaryTabs: [],
    pinnedTabs: []
});

// The model: the ids of the open tabs, and the next id Chrome gives.
const model = () => ({ open: [1, 2], next: 3 });
const pick = (m, n) => m.open[n % m.open.length];

class Step {
    check(m) {
        return m.open.length > 0;
    }
    async run(m, worker) {
        await this.step(m, worker);
        await settle();
        const spaces = await spacesOf(worker);
        const hidden = worker.session.hiddenTabs || [];
        assert.equal(spaceListsAreWhole(spaces, hidden), false, `${this}: a tab listed twice`);
        const listed = spaces.flatMap(s => [...s.spaceBookmarks, ...s.temporaryTabs, ...s.pinnedTabs]).sort();
        assert.deepEqual(listed, [...m.open].sort(), `${this}: listed tabs are the open ones`);
        for (const key of ['tabLastActivity', 'tabNameOverridesById'])
            for (const id of Object.keys(worker.local[key] || {}))
                assert.ok(m.open.includes(Number(id)), `${this}: ${key} kept for closed tab ${id}`);
    }
}

const tabOf = (worker, id) => worker.tabs.find(t => t.id === id);

class Open extends Step {
    constructor(opener) {
        super();
        this.opener = opener;
    }
    check() {
        return true;
    }
    step(m, worker) {
        const id = m.next++;
        const openerTabId = this.opener === null || !m.open.length ? undefined : pick(m, this.opener);
        const tab = {
            id,
            windowId: 1,
            index: worker.tabs.length,
            url: `https://page${id}.test/`,
            title: `Page ${id}`,
            groupId: -1,
            ...(openerTabId ? { openerTabId } : {})
        };
        worker.tabs.push(tab);
        m.open.push(id);
        worker.chrome.tabs.onCreated.emit(structuredClone(tab));
    }
    toString = () => `open(opener ${this.opener})`;
}

class Close extends Step {
    constructor(n) {
        super();
        this.n = n;
    }
    step(m, worker) {
        const id = pick(m, this.n);
        worker.tabs.splice(worker.tabs.indexOf(tabOf(worker, id)), 1);
        m.open = m.open.filter(open => open !== id);
        worker.chrome.tabs.onRemoved.emit(id, { windowId: 1, isWindowClosing: false });
    }
    toString = () => `close(${this.n})`;
}

class SwitchTo extends Step {
    constructor(n) {
        super();
        this.n = n;
    }
    step(m, worker) {
        const id = pick(m, this.n);
        for (const tab of worker.tabs) tab.active = tab.id === id;
        worker.chrome.tabs.onActivated.emit({ tabId: id, windowId: 1 });
    }
    toString = () => `switch to(${this.n})`;
}

class Swap extends Step {
    constructor(n) {
        super();
        this.n = n;
    }
    step(m, worker) {
        const old = pick(m, this.n);
        const id = m.next++;
        tabOf(worker, old).id = id;
        m.open = m.open.map(open => (open === old ? id : open));
        worker.chrome.tabs.onReplaced.emit(id, old);
    }
    toString = () => `swap(${this.n})`;
}

class Pin extends Step {
    constructor(n, pinned) {
        super();
        this.n = n;
        this.pinned = pinned;
    }
    step(m, worker) {
        const tab = tabOf(worker, pick(m, this.n));
        if (Boolean(tab.pinned) === this.pinned) return;
        tab.pinned = this.pinned;
        worker.chrome.tabs.onUpdated.emit(tab.id, { pinned: this.pinned }, structuredClone(tab));
    }
    toString = () => `${this.pinned ? 'pin' : 'unpin'}(${this.n})`;
}

class Navigate extends Step {
    constructor(n) {
        super();
        this.n = n;
    }
    step(m, worker) {
        const tab = tabOf(worker, pick(m, this.n));
        tab.url = `${tab.url}next/`;
        worker.chrome.tabs.onUpdated.emit(tab.id, { url: tab.url }, structuredClone(tab));
    }
    toString = () => `navigate(${this.n})`;
}

const which = fc.nat(10);
const commands = fc.commands(
    [
        fc.option(which, { nil: null }).map(opener => new Open(opener)),
        which.map(n => new Close(n)),
        which.map(n => new SwitchTo(n)),
        which.map(n => new Swap(n)),
        fc.tuple(which, fc.boolean()).map(([n, pinned]) => new Pin(n, pinned)),
        which.map(n => new Navigate(n))
    ],
    { maxCommands: 12 }
);

test('whatever Chrome does to tabs, each open tab is listed once and nothing closed is kept', async () => {
    await fc.assert(
        fc.asyncProperty(commands, async sequence => {
            const setup = async () => {
                const worker = await startWorker({
                    tabs: [
                        {
                            id: 1,
                            windowId: 1,
                            index: 0,
                            url: 'https://one.test/',
                            title: 'One',
                            active: true,
                            groupId: -1
                        },
                        { id: 2, windowId: 1, index: 1, url: 'https://two.test/', title: 'Two', groupId: -1 }
                    ],
                    local: {
                        spaceModelVersion: 2,
                        spaces: [
                            { ...space('a'), temporaryTabs: [1] },
                            { ...space('b'), temporaryTabs: [2] }
                        ]
                    },
                    session: { spaceSession: true, activeSpaces: { 1: 'a' }, lastActiveSpace: 'a' },
                    bookmarks: [ROOT, folder('a', 0), folder('b', 1)]
                });
                return { model: model(), real: worker };
            };
            await fc.asyncModelRun(setup, sequence);
        }),
        { numRuns: 25 }
    );
});
