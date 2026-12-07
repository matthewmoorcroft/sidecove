import test from 'node:test';
import assert from 'node:assert/strict';
import { newShortcutRows, suggestedKeyText } from '../../../src/onboarding/new-shortcuts.js';

const manifestCommands = {
    copyCurrentUrl: { suggested_key: { default: 'Alt+Shift+C' }, description: 'Copy current tab URL' },
    quickPin: { suggested_key: { default: 'Ctrl+Shift+P', mac: 'MacCtrl+Shift+P' } },
    toggle: { suggested_key: { default: 'Ctrl+S' } },
    NextSpace: { description: 'Switch to the next space' }
};

test('a new shortcut that is set shows its key and the suggested key, Mac first', () => {
    const rows = newShortcutRows(
        ['copyCurrentUrl'],
        [{ name: 'copyCurrentUrl', description: 'Copy current tab URL', shortcut: '⌥⇧C' }],
        manifestCommands
    );
    assert.deepEqual(rows, [
        {
            name: 'copyCurrentUrl',
            description: 'Copy current tab URL',
            current: '⌥⇧C',
            suggested: { mac: 'Option+Shift+C', other: 'Alt+Shift+C' }
        }
    ]);
    assert.equal(suggestedKeyText(rows[0].suggested), 'Option+Shift+C on Mac, Alt+Shift+C on Windows and Linux');
});

test('a new shortcut that is not set says so', () => {
    const [row] = newShortcutRows(
        ['NextSpace'],
        [{ name: 'NextSpace', description: 'Switch to the next space', shortcut: '' }],
        manifestCommands
    );
    assert.equal(row.current, 'Not set');
    assert.equal(row.suggested, null);
    assert.equal(suggestedKeyText(row.suggested), 'No suggested key');
});

test('Mac keys read Ctrl as Command and MacCtrl as Control', () => {
    const rows = newShortcutRows(
        ['quickPin', 'toggle'],
        [
            { name: 'quickPin', description: 'Pin', shortcut: '' },
            { name: 'toggle', description: 'Toggle', shortcut: '' }
        ],
        manifestCommands
    );
    assert.deepEqual(
        rows.map(row => row.suggested),
        [
            { mac: 'Control+Shift+P', other: 'Ctrl+Shift+P' },
            { mac: 'Command+S', other: 'Ctrl+S' }
        ]
    );
});

test('no new shortcuts, or ones Chrome does not know, give no rows', () => {
    assert.deepEqual(newShortcutRows([], [{ name: 'NextSpace', shortcut: '' }], manifestCommands), []);
    assert.deepEqual(newShortcutRows(['gone'], [], manifestCommands), []);
});
