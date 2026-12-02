import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MENU_ID,
    claimMenuEvent,
    takeMenuSlot,
    watchRightClicks
} from '../../../../../src/sidebar/features/context-menu/menu-slot.js';

function fakeMenu() {
    return {
        id: '',
        removed: false,
        remove() {
            this.removed = true;
        }
    };
}

// Just enough of a document: the open menu, and its capture listeners.
function fakeDocument(open = null) {
    const listeners = [];
    return {
        open,
        listeners,
        getElementById(id) {
            return id === MENU_ID && this.open && !this.open.removed ? this.open : null;
        },
        addEventListener(type, listener, capture) {
            listeners.push({ type, listener, capture });
        },
        rightClick() {
            listeners.filter(l => l.type === 'contextmenu').forEach(l => l.listener());
        }
    };
}

const fakeEvent = calls => ({
    preventDefault: () => calls.push('preventDefault'),
    stopPropagation: () => calls.push('stopPropagation')
});

test('claiming a right-click keeps the browser menu and the enclosing folder out', () => {
    const calls = [];
    claimMenuEvent(fakeEvent(calls));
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
    takeMenuSlot(menu, fakeDocument());
    assert.equal(menu.id, MENU_ID);
});

test('any right-click closes the open menu, watched before the target hears it', () => {
    const open = fakeMenu();
    const doc = fakeDocument(open);
    watchRightClicks(doc);
    assert.equal(doc.listeners[0].capture, true);
    doc.rightClick();
    assert.equal(open.removed, true);
});

test('a menu still being built goes out of date when another right-click comes', () => {
    const doc = fakeDocument();
    watchRightClicks(doc);
    doc.rightClick();
    const isCurrent = claimMenuEvent(fakeEvent([]));
    assert.equal(isCurrent(), true);
    doc.rightClick();
    const newer = claimMenuEvent(fakeEvent([]));
    assert.equal(isCurrent(), false);
    assert.equal(newer(), true);
});
