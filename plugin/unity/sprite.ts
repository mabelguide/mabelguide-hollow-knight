import { extent, guard } from '@mabelguide/sdk';
import { ByteReader, type ObjectRef } from './byte-reader.js';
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
    /** the same as its file has them: three floats a corner, two bytes an index */
    readonly shape: { readonly corners: Uint8Array; readonly triangles: Uint8Array };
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
function readShape(r: ByteReader): Pick<Sprite, 'corners' | 'triangles' | 'shape'> {
    r.skip(PART_BYTES * r.i32());
    const packed = r.take(r.i32());
    const indexes = new ByteReader(packed);
    const triangles = Array.from({ length: packed.length / 2 }, () => indexes.u16());
    r.align();
    const count = r.i32();
    r.skip(CHANNEL_BYTES * r.i32());
    const bytes = r.i32();
    guard(count > 0 && bytes >= count * CORNER_BYTES, 'a sprite with no corners');
    const own = r.take(bytes).subarray(0, count * CORNER_BYTES);
    r.align();
    const places = new ByteReader(own);
    const corners = Array.from({ length: count }, (): Point => {
        const corner = readPoint(places);
        places.f32();
        return corner;
    });
    return { corners, triangles, shape: { corners: own, triangles: packed } };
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
