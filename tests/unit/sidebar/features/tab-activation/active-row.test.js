import test from 'node:test';
import assert from 'node:assert/strict';
import {
    activateTabInDOM,
    clearAllActiveStates
} from '../../../../../src/sidebar/features/tab-activation/active-row.js';

// Just enough of the DOM for the active-row helpers: rows in one list, found by class or tab id.
function row(classes, dataset = {}) {
    const names = new Set(classes);
    return {
        dataset,
        previousElementSibling: null,
        nextElementSibling: null,
        classList: {
            add: (...n) => n.forEach(c => names.add(c)),
            remove: (...n) => n.forEach(c => names.delete(c)),
            contains: c => names.has(c)
        }
    };
}

function installDocument(rows) {
    rows.forEach((r, i) => {
        r.previousElementSibling = rows[i - 1] ?? null;
        r.nextElementSibling = rows[i + 1] ?? null;
    });
    const matches = (el, selector) =>
        selector.split(',').some(part => {
            const byId = part.trim().match(/^\[data-tab-id="(.+)"\]$/);
            if (byId) return el.dataset.tabId === byId[1];
            return part
                .trim()
                .split('.')
                .filter(Boolean)
                .every(c => el.classList.contains(c));
        });
    globalThis.document = {
        querySelectorAll: selector => rows.filter(el => matches(el, selector)),
        querySelector: selector => rows.find(el => matches(el, selector)) ?? null
    };
}

test('activating half of a drawn split pair marks the other half split-active, and clearing removes both', () => {
    const first = row(['tab', 'split-first'], { tabId: '1', splitViewId: '5' });
    const second = row(['tab', 'split-second'], { tabId: '2', splitViewId: '5' });
    const plain = row(['tab', 'active'], { tabId: '3' });
    const favicon = row(['pinned-favicon', 'active'], {});
    installDocument([first, second, plain, favicon]);

    activateTabInDOM(1);
    assert.equal(first.classList.contains('active'), true);
    assert.equal(second.classList.contains('split-active'), true);
    assert.equal(plain.classList.contains('active'), false);
    assert.equal(favicon.classList.contains('active'), false);

    activateTabInDOM(3);
    assert.equal(first.classList.contains('active'), false);
    assert.equal(second.classList.contains('split-active'), false);
    assert.equal(plain.classList.contains('active'), true);

    activateTabInDOM(2);
    clearAllActiveStates();
    assert.equal(second.classList.contains('active'), false);
    assert.equal(first.classList.contains('split-active'), false);
});
