// A stand-in for Chrome, enough to load the whole service worker (background.js) and drive it
// with tab, window and alarm events. It keeps tabs, windows, bookmarks and the three storage
// areas in memory. Each event reaches its listeners in the order they were added, as in Chrome,
// so a test sees the worker's own handler order. APIs a test does not care about answer with
// nothing.

const IGNORED = new Set(['then', 'toJSON']);

// The Sidecove module that added a listener, from the call's stack: `background/recent-tab.js`.
function registeringModule() {
    const frame = new Error().stack.split('\n').find(line => /\/src\/(background|shared)\//.test(line));
    return frame?.match(/\/src\/((?:background|shared)\/[\w.-]+\.js)/)?.[1] ?? null;
}

function makeEvent() {
    const listeners = [];
    // Who added each listener, in the order they were added.
    const origins = [];
    return {
        listeners,
        origins,
        addListener: fn => {
            listeners.push(fn);
            origins.push(registeringModule());
        },
        removeListener: fn => {
            const index = listeners.indexOf(fn);
            if (index < 0) return;
            listeners.splice(index, 1);
            origins.splice(index, 1);
        },
        hasListener: fn => listeners.includes(fn),
        // Calls every listener and returns what each returned (a message listener's claim).
        emit: (...args) => listeners.map(fn => fn(...args))
    };
}

// An API namespace: the members given, plus an event for any `onX` and a no-op for anything else.
function namespace(members) {
    return new Proxy(members, {
        get(target, key) {
            if (key in target || typeof key === 'symbol' || IGNORED.has(key)) return target[key];
            target[key] = /^on[A-Z]/.test(key) ? makeEvent() : async () => undefined;
            return target[key];
        }
    });
}

// Chrome answers storage calls from another process, so each reply comes on a later turn and
// other handlers can run in between, as they do in Chrome.
const ipc = () => new Promise(resolve => setImmediate(resolve));

function storageArea(name, data, onChanged) {
    const clone = value => (value === undefined ? undefined : structuredClone(value));
    const changed = changes => {
        if (Object.keys(changes).length) setImmediate(() => onChanged.emit(changes, name));
    };
    return {
        data,
        async get(keys) {
            await ipc();
            if (keys === null || keys === undefined) return clone(data);
            const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
            const result = {};
            for (const key of names) {
                const value = key in data ? data[key] : Array.isArray(keys) ? undefined : keys?.[key];
                if (value !== undefined) result[key] = clone(value);
            }
            return result;
        },
        async set(values) {
            await ipc();
            const changes = {};
            for (const [key, value] of Object.entries(values)) {
                changes[key] = { oldValue: clone(data[key]), newValue: clone(value) };
                data[key] = clone(value);
            }
            changed(changes);
        },
        async remove(keys) {
            const changes = {};
            for (const key of [keys].flat()) {
                if (!(key in data)) continue;
                changes[key] = { oldValue: clone(data[key]) };
                delete data[key];
            }
            changed(changes);
        },
        async clear() {
            await this.remove(Object.keys(data));
        }
    };
}

function bookmarkTree(nodes) {
    let nextId = 1000;
    const byId = new Map(nodes.map(node => [String(node.id), { ...node, id: String(node.id) }]));
    const childrenOf = id =>
        [...byId.values()].filter(n => n.parentId === String(id)).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const copy = node => structuredClone(node);
    const subTree = node => ({ ...copy(node), children: childrenOf(node.id).map(subTree) });
    return {
        nodes: byId,
        onCreated: makeEvent(),
        onRemoved: makeEvent(),
        onChanged: makeEvent(),
        onMoved: makeEvent(),
        onChildrenReordered: makeEvent(),
        onImportBegan: makeEvent(),
        onImportEnded: makeEvent(),
        async search(query) {
            const all = [...byId.values()];
            if (typeof query === 'string') return all.filter(n => n.title?.includes(query) || n.url?.includes(query));
            return all
                .filter(
                    n => (query.title === undefined || n.title === query.title) && (!query.url || n.url === query.url)
                )
                .map(copy);
        },
        async get(ids) {
            const found = [ids].flat().map(id => byId.get(String(id)));
            if (found.some(n => !n)) throw new Error("Can't find bookmark for id.");
            return found.map(copy);
        },
        async getChildren(id) {
            return childrenOf(id).map(copy);
        },
        async getSubTree(id) {
            const node = byId.get(String(id));
            if (!node) throw new Error("Can't find bookmark for id.");
            return [subTree(node)];
        },
        async create({ parentId, title = '', url, index }) {
            const siblings = childrenOf(parentId);
            const node = { id: String(nextId++), parentId: String(parentId), title, index: index ?? siblings.length };
            if (url) node.url = url;
            byId.set(node.id, node);
            return copy(node);
        },
        async update(id, changes) {
            Object.assign(byId.get(String(id)), changes);
            return copy(byId.get(String(id)));
        },
        async remove(id) {
            byId.delete(String(id));
        },
        async removeTree(id) {
            for (const child of childrenOf(id)) await this.removeTree(child.id);
            byId.delete(String(id));
        },
        async move(id, { parentId, index }) {
            const node = byId.get(String(id));
            if (parentId !== undefined) node.parentId = String(parentId);
            if (index !== undefined) node.index = index;
            return copy(node);
        }
    };
}

/**
 * @param {object} state
 * @param {Array<object>} state.tabs open tabs: id, windowId, url, and any of index, active, pinned...
 * @param {object} [state.local] chrome.storage.local
 * @param {object} [state.session] chrome.storage.session
 * @param {object} [state.sync] chrome.storage.sync
 * @param {Array<object>} [state.bookmarks] bookmark nodes: id, parentId, title, url
 * @param {number} [state.focusedWindow] the window Chrome reports as focused (default 1)
 */
export function fakeWorkerChrome({ tabs, local = {}, session = {}, sync = {}, bookmarks = [], focusedWindow = 1 }) {
    const removed = [];
    const messages = [];
    const storageChanged = makeEvent();
    const windowIds = () => [...new Set(tabs.map(t => t.windowId))];
    const tabEvents = {
        onCreated: makeEvent(),
        onUpdated: makeEvent(),
        onRemoved: makeEvent(),
        onReplaced: makeEvent(),
        onActivated: makeEvent(),
        onMoved: makeEvent(),
        onAttached: makeEvent(),
        onDetached: makeEvent(),
        onHighlighted: makeEvent()
    };
    const matches = (tab, query) =>
        Object.entries(query).every(([key, value]) => {
            if (key === 'lastFocusedWindow' || key === 'currentWindow') return tab.windowId === focusedWindow;
            if (key === 'url') return [value].flat().includes(tab.url);
            return Boolean(tab[key]) === Boolean(value) || tab[key] === value;
        });
    const chrome = {
        runtime: namespace({
            id: 'sidecove',
            getURL: path => `chrome-extension://sidecove/${path.replace(/^\//, '')}`,
            getManifest: () => ({ version: '9.9.9', manifest_version: 3 }),
            // A message from the worker reaches the panels; this records it.
            sendMessage: async message => {
                messages.push(message);
            },
            lastError: undefined
        }),
        storage: {
            onChanged: storageChanged,
            local: storageArea('local', local, storageChanged),
            session: storageArea('session', session, storageChanged),
            sync: storageArea('sync', sync, storageChanged)
        },
        tabs: namespace({
            ...tabEvents,
            TAB_ID_NONE: -1,
            async query(query = {}) {
                return structuredClone(tabs.filter(tab => matches(tab, query)));
            },
            async get(id) {
                const tab = tabs.find(t => t.id === id);
                if (!tab) throw new Error(`No tab with id: ${id}.`);
                return structuredClone(tab);
            },
            async remove(ids) {
                for (const id of [ids].flat()) {
                    const tab = tabs.find(t => t.id === id);
                    if (!tab) continue;
                    tabs.splice(tabs.indexOf(tab), 1);
                    removed.push(id);
                    tabEvents.onRemoved.emit(id, { windowId: tab.windowId, isWindowClosing: false });
                }
            },
            async update(id, changes) {
                const tab = tabs.find(t => t.id === id);
                Object.assign(tab, changes);
                return structuredClone(tab);
            }
        }),
        windows: namespace({
            WINDOW_ID_NONE: -1,
            async get(id) {
                return { id, type: 'normal', focused: id === focusedWindow };
            },
            async getAll() {
                return windowIds().map(id => ({ id, type: 'normal', focused: id === focusedWindow }));
            },
            async getLastFocused() {
                return { id: focusedWindow, type: 'normal', focused: true };
            },
            async getCurrent() {
                return { id: focusedWindow, type: 'normal', focused: true };
            }
        }),
        tabGroups: namespace({ TAB_GROUP_ID_NONE: -1, query: async () => [] }),
        bookmarks: bookmarkTree(bookmarks),
        alarms: namespace({}),
        commands: namespace({}),
        sidePanel: namespace({}),
        action: namespace({}),
        offscreen: namespace({}),
        contextMenus: namespace({})
    };
    return { chrome, tabs, removed, messages, local, session, sync };
}

let loads = 0;

/**
 * Loads a fresh copy of the service worker against a new fake Chrome. Modules it imports are
 * shared between loads; everything background.js creates (the space store, the archive writer,
 * every listener) is new.
 */
export async function startWorker(state) {
    const fake = fakeWorkerChrome(state);
    globalThis.chrome = fake.chrome;
    await import(`../../../src/background/background.js?load=${++loads}`);
    await settle();
    return fake;
}

/** Lets every queued handler, storage change and timer of zero length run. */
export async function settle(rounds = 40) {
    for (let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve));
}

/** Asks the worker for the spaces, through the same message the panels send. */
export function spacesOf(fake) {
    return new Promise((resolve, reject) => {
        const claims = fake.chrome.runtime.onMessage.emit({ type: 'spaceStore', action: 'get' }, {}, reply =>
            reply.success ? resolve(reply.spaces) : reject(new Error(reply.error))
        );
        if (!claims.includes(true)) reject(new Error('No listener answered the spaceStore message'));
    });
}
