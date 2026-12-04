import test from 'node:test';
import assert from 'node:assert/strict';
import {
    markSplitMember,
    markSplitRows,
    splitPartnerOf,
    syncSplitActiveState
} from '../../../../../src/sidebar/features/split-view/split-rows.js';

function fakeClassList(initial = []) {
    const set = new Set(initial);
    return {
        add: (...names) => names.forEach(n => set.add(n)),
        remove: (...names) => names.forEach(n => set.delete(n)),
        contains: name => set.has(name),
        values: () => [...set]
    };
}

function fakeElement(tag, classes = [], dataset = {}) {
    const el = {
        tagName: tag.toUpperCase(),
        classList: fakeClassList(classes),
        dataset: { ...dataset },
        children: [],
        attributes: {},
        listeners: {},
        previousElementSibling: null,
        nextElementSibling: null,
        set className(value) {
            this.classList = fakeClassList(value.split(/\s+/).filter(Boolean));
        },
        setAttribute(name, value) {
            this.attributes[name] = value;
        },
        addEventListener(type, fn) {
            (this.listeners[type] ||= []).push(fn);
        },
        insertBefore(node, before) {
            const idx = this.children.indexOf(before);
            if (idx === -1) this.children.push(node);
            else this.children.splice(idx, 0, node);
            linkSiblings(this.children);
            return node;
        },
        appendChild(node) {
            this.children.push(node);
            linkSiblings(this.children);
            return node;
        },
        remove() {
            if (!this._parent) return;
            this._parent.children = this._parent.children.filter(c => c !== this);
            linkSiblings(this._parent.children);
        },
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] ?? null;
        },
        querySelectorAll(selector) {
            const parts = selector.split(',').map(s => s.trim());
            const matches = node =>
                parts.some(sel => {
                    const direct = sel.startsWith(':scope > ');
                    if (direct && node._parent !== this) return false;
                    const clean = direct ? sel.slice(':scope > '.length) : sel;
                    const classNames = clean.split('.').filter(Boolean);
                    return classNames.every(c => node.classList.contains(c));
                });
            const found = [];
            const walk = parent => {
                for (const child of parent.children) {
                    child._parent = parent;
                    if (matches(child)) found.push(child);
                    walk(child);
                }
            };
            walk(this);
            return found;
        }
    };
    return el;
}

function linkSiblings(list) {
    list.forEach((node, index) => {
        node.previousElementSibling = list[index - 1] ?? null;
        node.nextElementSibling = list[index + 1] ?? null;
    });
}

function makeRow(tabId, { splitViewId, active = false } = {}) {
    const row = fakeElement('div', active ? ['tab', 'active'] : ['tab'], { tabId: String(tabId) });
    if (splitViewId !== undefined) markSplitMember(row, { splitViewId });
    const closeBtn = fakeElement('button', ['tab-close']);
    closeBtn._parent = row;
    row.appendChild(closeBtn);
    return row;
}

function makeContainer(rows) {
    const container = fakeElement('div');
    rows.forEach(r => {
        r._parent = container;
        container.appendChild(r);
    });
    return container;
}

test('markSplitRows marks a split pair even without an onSeparate handler (read-only Chrome 140-154)', () => {
    globalThis.document = { createElement: tag => fakeElement(tag) };
    const a = makeRow(1, { splitViewId: 55 });
    const b = makeRow(2, { splitViewId: 55 });
    const c = makeRow(3);
    const container = makeContainer([a, b, c]);

    markSplitRows(container, null);

    assert.equal(a.classList.contains('split-first'), true);
    assert.equal(b.classList.contains('split-second'), true);
    assert.equal(c.classList.contains('split-first'), false);
    assert.equal(a.querySelector('.tab-split-separate'), null);
});

test('markSplitRows adds a Separate button when onSeparate is given and marks the active partner', () => {
    globalThis.document = { createElement: tag => fakeElement(tag) };
    const a = makeRow(1, { splitViewId: 55, active: true });
    const b = makeRow(2, { splitViewId: 55 });
    const c = makeRow(3);
    const container = makeContainer([a, b, c]);
    const separated = [];

    markSplitRows(container, id => separated.push(id));

    assert.equal(a.classList.contains('split-first'), true);
    assert.equal(b.classList.contains('split-second'), true);
    assert.equal(b.classList.contains('split-active'), true);
    assert.equal(a.classList.contains('split-active'), false);
    assert.equal(c.classList.contains('split-active'), false);

    const btn = a.querySelector('.tab-split-separate');
    assert.ok(btn);
    btn.listeners.click[0]({ stopPropagation() {} });
    assert.deepEqual(separated, [1]);
});

test('splitPartnerOf and syncSplitActiveState follow whichever half is active and clear on ordinary tabs', () => {
    const a = makeRow(1, { splitViewId: 77 });
    const b = makeRow(2, { splitViewId: 77 });
    const c = makeRow(3);
    const container = makeContainer([a, b, c]);
    markSplitRows(container, null);

    assert.equal(splitPartnerOf(a), b);
    assert.equal(splitPartnerOf(b), a);
    assert.equal(splitPartnerOf(c), null);

    syncSplitActiveState(container, a);
    assert.equal(b.classList.contains('split-active'), true);
    assert.equal(a.classList.contains('split-active'), false);

    syncSplitActiveState(container, b);
    assert.equal(a.classList.contains('split-active'), true);
    assert.equal(b.classList.contains('split-active'), false);

    syncSplitActiveState(container, c);
    assert.equal(a.classList.contains('split-active'), false);
    assert.equal(b.classList.contains('split-active'), false);
});

test('rows that share a split view but are not drawn as a pair get no partner highlight', () => {
    // The pinned section never draws split blocks, so two open pinned tabs Chrome split stay plain rows.
    const a = makeRow(1, { splitViewId: 31, active: true });
    const b = makeRow(2, { splitViewId: 31 });
    const container = makeContainer([a, b]);

    assert.equal(splitPartnerOf(a), null);
    syncSplitActiveState(container, a);
    assert.equal(b.classList.contains('split-active'), false);
});
