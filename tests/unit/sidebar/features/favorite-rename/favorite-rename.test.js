import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    favoriteTitleToSave,
    renameClosedFavorite
} from '../../../../../src/sidebar/features/favorite-rename/favorite-rename.js';
import { EditSessionRegistry } from '../../../../../src/sidebar/edit-sessions.js';

// Just enough of a row: its name, its name box and the bookmark it shows.
function makeRow(title = 'Docs', bookmarkId = 'b1') {
    const listeners = {};
    const input = {
        value: '',
        style: {},
        focused: false,
        addEventListener: (type, listener) => (listeners[type] = listener),
        removeEventListener: type => delete listeners[type],
        select() {},
        focus() {
            input.focused = true;
        },
        blur() {
            input.focused = false;
        }
    };
    const display = { textContent: title, style: {} };
    const row = {
        dataset: { bookmarkId },
        querySelector: selector => ({ '.tab-title-display': display, '.tab-title-input': input })[selector] ?? null
    };
    const fire = (type, event = {}) => listeners[type]?.({ preventDefault() {}, stopPropagation() {}, ...event });
    return { row, input, display, listeners, fire };
}

function makeBookmarks() {
    const updates = [];
    return { updates, update: async (id, changes) => updates.push([id, changes]) };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('the title to save is the typed name, trimmed, unless it is empty or unchanged', () => {
    assert.equal(favoriteTitleToSave('Docs', '  Team docs '), 'Team docs');
    assert.equal(favoriteTitleToSave('Docs', 'Docs'), null);
    assert.equal(favoriteTitleToSave('Docs', '   '), null);
});

test('Enter renames the bookmark and shows the new name', async () => {
    const { row, input, display, fire } = makeRow();
    const bookmarks = makeBookmarks();
    const editorSessions = new EditSessionRegistry();
    renameClosedFavorite(row, { bookmarks, editorSessions });
    assert.equal(input.value, 'Docs');
    assert.equal(input.style.display, 'inline-block');
    assert.equal(input.focused, true);
    assert.equal(editorSessions.isActive(), true, 'redraws wait while the box is open');
    input.value = 'Team docs';
    fire('keydown', { key: 'Enter' });
    await settle();
    assert.deepEqual(bookmarks.updates, [['b1', { title: 'Team docs' }]]);
    assert.equal(display.textContent, 'Team docs');
    assert.equal(input.style.display, 'none');
    assert.equal(editorSessions.isActive(), false);
});

test('Escape keeps the bookmark as it is', async () => {
    const { row, input, display, fire } = makeRow();
    const bookmarks = makeBookmarks();
    const editorSessions = new EditSessionRegistry();
    renameClosedFavorite(row, { bookmarks, editorSessions });
    input.value = 'Something else';
    fire('keydown', { key: 'Escape' });
    await settle();
    assert.deepEqual(bookmarks.updates, []);
    assert.equal(display.textContent, 'Docs');
    assert.equal(editorSessions.isActive(), false);
});

test('leaving the box saves once, and a click in it does not reach the row', async () => {
    const { row, input, fire } = makeRow();
    const bookmarks = makeBookmarks();
    renameClosedFavorite(row, { bookmarks, editorSessions: new EditSessionRegistry() });
    let stopped = false;
    fire('click', { stopPropagation: () => (stopped = true) });
    assert.equal(stopped, true);
    input.value = 'Renamed';
    fire('blur');
    fire('blur');
    fire('keydown', { key: 'Enter' });
    await settle();
    assert.deepEqual(bookmarks.updates, [['b1', { title: 'Renamed' }]]);
});

test('a row with no bookmark is left alone', () => {
    const { row } = makeRow('Docs', null);
    const editorSessions = new EditSessionRegistry();
    renameClosedFavorite(row, { bookmarks: makeBookmarks(), editorSessions });
    assert.equal(editorSessions.isActive(), false);
});
