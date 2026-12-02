import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMenuRouter, textBoxAt } from '../../../../../src/sidebar/features/popups/menu-router.js';
import { createPopupOwner } from '../../../../../src/sidebar/features/popups/popup-owner.js';

// A tiny element tree: tag, attributes and a parent, with closest() for the selectors the
// router uses.
function node(tag, { parent = null, type = null, editable = false } = {}) {
    const element = {
        tagName: tag.toUpperCase(),
        parentElement: parent,
        isContentEditable: editable,
        isConnected: true,
        getAttribute: name => (name === 'type' ? type : null),
        contains(other) {
            for (let at = other; at; at = at.parentElement) if (at === element) return true;
            return false;
        },
        remove() {
            element.isConnected = false;
        },
        closest(selector) {
            const wanted = selector.split(',').map(part => part.trim());
            for (let at = element; at; at = at.parentElement) {
                const matches = wanted.some(part =>
                    part === '[contenteditable]' ? at.isContentEditable : part.toUpperCase() === at.tagName
                );
                if (matches) return at;
            }
            return null;
        }
    };
    return element;
}

function rightClick(target, extra = {}) {
    return {
        target,
        defaultPrevented: false,
        button: 2,
        ctrlKey: false,
        preventDefault() {
            this.defaultPrevented = true;
        },
        ...extra
    };
}

function setup() {
    const owner = createPopupOwner();
    const router = createMenuRouter(owner);
    const doc = { activeElement: null };
    const opened = [];
    const panel = node('div');
    const folder = node('div', { parent: panel });
    const row = node('div', { parent: folder });
    const title = node('span', { parent: row });
    router.register(folder, (event, isCurrent, element) => opened.push(['folder', element]));
    router.register(row, (event, isCurrent, element) => opened.push(['row', element]));
    return { owner, router, doc, opened, panel, folder, row, title };
}

test('the innermost element with a menu answers, and only it', () => {
    const { router, doc, opened, folder, row, title } = setup();
    const event = rightClick(title);
    router.handle(event, doc);
    assert.deepEqual(opened, [['row', row]]);
    assert.equal(event.defaultPrevented, true);
    router.handle(rightClick(node('span', { parent: folder })), doc);
    assert.deepEqual(opened.at(-1), ['folder', folder]);
});

test('a right-click where no menu answers shows neither a Sidecove menu nor the page menu', () => {
    const { router, doc, opened, panel } = setup();
    const event = rightClick(node('button', { parent: panel }));
    router.handle(event, doc);
    assert.deepEqual(opened, []);
    assert.equal(event.defaultPrevented, true);
});

test('an area registered with no opener takes the right-click and opens nothing', () => {
    const { router, doc, opened, row } = setup();
    const dropdown = node('div', { parent: row });
    router.register(dropdown, null);
    const event = rightClick(node('button', { parent: dropdown }));
    router.handle(event, doc);
    assert.deepEqual(opened, []);
    assert.equal(event.defaultPrevented, true);
});

test('a text box outside every menu keeps the browser’s text menu', () => {
    const { router, doc, opened, panel } = setup();
    const search = node('input', { parent: panel, type: 'search' });
    const event = rightClick(search);
    router.handle(event, doc);
    assert.equal(event.defaultPrevented, false);
    assert.deepEqual(opened, []);
});

test('a text box inside a menu area opens the menu, unless it was being edited at the press', () => {
    const { router, doc, opened, row } = setup();
    const name = node('input', { parent: row, type: 'text' });
    router.handle(rightClick(name), doc);
    assert.deepEqual(opened, [['row', row]]);

    doc.activeElement = name;
    router.pressed({ button: 2, ctrlKey: false }, doc);
    // The press itself would move focus; the router keeps what had it before.
    doc.activeElement = null;
    const event = rightClick(name);
    router.handle(event, doc);
    assert.equal(event.defaultPrevented, false);
    assert.equal(opened.length, 1);
});

test('a Control-click press on a Mac counts as a right-click press', () => {
    const { router, doc, opened, row } = setup();
    const name = node('input', { parent: row });
    doc.activeElement = name;
    router.pressed({ button: 0, ctrlKey: true }, doc);
    doc.activeElement = null;
    const event = rightClick(name, { button: 0, ctrlKey: true });
    router.handle(event, doc);
    assert.equal(event.defaultPrevented, false);
    assert.deepEqual(opened, []);
});

test('a right-click inside the open popup opens nothing and keeps the page menu away', () => {
    const { owner, router, doc, opened } = setup();
    const menu = node('div');
    const item = node('div', { parent: menu });
    owner.open(menu);
    const event = rightClick(item);
    router.handle(event, doc);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual(opened, []);
    assert.equal(owner.current(), menu);
    // A text box inside the popup (the icon search) keeps its text menu.
    const search = node('input', { parent: menu, type: 'search' });
    const inBox = rightClick(search);
    router.handle(inBox, doc);
    assert.equal(inBox.defaultPrevented, false);
});

test('each opener gets a check that goes stale at the next gesture', () => {
    const owner = createPopupOwner();
    const router = createMenuRouter(owner);
    const row = node('div');
    const checks = [];
    router.register(row, (event, isCurrent) => checks.push(isCurrent));
    router.handle(rightClick(row), { activeElement: null });
    assert.equal(checks[0](), true);
    owner.pressed({});
    assert.equal(checks[0](), false);
});

test('only text inputs count as text boxes', () => {
    for (const type of [null, 'text', 'search', 'url']) assert.ok(textBoxAt(node('input', { type })), String(type));
    for (const type of ['button', 'checkbox', 'color', 'range']) assert.equal(textBoxAt(node('input', { type })), null);
    assert.ok(textBoxAt(node('textarea')));
    assert.ok(textBoxAt(node('div', { editable: true })));
    assert.equal(textBoxAt(node('div')), null);
});
