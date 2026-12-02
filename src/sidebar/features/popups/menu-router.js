// One listener answers every right-click in the panel. The innermost element that registered a
// menu opens it, so a row inside a folder never opens the folder's menu as well, and no element
// has to remember to stop the event. Chrome's own page menu (Back, Reload, Inspect) never shows:
// it acts on the panel itself. A text box keeps Chrome's text menu (Copy, Paste) while it is being
// edited, or when no Sidecove menu covers it.

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'email', 'number', 'password', 'tel']);

export function textBoxAt(node) {
    const box = node?.closest?.('input, textarea, [contenteditable]');
    if (!box) return null;
    if (box.tagName === 'TEXTAREA') return box;
    if (box.tagName === 'INPUT') {
        return TEXT_INPUT_TYPES.has((box.getAttribute('type') || '').toLowerCase()) ? box : null;
    }
    return box.isContentEditable ? box : null;
}

// A right-click press, or a Control-click on a Mac.
const opensMenu = event => event.button === 2 || (event.button === 0 && event.ctrlKey);

export function createMenuRouter(owner) {
    const openers = new WeakMap();
    // Focus moves on the press, before the right-click arrives, so it is read at the press.
    let focusedAtPress;

    const answererFor = node => {
        for (let element = node; element; element = element.parentElement) {
            if (openers.has(element)) return element;
        }
        return null;
    };

    return {
        // `opener(event, isCurrent, element)` builds and shows the element's menu. A null opener
        // claims the area for no menu at all.
        register(element, opener) {
            openers.set(element, opener);
        },
        pressed(event, doc) {
            focusedAtPress = opensMenu(event) ? doc.activeElement : undefined;
        },
        handle(event, doc) {
            const focused = focusedAtPress === undefined ? doc.activeElement : focusedAtPress;
            focusedAtPress = undefined;
            const target = event.target;
            const answerer = answererFor(target);
            const textBox = textBoxAt(target);
            if (textBox && (textBox === focused || !answerer)) return;
            event.preventDefault();
            if (owner.contains(target)) return;
            const opener = answerer && openers.get(answerer);
            if (!opener) return;
            opener(event, owner.begin(), answerer);
        }
    };
}
