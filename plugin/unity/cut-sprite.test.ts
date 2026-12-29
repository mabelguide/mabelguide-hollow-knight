import { describe, expect, it } from 'vitest';
import { cropped, cutSprite, Textures, type Picture } from './cut-sprite.js';
import { UnityGame } from './game-files.js';
import { atlas, FakeFolder, sprite, texture, type FakePlace } from './game.fixtures.js';
import { CLASS } from './serialized-file.js';

/* Every pixel of the made-up sheet is its own place on it: red across, green up. */
const SHEET = [16, 8] as const;
const plainSheet = Array.from({ length: SHEET[1] }, (_, y) =>
    Array.from({ length: SHEET[0] }, (__, x) => [x, y, 7, 255]),
).flat(2);
/* four pixels by three */
const SIZE = [0.4, 0.3] as const;
const SIZE_IN_PIXELS = [4, 3] as const;
const [RGBA32, DXT5, OTHER] = [4, 12, 25];

function gameWith(format: number, pixels: readonly number[]) {
    const folder = new FakeFolder();
    const at = folder.stream([...[1, 2, 3], ...pixels]);
    const stream = { offset: at.offset + 3, size: pixels.length };
    const sheet = folder.resources.object(CLASS.texture, texture(SHEET, format, stream));
    return { folder, sheet };
}

function cut(folder: FakeFolder, id: number): Picture {
    const game = new UnityGame(folder.inputs());
    return cutSprite(game, { file: game.file('resources.assets'), id }, new Textures(game));
}

/** Where on the sheet each pixel came from, the top row first; null where nothing is drawn. */
const placesIn = ({ width, height, pixels }: Picture) =>
    Array.from({ length: height }, (_, y) =>
        Array.from({ length: width }, (__, x) => {
            const [r, g, , a] = pixels.subarray((y * width + x) * 4);
            return a === 0 ? null : `${r},${g}`;
        }),
    );

function inAtlas(place: Omit<FakePlace, 'texture'>): Picture {
    const { folder, sheet } = gameWith(RGBA32, plainSheet);
    const rows = [
        { key: 1, texture: sheet, from: [0, 0] as const, size: SIZE_IN_PIXELS },
        { key: 2, texture: sheet, size: SIZE_IN_PIXELS, ...place },
    ];
    const home = folder.resources.object(CLASS.spriteAtlas, atlas(rows));
    const id = folder.resources.object(
        CLASS.sprite,
        sprite('a thing', SIZE, [1, 1], { atlas: home, key: 2 }),
    );
    return cut(folder, id);
}

describe('a sprite cut from its texture', () => {
    it('is its own shape, the top row first, with nothing of its neighbours', () => {
        const { folder, sheet } = gameWith(RGBA32, plainSheet);
        const id = folder.resources.object(
            CLASS.sprite,
            sprite('a thing', SIZE, [1, 1], { texture: sheet, from: [5, 2] }),
        );
        expect(placesIn(cut(folder, id))).toEqual([
            ['5,4', null, null, null],
            ['5,3', '6,3', null, null],
            ['5,2', '6,2', '7,2', null],
        ]);
    });

    it.each<[string, number, string[]]>([
        ['as it is', 0, ['8,4', '8,3', '8,2', '9,2']],
        ['flipped across', 1, ['11,4', '11,3', '11,2', '10,2']],
        ['flipped up', 2, ['8,2', '8,3', '8,4', '9,4']],
        ['turned about', 3, ['11,2', '11,3', '11,4', '10,4']],
    ])('is turned back when the atlas has it %s', (_, turn, expected) => {
        const rows = placesIn(inAtlas({ from: [8, 2], turn }));
        expect([rows[0]?.[0], rows[1]?.[0], rows[2]?.[0], rows[2]?.[1]]).toEqual(expected);
    });

    it('stops when the atlas has it on its side', () => {
        expect(() => inAtlas({ from: [8, 2], turn: 4 })).toThrow('on its side');
    });
});

it('loses its empty margins, and a glow too faint to see', () => {
    const at = (x: number, y: number, alpha: number) => ({ x, y, alpha });
    const pixels = new Uint8Array(5 * 4 * 4);
    for (const { x, y, alpha } of [at(1, 1, 255), at(2, 2, 90), at(4, 3, 3)])
        pixels.set([10 * x, 10 * y, 0, alpha], (y * 5 + x) * 4);
    const { width, height, pixels: kept } = cropped({ width: 5, height: 4, pixels });
    expect({ width, height }).toEqual({ width: 2, height: 2 });
    expect([...kept.subarray(0, 4), ...kept.subarray(12)]).toEqual([10, 10, 0, 255, 20, 20, 0, 90]);
    expect(() => cropped({ width: 1, height: 1, pixels: new Uint8Array(4) })).toThrow('nothing');
});

/* one block: what is at its bottom left first. Red to blue, and full alpha to a half. */
const [RED, BLUE] = [
    [0x00, 0xf8],
    [0x1f, 0x00],
];
const block = (colours: number, alphas: number) => [
    ...[255, 128, alphas, 0, 0, 0, 0, 0],
    ...[...RED, ...BLUE, colours, 0, 0, 0],
];

describe('a packed texture', () => {
    const pixelsOf = (bytes: readonly number[]) => {
        const { folder, sheet } = gameWith(DXT5, bytes);
        const id = folder.resources.object(
            CLASS.sprite,
            sprite('a thing', SIZE, [2, 2], { texture: sheet, from: [4, 0] }),
        );
        const { pixels, width, height } = cut(folder, id);
        const bottom = pixels.subarray((height - 1) * width * 4);
        return [0, 1, 2, 3].map(x => [...bottom.subarray(x * 4, x * 4 + 4)]);
    };

    it('has each pixel’s colour and how clear it is from its own block', () => {
        /* two bits a pixel: the first, the second, a third and two thirds of the way; three bits
         * of alpha: the first, the second, and the first step between */
        const empty = block(0, 0);
        const bytes = [empty, block(0b11_10_01_00, 0b10_001_000), empty, empty];
        const pixels = pixelsOf([...bytes, ...bytes].flat());
        expect(pixels).toEqual([
            [255, 0, 0, 255],
            [0, 0, 255, 128],
            [170, 0, 85, 236],
            [85, 0, 170, 255],
        ]);
    });

    it('of a kind not read stops the build, and names it', () => {
        const { folder, sheet } = gameWith(OTHER, plainSheet);
        const id = folder.resources.object(
            CLASS.sprite,
            sprite('a thing', SIZE, [1, 1], { texture: sheet, from: [0, 0] }),
        );
        expect(() => cut(folder, id)).toThrow('a texture: texture format 25');
    });
});
