import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerPendingClean, PENDING_CLEAN_KEY } from '../../../src/background/pending-clean.js';
import { PENDING_CLEAN_MESSAGE, UNDO_WINDOW_MS, CLOSE_GRACE_MS } from '../../../src/shared/pending-clean.js';

let recordWhenClosing,
    archiveRemoved,
    archiveAdded,
    archived,
    created,
    tabs,
    session,
    dispatched,
    clock,
    timers,
    listener,
    removeError,
    hideError;
let replaceListener, queryGate, removeGate;
const DUE = UNDO_WINDOW_MS + CLOSE_GRACE_MS;

const chromeApi = () => ({
    tabs: {
        query: async () => {
            const snapshot = tabs.map(t => ({ ...t, mutedInfo: { ...t.mutedInfo } }));
            // A test can hold a read, to see what happens meanwhile.
            if (queryGate) await queryGate.wait();
            return snapshot;
        },
        onReplaced: { addListener: fn => (replaceListener = fn) },
        update: async (id, props) => {
            const tab = tabs.find(t => t.id === id);
            if (!tab) throw new Error(`No tab with id: ${id}.`);
            tab.mutedInfo = { muted: props.muted };
        },
        remove: async ids => {
            recordWhenClosing = structuredClone(session[PENDING_CLEAN_KEY]);
            if (removeGate) await removeGate.wait();
            if (removeError) throw removeError;
            tabs = tabs.filter(t => !ids.includes(t.id));
        },
        create: async props => {
            const tab = { id: 100 + created.length, ...props, mutedInfo: { muted: false } };
            created.push(props);
            tabs.push(tab);
            return tab;
        }
    },
    storage: {
        session: {
            get: async key => ({ [key]: structuredClone(session[key]) }),
            set: async values => Object.assign(session, structuredClone(values))
        }
    },
    runtime: { onMessage: { addListener: fn => (listener = fn) } }
});
let invertTabOrder = false;
const spaceStore = () => ({
    get invertTabOrder() {
        return invertTabOrder;
    },
    dispatch: async message => {
        if (hideError && message.action === 'hide') throw hideError;
        dispatched.push(structuredClone(message));
        return [];
    }
});
const setTimer = (fn, ms) => {
    timers.push({ fn, at: clock + ms });
    return timers.length - 1;
};
const clearTimer = id => {
    if (timers[id]) timers[id].cancelled = true;
};
// Moves the fake clock and runs the timers that came due.
const advance = async ms => {
    clock += ms;
    for (const timer of timers) {
        if (!timer.cancelled && !timer.done && timer.at <= clock) {
            timer.done = true;
            await timer.fn();
        }
    }
    await new Promise(resolve => setImmediate(resolve));
};
const start = async () => {
    const api = registerPendingClean({
        chromeApi: chromeApi(),
        spaceStore: spaceStore(),
        archive: {
            // Pages already in Archived for the space get no second entry.
            add: async entry => {
                archiveAdded.push(entry);
                if (!entry.url) return { stored: false, archived: false };
                const stored = !archived.has(`${entry.spaceId} ${entry.url}`);
                archived.add(`${entry.spaceId} ${entry.url}`);
                return { stored, archived: true };
            },
            remove: async (url, spaceId) => {
                archiveRemoved.push([url, spaceId]);
                archived.delete(`${spaceId} ${url}`);
            }
        },
        now: () => clock,
        setTimer,
        clearTimer
    });
    await api.ready;
    return api;
};
const send = message =>
    new Promise(resolve => {
        const handled = listener({ type: PENDING_CLEAN_MESSAGE, ...message }, {}, resolve);
        if (!handled) resolve(undefined);
    });
const clear = ids => send({ action: 'start', spaceId: 'home', tabIds: ids, order: [1, 2, 3, 4] });

beforeEach(() => {
    tabs = [1, 2, 3, 4].map(id => ({
        id,
        url: `https://${id}.test/`,
        title: `Tab ${id}`,
        mutedInfo: { muted: false }
    }));
    session = {};
    dispatched = [];
    archiveRemoved = [];
    invertTabOrder = false;
    archiveAdded = [];
    archived = new Set();
    created = [];
    clock = 1_000_000;
    timers = [];
    removeError = undefined;
    hideError = undefined;
    queryGate = undefined;
    removeGate = undefined;
});

// Holds the next call that waits on it until `release`; `reached` resolves once one is waiting.
function gate() {
    let release, reached;
    const opened = new Promise(resolve => (release = resolve));
    const waiting = new Promise(resolve => (reached = resolve));
    return {
        wait: () => {
            reached();
            return opened;
        },
        reached: waiting,
        release
    };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
// Fires the batch's close timer without waiting for it.
const fireTimer = () => {
    const timer = timers.find(candidate => !candidate.cancelled && !candidate.done);
    timer.done = true;
    return timer.fn();
};

test('Clean All hides the tabs, mutes them, and keeps them open', async () => {
    await start();
    const reply = await clear([1, 2, 3]);
    assert.equal(reply.success, true);
    assert.deepEqual(dispatched, [{ action: 'hide', tabIds: [1, 2, 3] }]);
    assert.deepEqual(
        tabs.map(t => [t.id, t.mutedInfo.muted]),
        [
            [1, true],
            [2, true],
            [3, true],
            [4, false]
        ]
    );
    await advance(UNDO_WINDOW_MS - 1);
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 2, 3, 4]
    );
});

test('the hidden tabs are closed when the Undo window ends', async () => {
    await start();
    await clear([1, 2]);
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 4]
    );
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
});

test('Undo shows the same tabs again with their sound as it was, and nothing closes later', async () => {
    await start();
    tabs[1].mutedInfo.muted = true; // muted by the user before Clean All
    const { batchId } = await clear([1, 2, 3]);
    const reply = await send({ action: 'undo', batchId });
    assert.deepEqual(reply.restored, [1, 2, 3]);
    assert.deepEqual(dispatched[1], { action: 'unhide', tabIds: [1, 2, 3], spaceId: 'home', order: [1, 2, 3, 4] });
    assert.deepEqual(
        tabs.map(t => t.mutedInfo.muted),
        [false, true, false, false]
    );
    await advance(DUE * 2);
    assert.equal(tabs.length, 4);
});

test('one hidden tab can come back alone: it is not closed, and the rest still are', async () => {
    await start();
    tabs[0].mutedInfo.muted = true; // muted by the user before Clean All
    await clear([1, 2, 3]);
    const reply = await send({ action: 'restoreTab', tabId: 1 });
    assert.deepEqual(reply.restored, [1]);
    assert.deepEqual(dispatched[1], { action: 'unhide', tabIds: [1], spaceId: 'home', order: [1, 2, 3, 4] });
    assert.deepEqual(
        tabs.map(t => t.mutedInfo.muted),
        [true, true, true, false]
    );
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 4]
    );
});

test('the last hidden tab coming back leaves nothing to close later', async () => {
    await start();
    await clear([2]);
    assert.deepEqual((await send({ action: 'restoreTab', tabId: 2 })).restored, [2]);
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
    await advance(DUE * 2);
    assert.equal(tabs.length, 4);
});

test('a tab that is not waiting to close is not restored', async () => {
    await start();
    await clear([1]);
    assert.deepEqual((await send({ action: 'restoreTab', tabId: 4 })).restored, []);
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [2, 3, 4]
    );
});

test('Undo after the tabs closed reports nothing restored, so the sidebar can reopen them', async () => {
    await start();
    const { batchId } = await clear([1, 2]);
    await advance(DUE);
    assert.deepEqual((await send({ action: 'undo', batchId })).restored, []);
});

test('a tab Chrome closed on its own is reopened by Undo and skipped by the final close', async () => {
    await start();
    const { batchId } = await clear([1, 2, 3]);
    tabs = tabs.filter(t => t.id !== 2);
    const undo = await send({ action: 'undo', batchId, windowId: 7 });
    assert.deepEqual(undo.restored, [1, 3]);
    assert.deepEqual(undo.reopened, [100]);
    assert.deepEqual(created, [{ url: 'https://2.test/', active: false, windowId: 7 }]);

    const second = await clear([1, 4]);
    tabs = tabs.filter(t => t.id !== 4);
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 100]
    );
    assert.ok(second.batchId);
});

test('a second Clean All keeps the first one closing on its own schedule, and Undo answers only its own', async () => {
    await start();
    const first = await clear([1]);
    await advance(3000);
    const second = await clear([2, 3]);
    await advance(DUE - 3000);
    assert.deepEqual(
        tabs.map(t => t.id),
        [2, 3, 4]
    );
    const reply = await send({ action: 'undo', batchId: second.batchId });
    assert.deepEqual(reply.restored, [2, 3]);
    assert.deepEqual((await send({ action: 'undo', batchId: first.batchId })).restored, []);
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [2, 3, 4]
    );
});

test('a worker that starts after the sidebar closed finishes the closes that are due and resumes the rest', async () => {
    await start();
    await clear([1]);
    await advance(2000);
    await clear([2]);
    const saved = structuredClone(session);

    // The worker stops; the next one starts once the first batch is due but the second is not.
    timers = [];
    session = saved;
    clock += DUE - 2000;
    await start();
    assert.deepEqual(
        tabs.map(t => t.id),
        [2, 3, 4]
    );
    await advance(2000);
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 4]
    );
});

test('a tab that cannot be closed comes back to the list instead of staying hidden', async () => {
    await start();
    await clear([1, 2]);
    removeError = new Error('Tabs cannot be edited right now (user may be dragging a tab).');
    await advance(DUE);
    assert.deepEqual(dispatched.at(-1), { action: 'unhide', tabIds: [1, 2], spaceId: 'home', order: [1, 2, 3, 4] });
    assert.equal(tabs.length, 4);
    // Their sound is back too: they are not left muted by Clean All.
    assert.deepEqual(
        tabs.map(t => t.mutedInfo.muted),
        [false, false, false, false]
    );
});

test('Clean All reports when the tabs will close, and a failed hide leaves nothing pending', async () => {
    await start();
    const { closeAt } = await clear([1]);
    assert.equal(closeAt, clock + DUE);

    hideError = new Error('storage is full');
    const reply = await send({ action: 'start', spaceId: 'home', tabIds: [2], order: [1, 2] });
    assert.equal(reply.success, false);
    assert.deepEqual(
        session[PENDING_CLEAN_KEY].map(batch => batch.tabs.map(tab => tab.tabId)),
        [[1]]
    );
});

test('messages for other features are left alone', async () => {
    await start();
    assert.equal(
        listener({ type: 'spaceStore', action: 'get' }, {}, () => {}),
        undefined
    );
    assert.equal(
        listener({ type: PENDING_CLEAN_MESSAGE, action: 'unknown' }, {}, () => {}),
        undefined
    );
});

test('a hidden tab pinned in the meantime is shown again with its sound, and only the others are closed', async () => {
    await start();
    await clear([1, 2, 3]);
    tabs[1].pinned = true;
    tabs[1].url = 'https://two.test/';
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [2, 4]
    );
    assert.deepEqual(dispatched.at(-1), { action: 'unhide', tabIds: [2], spaceId: 'home', order: [1, 2, 3, 4] });
    assert.equal(tabs[0].mutedInfo.muted, false);
    // It stays open, so it is no longer in Archived.
    assert.deepEqual(archiveRemoved, [['https://two.test/', 'home']]);
});

test('the pending close is still on record while the tabs close, so a worker that stops then can finish it', async () => {
    await start();
    await clear([1, 2]);
    await advance(DUE);
    assert.equal(recordWhenClosing.length, 1);
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
});

test('Undo asked while the close is reading the open tabs wins: the tabs stay open and are shown', async () => {
    await start();
    const { batchId } = await clear([1, 2]);
    queryGate = gate();
    const closing = fireTimer();
    await queryGate.reached;
    const undo = send({ action: 'undo', batchId });
    await tick();
    queryGate.release();
    queryGate = undefined;
    const reply = await undo;
    await closing;
    assert.deepEqual(reply.restored, [1, 2]);
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 2, 3, 4]
    );
    assert.deepEqual(dispatched.at(-1), { action: 'unhide', tabIds: [1, 2], spaceId: 'home', order: [1, 2, 3, 4] });
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
    await advance(DUE * 2);
    assert.equal(tabs.length, 4);
});

test('Undo asked while Chrome is already closing the tabs reports none restored, so none is claimed back', async () => {
    await start();
    const { batchId } = await clear([1, 2]);
    removeGate = gate();
    const closing = fireTimer();
    await removeGate.reached;
    const undo = send({ action: 'undo', batchId });
    await tick();
    removeGate.release();
    removeGate = undefined;
    const reply = await undo;
    await closing;
    assert.deepEqual(reply.restored, []);
    // Undo then reopens the two pages Chrome closed.
    assert.deepEqual(reply.reopened, [100, 101]);
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 4, 100, 101]
    );
});

test('one tab brought back while the close is reading the open tabs stays open, and the rest close', async () => {
    await start();
    await clear([1, 2]);
    queryGate = gate();
    const closing = fireTimer();
    await queryGate.reached;
    const restore = send({ action: 'restoreTab', tabId: 1 });
    await tick();
    queryGate.release();
    queryGate = undefined;
    assert.deepEqual((await restore).restored, [1]);
    await closing;
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 3, 4]
    );
});

test('a hidden tab Chrome swaps for a new one is the new one that closes at the end', async () => {
    await start();
    await clear([1, 2]);
    tabs = tabs.map(t => (t.id === 2 ? { ...t, id: 12 } : t));
    replaceListener(12, 2);
    assert.deepEqual(
        session[PENDING_CLEAN_KEY][0].tabs.map(tab => tab.tabId),
        [1, 12]
    );
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 4]
    );
});

test('a hidden tab Chrome swaps for a new one is the new one that Undo shows, in its place', async () => {
    await start();
    const { batchId } = await clear([1, 2]);
    tabs = tabs.map(t => (t.id === 2 ? { ...t, id: 12 } : t));
    replaceListener(12, 2);
    const reply = await send({ action: 'undo', batchId });
    assert.deepEqual(reply.restored, [1, 12]);
    assert.deepEqual(dispatched.at(-1), { action: 'unhide', tabIds: [1, 12], spaceId: 'home', order: [1, 12, 3, 4] });
    assert.deepEqual((await send({ action: 'restoreTab', tabId: 12 })).restored, []);
});

test('a swap during the close, after the tabs were read, still closes the new tab', async () => {
    await start();
    await clear([1, 2]);
    queryGate = gate();
    const closing = fireTimer();
    await queryGate.reached;
    tabs = tabs.map(t => (t.id === 2 ? { ...t, id: 12 } : t));
    replaceListener(12, 2);
    queryGate.release();
    queryGate = undefined;
    await closing;
    assert.deepEqual(
        tabs.map(t => t.id),
        [3, 4]
    );
});

test('a swap a starting worker hears before it reads its record still closes the new tab', async () => {
    await start();
    await clear([2]);
    const saved = structuredClone(session);
    timers = [];
    session = saved;
    const api = registerPendingClean({
        chromeApi: chromeApi(),
        spaceStore: spaceStore(),
        removeArchivedTab: async (url, spaceId) => archiveRemoved.push([url, spaceId]),
        now: () => clock,
        setTimer,
        clearTimer
    });
    tabs = tabs.map(t => (t.id === 2 ? { ...t, id: 12 } : t));
    replaceListener(12, 2);
    await api.ready;
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 3, 4]
    );
});

test('Clean All archives each tab, in the order asked, before it hides them, and reports what it made', async () => {
    archived.add('home https://2.test/');
    await start();
    const reply = await clear([3, 1, 2]);
    assert.deepEqual(
        archiveAdded.map(entry => entry.url),
        ['https://3.test/', 'https://1.test/', 'https://2.test/']
    );
    assert.deepEqual(archiveAdded[0], { url: 'https://3.test/', name: 'Tab 3', spaceId: 'home' });
    assert.deepEqual(reply.records, [
        { tabId: 3, url: 'https://3.test/', spaceId: 'home', addedToArchive: true },
        { tabId: 1, url: 'https://1.test/', spaceId: 'home', addedToArchive: true },
        // Already in Archived: Undo must leave that entry.
        { tabId: 2, url: 'https://2.test/', spaceId: 'home', addedToArchive: false }
    ]);
    assert.deepEqual(dispatched, [{ action: 'hide', tabIds: [3, 1, 2] }]);
});

test('a tab Archived cannot keep stays open and listed, and a Clear of only such tabs does nothing', async () => {
    tabs[0].url = '';
    await start();
    const reply = await clear([1]);
    assert.deepEqual(reply.records, []);
    assert.equal(reply.batchId, undefined);
    assert.deepEqual(
        dispatched.map(message => message.action),
        ['get']
    );
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
});

test('a failed hide takes back the archive entries Clean All made: all or nothing', async () => {
    archived.add('home https://2.test/');
    hideError = new Error('store unavailable');
    await start();
    const reply = await clear([1, 2]);
    assert.equal(reply.success, false);
    assert.deepEqual(archiveRemoved, [['https://1.test/', 'home']]);
    assert.deepEqual([...archived], ['home https://2.test/']);
    assert.deepEqual(session[PENDING_CLEAN_KEY], []);
    await advance(DUE);
    assert.deepEqual(
        tabs.map(t => t.id),
        [1, 2, 3, 4]
    );
});

test('Undo takes the entries Clean All made out of Archived and keeps one archived before', async () => {
    archived.add('home https://2.test/');
    await start();
    const { batchId } = await clear([1, 2]);
    const reply = await send({ action: 'undo', batchId, windowId: 7 });
    assert.deepEqual(reply.restored, [1, 2]);
    assert.deepEqual(archiveRemoved, [['https://1.test/', 'home']]);
    assert.deepEqual([...archived], ['home https://2.test/']);
});

test('Undo after the close reopens the pages from the records it is given, in their order', async () => {
    await start();
    const { batchId, records } = await clear([1, 2]);
    await advance(DUE);
    const reply = await send({ action: 'undo', batchId, records, windowId: 7 });
    assert.deepEqual(reply.restored, []);
    assert.deepEqual(reply.reopened, [100, 101]);
    assert.deepEqual(
        created.map(props => props.url),
        ['https://1.test/', 'https://2.test/']
    );
    assert.deepEqual(
        dispatched.filter(message => message.action === 'assign'),
        [
            { action: 'assign', tabId: 100, spaceId: 'home' },
            { action: 'assign', tabId: 101, spaceId: 'home' }
        ]
    );
    assert.deepEqual(archiveRemoved, [
        ['https://1.test/', 'home'],
        ['https://2.test/', 'home']
    ]);
});

test('one hidden tab picked again leaves Archived in the same step', async () => {
    await start();
    await clear([1, 2]);
    const reply = await send({ action: 'restoreTab', tabId: 2 });
    assert.deepEqual(reply.restored, [2]);
    assert.deepEqual(archiveRemoved, [['https://2.test/', 'home']]);
});

test('with the list drawn newest first, Undo reopens the pages that are gone bottom-up', async () => {
    invertTabOrder = true;
    await start();
    const { batchId } = await clear([1, 2, 3]);
    tabs = tabs.filter(t => t.id === 4);
    await send({ action: 'undo', batchId, windowId: 7 });
    assert.deepEqual(
        created.map(props => props.url),
        ['https://3.test/', 'https://2.test/', 'https://1.test/']
    );
});

test('one hidden tab picked again keeps an entry that was in Archived before Clean All', async () => {
    archived.add('home https://2.test/');
    await start();
    await clear([1, 2]);
    assert.deepEqual((await send({ action: 'restoreTab', tabId: 2 })).restored, [2]);
    assert.deepEqual(archiveRemoved, []);
});
