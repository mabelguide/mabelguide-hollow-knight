import { extent, guard } from '@mabelguide/sdk';
import type { ByteReader, ObjectRef } from './byte-reader.js';
import type { FoundObject } from './game-files.js';
import type { Point } from './scene.js';
import { CLASS } from './serialized-file.js';

/** How big a sprite is drawn, and the point of it that stands where its object does. */
export interface SpriteSize {
    readonly name: string;
    /** in the game's units */
    readonly width: number;
    readonly height: number;
    /** from its bottom left, 0 to 1 */
    readonly pivot: readonly [x: number, y: number];
    /** how much of its width and height its drawing reaches across, 0 to 1 */
    readonly drawn: readonly [across: number, up: number];
}

/* between a sprite's place on its sheet and its size: its offset and its border */
const OFFSET_AND_BORDER_BYTES = 8 + 16;

/** A sprite as its file has it. */
export interface Sprite {
    readonly name: string;
    /** in pixels */
    readonly width: number;
    readonly height: number;
    readonly perUnit: number;
    readonly pivot: readonly [x: number, y: number];
    /** what its atlas knows it by */
    readonly key: string;
    /** null: it has a texture of its own */
    readonly atlas: ObjectRef | null;
    /** its own shape: corners about its pivot, in the game's units, and three to a triangle */
    readonly corners: readonly Point[];
    readonly triangles: readonly number[];
    /** its own texture and where on it; of no meaning for one in an atlas */
    readonly placed: Placed;
}

/** Where on a texture a sprite's pixels are. */
export interface Placed {
    readonly texture: ObjectRef;
    readonly from: Point;
    readonly size: Point;
    /** where they stand in the sprite's own frame, from its bottom left */
    readonly offset: Point;
    readonly settings: number;
}

/* a 128-bit id and a number */
const KEY_BYTES = 24;
const PART_BYTES = 48;
const CHANNEL_BYTES = 4;
const CORNER_BYTES = 12;
const POSE_BYTES = 64;

export const readKey = (r: ByteReader): string => r.take(KEY_BYTES).join('.');
export const readPoint = (r: ByteReader): Point => [r.f32(), r.f32()];

export function skipOtherTextures(r: ByteReader): void {
    for (let more = r.i32(); more > 0; more--) {
        r.ref();
        r.string();
    }
}

export function readSprite({ file, id }: FoundObject): Sprite {
    guard(file.classOf(id) === CLASS.sprite, () => `${file.name}: ${id} is no sprite`);
    const r = file.reader(id);
    const name = r.string();
    r.skip(8);
    const [width, height] = readPoint(r);
    r.skip(OFFSET_AND_BORDER_BYTES);
    const perUnit = r.f32();
    const pivot = readPoint(r);
    guard(perUnit > 0 && width > 0 && height > 0, () => `${name}: a sprite of no size`);
    r.skip(4);
    r.bool();
    r.align();
    const key = readKey(r);
    for (let tags = r.i32(); tags > 0; tags--) r.string();
    const atlas = r.ref();
    const texture = r.ref();
    r.ref();
    skipOtherTextures(r);
    const shape = readShape(r);
    r.skip(POSE_BYTES * r.i32());
    const [from, size, offset] = [readPoint(r), readPoint(r), readPoint(r)];
    r.skip(8);
    const placed = { texture, from, size, offset, settings: r.u32() };
    const inAtlas = atlas.id === 0 ? null : atlas;
    return { name, width, height, perUnit, pivot, key, atlas: inAtlas, ...shape, placed };
}

/* the corners come first in its vertex data */
function readShape(r: ByteReader): Pick<Sprite, 'corners' | 'triangles'> {
    r.skip(PART_BYTES * r.i32());
    const indexes = r.i32() / 2;
    const triangles = Array.from({ length: indexes }, () => r.u16());
    r.align();
    const count = r.i32();
    r.skip(CHANNEL_BYTES * r.i32());
    const bytes = r.i32();
    guard(count > 0 && bytes >= count * CORNER_BYTES, 'a sprite with no corners');
    const end = r.at + bytes;
    const corners = Array.from({ length: count }, (): Point => {
        const corner = readPoint(r);
        r.f32();
        return corner;
    });
    r.at = end;
    r.align();
    return { corners, triangles };
}

export function readSpriteSize(found: FoundObject): SpriteSize {
    const { name, perUnit, pivot, corners, ...pixels } = readSprite(found);
    const [width, height] = [pixels.width / perUnit, pixels.height / perUnit];
    const reach = (k: 0 | 1): number => {
        const { min, max } = extent(
            corners.map(c => c[k]),
            'a sprite with no corners',
        );
        return max - min;
    };
    return { name, width, height, pivot, drawn: [reach(0) / width, reach(1) / height] };
}

/* a SpriteRenderer: its GameObject, thirteen flags padded, how it is lit, its materials, and what it
 * is sorted by, before its sprite */
const FLAGS_END = 28;
const LIGHT_BYTES = 4 + 4 + 4 + 32;
const SORTING_BYTES = 4 + 12 * 3 + 4 + 4;

/** The sprite a SpriteRenderer draws, or null for none. */
export function spriteOf({ file, id }: FoundObject): { file: number; id: number } | null {
    const r = file.reader(id);
    r.at = FLAGS_END;
    r.skip(LIGHT_BYTES);
    r.skip(12 * r.i32());
    r.skip(SORTING_BYTES);
    const sprite = r.ref();
    return sprite.id === 0 ? null : sprite;
}
