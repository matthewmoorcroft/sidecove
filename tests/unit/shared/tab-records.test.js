import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    TAB_ACTIVITY_KEY,
    TAB_LINKS_KEY,
    TAB_NAMES_KEY,
    TAB_RECORDS_MESSAGE,
    changeTabRecords,
    createTabRecordWriter,
    requestTabRecordChange,
    useLocalTabRecords
} from '../../../src/shared/tab-records.js';

const link = { pinnedUrl: 'https://pinned.test/', bookmarkId: 'b1' };
const name = { name: 'My name', originalDomain: 'named.test' };
const records = () => ({
    [TAB_LINKS_KEY]: { 1: link },
    [TAB_NAMES_KEY]: { 1: name, 2: name },
    [TAB_ACTIVITY_KEY]: { 1: 100, 2: 200 }
});

// Storage that answers on a later turn, as Chrome's does, so two changes can interleave.
function slowStorage(data = {}) {
    const later = () => new Promise(resolve => setImmediate(resolve));
    const writes = [];
    return {
        data,
        writes,
        storage: {
            local: {
                async get(keys) {
                    await later();
                    return Object.fromEntries([keys].flat().map(key => [key, structuredClone(data[key])]));
                },
                async set(values) {
                    await later();
                    writes.push(Object.keys(values));
                    Object.assign(data, structuredClone(values));
                }
            }
        }
    };
}

afterEach(() => useLocalTabRecords(null));

test('a favorite link is stored with both fields, and removing a link only touches links', () => {
    let result = changeTabRecords(records(), { op: 'setLink', tabId: 3, link: { pinnedUrl: 'https://x.test/' } });
    assert.deepEqual(result.records[TAB_LINKS_KEY][3], { pinnedUrl: 'https://x.test/', bookmarkId: null });
    assert.deepEqual([...result.changed], [TAB_LINKS_KEY]);
    result = changeTabRecords(records(), { op: 'removeLink', tabId: 1 });
    assert.deepEqual(result.records[TAB_LINKS_KEY], {});
    assert.deepEqual(result.records[TAB_NAMES_KEY], records()[TAB_NAMES_KEY]);
    assert.deepEqual([...result.changed], [TAB_LINKS_KEY]);
});

test('removing what is not there changes nothing', () => {
    for (const op of ['removeLink', 'removeName', 'removeActivity', 'forget'])
        assert.deepEqual([...changeTabRecords(records(), { op, tabId: 9 }).changed], [], op);
    assert.deepEqual([...changeTabRecords(records(), { op: 'replace', from: 9, to: 10 }).changed], []);
    assert.deepEqual([...changeTabRecords(records(), { op: 'keepLinks', tabIds: [1] }).changed], []);
});

test('keeping links keeps only those of open tabs, whatever the id type', () => {
    const result = changeTabRecords({ [TAB_LINKS_KEY]: { 1: link, 2: link } }, { op: 'keepLinks', tabIds: [2] });
    assert.deepEqual(result.records[TAB_LINKS_KEY], { 2: link });
});

test('a closed tab loses its name and idle time but keeps its favorite link for the panel to clear', () => {
    const { records: after, changed } = changeTabRecords(records(), { op: 'forget', tabId: 1 });
    assert.deepEqual(after[TAB_LINKS_KEY], { 1: link });
    assert.deepEqual(after[TAB_NAMES_KEY], { 2: name });
    assert.deepEqual(after[TAB_ACTIVITY_KEY], { 2: 200 });
    assert.deepEqual([...changed].sort(), [TAB_ACTIVITY_KEY, TAB_NAMES_KEY]);
});

test('a tab swap moves all three records to the new tab and leaves other tabs alone', () => {
    const { records: after } = changeTabRecords(records(), { op: 'replace', from: 1, to: 7 });
    assert.deepEqual(after[TAB_LINKS_KEY], { 7: link });
    assert.deepEqual(after[TAB_NAMES_KEY], { 2: name, 7: name });
    assert.deepEqual(after[TAB_ACTIVITY_KEY], { 2: 200, 7: 100 });
});

test('a restart brings back links and names from the saved records; a new session clears all three', () => {
    const restored = changeTabRecords(
        {},
        { op: 'restore', records: [{ tabId: 5, pinnedState: link }, { tabId: 6, nameOverride: name }, { tabId: 8 }] }
    ).records;
    assert.deepEqual(restored[TAB_LINKS_KEY], { 5: link });
    assert.deepEqual(restored[TAB_NAMES_KEY], { 6: name });
    const reset = changeTabRecords(records(), { op: 'reset' });
    assert.deepEqual(reset.records, { [TAB_LINKS_KEY]: {}, [TAB_NAMES_KEY]: {}, [TAB_ACTIVITY_KEY]: {} });
    assert.equal(reset.changed.size, 3);
});

test('an unknown change is refused', () => {
    assert.throws(() => changeTabRecords({}, { op: 'rename' }), /Unknown tab record change/);
});

test('changes started together all survive, and each writes only the records it changed', async () => {
    const fake = slowStorage({ [TAB_ACTIVITY_KEY]: { 1: 1, 2: 1 } });
    const writer = createTabRecordWriter({ store: { initialized: true }, chromeApi: fake });
    // Two quick tab switches, a favorite bound and a name given, all before any write lands.
    await Promise.all([
        writer.change({ op: 'touch', tabId: 1, at: 50 }),
        writer.change({ op: 'touch', tabId: 2, at: 60 }),
        writer.change({ op: 'setLink', tabId: 1, link }),
        writer.change({ op: 'setName', tabId: 2, name })
    ]);
    assert.deepEqual(fake.data[TAB_ACTIVITY_KEY], { 1: 50, 2: 60 });
    assert.deepEqual(fake.data[TAB_LINKS_KEY], { 1: link });
    assert.deepEqual(fake.data[TAB_NAMES_KEY], { 2: name });
    assert.deepEqual(fake.writes, [[TAB_ACTIVITY_KEY], [TAB_ACTIVITY_KEY], [TAB_LINKS_KEY], [TAB_NAMES_KEY]]);
});

test("a change asked for while the store starts up lands after the store's new-session reset", async () => {
    const fake = slowStorage({ [TAB_NAMES_KEY]: { 99: name } });
    const store = { initialized: false };
    const writer = createTabRecordWriter({ store, chromeApi: fake });
    // The store's start-up: it clears the records of the last session, then opens.
    let started;
    const startUp = new Promise(resolve => (started = resolve));
    store.run = async operation => {
        await startUp;
        await writer.apply({ op: 'reset' });
        store.initialized = true;
        return operation();
    };
    const asked = writer.change({ op: 'setName', tabId: 1, name });
    started();
    await asked;
    assert.deepEqual(fake.data[TAB_NAMES_KEY], { 1: name });
});

test('one failed change does not stop the next', async () => {
    const fake = slowStorage();
    const writer = createTabRecordWriter({ store: { initialized: true }, chromeApi: fake });
    await assert.rejects(writer.change({ op: 'rename' }), /Unknown tab record change/);
    await writer.change({ op: 'touch', tabId: 1, at: 5 });
    assert.deepEqual(fake.data[TAB_ACTIVITY_KEY], { 1: 5 });
});

test('outside the worker, a change is sent to the worker and nothing is written here', async () => {
    const sent = [];
    const written = [];
    globalThis.chrome = {
        runtime: {
            sendMessage: async message => {
                sent.push(message);
                return { success: true };
            }
        },
        storage: { local: { set: async values => written.push(values) } }
    };
    await requestTabRecordChange({ op: 'removeName', tabId: 4 });
    assert.deepEqual(sent, [{ type: TAB_RECORDS_MESSAGE, changes: [{ op: 'removeName', tabId: 4 }] }]);
    assert.deepEqual(written, []);
});

test('a change the worker could not make fails where it was asked for', async () => {
    globalThis.chrome = { runtime: { sendMessage: async () => ({ success: false, error: 'storage full' }) } };
    await assert.rejects(requestTabRecordChange({ op: 'removeName', tabId: 4 }), /storage full/);
});

test('in the worker, a change goes straight to its writer', async () => {
    const changes = [];
    useLocalTabRecords({ change: async (...asked) => changes.push(...asked) });
    globalThis.chrome = { runtime: { sendMessage: () => assert.fail('the worker does not message itself') } };
    await requestTabRecordChange({ op: 'touch', tabId: 1, at: 2 });
    assert.deepEqual(changes, [{ op: 'touch', tabId: 1, at: 2 }]);
});
