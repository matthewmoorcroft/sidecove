// Every message in the one table (shared/messages.js) against every listener the service worker
// registers: the worker answers each of its own messages with exactly one listener, answers no
// one else's, and never answers with a Promise (CLAUDE.md, "Messages").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, settle } from './fake-worker-chrome.js';
import {
    ANSWERED_BY,
    MESSAGE_ACTIONS,
    MESSAGE_COMMANDS,
    MESSAGE_TYPES,
    isMessageAction,
    isMessageCommand,
    isMessageType
} from '../../../src/shared/messages.js';

const ROOT = { id: 'root', parentId: '0', title: 'Sidecove' };

const tables = [
    ['type', MESSAGE_TYPES],
    ['command', MESSAGE_COMMANDS],
    ['action', MESSAGE_ACTIONS]
];
// One message for each entry; typed ones with a step their listener knows, where it has one.
const steps = {
    spaceStore: { action: 'get' },
    sidebarTour: { action: 'progress' },
    archive: { action: 'remove' },
    pendingClean: { action: 'undo' },
    tabRecords: { changes: [] }
};
const messages = tables.flatMap(([field, table]) =>
    Object.values(table).map(entry => ({
        entry,
        message: {
            [field]: entry.name,
            ...(field === 'type' ? steps[entry.name] : {})
        }
    }))
);
// Messages no worker listener should answer.
const unrelated = [
    null,
    {},
    { type: 'notSidecove' },
    { type: MESSAGE_TYPES.archive.name, action: 'notAStep' },
    { type: MESSAGE_TYPES.pendingClean.name, action: 'notAStep' },
    { command: 'notACommand' },
    { action: 'notAnAction' }
];

async function worker() {
    return startWorker({
        tabs: [{ id: 1, windowId: 1, index: 0, url: 'https://one.test/', title: 'One', active: true, groupId: -1 }],
        local: { spaceModelVersion: 2, spaces: [] },
        session: { spaceSession: true },
        bookmarks: [ROOT]
    });
}

// What each listener does with the message: answers it (returns true, or replies at once), or
// returns a Promise, which the project rule forbids.
function answers(fake, message) {
    return fake.chrome.runtime.onMessage.listeners.map(listener => {
        let repliedAtOnce = false;
        const returned = listener(message, {}, () => (repliedAtOnce = true));
        return {
            answered: returned === true || repliedAtOnce,
            promise: typeof returned?.then === 'function'
        };
    });
}

test("each of the worker's messages is answered by exactly one of its listeners", async () => {
    const fake = await worker();
    for (const { entry, message } of messages.filter(m => m.entry.answeredBy === ANSWERED_BY.WORKER)) {
        const result = answers(fake, message);
        assert.equal(result.filter(r => r.answered).length, 1, `${JSON.stringify(message)} answered once`);
        assert.ok(!result.some(r => r.promise), `${entry.name}: no Promise`);
    }
    // A typed message whose step shares its name with an action-only message is its type's alone.
    const tourStep = { type: MESSAGE_TYPES.sidebarTour.name, action: MESSAGE_ACTIONS.workerVersion.name };
    assert.equal(answers(fake, tourStep).filter(r => r.answered).length, 1);
    await settle();
});

test('the worker answers no message that belongs to a panel, the offscreen page or no one', async () => {
    const fake = await worker();
    const others = messages.filter(m => m.entry.answeredBy !== ANSWERED_BY.WORKER).map(m => m.message);
    // The offscreen page's message is sent to it by name.
    others.push({ target: 'offscreen', type: MESSAGE_TYPES.copyToClipboard.name, text: 'x' });
    for (const message of [...others, ...unrelated]) {
        const result = answers(fake, message);
        assert.deepEqual(
            result.filter(r => r.answered || r.promise),
            [],
            `${JSON.stringify(message)} left alone`
        );
    }
    await settle();
});

test('every name is in the table once, and each entry says who answers it', () => {
    const names = tables.flatMap(([field, table]) =>
        Object.entries(table).map(([key, entry]) => {
            assert.equal(key, entry.name);
            assert.ok(Object.values(ANSWERED_BY).includes(entry.answeredBy), entry.name);
            return `${field}:${entry.name}`;
        })
    );
    assert.equal(new Set(names).size, names.length);
});

test('an action names a message only when the message has no type', () => {
    const entry = MESSAGE_ACTIONS.workerVersion;
    assert.equal(isMessageAction({ action: 'workerVersion' }, entry), true);
    assert.equal(isMessageAction({ type: 'sidebarTour', action: 'workerVersion' }, entry), false);
    assert.equal(isMessageAction(null, entry), false);
    assert.equal(isMessageType({ type: 'archive' }, MESSAGE_TYPES.archive), true);
    assert.equal(isMessageType(undefined, MESSAGE_TYPES.archive), false);
    assert.equal(isMessageCommand({ command: 'switchSpace' }, MESSAGE_COMMANDS.switchSpace), true);
    assert.equal(isMessageCommand({ action: 'switchSpace' }, MESSAGE_COMMANDS.switchSpace), false);
});
