// On a Mac, Chrome reads a manifest's "Ctrl" as Command and "MacCtrl" as Control.
const MAC_KEYS = { Ctrl: 'Command', Command: 'Command', Alt: 'Option', MacCtrl: 'Control' };

const macKey = key =>
    key
        .split('+')
        .map(part => MAC_KEYS[part] ?? part)
        .join('+');

// One row per shortcut this version adds, for the "What's new" page: what it does, its key now
// (chrome.commands.getAll()), and the key the manifest suggests, Mac first. Names Chrome does not
// know are left out.
export function newShortcutRows(names, commands, manifestCommands = {}) {
    return names.flatMap(name => {
        const command = commands.find(entry => entry.name === name);
        if (!command) return [];
        const suggested = manifestCommands[name]?.suggested_key ?? {};
        const other = suggested.default ?? suggested.windows ?? suggested.linux ?? null;
        const mac = suggested.mac ?? suggested.default ?? null;
        return [
            {
                name,
                description: command.description || manifestCommands[name]?.description || name,
                current: command.shortcut || 'Not set',
                suggested: mac || other ? { mac: mac && macKey(mac), other } : null
            }
        ];
    });
}

// The suggested key in words: "Option+Shift+C on Mac, Alt+Shift+C on Windows and Linux".
export function suggestedKeyText(suggested) {
    if (!suggested) return 'No suggested key';
    const parts = [];
    if (suggested.mac) parts.push(`${suggested.mac} on Mac`);
    if (suggested.other) parts.push(`${suggested.other} on Windows and Linux`);
    return parts.join(', ');
}
