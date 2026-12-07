import { releaseNotes } from './release-lib.js';

// A comment in a version's CHANGELOG section that names the keyboard shortcuts (manifest command
// names) that version adds, for the "What's new" page to list:
//   <!-- new-shortcuts: NextSpace, PrevSpace -->
// Markdown readers do not see it.
const NEW_SHORTCUTS = /^<!--\s*new-shortcuts:(.*?)-->\s*$/;

// What the "What's new" page shows for one version: the bold lead of each CHANGELOG bullet in that
// version's section, and the shortcuts it adds. Behind-the-scenes entries (tests, tooling) are left
// out, so a tests-only release has nothing and no page opens. Neither has a version with no section.
// `commands` is the manifest's commands; a new shortcut it does not have fails the build.
export function updateNotes(changelog, version, commands = {}) {
    let section;
    try {
        section = releaseNotes(changelog, version);
    } catch {
        return { notes: [], shortcuts: [] };
    }
    const notes = [];
    const shortcuts = [];
    let behindTheScenes = false;
    for (const line of section.split('\n')) {
        const named = NEW_SHORTCUTS.exec(line.trim());
        if (named) {
            for (const name of named[1].split(',').map(part => part.trim())) {
                if (!name) continue;
                if (!Object.hasOwn(commands, name)) {
                    throw new Error(`CHANGELOG.md ${version} names a new shortcut "${name}" that manifest.json lacks`);
                }
                if (!shortcuts.includes(name)) shortcuts.push(name);
            }
            continue;
        }
        const subheading = /^###\s+(.*)$/.exec(line);
        if (subheading) {
            behindTheScenes = /^behind the scenes/i.test(subheading[1]);
            continue;
        }
        const headline = /^- \*\*(.+?)\*\*/.exec(line)?.[1].trim();
        if (!headline || behindTheScenes || /^behind the scenes/i.test(headline)) continue;
        if (!notes.includes(headline)) notes.push(headline);
    }
    return { notes, shortcuts };
}
