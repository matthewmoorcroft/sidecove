import { Utils } from '../../../shared/utils.js';
import { Logger } from '../../../shared/logger.js';
import { archiveTab } from '../../../shared/archive-client.js';
import { copyText, showMenu, showUrlCopyToast } from '../../dom-manager.js';
import { moveToSpaceEntries } from './space-menu-entries.js';
import { tabMenuEntries } from './tab-menu-entries.js';
import { liveRow } from './live-target.js';

// A failing action is logged, as every menu item has always done; it never reaches the page.
const guarded =
    (label, action) =>
    async (...args) => {
        try {
            await action(...args);
        } catch (error) {
            Logger.warn(`[ContextMenu] ${label} failed:`, error);
        }
    };

// The right-click menu of a row in a space: an ordinary tab, a pinned tab, or a favorite with no
// open tab. Which items each offers is decided in tab-menu-entries.js. `onRename` renames the
// tab, or for a favorite with no open tab, the favorite.
export function showTabContextMenu(
    x,
    y,
    tab,
    isPinned,
    isBookmarkOnly,
    tabElement,
    closeTab,
    spaces,
    moveTabToSpace,
    setActiveSpace,
    allBookmarkSpaceFolders,
    createSpaceFromInactive,
    onReplaceBookmarkUrlWithCurrent = null,
    moveFavoriteToSpace = null,
    { muted = false, onRename = null, splitEntries = [] } = {}
) {
    // The row may be redrawn while the menu is open; actions use the one shown when chosen.
    const row = () => liveRow(tabElement) ?? tabElement;
    const kind = isBookmarkOnly ? 'saved' : isPinned ? 'pinned' : 'tab';
    const currentSpace = isBookmarkOnly
        ? spaces.find(s => s.id === tabElement.closest('.space')?.dataset.spaceId)
        : spaces.find(s => s.temporaryTabs.includes(tab.id) || s.spaceBookmarks.includes(tab.id));
    // Creating an inactive space needs a live tab, which unloaded favorites do not have.
    const activeSpaceNames = new Set(spaces.map(s => s.name));
    const inactiveFolders = isBookmarkOnly
        ? []
        : allBookmarkSpaceFolders.filter(f => !f.url && !activeSpaceNames.has(f.title));
    // Favorites must carry their saved bookmark so moving them does not silently unpin them.
    const canMove = !isBookmarkOnly || typeof moveFavoriteToSpace === 'function';

    const moveEntries = canMove
        ? moveToSpaceEntries({
              spaces,
              currentSpaceId: currentSpace?.id,
              inactiveFolders,
              onMove: async space => {
                  if (isPinned && typeof moveFavoriteToSpace === 'function') {
                      try {
                          await moveFavoriteToSpace(tab, row(), space.id);
                      } catch (error) {
                          Logger.warn('[ContextMenu] Failed to move favorite to space:', error);
                          return;
                      }
                  } else {
                      await moveTabToSpace(tab.id, space.id, false);
                  }
                  // Set the space as active, but prevent it from auto-activating a different tab
                  await setActiveSpace(space.id, false);
                  // Explicitly activate the tab that was just moved
                  if (!isBookmarkOnly) await Utils.focusTab(tab.id);
              },
              onCreate: folder => createSpaceFromInactive(folder.title, tab)
          })
        : [];

    const togglePin = () => chrome.runtime.sendMessage({ command: 'toggleSpacePin', tabId: tab.id });
    const close = () => closeTab(row(), tab, isPinned, isBookmarkOnly);
    const url = () => row().dataset.url || tab.url;
    const actions = {
        // A favorite with no open tab opens as a click on its row would.
        open: () => row().click(),
        // Favorites without an open tab can still share their link.
        copyLink: async () => {
            let link = url();
            if (!isBookmarkOnly && tab.id) {
                try {
                    link = (await chrome.tabs.get(tab.id)).url || link;
                } catch {
                    /* closed meanwhile */
                }
            }
            if (await copyText(link)) showUrlCopyToast('Copied link');
        },
        rename: typeof onRename === 'function' ? onRename : null,
        renameFavorite: typeof onRename === 'function' ? onRename : null,
        setMuted: value => chrome.tabs.update(tab.id, { muted: value }),
        // Arc-like: update the underlying space bookmark URL to the current tab URL.
        replaceUrl:
            typeof onReplaceBookmarkUrlWithCurrent === 'function'
                ? () => onReplaceBookmarkUrlWithCurrent(tab, row())
                : null,
        // The top bar holds Chrome's pinned tabs. A favorite with no open tab gets a new one there
        // and stays in its space, as an open one does when its tab is pinned.
        addToFavorites: isBookmarkOnly
            ? () => chrome.tabs.create({ url: url(), pinned: true, active: false })
            : () => chrome.tabs.update(tab.id, { pinned: true }),
        togglePin,
        duplicate: () => chrome.tabs.duplicate(tab.id),
        close,
        archive: () => archiveTab(tab.id),
        // A favorite with no open tab is removed, never closed: it has no tab.
        removeBookmark: close
    };
    for (const [name, action] of Object.entries(actions)) {
        if (action) actions[name] = guarded(name, action);
    }

    showMenu(x, y, tabMenuEntries({ kind, muted, splitEntries, moveEntries, actions }));
}
