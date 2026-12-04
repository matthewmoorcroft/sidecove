import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPopupOwner } from '../../../../../src/sidebar/features/popups/popup-owner.js';

// Just enough of an element: whether it is in the page, what it contains, and remove().
function fakeElement(children = []) {
    const element = {
        isConnected: true,
        children,
        contains: node => node === element || children.includes(node),
        remove() {
            element.isConnected = false;
        }
    };
    return element;
}

test('opening a popup closes the one already open', () => {
    const owner = createPopupOwner();
    const first = fakeElement();
    const second = fakeElement();
    owner.open(first);
    owner.open(second);
    assert.equal(first.isConnected, false);
    assert.equal(owner.current(), second);
});

test('a press or a right-click outside closes the popup; one inside leaves it', () => {
    for (const gesture of ['pressed', 'rightClicked', 'clicked']) {
        const owner = createPopupOwner();
        const item = {};
        const menu = fakeElement([item]);
        owner.open(menu);
        owner[gesture](item);
        assert.equal(owner.current(), menu, `${gesture} inside`);
        owner[gesture]({});
        assert.equal(owner.current(), null, `${gesture} outside`);
        assert.equal(menu.isConnected, false);
    }
});

test('Escape closes the open popup and reports it, unless the popup keeps it', () => {
    const owner = createPopupOwner();
    assert.equal(owner.escape(), false);
    let picking = true;
    const popover = fakeElement();
    owner.open(popover, { closesOnEscape: () => !picking });
    assert.equal(owner.escape(), false);
    assert.equal(owner.current(), popover);
    picking = false;
    assert.equal(owner.escape(), true);
    assert.equal(owner.current(), null);
});

test('a popup its own code removed counts as closed', () => {
    const owner = createPopupOwner();
    const menu = fakeElement();
    const heard = [];
    owner.onChange(element => heard.push(element));
    owner.open(menu);
    menu.remove();
    assert.equal(owner.current(), null);
    assert.deepEqual(heard, [menu, null]);
});

test('a late close of an older popup leaves the newer one open', () => {
    const owner = createPopupOwner();
    const older = fakeElement();
    const newer = fakeElement();
    owner.open(older);
    owner.open(newer);
    owner.dismiss(older);
    assert.equal(owner.current(), newer);
});

test('closing tells listeners and runs onClose once', () => {
    const owner = createPopupOwner();
    let closed = 0;
    const heard = [];
    owner.onChange(element => heard.push(element));
    const menu = fakeElement();
    owner.open(menu, { onClose: () => closed++ });
    owner.close();
    owner.close();
    assert.equal(closed, 1);
    assert.deepEqual(heard, [menu, null]);
});

test('a menu still being built goes out of date at any later gesture', () => {
    for (const later of [
        owner => owner.begin(),
        owner => owner.pressed({}),
        owner => owner.rightClicked({}),
        owner => owner.escape(),
        owner => owner.close()
    ]) {
        const owner = createPopupOwner();
        const isCurrent = owner.begin();
        assert.equal(isCurrent(), true);
        later(owner);
        assert.equal(isCurrent(), false, String(later));
    }
});

test('a press inside the open popup does not cancel a menu being built', () => {
    const owner = createPopupOwner();
    const item = {};
    owner.open(fakeElement([item]));
    const isCurrent = owner.begin();
    owner.pressed(item);
    assert.equal(isCurrent(), true);
});
