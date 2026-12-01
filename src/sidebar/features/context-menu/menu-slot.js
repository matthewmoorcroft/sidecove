// The panel shows one right-click menu at a time. Every menu takes the same element id, so
// opening one removes whichever menu is already open.
export const MENU_ID = 'tab-context-menu';

// A folder listens for right-clicks on everything inside it, so the innermost row or folder
// claims the click; otherwise the folder's menu opens on top of the row's.
export function claimMenuEvent(event) {
    event.preventDefault();
    event.stopPropagation();
}

export function takeMenuSlot(menu, doc) {
    const open = doc.getElementById(MENU_ID);
    if (open && open !== menu) open.remove();
    menu.id = MENU_ID;
}
