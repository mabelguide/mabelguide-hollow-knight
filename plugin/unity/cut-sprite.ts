import { guard } from '@mabelguide/sdk';
import type { FoundObject, UnityGame } from './game-files.js';
import { need } from './need.js';
import type { Point } from './scene.js';
import {
    readKey,
    readPoint,
    readSprite,
    skipOtherTextures,
    type Placed,
    type Sprite,
} from './sprite.js';
import { PIXEL_BYTES, readTexture, type Texture } from './texture.js';

const REF_BYTES = 12;
/* its offset on the atlas, and how the atlas's places are worked out */
const ATLAS_ROW_REST_BYTES = 8 + 16;

/* A SpriteAtlas's row for a sprite: two textures, its place, what it is known by. */
function placedIn(atlas: FoundObject, key: string): Placed {
    const r = atlas.file.reader(atlas.id);
    const name = r.string();
    r.skip(REF_BYTES * r.i32());
    for (let names = r.i32(); names > 0; names--) r.string();
    for (let rows = r.i32(); rows > 0; rows--) {
        const isIt = readKey(r) === key;
        const texture = r.ref();
        r.ref();
        const [from, size, offset] = [readPoint(r), readPoint(r), readPoint(r)];
        r.skip(ATLAS_ROW_REST_BYTES);
        const shrunk = r.f32();
        const settings = r.u32();
        skipOtherTextures(r);
        if (!isIt) continue;
        guard(shrunk === 1, () => `${name}: a sprite packed at ${shrunk} of its size`);
        return { texture, from, size, offset, settings };
    }
    throw new Error(`${name}: the atlas has no such sprite`);
}
/** A sprite as it is drawn: red, green, blue and alpha, the top row first. */
export interface Picture {
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint8Array;
}

/* `SpriteSettings`: how the packer turned it, after two bits of how it was packed */
const TURN_SHIFT = 2;
const TURN_MASK = 0b1111;
const [FLIPPED_ACROSS, FLIPPED_UP, TURNED_ABOUT] = [1, 2, 3];

/**
 * Cuts a sprite out of its texture by its own shape: an atlas packs them so close that another's
 * corner reaches into its rectangle.
 */
export function cutSprite(game: UnityGame, found: FoundObject, textures: Textures): Picture {
    const sprite = readSprite(found);
    const { name, atlas, key } = sprite;
    const home = atlas ? game.follow(found.file, atlas) : found;
    const { texture, from, size, offset, settings } = atlas ? placedIn(home, key) : sprite.placed;
    const turn = (settings >> TURN_SHIFT) & TURN_MASK;
    guard(turn <= TURNED_ABOUT, () => `${name}: packed on its side, which isn't read`);
    const isAcross = turn === FLIPPED_ACROSS || turn === TURNED_ABOUT;
    const isUp = turn === FLIPPED_UP || turn === TURNED_ABOUT;
    const sheet = textures.open(game.follow(home.file, texture));
    const [width, height] = [Math.round(sprite.width), Math.round(sprite.height)];
    const pixels = new Uint8Array(width * height * PIXEL_BYTES);
    /* the middle of a pixel, from the left or the bottom of what was packed */
    const along = (at: number, k: 0 | 1, isTurned: boolean): number => {
        const inside = at + 0.5 - offset[k];
        return Math.floor(from[k] + (isTurned ? size[k] - inside : inside));
    };
    forEachInside(sprite, [width, height], (x, y) => {
        const [sx, sy] = [along(x, 0, isAcross), along(y, 1, isUp)];
        if (sx < 0 || sy < 0 || sx >= sheet.width || sy >= sheet.height) return;
        sheet.copyPixel(sx, sy, pixels, ((height - 1 - y) * width + x) * PIXEL_BYTES);
    });
    return { width, height, pixels };
}

/** Textures kept while many sprites are cut from them. */
export class Textures {
    private readonly held = new Map<string, Texture>();
    constructor(private readonly game: UnityGame) {}
    open(found: FoundObject): Texture {
        const key = `${found.file.name}:${found.id}`;
        const texture = this.held.get(key) ?? readTexture(this.game, found);
        this.held.set(key, texture);
        return texture;
    }
}

/* Every pixel whose middle is in the sprite's shape, from its bottom left. */
function forEachInside(
    { corners, triangles, perUnit, pivot, width, height }: Sprite,
    [across, up]: Point,
    draw: (x: number, y: number) => void,
): void {
    const at = (i: number): Point => {
        const [x, y] = need(corners[triangles[i] ?? -1], 'a triangle with no such corner');
        return [x * perUnit + pivot[0] * width, y * perUnit + pivot[1] * height];
    };
    for (let i = 0; i + 2 < triangles.length; i += 3) {
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
        const [left, right] = reach([a[0], b[0], c[0]], across);
        const [bottom, top] = reach([a[1], b[1], c[1]], up);
        for (let y = bottom; y < top; y++)
            for (let x = left; x < right; x++)
                if (isInside([x + 0.5, y + 0.5], a, b, c)) draw(x, y);
    }
}

const reach = (over: readonly [number, number, number], most: number): Point => [
    Math.max(0, Math.floor(Math.min(over[0], over[1], over[2]))),
    Math.min(most, Math.ceil(Math.max(over[0], over[1], over[2]))),
];

function isInside(p: Point, a: Point, b: Point, c: Point): boolean {
    const side = (from: Point, to: Point) =>
        (to[0] - from[0]) * (p[1] - from[1]) - (to[1] - from[1]) * (p[0] - from[0]);
    const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
    return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

/* fainter than this is the end of a glow, not the thing */
const FAINT = 16;

/** The picture less its empty margins. */
export function cropped({ width, height, pixels }: Picture): Picture {
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            if ((pixels[(y * width + x) * PIXEL_BYTES + 3] ?? 0) < FAINT) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    guard(right >= 0, 'a picture of nothing');
    const [across, down] = [right - left + 1, bottom - top + 1];
    const out = new Uint8Array(across * down * PIXEL_BYTES);
    for (let y = 0; y < down; y++) {
        const from = ((top + y) * width + left) * PIXEL_BYTES;
        out.set(pixels.subarray(from, from + across * PIXEL_BYTES), y * across * PIXEL_BYTES);
    }
    return { width: across, height: down, pixels: out };
}
