import { Logger } from './logger.js';
import { MESSAGE_TYPES } from './messages.js';

// Three records kept per open tab, keyed by Chrome's tab id. The key names and shapes are stored
// contracts. Favorite links: { pinnedUrl, bookmarkId }. Custom names: { name, originalDomain }.
// Idle times: the time the tab was last used.
export const TAB_LINKS_KEY = 'pinnedTabStatesById';
export const TAB_NAMES_KEY = 'tabNameOverridesById';
export const TAB_ACTIVITY_KEY = 'tabLastActivity';
export const TAB_RECORD_KEYS = [TAB_LINKS_KEY, TAB_NAMES_KEY, TAB_ACTIVITY_KEY];
export const TAB_RECORDS_MESSAGE = MESSAGE_TYPES.tabRecords.name;

const without = (map, tabId) => {
    if (!(tabId in map)) return null;
    const next = { ...map };
    delete next[tabId];
    return next;
};

// The records after one change, and the keys it changed. Pure, so each change can be tested alone.
export function changeTabRecords(records, change) {
    const next = Object.fromEntries(TAB_RECORD_KEYS.map(key => [key, records[key] || {}]));
    const changed = new Set();
    const put = (key, map) => {
        if (!map) return;
        next[key] = map;
        changed.add(key);
    };
    const { tabId } = change;
    switch (change.op) {
        case 'setLink':
            put(TAB_LINKS_KEY, {
                ...next[TAB_LINKS_KEY],
                [tabId]: { pinnedUrl: change.link.pinnedUrl || null, bookmarkId: change.link.bookmarkId || null }
            });
            break;
        case 'removeLink':
            put(TAB_LINKS_KEY, without(next[TAB_LINKS_KEY], tabId));
            break;
        // Keeps only the links of tabs that are still open.
        case 'keepLinks': {
            const open = new Set(change.tabIds.map(String));
            const links = next[TAB_LINKS_KEY];
            if (Object.keys(links).some(id => !open.has(id)))
                put(TAB_LINKS_KEY, Object.fromEntries(Object.entries(links).filter(([id]) => open.has(id))));
            break;
        }
        case 'setName':
            put(TAB_NAMES_KEY, { ...next[TAB_NAMES_KEY], [tabId]: change.name });
            break;
        case 'removeName':
            put(TAB_NAMES_KEY, without(next[TAB_NAMES_KEY], tabId));
            break;
        case 'touch':
            put(TAB_ACTIVITY_KEY, { ...next[TAB_ACTIVITY_KEY], [tabId]: change.at });
            break;
        case 'removeActivity':
            put(TAB_ACTIVITY_KEY, without(next[TAB_ACTIVITY_KEY], tabId));
            break;
        // A closed tab's name and idle time go; its favorite link is the panel's to clear.
        case 'forget':
            put(TAB_NAMES_KEY, without(next[TAB_NAMES_KEY], tabId));
            put(TAB_ACTIVITY_KEY, without(next[TAB_ACTIVITY_KEY], tabId));
            break;
        // Chrome swapped one tab for another: the new tab keeps all three records.
        case 'replace':
            for (const key of TAB_RECORD_KEYS) {
                const map = without(next[key], change.from);
                if (map) put(key, { ...map, [change.to]: next[key][change.from] });
            }
            break;
        // Links and names brought back from the records saved before a restart.
        case 'restore': {
            const links = { ...next[TAB_LINKS_KEY] };
            const names = { ...next[TAB_NAMES_KEY] };
            for (const record of change.records) {
                if (record.pinnedState) links[record.tabId] = record.pinnedState;
                if (record.nameOverride) names[record.tabId] = record.nameOverride;
            }
            put(TAB_LINKS_KEY, links);
            put(TAB_NAMES_KEY, names);
            break;
        }
        // Sidecove updated while Chrome ran: tabs keep their ids, but idle times start again.
        case 'resetActivity':
            put(TAB_ACTIVITY_KEY, {});
            break;
        // A new browser session: no tab id from before is valid any more.
        case 'reset':
            for (const key of TAB_RECORD_KEYS) put(key, {});
            break;
        default:
            throw new Error(`Unknown tab record change: ${change.op}`);
    }
    return { records: next, changed };
}

/**
 * The only writer of the three records. It lives with the space store, in the service worker;
 * panels send it their changes (see `requestTabRecordChange`). Changes run one at a time and each
 * reads the stored records afresh, so two changes at once cannot overwrite each other.
 *
 * `apply` is for the store itself: while it starts up nothing else can write, so its changes are
 * written at once, before the queue opens. `change` is for everyone else and waits for the store's
 * first load, so the store's new-session reset cannot undo it.
 */
export function createTabRecordWriter({ store, chromeApi = null }) {
    const api = () => chromeApi || chrome;
    let chain = Promise.resolve();
    async function write(changes) {
        let records = await api().storage.local.get(TAB_RECORD_KEYS);
        const changed = new Set();
        for (const change of changes) {
            const result = changeTabRecords(records, change);
            records = result.records;
            result.changed.forEach(key => changed.add(key));
        }
        if (changed.size)
            await api().storage.local.set(Object.fromEntries([...changed].map(key => [key, records[key]])));
    }
    const enqueue = changes => {
        const pending = chain.then(() => write(changes));
        chain = pending.catch(error => Logger.warn('[TabRecords] A change failed:', error));
        return pending;
    };
    return {
        apply: (...changes) => (store.initialized ? enqueue(changes) : write(changes)),
        change: async (...changes) => {
            if (!store.initialized) await store.run(() => {});
            return enqueue(changes);
        }
    };
}

// In the service worker, changes go straight to its writer; anywhere else they go by message.
let localWriter = null;
export function useLocalTabRecords(writer) {
    localWriter = writer;
}

export async function requestTabRecordChange(...changes) {
    if (localWriter) return localWriter.change(...changes);
    const response = await chrome.runtime.sendMessage({ type: TAB_RECORDS_MESSAGE, changes });
    if (!response?.success) throw new Error(response?.error || 'Tab records are unavailable');
}
