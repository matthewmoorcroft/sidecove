import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    findFolderSwap,
    folderMenuEntries,
    folderMoveEntries,
    folderRenameEntries
} from '../../../../../src/sidebar/features/context-menu/folder-menu-entries.js';

const spaces = [
    { id: 'a', name: 'Home', icon: '🏠' },
    { id: 'b', name: 'Work' },
    { id: 'c', name: 'Play', icon: '🎵' }
];

test('a folder menu offers Move to Space with every other space, icon included', () => {
    const entries = folderMoveEntries({ spaces, currentSpaceId: 'a', onMove: () => {} });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].label, 'Move to Space');
    assert.deepEqual(
        entries[0].submenu.map(({ label, icon }) => ({ label, icon })),
        [
            { label: 'Work', icon: undefined },
            { label: 'Play', icon: '🎵' }
        ]
    );
});

test('choosing a space hands that space to onMove', () => {
    const moved = [];
    const [entry] = folderMoveEntries({ spaces, currentSpaceId: 'a', onMove: space => moved.push(space.id) });
    entry.submenu[1].action();
    assert.deepEqual(moved, ['c']);
});

test('with no other space there is no entry', () => {
    assert.deepEqual(folderMoveEntries({ spaces: [spaces[0]], currentSpaceId: 'a', onMove: () => {} }), []);
});

test('a folder menu offers Rename Folder, worded like Rename Tab, and runs onRename', () => {
    let renamed = 0;
    const entries = folderRenameEntries({ folderId: '42', onRename: () => renamed++ });
    assert.deepEqual(
        entries.map(({ label }) => label),
        ['Rename Folder']
    );
    entries[0].action();
    assert.equal(renamed, 1);
});

test('a folder with no bookmark yet, or no rename action, has no Rename Folder entry', () => {
    assert.deepEqual(folderRenameEntries({ folderId: undefined, onRename: () => {} }), []);
    assert.deepEqual(folderRenameEntries({ folderId: '42' }), []);
});

test('moving a folder swaps it with its neighbour in one move', () => {
    const siblings = [{ id: '1' }, { id: '2' }, { id: '3' }];
    // Up: the folder itself moves to the earlier index.
    assert.deepEqual(findFolderSwap(siblings, '2', -1), { id: '2', index: 0 });
    // Down: the later neighbour moves to the folder's index, since index + 1 would be a no-op.
    assert.deepEqual(findFolderSwap(siblings, 2, 1), { id: '3', index: 1 });
    assert.equal(findFolderSwap(siblings, '1', -1), null);
    assert.equal(findFolderSwap(siblings, '3', 1), null);
    assert.equal(findFolderSwap(siblings, 'missing', 1), null);
});

const actions = {
    newFolder: () => 'new',
    moveUp: () => 'up',
    moveDown: () => 'down',
    changeIcon: () => 'icon',
    deleteFolder: () => 'delete'
};
const labels = entries => entries.map(entry => entry.label);

test('a folder menu keeps its items in the same order as before', () => {
    const moveEntries = folderMoveEntries({ spaces, currentSpaceId: 'a', onMove: () => {} });
    const entries = folderMenuEntries({
        canCreate: true,
        canMoveUp: true,
        canMoveDown: true,
        hasId: true,
        moveEntries,
        actions
    });
    assert.deepEqual(labels(entries), [
        'New Folder',
        'Move Up',
        'Move Down',
        'Change Folder Icon…',
        'Move to Space',
        'Delete Folder'
    ]);
    assert.deepEqual(
        entries.filter(entry => entry.action).map(entry => entry.action()),
        ['new', 'up', 'down', 'icon', 'delete']
    );
});

test('a folder menu leaves out what the folder cannot do', () => {
    assert.deepEqual(
        labels(folderMenuEntries({ canCreate: false, canMoveUp: false, canMoveDown: true, hasId: true, actions })),
        ['Move Down', 'Change Folder Icon…', 'Delete Folder']
    );
    // A folder drawn without its bookmark id can only be deleted.
    assert.deepEqual(
        labels(
            folderMenuEntries({
                canCreate: true,
                canMoveUp: false,
                canMoveDown: false,
                hasId: false,
                moveEntries: [{ label: 'Move to Space', submenu: [] }],
                actions
            })
        ),
        ['Delete Folder']
    );
});

test('Rename Folder comes first in the folder menu, and only for a folder with a bookmark id', () => {
    const renameEntries = folderRenameEntries({ folderId: '42', onRename: () => 'rename' });
    const full = { canCreate: true, canMoveUp: true, canMoveDown: true, renameEntries, actions };
    assert.deepEqual(labels(folderMenuEntries({ ...full, hasId: true })), [
        'Rename Folder',
        'New Folder',
        'Move Up',
        'Move Down',
        'Change Folder Icon…',
        'Delete Folder'
    ]);
    assert.equal(folderMenuEntries({ ...full, hasId: true })[0].action(), 'rename');
    assert.deepEqual(labels(folderMenuEntries({ ...full, canMoveUp: false, canMoveDown: false, hasId: false })), [
        'Delete Folder'
    ]);
});
