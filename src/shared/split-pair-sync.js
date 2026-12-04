// Keeps split-view pairs together in a space's open-tab list when Chrome creates a split outside
// Sidecove (for instance from Chrome's own tab strip or "Add tab to new split view"). Pure: no
// chrome.* and no DOM.

const NO_SPLIT = -1;

// The id of the split view the tab is in, or null.
export const splitViewIdOf = tab => {
    const id = tab?.splitViewId;
    return Number.isInteger(id) && id !== NO_SPLIT ? id : null;
};

/**
 * Reorders `temporaryTabs` so any two tabs in it that share a split view sit next to each other.
 *
 * The anchor is the partner that already sat earlier in `temporaryTabs`, or when `anchorTabId` is
 * part of that split, the other tab moves directly next to `anchorTabId`. Tabs outside any split
 * keep their relative order. When `tabsById` has no split pair inside `temporaryTabs`, returns
 * `temporaryTabs` unchanged.
 *
 * @param {number[]} temporaryTabs
 * @param {Map<number, {id: number, windowId?: number, index?: number, splitViewId?: number}>} tabsById
 * @param {{ anchorTabId?: number }} [options]
 * @returns {number[]}
 */
export function alignSplitPairs(temporaryTabs, tabsById, { anchorTabId } = {}) {
    if (!temporaryTabs?.length) return temporaryTabs || [];
    // Group listed tabs by (windowId, splitViewId) so two windows' unrelated split ids never collide.
    const groups = new Map();
    for (const id of temporaryTabs) {
        const tab = tabsById.get(id);
        const splitId = splitViewIdOf(tab);
        if (splitId === null) continue;
        const key = `${tab.windowId ?? 0}:${splitId}`;
        const list = groups.get(key) || [];
        list.push(id);
        groups.set(key, list);
    }

    let order = [...temporaryTabs];
    let changed = false;

    for (const members of groups.values()) {
        if (members.length !== 2) continue;
        const [a, b] = members;
        const idxA = order.indexOf(a);
        const idxB = order.indexOf(b);
        if (Math.abs(idxA - idxB) === 1) continue;

        // Keep the anchor in place and bring its partner right beside it. When the caller names
        // which tab stayed fixed (e.g. the existing tab when Chrome opened a new tab into a split),
        // that tab is the anchor; otherwise keep the one already earlier in the list.
        const anchor = anchorTabId === a || anchorTabId === b ? anchorTabId : idxA < idxB ? a : b;
        const moved = anchor === a ? b : a;
        order = order.filter(id => id !== moved);
        const anchorAt = order.indexOf(anchor);
        const anchorTab = tabsById.get(anchor);
        const movedTab = tabsById.get(moved);
        const beforeAnchor =
            Number.isInteger(anchorTab?.index) && Number.isInteger(movedTab?.index) && movedTab.index < anchorTab.index;
        order.splice(beforeAnchor ? anchorAt : anchorAt + 1, 0, moved);
        changed = true;
    }

    return changed ? order : temporaryTabs;
}

/**
 * Aligns split pairs across every space when a tab joins a split view, moving a partner from
 * another space's ordinary tabs into the anchor's space if Chrome paired two tabs from different
 * spaces. Pinned tabs and favorites are left in their own sections.
 *
 * @param {Array<{id: string, temporaryTabs: number[], spaceBookmarks?: number[], pinnedTabs?: number[]}>} spaces
 * @param {Map<number, {id: number, windowId?: number, index?: number, pinned?: boolean, splitViewId?: number}>} tabsById
 * @param {number} splitViewId
 * @param {{ windowId?: number, preferredTabId?: number, shownSpaceId?: string }} [options]
 *   shownSpaceId: the space the window shows; a pair split across spaces stays in it.
 * @returns {boolean} true if any space changed
 */
export function alignSplitInSpaces(spaces, tabsById, splitViewId, { windowId, preferredTabId, shownSpaceId } = {}) {
    if (!Number.isInteger(splitViewId) || splitViewId === NO_SPLIT) return false;
    const members = [...tabsById.values()]
        .filter(
            t => !t.pinned && splitViewIdOf(t) === splitViewId && (windowId === undefined || t.windowId === windowId)
        )
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (members.length !== 2) return false;

    const owners = members.map(tab => spaces.find(s => s.temporaryTabs?.includes(tab.id)));
    if (!owners[0] || !owners[1]) return false;

    let changed = false;
    let targetSpace = owners[0];
    let anchorTabId = preferredTabId;

    if (owners[0] !== owners[1]) {
        // Put the pair in the anchor's space: the tab that stayed put, else the one in the space
        // on screen (so the tab you are looking at stays there), else the one first in Chrome.
        const keepIndex =
            [members.findIndex(m => m.id === preferredTabId), owners.findIndex(s => s.id === shownSpaceId)].find(
                i => i >= 0
            ) ?? 0;
        const moveIndex = keepIndex === 0 ? 1 : 0;
        targetSpace = owners[keepIndex];
        anchorTabId = members[keepIndex].id;
        const movedId = members[moveIndex].id;
        owners[moveIndex].temporaryTabs = owners[moveIndex].temporaryTabs.filter(id => id !== movedId);
        targetSpace.temporaryTabs.push(movedId);
        changed = true;
    }

    const aligned = alignSplitPairs(targetSpace.temporaryTabs, tabsById, { anchorTabId });
    if (aligned !== targetSpace.temporaryTabs) {
        targetSpace.temporaryTabs = aligned;
        changed = true;
    }
    return changed;
}

/**
 * Runs alignSplitInSpaces once for each split view among `liveTabs` (Chrome's tabs), or only for
 * `splitViewId` when it is given. Split view ids are scoped to their window.
 *
 * @param {Array<object>} spaces
 * @param {Array<{id: number, windowId?: number, index?: number, pinned?: boolean, splitViewId?: number}>} liveTabs
 * @param {{ splitViewId?: number, preferredTabId?: number, shownSpaces?: Object<number, string> }} [options]
 *   shownSpaces: window id -> the space that window shows (the store's `active`).
 * @returns {boolean} true if any space changed
 */
export function alignSplitsInSpaces(spaces, liveTabs, { splitViewId, preferredTabId, shownSpaces = {} } = {}) {
    const tabsById = new Map(liveTabs.map(t => [t.id, t]));
    const seen = new Set();
    let changed = false;
    for (const tab of liveTabs) {
        const id = splitViewIdOf(tab);
        if (id === null || (splitViewId !== undefined && id !== splitViewId)) continue;
        const key = `${tab.windowId}:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const shownSpaceId = shownSpaces[tab.windowId];
        if (alignSplitInSpaces(spaces, tabsById, id, { windowId: tab.windowId, preferredTabId, shownSpaceId }))
            changed = true;
    }
    return changed;
}
