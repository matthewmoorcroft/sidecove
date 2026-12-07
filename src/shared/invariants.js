import { Logger } from './logger.js';
import { sections } from './space-membership.js';

// Things that always hold while Sidecove works. They are checked only with debug logging on, or
// in a build loaded unpacked (development and the end-to-end tests), so they cost users nothing.
// A break is logged, and kept in `globalThis.__sidecoveInvariantBreaks`, which the end-to-end
// suite reads after every test and fails on (tests/e2e/setup.js).
export const INVARIANT_BREAKS = '__sidecoveInvariantBreaks';

// Only a store build has an update address in its manifest.
const unpacked = () => {
    try {
        return !chrome.runtime.getManifest().update_url;
    } catch {
        return false;
    }
};

export const checkingInvariants = () => Logger.enabled() || unpacked();

// `holds` is called only when checks are on. Says whether the invariant held.
export function checkInvariant(name, holds) {
    if (!checkingInvariants()) return true;
    const broken = holds();
    if (!broken) return true;
    const entry = { name, details: broken === true ? null : broken };
    (globalThis[INVARIANT_BREAKS] ||= []).push(entry);
    Logger.error(`[Sidecove invariant] ${name}`, entry.details ?? '');
    return false;
}

// Each check returns false when it holds, or what is wrong.

// Every tab is listed once at most, in one space and one section, and a tab Clean All is hiding is
// in none.
export function spaceListsAreWhole(spaces, hiddenIds = []) {
    const seen = new Map();
    const twice = [];
    for (const space of spaces)
        for (const key of sections)
            for (const id of space[key] || []) {
                if (seen.has(id)) twice.push({ tabId: id, in: [seen.get(id), `${space.id}.${key}`] });
                else seen.set(id, `${space.id}.${key}`);
            }
    const hiddenListed = [...hiddenIds].filter(id => seen.has(id));
    return twice.length || hiddenListed.length ? { listedTwice: twice, hiddenListed } : false;
}

// At most one menu, picker or popover is open in the panel.
export function onePopupOpen(openPopups) {
    return openPopups.length > 1 ? { open: openPopups.length } : false;
}
