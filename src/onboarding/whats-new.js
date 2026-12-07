import { UPDATE_NOTES } from '../shared/update-notes.js';
import { newShortcutRows, suggestedKeyText } from './new-shortcuts.js';
import { moreText, shortList } from './whats-new-list.js';
import { openShortcutSettings } from './shortcut-cards.js';
import { supportLine } from '../shared/support-link.js';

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
// One quiet thank-you line under the intro, where it is seen but comes after the news.
const support = supportLine(document, 'whats-new-thanks');
if (support) document.querySelector('.welcome').append(support);

async function loadShortcuts() {
    if (!shortcuts.length) return;
    const rows = newShortcutRows(shortcuts, await chrome.commands.getAll(), manifest.commands);
    $('new-shortcuts').replaceChildren(...rows.map(shortcutRow));
    $('whats-new-shortcuts').hidden = !rows.length;
}

// One row per shortcut, laid out like Chrome's own shortcuts page: what it does on the left, its
// key in a box on the right, then the button that opens that page to set it.
function shortcutRow(row) {
    const item = document.createElement('li');
    item.className = 'shortcut-row';
    item.dataset.command = row.name;
    const copy = document.createElement('div');
    copy.className = 'shortcut-row-copy';
    const title = document.createElement('span');
    title.className = 'shortcut-row-title';
    title.textContent = row.description;
    const suggested = document.createElement('span');
    suggested.className = 'shortcut-row-suggested';
    suggested.textContent = `Suggested: ${suggestedKeyText(row.suggested)}`;
    copy.append(title, suggested);
    const key = document.createElement('kbd');
    key.className = 'shortcut-row-key';
    key.classList.toggle('unset', row.current === 'Not set');
    key.textContent = row.current;
    const set = document.createElement('button');
    set.type = 'button';
    set.className = 'secondary';
    set.textContent = 'Set shortcut ↗';
    set.addEventListener('click', () => openShortcutSettings());
    item.append(copy, key, set);
    return item;
}

// Someone who sets a key in Chrome's shortcut settings comes back here to see it.
window.addEventListener('focus', () => loadShortcuts());
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadShortcuts();
});
loadShortcuts();
