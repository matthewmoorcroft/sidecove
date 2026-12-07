import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerTabRecords } from '../../../src/background/tab-records.js';
import { requestTabRecordChange, useLocalTabRecords } from '../../../src/shared/tab-records.js';

function setUp(change = async () => {}) {
    const listeners = [];
    const chromeApi = { runtime: { onMessage: { addListener: fn => listeners.push(fn) } } };
    registerTabRecords({ chromeApi, spaceStore: { tabRecords: { change } } });
    return listeners[0];
}

afterEach(() => useLocalTabRecords(null));

test('the worker answers tab record messages and no others', async () => {
    const asked = [];
    const listener = setUp(async (...changes) => asked.push(...changes));
    for (const message of [
        { type: 'spaceStore', action: 'get' },
        { type: 'tabRecords' },
        { action: 'searchTabs' },
        null
    ])
        assert.equal(
            listener(message, {}, () => assert.fail('answered')),
            undefined
        );
    const reply = await new Promise(resolve => {
        assert.equal(listener({ type: 'tabRecords', changes: [{ op: 'removeName', tabId: 1 }] }, {}, resolve), true);
    });
    assert.deepEqual(reply, { success: true });
    assert.deepEqual(asked, [{ op: 'removeName', tabId: 1 }]);
});

test('a change the worker cannot make is answered with its error', async () => {
    const listener = setUp(async () => {
        throw new Error('storage full');
    });
    const reply = await new Promise(resolve =>
        listener({ type: 'tabRecords', changes: [{ op: 'touch', tabId: 1, at: 1 }] }, {}, resolve)
    );
    assert.deepEqual(reply, { success: false, error: 'storage full' });
});

test("the worker's own changes go to its writer without a message", async () => {
    const asked = [];
    setUp(async (...changes) => asked.push(...changes));
    await requestTabRecordChange({ op: 'touch', tabId: 3, at: 4 });
    assert.deepEqual(asked, [{ op: 'touch', tabId: 3, at: 4 }]);
});
