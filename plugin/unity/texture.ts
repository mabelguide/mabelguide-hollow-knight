import { guard } from '@mabelguide/sdk';
import type { ByteReader } from './byte-reader.js';
import type { FoundObject, UnityGame } from './game-files.js';
import { need } from './need.js';

/*
 * A texture's pixels, from the stream beside the file that names it. Unity keeps the bottom row
 * first; here (0, 0) is the bottom left too.
 */

export interface Texture {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    /** Writes one pixel's red, green, blue and alpha at `at`. */
    copyPixel(x: number, y: number, out: Uint8Array, at: number): void;
}

/* `TextureFormat` */
const RGBA32 = 4;
const DXT5 = 12;

export const PIXEL_BYTES = 4;
/* a block is four pixels square: eight bytes of alpha, then eight of colour */
const SIDE = 4;
const BLOCK_BYTES = 16;
const COLOUR_AT = 8;
const COLOUR_INDEX_AT = 12;

type CopyPixel = Texture['copyPixel'];

const plain =
    (data: Uint8Array, width: number): CopyPixel =>
    (x, y, out, at) => {
        const from = (y * width + x) * PIXEL_BYTES;
        for (let k = 0; k < PIXEL_BYTES; k++) out[at + k] = data[from + k] ?? 0;
    };

/* the picks between two colours, in thirds of the way */
const THIRDS = [0, 3, 1, 2];
const FULL = 255;

/** Red, green and blue of a 5:6:5 word, each stretched over 0 to 255. */
const channels = (word: number): readonly number[] => {
    const [r, g, b] = [word >> 11, (word >> 5) & 63, word & 31];
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
};

/** The eight alphas a block picks from. */
function alphasOf(a: number, b: number): number[] {
    const steps = a > b ? 7 : 5;
    const between = Array.from({ length: steps - 1 }, (_, i) =>
        Math.floor(((steps - 1 - i) * a + (i + 1) * b) / steps),
    );
    return a > b ? [a, b, ...between] : [a, b, ...between, 0, FULL];
}

function unpackBlock(data: Uint8Array, at: number): Uint8Array {
    const byte = (i: number) => data[at + i] ?? 0;
    const word = (i: number) => byte(i) | (byte(i + 1) << 8);
    const alphas = alphasOf(byte(0), byte(1));
    const [from, to] = [channels(word(COLOUR_AT)), channels(word(COLOUR_AT + 2))];
    const out = new Uint8Array(SIDE * SIDE * PIXEL_BYTES);
    for (let i = 0; i < SIDE * SIDE; i++) {
        const third = THIRDS[(byte(COLOUR_INDEX_AT + (i >> 2)) >> (2 * (i & 3))) & 3] ?? 0;
        for (let k = 0; k < 3; k++)
            out[i * PIXEL_BYTES + k] = Math.floor(
                ((3 - third) * (from[k] ?? 0) + third * (to[k] ?? 0)) / 3,
            );
        /* three bits a pixel, over the bytes' edges */
        const bit = 3 * i;
        const pick = (word(2 + (bit >> 3)) >> (bit & 7)) & 7;
        out[i * PIXEL_BYTES + 3] = alphas[pick] ?? 0;
    }
    return out;
}

function inBlocks(data: Uint8Array, width: number): CopyPixel {
    const across = Math.ceil(width / SIDE);
    const unpacked = new Map<number, Uint8Array>();
    return (x, y, out, at) => {
        const block = (y >> 2) * across + (x >> 2);
        const pixels = unpacked.get(block) ?? unpackBlock(data, block * BLOCK_BYTES);
        unpacked.set(block, pixels);
        const from = ((y & 3) * SIDE + (x & 3)) * PIXEL_BYTES;
        for (let k = 0; k < PIXEL_BYTES; k++) out[at + k] = pixels[from + k] ?? 0;
    };
}

const FORMATS: ReadonlyMap<
    number,
    {
        readonly bytes: (width: number, height: number) => number;
        readonly open: (data: Uint8Array, width: number) => CopyPixel;
    }
> = new Map([
    [RGBA32, { bytes: (w: number, h: number) => w * h * PIXEL_BYTES, open: plain }],
    [
        DXT5,
        {
            bytes: (w: number, h: number) =>
                Math.ceil(w / SIDE) * Math.ceil(h / SIDE) * BLOCK_BYTES,
            open: inBlocks,
        },
    ],
]);

/* how it is streamed, how many and of what shape, how it is
 * filtered and wrapped, its lightmap use and its colour space */
const SHAPE_BYTES = 4 * 10;

/** What its header says: `format` is Unity's own number for how its pixels are packed. */
function readHeader(r: ByteReader) {
    const name = r.string();
    r.bool();
    r.align();
    const [width, height] = [r.i32(), r.i32()];
    r.skip(8);
    const format = r.i32();
    r.i32();
    r.skip(3);
    r.align();
    r.string();
    r.skip(1);
    r.align();
    r.i32();
    r.skip(SHAPE_BYTES);
    r.take(r.i32());
    r.align();
    return { name, width, height, format };
}

export function readTexture(game: UnityGame, { file, id }: FoundObject): Texture {
    const r = file.reader(id);
    const { name, width, height, format } = readHeader(r);
    const how = need(FORMATS.get(format), () => `${name}: texture format ${format} isn't read`);
    guard(r.i32() === 0, () => `${name}: its pixels are not in a stream`);
    const [offset, size] = [r.i64(), r.u32()];
    const wanted = how.bytes(width, height);
    guard(size >= wanted, () => `${name}: ${size} bytes for ${width} by ${height}`);
    const stream = need(r.string().split('/').at(-1), () => `${name}: no stream`);
    const data = game.read(stream, offset, wanted);
    return { name, width, height, copyPixel: how.open(data, width) };
}
