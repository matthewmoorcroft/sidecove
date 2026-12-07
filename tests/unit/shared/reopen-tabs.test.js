import test from 'node:test';
import assert from 'node:assert/strict';
import { reopenClosedTabs } from '../../../src/shared/reopen-tabs.js';

function fakes() {
    const calls = [];
    let nextId = 100;
    return {
        calls,
        api: {
            createTab: async props => {
                calls.push(['create', props]);
                return { id: nextId++ };
            },
            assignTab: async (tabId, spaceId) => calls.push(['assign', tabId, spaceId]),
            removeArchivedTab: async (url, spaceId) => calls.push(['unarchive', url, spaceId])
        }
    };
}

test('closed tabs reopen in order in their space', async () => {
    const { calls, api } = fakes();
    const records = [
        { url: 'https://a.example/', spaceId: 'home', addedToArchive: false },
        { url: 'https://c.example/', spaceId: 'work', addedToArchive: false }
    ];
    const reopened = await reopenClosedTabs(records, 7, api);
    assert.deepEqual(reopened, [100, 101]);
    assert.deepEqual(calls, [
        ['create', { url: 'https://a.example/', active: false, windowId: 7 }],
        ['assign', 100, 'home'],
        ['create', { url: 'https://c.example/', active: false, windowId: 7 }],
        ['assign', 101, 'work']
    ]);
});

test('only the archive entries Clean All made are taken back', async () => {
    const { calls, api } = fakes();
    await reopenClosedTabs(
        [
            { url: 'https://a.example/', spaceId: 'home', addedToArchive: true },
            { url: 'https://old.example/', spaceId: 'home', addedToArchive: false }
        ],
        7,
        api
    );
    assert.deepEqual(
        calls.filter(c => c[0] === 'unarchive'),
        [['unarchive', 'https://a.example/', 'home']]
    );
});
