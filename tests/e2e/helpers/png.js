/**
 * Just enough PNG for the visual checks: reads the 8-bit RGB or RGBA images Chrome's screenshots
 * are, and writes RGBA. Node's zlib does the compression, so no package is needed.
 */
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** @returns {{ width: number, height: number, data: Uint8Array }} RGBA, 4 bytes a pixel */
export function decodePng(buffer) {
    if (!SIGNATURE.equals(buffer.subarray(0, 8))) throw new Error('Not a PNG file');
    let offset = 8;
    let header;
    const parts = [];
    while (offset < buffer.length) {
        const length = buffer.readUInt32BE(offset);
        const type = buffer.toString('latin1', offset + 4, offset + 8);
        const body = buffer.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
            header = {
                width: body.readUInt32BE(0),
                height: body.readUInt32BE(4),
                depth: body[8],
                colour: body[9],
                interlace: body[12]
            };
        } else if (type === 'IDAT') parts.push(body);
        else if (type === 'IEND') break;
        offset += 12 + length;
    }
    if (!header) throw new Error('PNG has no header');
    const { width, height, depth, colour, interlace } = header;
    const channels = { 2: 3, 6: 4 }[colour];
    if (depth !== 8 || !channels || interlace) {
        throw new Error(`Unsupported PNG: depth ${depth}, colour type ${colour}, interlace ${interlace}`);
    }
    const raw = zlib.inflateSync(Buffer.concat(parts));
    const stride = width * channels;
    const rows = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const out = y * stride;
        for (let x = 0; x < stride; x++) {
            const left = x >= channels ? rows[out + x - channels] : 0;
            const up = y ? rows[out - stride + x] : 0;
            const upLeft = y && x >= channels ? rows[out - stride + x - channels] : 0;
            let value = line[x];
            if (filter === 1) value += left;
            else if (filter === 2) value += up;
            else if (filter === 3) value += (left + up) >> 1;
            else if (filter === 4) {
                const p = left + up - upLeft;
                const pa = Math.abs(p - left);
                const pb = Math.abs(p - up);
                const pc = Math.abs(p - upLeft);
                value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
            } else if (filter !== 0) throw new Error(`Unknown PNG filter ${filter}`);
            rows[out + x] = value & 255;
        }
    }
    if (channels === 4) return { width, height, data: rows };
    const data = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < rows.length; i += 3, j += 4) {
        data[j] = rows[i];
        data[j + 1] = rows[i + 1];
        data[j + 2] = rows[i + 2];
        data[j + 3] = 255;
    }
    return { width, height, data };
}

function chunk(type, body) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(named));
    return Buffer.concat([length, named, crc]);
}

/** @param {{ width: number, height: number, data: Uint8Array }} image RGBA */
export function encodePng({ width, height, data }) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    const stride = width * 4;
    const raw = Buffer.alloc(height * (stride + 1));
    for (let y = 0; y < height; y++) {
        Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
    }
    return Buffer.concat([
        SIGNATURE,
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
        chunk('IEND', Buffer.alloc(0))
    ]);
}
