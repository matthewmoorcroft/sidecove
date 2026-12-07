import { UPDATE_NOTES } from '../shared/update-notes.js';
import { newShortcutRows, suggestedKeyText } from './new-shortcuts.js';
import { moreText, shortList } from './whats-new-list.js';
import { openShortcutSettings, shortcutCard } from './shortcut-cards.js';

const $ = id => document.getElementById(id);
const { notes, shortcuts } = UPDATE_NOTES;
const manifest = chrome.runtime.getManifest();

$('whats-new-title').textContent = `What's new in ${manifest.version}`;
const { shown, more } = shortList(notes);
for (const note of shown) {
    const item = document.createElement('li');
    item.textContent = note;
    $('whats-new-notes').append(item);
}
$('whats-new-more').prepend(moreText(more));
$('whats-new-summary').hidden = !notes.length;
$('whats-new-empty').hidden = notes.length > 0 || shortcuts.length > 0;

async function loadShortcuts() {
    if (!shortcuts.length) return;
    const rows = newShortcutRows(shortcuts, await chrome.commands.getAll(), manifest.commands);
    $('new-shortcuts').replaceChildren(
        ...rows.map(row => {
            const card = shortcutCard({
                label: 'New',
                key: row.current,
                title: row.description,
                detail: `Suggested: ${suggestedKeyText(row.suggested)}`
            });
            card.dataset.command = row.name;
            const set = document.createElement('button');
            set.type = 'button';
            set.className = 'secondary';
            set.textContent = 'Set shortcut ↗';
            set.addEventListener('click', () => openShortcutSettings());
            card.append(set);
            return card;
        })
    );
    $('whats-new-shortcuts').hidden = !rows.length;
}

// Someone who sets a key in Chrome's shortcut settings comes back here to see it.
window.addEventListener('focus', () => loadShortcuts());
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadShortcuts();
});
loadShortcuts();
