// One owner for everything that floats over the panel: the right-click menus, the icon picker and
// the Theme Color popover. Only one is open at a time, and one rule closes it: a press, click or
// right-click outside it, Escape, a space switch, or the panel losing focus. Menus are built after
// awaits, so every gesture also makes the menus still being built for an earlier one out of date.
// A redraw of the list does not close a menu; its actions find the row shown now (live-target.js).

// Every right-click menu takes this id; the end-to-end tests read the open menu by it.
export const MENU_ID = 'tab-context-menu';

export function createPopupOwner() {
    let shown = null;
    let gesture = 0;
    const listeners = [];

    // A popup can also be removed by its own code; that counts as closed.
    const settle = () => {
        if (shown && !shown.element.isConnected) release();
    };
    const release = () => {
        const closing = shown;
        shown = null;
        closing.element.remove();
        closing.onClose?.();
        for (const listener of listeners) listener(null);
    };
    const close = () => {
        gesture++;
        settle();
        if (shown) release();
    };
    const contains = node => {
        settle();
        return Boolean(shown && node && shown.element.contains(node));
    };
    const current = () => {
        settle();
        return shown?.element ?? null;
    };

    return {
        // Call when a gesture starts building a popup; the check says it is still the latest one.
        begin() {
            const ticket = ++gesture;
            return () => ticket === gesture;
        },
        // Makes `element`, already in the page, the open popup in place of whatever was open.
        open(element, { onClose = null, closesOnEscape = () => true } = {}) {
            settle();
            if (shown) release();
            shown = { element, onClose, closesOnEscape };
            for (const listener of listeners) listener(element);
        },
        close,
        // Closes `element` only if it is still the open popup, so a late close leaves a newer one.
        dismiss(element) {
            settle();
            if (shown?.element === element) close();
            else element.remove();
        },
        current,
        contains,
        // `listener(element)` hears every open, and null on every close.
        onChange(listener) {
            listeners.push(listener);
        },

        // The close rule, one entry per kind of event; watchPopups wires them to the page.
        pressed(target) {
            if (!contains(target)) close();
        },
        // A click normally follows a press that already closed the popup; a click made without
        // one (from the keyboard, or by a script) closes it too.
        clicked(target) {
            if (current() && !contains(target)) close();
        },
        rightClicked(target) {
            if (!contains(target)) close();
        },
        // True when Escape closed the open popup, so nothing else should act on that key.
        escape() {
            gesture++;
            settle();
            if (!shown || !shown.closesOnEscape()) return false;
            release();
            return true;
        }
    };
}
