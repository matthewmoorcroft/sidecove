// The keyboard shortcut cards the setup guide and the "What's new" page both show, and the way both
// send people to Chrome's own shortcut settings. Chrome gives extensions no way to set a shortcut
// themselves, so that page is where it is done.

export const openShortcutSettings = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

export function shortcutCard({ label, key, title, detail, tip }) {
    const card = document.createElement('li');
    card.className = 'shortcut-card';
    const recommendation = document.createElement('span');
    recommendation.className = 'shortcut-label';
    recommendation.textContent = label;
    const keyText = document.createElement('kbd');
    keyText.className = 'shortcut-key';
    keyText.textContent = key;
    const heading = document.createElement('h3');
    heading.className = 'shortcut-title';
    heading.textContent = title;
    const description = document.createElement('p');
    description.className = 'shortcut-description';
    description.textContent = detail;
    card.append(recommendation, keyText, heading, description);
    if (tip) {
        const note = document.createElement('p');
        note.className = 'shortcut-description shortcut-tip';
        note.textContent = tip;
        card.append(note);
    }
    return card;
}
