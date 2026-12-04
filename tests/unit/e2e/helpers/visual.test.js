import test from 'node:test';
import assert from 'node:assert/strict';
import { compareImages } from '../../../e2e/helpers/visual.js';

const flat = (width, height, rgba) => {
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
    return { width, height, data };
};

test('identical images match', () => {
    const result = compareImages(flat(10, 10, [200, 100, 50, 255]), flat(10, 10, [200, 100, 50, 255]));
    assert.equal(result.ok, true);
    assert.equal(result.different, 0);
});

test('small colour shifts, as from anti-aliasing, are not changes', () => {
    const result = compareImages(flat(10, 10, [200, 100, 50, 255]), flat(10, 10, [210, 90, 60, 255]));
    assert.equal(result.different, 0);
    assert.equal(result.ok, true);
});

test('a changed area fails and is marked red in the diff', () => {
    const before = flat(100, 100, [255, 255, 255, 255]);
    const after = flat(100, 100, [255, 255, 255, 255]);
    for (let i = 0; i < 20; i++) after.data.set([0, 0, 0, 255], i * 4);
    const result = compareImages(before, after);
    assert.equal(result.different, 20);
    assert.equal(result.share, 0.002);
    assert.equal(result.ok, false);
    assert.deepEqual([...result.diff.data.slice(0, 4)], [230, 0, 60, 255]);
    assert.equal(result.diff.data[20 * 4], 255);
    assert.equal(result.diff.data[20 * 4 + 3], 60);
});

test('one stray pixel in a thousand is allowed', () => {
    const before = flat(100, 100, [255, 255, 255, 255]);
    const after = flat(100, 100, [255, 255, 255, 255]);
    for (let i = 0; i < 10; i++) after.data.set([0, 0, 0, 255], i * 4);
    assert.equal(compareImages(before, after).ok, true);
});

test('a different size fails', () => {
    const result = compareImages(flat(10, 10, [0, 0, 0, 255]), flat(10, 11, [0, 0, 0, 255]));
    assert.equal(result.ok, false);
    assert.equal(result.sameSize, false);
});
