import { wasmModule } from '@mabelguide/sdk/plugin';
import { describe, expect, it } from 'vitest';
import type { Picture } from '../unity/cut-sprite.js';
import { UnityGame } from '../unity/game-files.js';
import { FakeFolder, sprite, texture } from '../unity/game.fixtures.js';
import { need } from '../unity/need.js';
import { CLASS } from '../unity/serialized-file.js';
import {
    ELSE_SQUARE,
    HIDDEN_SQUARE,
    MODULE,
    NEXT_SQUARE,
    OPEN_SQUARE,
    PIXELS_A_UNIT,
    RoomPainter,
    type RoomToPaint,
} from './room-paint.js';
import type { Piece } from './room-scenery.js';
import { wasmInputs } from './wasm.fixtures.js';

/* HK-57, on a made-up room: a sheet of one block of 4 pixels, painted 4 units square. */

const [RGBA32, DXT5, BC7, OTHER] = [4, 12, 25, 10];
/* four units each way, a unit four squares */
const SIDE = 16;
const PIXELS = 4 * PIXELS_A_UNIT;

/* as it is: no light, no lift, and lines the picture can be told from */
const straight = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const PLAIN = {
    light: { ambient: [1, 1, 1], curves: [straight, straight, straight], saturation: 1 },
    lift: { power: 1, floor: [0, 0, 0], line: [1, 1, 1] },
} as const;

const repeat = (colour: readonly number[]) => Array.from({ length: 16 }, () => colour).flat();

const PIECE = {
    material: '',
    colour: [1, 1, 1, 1],
    flipped: { across: false, up: false },
    /* ten times its size, its middle in the middle of the room */
    at: { a: 10, b: 0, c: 0, d: 10, e: 2, f: 2 },
} as const;
const ROOM = {
    name: 'a room',
    ...PLAIN,
    grid: { width: SIDE, height: SIDE, cells: new Uint8Array(SIDE * SIDE).fill(OPEN_SQUARE) },
    from: [0, 0],
} as const;

interface Asked {
    readonly format?: number;
    readonly pixels?: readonly number[];
    readonly pieces?: ReadonlyArray<Partial<Piece>>;
    readonly room?: Partial<RoomToPaint>;
    readonly cells?: (x: number, y: number) => number;
}

async function paint({ format = RGBA32, pixels = repeat([200, 100, 50, 255]), ...asked }: Asked) {
    const folder = new FakeFolder();
    const at = folder.stream(pixels);
    const sheet = folder.resources.object(CLASS.texture, texture([4, 4], format, at));
    /* the made-up sprites are a triangle, twice as big as they are so that it fills them */
    const id = folder.resources.object(
        CLASS.sprite,
        sprite('a wall', [0.4, 0.4], [2, 2], { texture: sheet, from: [0, 0] }),
    );
    const game = new UnityGame(await wasmInputs(folder.files()));
    const piece: Piece = { ...PIECE, sprite: { file: game.file('resources.assets'), id } };
    const { pieces = [{}], cells = () => OPEN_SQUARE } = asked;
    const squares = Uint8Array.from({ length: SIDE * SIDE }, (_, i) =>
        cells(i % SIDE, Math.floor(i / SIDE)),
    );
    return new RoomPainter(game, wasmModule(MODULE)).paint({
        name: 'a room',
        pieces: pieces.map(own => ({ ...piece, ...own })),
        ...PLAIN,
        grid: { width: SIDE, height: SIDE, cells: squares },
        from: [0, 0],
        ...asked.room,
    });
}

/* a point of the room, up being up */
const inkAt = ({ width, height, pixels }: Picture, [x, y]: readonly [number, number]) => {
    const row = height - 1 - Math.floor((y / 4) * height);
    const at = (row * width + Math.floor((x / 4) * width)) * 4;
    return [...pixels.subarray(at, at + 4)];
};
const MIDDLE = [2, 2] as const;

describe('a room’s picture (HK-57)', () => {
    it('HK-57: is sixteen pixels to a unit, and again at half of that', async () => {
        const picture = await paint({});
        expect([picture.width, picture.height]).toEqual([PIXELS, PIXELS]);
        expect([picture.half.width, picture.half.height]).toEqual([PIXELS / 2, PIXELS / 2]);
        expect(picture.pixels).toHaveLength(PIXELS * PIXELS * 4);
        expect(inkAt(picture, MIDDLE)).toEqual([200, 100, 50, 255]);
        expect(inkAt(picture.half, MIDDLE)).toEqual([200, 100, 50, 255]);
        expect(picture.missed).toBe(0);
    });

    it('HK-57: is the same wherever the bands it is painted in begin and end', async () => {
        const pixels = Array.from({ length: 16 }, (_, i) => [i * 16, 255 - i * 9, i * 5, 255]);
        const askew = { a: 14, b: 6, c: -9, d: 44, e: 2, f: 11 };
        const pieces = [
            { at: askew },
            { at: { ...askew, a: 7, f: 9 }, colour: [1, 1, 1, 0.4] as const },
            { at: { ...askew, d: 30 }, material: 'UIBlendScreen' },
        ];
        /* the same tall room from the bottom, and from three units up: 48 pixels, not a whole band */
        const from = async (bottom: number) => {
            const height = (20 - bottom) * 4;
            const cells = new Uint8Array(SIDE * height).fill(OPEN_SQUARE);
            const grid = { width: SIDE, height, cells };
            return paint({
                pixels: pixels.flat(),
                pieces,
                room: { grid, from: [0, bottom] },
            });
        };
        const [whole, upper] = [await from(0), await from(3)];
        expect([whole.height, upper.height]).toEqual([320, 272]);
        const rows = PIXELS * 4 * 256;
        const shown = whole.pixels.subarray(0, rows);
        expect(new Set(shown).size).toBeGreaterThan(50);
        expect(Buffer.from(shown).equals(Buffer.from(upper.pixels.subarray(0, rows)))).toBe(true);
    });

    it('HK-57: has each sprite the way up it is, where it is, and flipped where it is', async () => {
        /* its left half red, its right green; the top row brighter */
        const pixels = Array.from({ length: 16 }, (_, i) => {
            const light = i >= 12 ? 250 : 120;
            return i % 4 < 2 ? [light, 0, 0, 255] : [0, light, 0, 255];
        }).flat();
        const seen = async (asked: Asked) => {
            const picture = await paint({ pixels, ...asked });
            return (
                [
                    [1, 2],
                    [3, 2],
                    [1, 3.6],
                ] as const
            ).map(at => inkAt(picture, at).slice(0, 2));
        };
        expect(await seen({})).toEqual([
            [120, 0],
            [0, 120],
            [250, 0],
        ]);
        const flipped = { across: true, up: true };
        expect(await seen({ pieces: [{ flipped }] })).toEqual([
            [0, 120],
            [120, 0],
            [0, 120],
        ]);
        /* the part of the room from two units along: what was at 3 is at 1 */
        const [first] = await seen({ room: { from: [2, 0] } });
        expect(first).toEqual([0, 120]);
    });

    it('HK-57: reads each way the game packs its pictures, and says how many it can’t', async () => {
        /* one block each: its two ends alike, every pixel the first */
        const green = 0x07e0;
        const dxt5 = [255, 255, 0, 0, 0, 0, 0, 0, green & 255, green >> 8, green & 255, green >> 8];
        const block = await paint({ format: DXT5, pixels: [...dxt5, 0, 0, 0, 0] });
        expect(inkAt(block, MIDDLE)).toEqual([0, 255, 0, 255]);
        /* mode 6: one bit after six noughts, then seven bits an end of red, green, blue
         * and alpha, and one more for all of each end */
        let bits = (1n << 6n) | (3n << 63n);
        [127, 127, 0, 0, 64, 64, 127, 127].forEach((v, n) => {
            bits |= BigInt(v) << BigInt(7 + 7 * n);
        });
        const bc7 = Array.from({ length: 16 }, (_, n) => Number((bits >> BigInt(8 * n)) & 255n));
        const seven = await paint({ format: BC7, pixels: bc7 });
        expect(inkAt(seven, MIDDLE)).toEqual([255, 1, 129, 255]);
        const other = await paint({ format: OTHER });
        expect(other.missed).toBe(1);
        expect(inkAt(other, MIDDLE).slice(0, 3)).toEqual([0, 0, 0]);
    });

    it('HK-57: is lit as the room is: its light on what takes it, light laid on light, its curves', async () => {
        const light = { ...PLAIN.light, ambient: [0.5, 1, 1] } as const;
        const red = async (asked: Asked) => inkAt(await paint(asked), MIDDLE)[0];
        expect(await red({ room: { light } })).toBe(200);
        expect(await red({ room: { light }, pieces: [{ material: 'Crossroads_Material' }] })).toBe(
            100,
        );
        expect(await red({ pieces: [{}, { colour: [1, 1, 1, 0.5] }] })).toBe(200);
        /* 1 - (1 - 200/255)² */
        expect(await red({ pieces: [{}, { material: 'UIBlendScreen' }] })).toBe(243);
        /* 200 + 2 * 200 - 255, no more than all there is */
        expect(await red({ pieces: [{}, { material: 'UIBlendLinearLight' }] })).toBe(255);
        const upside = straight.map(v => 1 - v);
        const curves = [upside, straight, straight];
        expect(await red({ room: { light: { ...PLAIN.light, curves } } })).toBe(55);
    });

    it('HK-57: ends a little past the open ground, in the light line, and never over a hidden place', async () => {
        /* open to the left of the room's middle; a hidden place at its far right */
        const cells = (x: number) => (x < 6 ? OPEN_SQUARE : x >= 9 ? HIDDEN_SQUARE : ELSE_SQUARE);
        const picture = await paint({ cells });
        expect(inkAt(picture, [1, 2])).toEqual([200, 100, 50, 255]);
        const [line = 0] = inkAt(picture, [1.5, 2]);
        expect(line).toBeGreaterThan(240);
        expect(inkAt(picture, [1.9, 2])[3]).toBe(255);
        for (const x of [2.3, 3, 3.9]) expect(inkAt(picture, [x, 2])[3]).toBe(0);
        /* the same without it goes on for its whole rim */
        const open = await paint({ cells: x => (x < 6 ? OPEN_SQUARE : ELSE_SQUARE) });
        expect(inkAt(open, [2.3, 2])[3]).toBeGreaterThan(0);
        expect(inkAt(open, [3, 2])[3]).toBe(0);
    });

    it('HK-59: two that open onto each other meet with no line, no gap and no more than a pixel of both', async () => {
        const [left, right] = [
            await paint({ cells: x => (x < 8 ? OPEN_SQUARE : NEXT_SQUARE) }),
            await paint({ cells: x => (x < 8 ? NEXT_SQUARE : OPEN_SQUARE) }),
        ];
        const pixel = 1 / PIXELS_A_UNIT;
        const alpha = (picture: Picture, x: number) => inkAt(picture, [x, 2])[3];
        for (let x = 1 + pixel / 2; x < 3; x += pixel) {
            const [here, there] = [alpha(left, x), alpha(right, x)];
            expect(Math.max(here ?? 0, there ?? 0), `${x}`).toBe(255);
            if (x < 2 - 2 * pixel) expect(there, `${x}`).toBe(0);
            if (x > 2 + 2 * pixel) expect(here, `${x}`).toBe(0);
            const shown = inkAt(here === 255 ? left : right, [x, 2]);
            expect(shown, `${x}`).toEqual([200, 100, 50, 255]);
        }
    });

    it('HK-57: a texture with fewer bytes than its size takes is refused, never filled from the next', async () => {
        for (const format of [RGBA32, DXT5, BC7]) {
            const wanted = format === RGBA32 ? 64 : 16;
            const short = repeat([1, 2, 3, 4]).slice(0, wanted - 1);
            await expect(paint({ format, pixels: short }), `${format}`).rejects.toThrow(
                `${wanted - 1} bytes for 4 by 4`,
            );
        }
    });

    it('HK-57: is lifted out of the dark: nothing open is as dark as the page', async () => {
        const lift = { power: 2.4, floor: [0.1, 0.1, 0.1], line: [1, 1, 1] } as const;
        const dark = await paint({ pixels: repeat([0, 0, 0, 255]), room: { lift } });
        expect(inkAt(dark, MIDDLE)).toEqual([26, 26, 26, 255]);
        const dim = await paint({ pixels: repeat([40, 40, 40, 255]), room: { lift } });
        expect(inkAt(dim, MIDDLE)[0]).toBeGreaterThan(80);
    });

    it('HK-57: has a sprite whole that lies over the edge of what is read of its texture at once', async () => {
        const rows = 200;
        const folder = new FakeFolder();
        /* each row its own shade */
        const at = folder.stream(
            Array.from({ length: rows }, (_, y) => repeat([y, 0, 0, 255]).slice(0, 16)).flat(),
        );
        const sheet = folder.resources.object(CLASS.texture, texture([4, rows], RGBA32, at));
        const from = [0, 0] as const;
        const id = folder.resources.object(
            CLASS.sprite,
            sprite('tall', [0.4, rows / 10], [2, rows / 2], { texture: sheet, from }),
        );
        const game = new UnityGame(await wasmInputs(folder.files()));
        /* the whole sprite is the room's height: 64 pixels of 200 rows */
        const place = { ...PIECE.at, d: 40 / rows };
        const piece = { ...PIECE, at: place, sprite: { file: game.file('resources.assets'), id } };
        const picture = new RoomPainter(game, wasmModule(MODULE)).paint({
            ...ROOM,
            pieces: [piece],
        });
        for (let row = 4; row < PIXELS - 4; row++) {
            const [red = 0] = inkAt(picture, [2, ((row + 0.5) / PIXELS) * 4]);
            expect(Math.abs(red - ((row + 0.5) / PIXELS) * rows)).toBeLessThan(3);
        }
    });

    it.each([
        ['plain', RGBA32],
        ['packed', DXT5],
    ])('HK-57: has a sprite from the middle of a big %s sheet, read in several pieces', async (_, format) => {
        const [side, from, size] = [300, 100, 100];
        /* its red says how far across a square of four pixels is, its green how far up */
        const redOf = (x: number) => (x >> 2) % 32;
        const greenOf = (y: number) => (y >> 2) % 64;
        const pixel = (x: number, y: number) => [redOf(x) << 3, greenOf(y) << 2, 0, 255];
        const block = (x: number, y: number) => {
            const colour = (redOf(x) << 11) | (greenOf(y) << 5);
            return [255, 255, 0, 0, 0, 0, 0, 0, colour & 255, colour >> 8, 0, 0, 0, 0, 0, 0];
        };
        const [step, bytesAt] = format === RGBA32 ? [1, pixel] : [4, block];
        const bytes: number[] = [];
        for (let y = 0; y < side; y += step)
            for (let x = 0; x < side; x += step) for (const v of bytesAt(x, y)) bytes.push(v);
        const folder = new FakeFolder();
        folder.stream([1, 2, 3, 4]);
        const at = folder.stream(bytes);
        const sheet = folder.resources.object(CLASS.texture, texture([side, side], format, at));
        const place = { texture: sheet, from: [from, from] as const };
        const half = size / 2;
        const id = folder.resources.object(
            CLASS.sprite,
            sprite('a part', [size / 10, size / 10], [half, half], place),
        );
        const game = new UnityGame(await wasmInputs(folder.files()));
        const picture = new RoomPainter(game, wasmModule(MODULE)).paint({
            ...ROOM,
            pieces: [
                {
                    ...PIECE,
                    at: { ...PIECE.at, a: 40 / size, d: 40 / size },
                    sprite: { file: game.file('resources.assets'), id },
                },
            ],
        });
        for (let y = from + 10; y < from + size - 8; y += 4)
            for (let x = from + 10; x < from + size - 8; x += 4) {
                const spot = [((x - from) / size) * 4, ((y - from) / size) * 4] as const;
                const [red = 0, green = 0] = inkAt(picture, spot);
                expect(Math.abs(red / 8 - redOf(x)), `${x},${y}`).toBeLessThan(1.5);
                expect(Math.abs(green / 4 - greenOf(y)), `${x},${y}`).toBeLessThan(1.5);
            }
    });

    it('HK-57: lets go first of what is cut from the file least of whose reads are spent', async () => {
        const folder = new FakeFolder();
        /* one read of this is over a tenth of what may be read of its file */
        const side = 1700;
        const bigFile = 'sharedassets0.assets.resS';
        const big = new Uint8Array(side * side * 4).fill(255);
        const spriteOf = (width: number, stream: { offset: number; size: number }, file?: string) => {
            const sheet = folder.resources.object(
                CLASS.texture,
                texture([width, width], RGBA32, stream, file),
            );
            const place = { texture: sheet, from: [0, 0] as const };
            const about = [width / 2, width / 2] as const;
            const drawn = sprite('one', [width / 10, width / 10], about, place);
            return folder.resources.object(CLASS.sprite, drawn);
        };
        const often = spriteOf(side, { offset: 0, size: big.length }, bigFile);
        const small = [1, 2].map(n => spriteOf(4, folder.stream(new Uint8Array(64).fill(n * 90))));
        const inputs = await wasmInputs(new Map([...folder.files(), [bigFile, big]]));
        const game = new UnityGame(inputs);
        const module = wasmModule(MODULE);
        const read: number[] = [];
        const counted: typeof module = {
            ...module,
            call: (fn, ...args) => {
                if (fn === 'tile') read.push(args[0] ?? -1);
                return module.call(fn, ...args);
            },
            read: (at, length) => module.read(at, length),
            write: (at, bytes) => {
                module.write(at, bytes);
            },
        };
        /* room for the big one and one of the others */
        const painter = new RoomPainter(game, counted, big.length + 64);
        const paintOne = (id: number) => {
            const sprite = { file: game.file('resources.assets'), id };
            painter.paint({ ...ROOM, pieces: [{ ...PIECE, sprite }] });
        };
        const [one, other] = [need(small[0], 'one'), need(small[1], 'another')];
        paintOne(often);
        const tiles = read.length;
        expect(tiles).toBe(Math.ceil(side / 128) ** 2);
        for (const id of [one, other, often, one, often]) paintOne(id);
        /* the small ones, read again as each is wanted, and none of the big one's */
        expect(read.slice(tiles)).toEqual([1, 2, 1]);
    });

    it('HK-57: is the same whatever was painted before it, with room for only some of the textures', async () => {
        const folder = new FakeFolder();
        /* one packed block each: solid, its red in five bits */
        const reds = [4, 11, 18, 26];
        const ids = reds.map(red => {
            const block = [255, 255, 0, 0, 0, 0, 0, 0, 0, red << 3, 0, 0, 0, 0, 0, 0];
            const at = folder.stream(Uint8Array.from(block));
            const sheet = folder.resources.object(CLASS.texture, texture([4, 4], DXT5, at));
            const place = { texture: sheet, from: [0, 0] as const };
            return folder.resources.object(CLASS.sprite, sprite('one', [0.4, 0.4], [2, 2], place));
        });
        const inputs = await wasmInputs(folder.files());
        const game = new UnityGame(inputs);
        const module = wasmModule(MODULE);
        /* two of the four: each is 16 bytes */
        const painter = new RoomPainter(game, module, 32);
        const red = (n: number) => {
            const id = need(ids[n], 'no such sprite');
            const piece = { ...PIECE, sprite: { file: game.file('resources.assets'), id } };
            return inkAt(painter.paint({ ...ROOM, pieces: [piece] }), MIDDLE)[0];
        };
        /* 1 after 2 took the place of 0 before it, and moved it */
        for (const n of [0, 1, 2, 1, 0, 3, 1, 0, 3, 0, 2])
            expect(red(n)).toBe(((reds[n] ?? 0) << 3) | ((reds[n] ?? 0) >> 2));
        expect(module.call('held')).toBe(32);
    });
});
