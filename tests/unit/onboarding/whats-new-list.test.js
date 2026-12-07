import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTES_SHOWN, moreText, shortList } from '../../../src/onboarding/whats-new-list.js';

const notes = Array.from({ length: 10 }, (_, i) => `Change ${i + 1}.`);

test('a long release shows its first few headlines and counts the rest', () => {
    const { shown, more } = shortList(notes);
    assert.equal(NOTES_SHOWN, 5);
    assert.deepEqual(shown, notes.slice(0, 5));
    assert.equal(more, 5);
    assert.equal(moreText(more), 'And 5 more changes. ');
});

test('a short release shows every headline and no count', () => {
    assert.deepEqual(shortList(notes.slice(0, 3)), { shown: notes.slice(0, 3), more: 0 });
    assert.equal(moreText(0), '');
    assert.equal(moreText(1), 'And 1 more change. ');
});
