import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveFolder, liveRow } from '../../../../../src/sidebar/features/context-menu/live-target.js';

// A document that answers the selectors live-target.js asks, from a list of elements on screen.
function fakeDocument(onScreen) {
    const doc = {
        querySelector(selector) {
            const [, kind, name, value] = selector.match(/^\.(\w+)\[data-([\w-]+)=("[^"]*")\]$/);
            const key = name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
            return onScreen.find(el => el.kind === kind && el.dataset[key] === JSON.parse(value)) ?? null;
        }
    };
    return doc;
}
const element = (doc, kind, dataset, isConnected) => ({ kind, dataset, isConnected, ownerDocument: doc });

test('a row still on screen is used as it is', () => {
    const doc = fakeDocument([]);
    const row = element(doc, 'tab', { tabId: '5' }, true);
    assert.equal(liveRow(row), row);
});

test('a redrawn row is found again by its tab id, then by its bookmark id', () => {
    const onScreen = [];
    const doc = fakeDocument(onScreen);
    const byTab = element(doc, 'tab', { tabId: '5' }, true);
    const byBookmark = element(doc, 'tab', { bookmarkId: '40' }, true);
    onScreen.push(byTab, byBookmark);
    assert.equal(liveRow(element(doc, 'tab', { tabId: '5', bookmarkId: '41' }, false)), byTab);
    assert.equal(liveRow(element(doc, 'tab', { bookmarkId: '40' }, false)), byBookmark);
});

test('a row or folder no longer shown is null', () => {
    const doc = fakeDocument([]);
    assert.equal(liveRow(element(doc, 'tab', { tabId: '5' }, false)), null);
    assert.equal(liveFolder(element(doc, 'folder', { bookmarkId: '9' }, false)), null);
    assert.equal(liveFolder(element(doc, 'folder', {}, false)), null);
});

test('a redrawn folder is found again by its bookmark id', () => {
    const onScreen = [];
    const doc = fakeDocument(onScreen);
    const folder = element(doc, 'folder', { bookmarkId: '9' }, true);
    onScreen.push(folder);
    assert.equal(liveFolder(element(doc, 'folder', { bookmarkId: '9' }, false)), folder);
});
