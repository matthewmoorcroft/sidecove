// The menu of a space, as in Arc. Right-clicking the space's chip at the bottom and right-clicking
// the space itself (its header) open this same menu.

// `deps` carries what lives in sidebar.js, so this module needs no DOM and no chrome.*:
// setActiveSpace, getActiveSpaceId, getSpaceElement, createNewFolder, showSpaceIconPicker,
// showSpaceColorPopover.
export function spaceMenuEntries(space, anchor, x, y, deps) {
    const spaceElement = () => deps.getSpaceElement(space.id);
    // Renaming and a new folder happen in the space itself, so those switch to it first.
    const inSpace = async action => {
        if (space.id !== deps.getActiveSpaceId()) await deps.setActiveSpace(space.id);
        action(spaceElement());
    };
    return [
        { label: 'Change Space Icon…', action: () => deps.showSpaceIconPicker(space, anchor) },
        {
            label: 'Rename Space…',
            action: () => inSpace(element => element?.querySelector('.space-name')?.select())
        },
        { label: 'Theme Color', action: () => deps.showSpaceColorPopover(space, x, y) },
        'separator',
        { label: 'New Folder', action: () => inSpace(element => element && deps.createNewFolder(element)) },
        'separator',
        { label: 'Delete Space', action: () => spaceElement()?.querySelector('.delete-space-btn')?.click() }
    ];
}

// Right-click on the space's header opens the menu. While the name is being edited the browser's
// own text menu (copy, paste) stays, so it is only taken over when the name was not focused
// before the click.
export function attachSpaceHeaderMenu(header, nameInput, openMenu) {
    let nameWasFocused = false;
    header.addEventListener(
        'mousedown',
        event => {
            if (event.button === 2) nameWasFocused = document.activeElement === nameInput;
        },
        true
    );
    header.addEventListener('contextmenu', event => {
        if (event.target === nameInput && nameWasFocused) return;
        // The options dropdown has its own controls; leave their native menus alone.
        if (event.target.closest?.('.space-options-dropdown')) return;
        event.preventDefault();
        openMenu(event.clientX, event.clientY);
    });
}
