// The pages Undo after Delete Space reopens: one for each tab in the space's tab list, in list
// order. A tab still loading has no address yet, only the one it is going to (pendingUrl), so
// that one is kept too; without it, Undo would not bring the tab back.
export function pagesToReopen(space, tabsById) {
    return space.temporaryTabs
        .map(id => tabsById.get(id))
        .map(tab => tab?.url || tab?.pendingUrl)
        .filter(Boolean)
        .map(url => ({ url, spaceId: space.id, addedToArchive: false }));
}
