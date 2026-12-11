import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagesToReopen } from '../../../../../src/sidebar/features/delete-undo/space-pages.js';

const space = { id: 's1', temporaryTabs: [1, 2, 3, 4] };

test('each listed tab is kept by its address, in list order', () => {
    const tabs = new Map([
        [1, { id: 1, url: 'https://a.test/' }],
        [2, { id: 2, url: 'https://b.test/' }]
    ]);
    assert.deepEqual(pagesToReopen({ id: 's1', temporaryTabs: [2, 1] }, tabs), [
        { url: 'https://b.test/', spaceId: 's1', addedToArchive: false },
        { url: 'https://a.test/', spaceId: 's1', addedToArchive: false }
    ]);
});

test('a tab still loading is kept by the address it is going to', () => {
    const tabs = new Map([
        [1, { id: 1, url: '', pendingUrl: 'https://slow.test/' }],
        [2, { id: 2, url: 'https://b.test/' }]
    ]);
    assert.deepEqual(
        pagesToReopen({ id: 's1', temporaryTabs: [1, 2] }, tabs).map(p => p.url),
        ['https://slow.test/', 'https://b.test/']
    );
});

test('a tab that is gone, or has no address at all, is left out', () => {
    const tabs = new Map([
        [1, { id: 1, url: 'https://a.test/' }],
        [3, { id: 3, url: '' }]
    ]);
    assert.deepEqual(
        pagesToReopen(space, tabs).map(p => p.url),
        ['https://a.test/']
    );
});
