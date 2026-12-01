// The panel shows one right-click menu at a time. Every menu takes the same element id, so
// opening one removes whichever menu is already open.
export const MENU_ID = 'tab-context-menu';

let rightClicks = 0;

// Any right-click closes the open menu, even one that opens no menu of its own, and marks
// menus still being built for an earlier right-click as out of date.
export function watchRightClicks(doc) {
    doc.addEventListener(
        'contextmenu',
        () => {
            rightClicks++;
            doc.getElementById(MENU_ID)?.remove();
        },
        true
    );
}

// A folder listens for right-clicks on everything inside it, so the innermost row or folder
// claims the click; otherwise the folder's menu opens on top of the row's. Menus are built
// after awaits, so the returned check says whether this is still the latest right-click.
export function claimMenuEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    const ticket = rightClicks;
    return () => ticket === rightClicks;
}

export function takeMenuSlot(menu, doc) {
    doc.getElementById(MENU_ID)?.remove();
    menu.id = MENU_ID;
}
