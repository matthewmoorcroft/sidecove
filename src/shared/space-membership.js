export const sections = ['spaceBookmarks', 'temporaryTabs', 'pinnedTabs'];
export const tabIds = space => sections.flatMap(key => space?.[key] || []);
export const ownerOf = (spaces, tabId) => spaces.find(space => tabIds(space).includes(tabId));

// A tab pinned in Chrome stays in its space, in the top bar. One unpinned there joins the tab list
// of `shown`, the space shown in its window, whether or not the side panel is open, as the panel
// does when it is.
export function updateNativePinSection(space, tab, shown = space) {
    if (Boolean(tab.pinned) === space.pinnedTabs.includes(tab.id)) return;
    for (const key of sections) space[key] = space[key].filter(id => id !== tab.id);
    if (tab.pinned) space.pinnedTabs.push(tab.id);
    else shown.temporaryTabs.push(tab.id);
}

// Shared top-bar pins do not select their remembered space when activated.
export function spaceForActivation(spaces, tabId, perSpacePinnedFavorites = false) {
    const space = ownerOf(spaces, tabId);
    return !perSpacePinnedFavorites && space?.pinnedTabs?.includes(tabId) ? undefined : space;
}
