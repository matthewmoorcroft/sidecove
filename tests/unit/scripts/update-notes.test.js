import test from 'node:test';
import assert from 'node:assert/strict';
import { updateNotes } from '../../../scripts/update-notes.js';

const commands = { NextSpace: {}, PrevSpace: {}, copyCurrentUrl: {} };

const changelog = `# Changelog

## Unreleased

- **Not yet released.** Still in progress.

## 1.3.0

A summary paragraph.

<!-- new-shortcuts: NextSpace, PrevSpace -->

### New in 1.3.0

- **Rename a folder from its menu.** Longer words about it. No new permissions.
- **Split views show clearly.** More words, with **Separate** in bold.
- A line without a headline.
- **Behind the scenes: tests wait instead of pausing.** You will not notice.

### Behind the scenes

- **New unit tests for the worker.** Tests only.

## 1.2.1

- **Behind the scenes, which you will not notice:** a tests-only release.

## 1.2.0
`;

test('a version’s notes are the bold headlines of its user-facing entries, and its new shortcuts', () => {
    assert.deepEqual(updateNotes(changelog, '1.3.0', commands), {
        notes: ['Rename a folder from its menu.', 'Split views show clearly.'],
        shortcuts: ['NextSpace', 'PrevSpace']
    });
});

test('a tests-only version, an empty one and an unknown one have nothing', () => {
    for (const version of ['1.2.1', '1.2.0', '9.9.9']) {
        assert.deepEqual(updateNotes(changelog, version, commands), { notes: [], shortcuts: [] });
    }
});

test('a version with notes but no new shortcuts lists no shortcuts', () => {
    const plain = changelog.replace('<!-- new-shortcuts: NextSpace, PrevSpace -->\n', '');
    assert.deepEqual(updateNotes(plain, '1.3.0', commands).shortcuts, []);
});

test('a new shortcut the manifest does not have fails the build', () => {
    assert.throws(() => updateNotes(changelog, '1.3.0', { NextSpace: {} }), /"PrevSpace" that manifest.json lacks/);
});

test('unreleased entries are not notes for any version', () => {
    assert.ok(!updateNotes(changelog, '1.3.0', commands).notes.includes('Not yet released.'));
});
