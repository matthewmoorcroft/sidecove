/* global __SIDECOVE_UPDATE_NOTES__ */

// What changed in this version, in the words users read, and the keyboard shortcuts it adds
// (manifest command names). The build fills this in from this version's CHANGELOG section
// (scripts/update-notes.js, vite.config.js), so the notes ship inside the extension. Outside a
// build, such as in unit tests, there is nothing.
export const UPDATE_NOTES =
    typeof __SIDECOVE_UPDATE_NOTES__ === 'undefined' ? { notes: [], shortcuts: [] } : __SIDECOVE_UPDATE_NOTES__;

// Whether there is anything for the "What's new" page to show.
export const hasUpdateNotes = ({ notes = [], shortcuts = [] } = {}) => notes.length > 0 || shortcuts.length > 0;

// The page an update opens for someone who has already finished setting up.
export const UPDATE_PAGE = 'whats-new.html';
