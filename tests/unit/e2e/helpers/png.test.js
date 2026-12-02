import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { decodePng, encodePng } from '../../../e2e/helpers/png.js';

const image = (width, height, pixel) => {
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) data.set(pixel(i % width, Math.floor(i / width)), i * 4);
    return { width, height, data };
};

test('an RGBA image survives writing and reading back', () => {
    const original = image(7, 5, (x, y) => [x * 30, y * 50, (x + y) * 10, 255 - x]);
    const read = decodePng(encodePng(original));
    assert.equal(read.width, 7);
    assert.equal(read.height, 5);
    assert.deepEqual([...read.data], [...original.data]);
});

// Chrome's encoder picks a filter per row; build such a file by hand so every filter is read.
test('every PNG row filter and RGB images are read', () => {
    const width = 3;
    const rgb = [
        [10, 20, 30, 40, 50, 60, 70, 80, 90],
        [11, 22, 33, 44, 55, 66, 77, 88, 99],
        [5, 5, 5, 200, 100, 50, 0, 255, 128],
        [1, 2, 3, 4, 5, 6, 7, 8, 9],
        [250, 240, 230, 220, 210, 200, 190, 180, 170]
    ];
    const paeth = (a, b, c) => {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    const rows = rgb.map((row, y) => {
        const filter = y; // 0 none, 1 sub, 2 up, 3 average, 4 paeth
        const line = row.map((value, x) => {
            const left = x >= 3 ? row[x - 3] : 0;
            const up = y ? rgb[y - 1][x] : 0;
            const upLeft = y && x >= 3 ? rgb[y - 1][x - 3] : 0;
            const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
            return (value - predicted + 256) & 255;
        });
        return [filter, ...line];
    });
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(rgb.length, 4);
    header[8] = 8;
    header[9] = 2;
    const chunk = (type, body) => {
        const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
        const out = Buffer.alloc(12 + body.length);
        out.writeUInt32BE(body.length, 0);
        named.copy(out, 4);
        out.writeUInt32BE(zlib.crc32(named), 8 + body.length);
        return out;
    };
    const file = Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(Buffer.from(rows.flat()))),
        chunk('IEND', Buffer.alloc(0))
    ]);
    const read = decodePng(file);
    const expected = rgb.flatMap(row => [0, 1, 2].flatMap(x => [...row.slice(x * 3, x * 3 + 3), 255]));
    assert.deepEqual([...read.data], expected);
});

test('a file that is not a PNG is refused', () => {
    assert.throws(() => decodePng(Buffer.from('not a png at all')), /Not a PNG/);
});
