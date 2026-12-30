import type { ByteReader, ObjectRef } from './byte-reader.js';
import type { FoundObject } from './game-files.js';

/** A SpriteRenderer: what it draws, in what colour, and what it is drawn after. */
export interface SpriteRenderer {
    readonly gameObject: number;
    readonly on: boolean;
    /** null: it draws nothing */
    readonly sprite: ObjectRef | null;
    readonly material: ObjectRef | null;
    /** red, green, blue and alpha */
    readonly colour: readonly [number, number, number, number];
    readonly flipped: { readonly across: boolean; readonly up: boolean };
    /** by its layer first, then by how near it is */
    readonly layer: number;
}

/* its GameObject, thirteen flags padded, how it is lit, its materials, and what it is batched by */
const FLAGS_END = 28;
const LIGHT_BYTES = 4 + 4 + 4 + 32;
const BATCH_BYTES = 4 + 12 * 3 + 4;

const orNull = (ref: ObjectRef): ObjectRef | null => (ref.id === 0 ? null : ref);

function toSprite(r: ByteReader) {
    r.at = FLAGS_END + LIGHT_BYTES;
    const [material = null] = Array.from({ length: r.i32() }, () => orNull(r.ref()));
    r.skip(BATCH_BYTES);
    const layer = r.i16();
    r.i16();
    return { material, layer, sprite: orNull(r.ref()) };
}

export function readSpriteRenderer({ file, id }: FoundObject): SpriteRenderer {
    const r = file.reader(id);
    const gameObject = r.ref().id;
    const on = r.bool();
    const { material, layer, sprite } = toSprite(r);
    const colour = [r.f32(), r.f32(), r.f32(), r.f32()] as const;
    return {
        gameObject,
        on,
        sprite,
        material,
        colour,
        flipped: { across: r.bool(), up: r.bool() },
        layer,
    };
}

/** The sprite a SpriteRenderer draws, or null for none. */
export const spriteOf = ({ file, id }: FoundObject): ObjectRef | null =>
    toSprite(file.reader(id)).sprite;
