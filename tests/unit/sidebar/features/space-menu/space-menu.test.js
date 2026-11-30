import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spaceMenuEntries } from '../../../../../src/sidebar/features/space-menu/space-menu.js';

function makeDeps(activeId) {
    const calls = [];
    const element = {
        querySelector: selector => ({
            select: () => calls.push('select name'),
            click: () => calls.push('delete clicked'),
            selector
        })
    };
    return {
        calls,
        deps: {
            getSpaceElement: id => (calls.push(`element ${id}`), element),
            getActiveSpaceId: () => activeId,
            setActiveSpace: async id => calls.push(`switch ${id}`),
            createNewFolder: el => calls.push(el === element ? 'new folder' : 'wrong element'),
            showSpaceIconPicker: (space, anchor) => calls.push(`icons ${space.id} ${anchor}`),
            showSpaceColorPopover: (space, x, y) => calls.push(`colour ${space.id} ${x},${y}`)
        }
    };
}

const find = (entries, label) => entries.find(entry => entry.label === label);

test('the menu offers the same actions in the same order', () => {
    const { deps } = makeDeps('a');
    const entries = spaceMenuEntries({ id: 'a' }, 'chip', 1, 2, deps);
    assert.deepEqual(
        entries.map(entry => (typeof entry === 'string' ? entry : entry.label)),
        ['Change Space Icon…', 'Rename Space…', 'Theme Color', 'separator', 'New Folder', 'separator', 'Delete Space']
    );
});

test('icon and colour choices open at the anchor and the click position', () => {
    const { deps, calls } = makeDeps('a');
    const entries = spaceMenuEntries({ id: 'a' }, 'header-icon', 10, 20, deps);
    find(entries, 'Change Space Icon…').action();
    find(entries, 'Theme Color').action();
    assert.deepEqual(calls, ['icons a header-icon', 'colour a 10,20']);
});

test('renaming and a new folder switch to the space first when it is not active', async () => {
    const { deps, calls } = makeDeps('other');
    const entries = spaceMenuEntries({ id: 'a' }, 'chip', 0, 0, deps);
    await find(entries, 'Rename Space…').action();
    await find(entries, 'New Folder').action();
    assert.deepEqual(calls, ['switch a', 'element a', 'select name', 'switch a', 'element a', 'new folder']);
});

test('renaming does not switch when the space is already active', async () => {
    const { deps, calls } = makeDeps('a');
    const entries = spaceMenuEntries({ id: 'a' }, 'chip', 0, 0, deps);
    await find(entries, 'Rename Space…').action();
    assert.deepEqual(calls, ['element a', 'select name']);
});

test('Delete Space presses the space’s own delete button', () => {
    const { deps, calls } = makeDeps('a');
    find(spaceMenuEntries({ id: 'a' }, 'chip', 0, 0, deps), 'Delete Space').action();
    assert.deepEqual(calls, ['element a', 'delete clicked']);
});
