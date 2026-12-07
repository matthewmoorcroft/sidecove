import { UPDATE_NOTES, UPDATE_PAGE, hasUpdateNotes } from '../shared/update-notes.js';

const ONBOARDING_VERSION_KEY = 'onboardingVersion';
// The version whose "What's new" page has opened. Synced, so another device does not open it again.
const UPDATE_NOTES_VERSION_KEY = 'updateNotesVersion';
const SETUP_GUIDE = 'installation-onboarding.html';

// A fresh install opens the setup guide, unless onboarding was already completed (synced from
// another device). An update opens the guide once per version for someone who never finished it;
// someone who did gets the "What's new" page instead, once per version, and nothing when this
// version has nothing new for users.
export async function openOnboardingIfDue(details, update = UPDATE_NOTES) {
    const version = chrome.runtime.getManifest().version;
    const result = await chrome.storage.sync.get([
        'onboardingCompleted',
        ONBOARDING_VERSION_KEY,
        UPDATE_NOTES_VERSION_KEY
    ]);
    if (details.reason === 'install') {
        if (!result.onboardingCompleted) open(SETUP_GUIDE);
        return;
    }
    if (details.reason !== 'update') return;
    if (!result.onboardingCompleted) {
        if (result[ONBOARDING_VERSION_KEY] !== version) open(SETUP_GUIDE);
        return;
    }
    const seen = result[ONBOARDING_VERSION_KEY] === version || result[UPDATE_NOTES_VERSION_KEY] === version;
    if (seen || !hasUpdateNotes(update)) return;
    // Recorded before the tab opens, so a second update event for this version opens nothing.
    await chrome.storage.sync.set({ [UPDATE_NOTES_VERSION_KEY]: version });
    open(UPDATE_PAGE);
}

function open(url) {
    chrome.tabs.create({ url, active: true });
}
