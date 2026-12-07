import { createPopupOwner } from './popup-owner.js';
import { createMenuRouter } from './menu-router.js';
import { checkInvariant, onePopupOpen } from '../../../shared/invariants.js';

// Every menu, the space icon picker and the Theme Color popover, while they are open.
const OPEN_POPUPS = 'body > .context-menu, #spaceIconPicker, #spaceColorPopover';

// The panel's one popup owner and one right-click router. Every menu, picker and popover opens
// through `popups`; every element with a right-click menu registers it with `menus`.
export const popups = createPopupOwner();
export const menus = createMenuRouter(popups);

// Wires the close rule and the router to the page. Call it before any other keydown listener on
// the document, so the Escape that closes a popup does nothing else (such as clearing the
// selection).
export function watchPopups(doc, win) {
    doc.addEventListener(
        'mousedown',
        event => {
            menus.pressed(event, doc);
            popups.pressed(event.target);
        },
        true
    );
    doc.addEventListener('click', event => popups.clicked(event.target), true);
    doc.addEventListener('contextmenu', event => popups.rightClicked(event.target), true);
    doc.addEventListener('contextmenu', event => menus.handle(event, doc));
    doc.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !popups.escape()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    });
    win.addEventListener('blur', () => popups.close());
    // Lets the stylesheet hide hover dropdowns while a popup is open (styles.css, popup-open).
    popups.onChange(element => doc.body.classList.toggle('popup-open', Boolean(element)));
    popups.onChange(element => {
        if (element) checkInvariant('one popup open at a time', () => onePopupOpen(doc.querySelectorAll(OPEN_POPUPS)));
    });
}
