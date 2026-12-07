import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { wireFolder, wireFolderRename } from '../../../../../src/sidebar/features/folders/folder-element.js';

// Just enough of a folder row: elements that keep their listeners, style and properties.
function element(extra = {}) {
    const listeners = {};
    return {
        style: {},
        classList: { contains: () => false },
        addEventListener: (type, fn) => (listeners[type] = fn),
        fire: (type, event = {}) => listeners[type]?.(event),
        contains: node => node === extra.self,
        select() {},
        focus() {},
        blur() {},
        ...extra
    };
}
function folder() {
    const nameInput = element({ value: 'Old' });
    return {
        folderElement: element(),
        header: element(),
        title: element({ textContent: 'Old' }),
        nameInput,
        toggle: element(),
        content: element()
    };
}
// Editor sessions run the edit and record that each session ended.
function sessions() {
    const ended = [];
    return {
        ended,
        begin: (kind, id) => ({ kind, id }),
        complete: async (session, edit) => {
            ended.push(session);
            await edit?.();
        }
    };
}

let alerts;
beforeEach(() => {
    alerts = [];
    globalThis.alert = message => alerts.push(message);
});

test('a double-click opens the name box for a rename, and Enter saves the new name once', async () => {
    const parts = folder();
    const editorSessions = sessions();
    let saved = 'Old';
    const names = [];
    wireFolderRename(parts, {
        begin: () => editorSessions.begin('folder', 'f1'),
        savedName: () => saved,
        save: async name => {
            names.push(name);
            saved = name;
        },
        lockWhenDone: true,
        showSavedOnError: false,
        editorSessions
    });
    parts.header.fire('dblclick', { target: parts.header });
    assert.equal(parts.nameInput.style.display, 'inline-block');
    assert.equal(parts.nameInput.readOnly, false);
    parts.nameInput.value = '  New  ';
    await parts.nameInput.fire('keydown', { key: 'Enter', preventDefault() {} });
    await parts.nameInput.fire('blur');
    assert.deepEqual(names, ['New']);
    assert.deepEqual(editorSessions.ended, [{ kind: 'folder', id: 'f1' }]);
    assert.equal(parts.title.textContent, 'New');
    assert.equal(parts.title.style.display, 'inline');
    assert.equal(parts.nameInput.readOnly, true);
});

test('Escape keeps the saved name, and a double-click on the toggle does not rename', async () => {
    const parts = folder();
    const editorSessions = sessions();
    const names = [];
    wireFolderRename(parts, {
        begin: () => editorSessions.begin('folder', 'f1'),
        savedName: () => 'Old',
        save: async name => names.push(name),
        lockWhenDone: false,
        showSavedOnError: true,
        editorSessions
    });
    parts.header.fire('dblclick', { target: parts.toggle });
    assert.equal(parts.nameInput.style.display, undefined);
    parts.header.fire('dblclick', { target: parts.header });
    parts.nameInput.value = 'Other';
    await parts.nameInput.fire('keydown', { key: 'Escape' });
    assert.deepEqual(names, []);
    assert.equal(parts.nameInput.value, 'Old');
    assert.equal(parts.nameInput.readOnly, false);
});

test('a new folder is named in the session it was created with', async () => {
    const parts = folder();
    const editorSessions = sessions();
    const pending = { kind: 'folder-pending' };
    wireFolderRename(parts, {
        session: pending,
        begin: () => assert.fail('a new session'),
        savedName: () => 'Untitled',
        save: async () => {},
        lockWhenDone: false,
        showSavedOnError: true,
        editorSessions
    });
    parts.nameInput.value = 'Reading';
    await parts.nameInput.fire('blur');
    assert.deepEqual(editorSessions.ended, [pending]);
});

test('a name that cannot be saved is reported, and a new folder shows its saved name again', async () => {
    const parts = folder();
    const editorSessions = sessions();
    wireFolderRename(parts, {
        session: { kind: 'folder-pending' },
        begin: () => ({}),
        savedName: () => 'Untitled',
        save: async () => {
            throw new Error('Bookmarks are busy');
        },
        lockWhenDone: false,
        showSavedOnError: true,
        editorSessions
    });
    parts.nameInput.value = 'Reading';
    await parts.nameInput.fire('blur');
    assert.deepEqual(alerts, ['Bookmarks are busy']);
    assert.equal(parts.nameInput.value, 'Untitled');
    assert.equal(parts.title.textContent, 'Untitled');
});

test('every folder gets its menu, its drag handles and its open-or-close click', () => {
    const parts = folder();
    const calls = [];
    const shown = new Set([parts.folderElement]);
    wireFolder(parts, 'space', {
        setupContextMenu: (el, space) => calls.push(['menu', el === parts.folderElement, space]),
        setupDragHandlers: el => calls.push(['drag', el === parts.folderElement]),
        setCollapsed: (el, collapsed) => calls.push(['collapse', collapsed]),
        collapsedFolderShownTabs: shown
    });
    parts.header.fire('click', { target: parts.header });
    assert.deepEqual(calls, [
        ['menu', true, 'space'],
        ['drag', true],
        ['collapse', true]
    ]);
    assert.equal(shown.size, 0);
});
