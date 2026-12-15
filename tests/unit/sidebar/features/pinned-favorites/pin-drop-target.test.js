import test from 'node:test';
import assert from 'node:assert/strict';
import { pinDropTarget } from '../../../../../src/sidebar/features/pinned-favorites/pin-drop-target.js';

const pin = (left, top) => ({ getBoundingClientRect: () => ({ left, top, width: 60, height: 44 }) });
const pins = [pin(0, 0), pin(68, 0), pin(136, 0), pin(0, 52), pin(68, 52), pin(136, 52), pin(0, 104)];
const at = (clientX, clientY) => pinDropTarget({ querySelectorAll: () => pins }, { clientX, clientY });

test('same column, different rows including either side of the gap', () => {
    assert.equal(at(90, 47), pins[1]);
    assert.equal(at(90, 49), pins[4]);
});

test('the right edge belongs to the chosen row, even when it is short', () => {
    assert.equal(at(195, 20), pins[2]);
    assert.equal(at(195, 70), pins[5]);
    assert.equal(at(195, 110), pins[6]);
});

test('empty bar still highlights the placeholder', () => {
    const placeholder = {};
    assert.equal(
        pinDropTarget({ querySelectorAll: () => [], querySelector: () => placeholder }, { clientX: 0, clientY: 0 }),
        placeholder
    );
});
