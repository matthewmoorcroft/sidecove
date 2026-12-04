import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleOnHeaderClick } from '../../../../../src/sidebar/features/folder-toggle/header-click.js';

// Just enough of a folder header: the parts a click can land on, and its click listener.
function makeHeader() {
    const nameBox = { contains: node => node === nameBox };
    const title = { contains: node => node === title };
    let onClick;
    const header = { addEventListener: (type, listener) => type === 'click' && (onClick = listener) };
    return { header, nameBox, title, click: target => onClick({ target }) };
}

test('a click on the header, its name or its icon opens or closes the folder', () => {
    const { header, nameBox, title, click } = makeHeader();
    let toggles = 0;
    toggleOnHeaderClick(header, nameBox, () => toggles++);
    click(header);
    click(title);
    assert.equal(toggles, 2);
});

test('a click in the name box while renaming only places the cursor', () => {
    const { header, nameBox, click } = makeHeader();
    let toggles = 0;
    toggleOnHeaderClick(header, nameBox, () => toggles++);
    click(nameBox);
    assert.equal(toggles, 0);
});
