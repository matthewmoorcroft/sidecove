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

// Right-click on the space's header, or on empty space in its list, opens the menu, as in Arc.
// Rows and folders register their own menus, and the innermost one answers. The router leaves the
// browser's own text menu (copy, paste) on the name while it is being edited.
export function attachSpaceMenus(menus, spaceElement, openMenu) {
    const open = event => openMenu(event.clientX, event.clientY);
    for (const selector of ['.space-header', '.space-content']) {
        const element = spaceElement.querySelector(selector);
        if (element) menus.register(element, open);
    }
    // Controls with their own job open nothing: the options dropdown, Clear (with its divider) and
    // New Tab.
    for (const selector of ['.space-options-dropdown', '.temp-header', '.new-tab-btn']) {
        const element = spaceElement.querySelector(selector);
        if (element) menus.register(element, null);
    }
}
