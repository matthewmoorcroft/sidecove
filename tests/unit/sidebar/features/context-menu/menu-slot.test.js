import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MENU_ID, claimMenuEvent, takeMenuSlot } from '../../../../../src/sidebar/features/context-menu/menu-slot.js';

function fakeMenu() {
    return {
        id: '',
        removed: false,
        remove() {
            this.removed = true;
        }
    };
}

const fakeDocument = open => ({ getElementById: id => (id === MENU_ID ? open : null) });

test('claiming a right-click keeps the browser menu and the enclosing folder out', () => {
    const calls = [];
    claimMenuEvent({
        preventDefault: () => calls.push('preventDefault'),
        stopPropagation: () => calls.push('stopPropagation')
    });
    assert.deepEqual(calls.sort(), ['preventDefault', 'stopPropagation']);
});

test('a new menu replaces the open one', () => {
    const open = fakeMenu();
    const menu = fakeMenu();
    takeMenuSlot(menu, fakeDocument(open));
    assert.equal(open.removed, true);
    assert.equal(menu.id, MENU_ID);
});

test('a menu with nothing open takes the slot', () => {
    const menu = fakeMenu();
    takeMenuSlot(menu, fakeDocument(null));
    assert.equal(menu.id, MENU_ID);
    assert.equal(menu.removed, false);
});

test('a menu already in the slot is not removed', () => {
    const menu = fakeMenu();
    takeMenuSlot(menu, fakeDocument(menu));
    assert.equal(menu.removed, false);
});
