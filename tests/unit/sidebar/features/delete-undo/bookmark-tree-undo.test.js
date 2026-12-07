import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    folderIdsIn,
    keepFolder,
    movedFolderKeys,
    movedLinks,
    remakeFolder
} from '../../../../../src/sidebar/features/delete-undo/bookmark-tree-undo.js';

// Folder f (index 2 in space folder s) holds a bookmark and a folder g with one bookmark.
const tree = {
    id: 'f',
    parentId: 's',
    index: 2,
    title: 'Reading',
    children: [
        { id: 'b1', parentId: 'f', index: 0, title: 'One', url: 'https://one.test/' },
        {
            id: 'g',
            parentId: 'f',
            index: 1,
            title: 'Later',
            children: [{ id: 'b2', title: 'Two', url: 'https://two.test/' }]
        }
    ]
};

function fakeChrome(stored = {}) {
    const created = [];
    const local = { ...stored };
    return {
        created,
        local,
        bookmarks: {
            getSubTree: async id => (id === 'f' ? [structuredClone(tree)] : []),
            create: async props => {
                const node = { id: `n${created.length + 1}`, ...props };
                created.push(node);
                return node;
            }
        },
        storage: {
            local: {
                get: async keys => Object.fromEntries(keys.filter(key => key in local).map(key => [key, local[key]])),
                set: async values => Object.assign(local, values)
            }
        }
    };
}

test('the folders of a tree are listed with the folder first', () => {
    assert.deepEqual(folderIdsIn(tree), ['f', 'g']);
});

test("a deleted folder is made again in its place, in order, with its folders' icons and open state", async () => {
    const chromeApi = fakeChrome({ 'folderIcon:f': '📚', 'folderCollapsed:g': false, 'folderIcon:other': '⭐' });
    const kept = await keepFolder(chromeApi, 'f');
    assert.deepEqual(kept.stored, { 'folderIcon:f': '📚', 'folderCollapsed:g': false });
    const links = { 7: { pinnedUrl: 'https://two.test/', bookmarkId: 'b2' }, 8: { pinnedUrl: 'x', bookmarkId: 'zz' } };
    const relinked = [];
    const ids = await remakeFolder(chromeApi, kept, { links, setLink: async (...args) => relinked.push(args) });
    assert.deepEqual(
        chromeApi.created.map(({ parentId, index, title, url }) => [parentId, index, title, url]),
        [
            ['s', 2, 'Reading', undefined],
            ['n1', undefined, 'One', 'https://one.test/'],
            ['n1', undefined, 'Later', undefined],
            ['n3', undefined, 'Two', 'https://two.test/']
        ]
    );
    assert.deepEqual(
        [...ids],
        [
            ['f', 'n1'],
            ['b1', 'n2'],
            ['g', 'n3'],
            ['b2', 'n4']
        ]
    );
    assert.equal(chromeApi.local['folderIcon:n1'], '📚');
    assert.equal(chromeApi.local['folderCollapsed:n3'], false);
    assert.deepEqual(relinked, [[7, { pinnedUrl: 'https://two.test/', bookmarkId: 'n4' }]]);
});

test('only keys and links of the remade folders move', () => {
    const ids = new Map([['f', 'n1']]);
    assert.deepEqual(movedFolderKeys({ 'folderIcon:f': 1, 'folderIcon:x': 2, other: 3 }, ids), { 'folderIcon:n1': 1 });
    assert.deepEqual(movedLinks({ 1: { bookmarkId: 'x' }, 2: null }, ids), []);
});
