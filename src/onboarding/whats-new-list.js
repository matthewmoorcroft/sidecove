// The What's new page stays short however much a release changes: the first few headlines, in
// CHANGELOG order, and a count of the rest, which the full changelog lists.
export const NOTES_SHOWN = 5;

export function shortList(notes, max = NOTES_SHOWN) {
    return { shown: notes.slice(0, max), more: Math.max(0, notes.length - max) };
}

// "And 5 more changes." or "And 1 more change." before the changelog link; nothing when all fit.
export const moreText = more => (more ? `And ${more} more ${more === 1 ? 'change' : 'changes'}. ` : '');
