import { guard } from '@mabelguide/sdk';
import type { ByteReader, ObjectRef } from './byte-reader.js';
import { componentsOf } from './game-files.js';
import { need } from './need.js';
import { CLASS, type SerializedFile } from './serialized-file.js';

/*
 * A file's objects in the world: where each GameObject stands once its parents are applied, whether
 * it is switched on, and its 2D colliders. Depth (z) only orders pictures.
 */

export type Point = readonly [x: number, y: number];

/** x' = a·x + b·y + e, y' = c·x + d·y + f */
export interface Affine {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly e: number;
    readonly f: number;
}

interface TransformRow {
    readonly gameObject: number;
    readonly local: Affine;
    readonly depth: number;
    readonly depthScale: number;
    readonly children: readonly number[];
    readonly parent: number;
}

export interface GameObjectRow {
    readonly name: string;
    readonly layer: number;
    readonly on: boolean;
    readonly components: readonly ObjectRef[];
}

export interface Place {
    readonly at: Affine;
    /** z, and what a child's z is multiplied by */
    readonly depth: number;
    readonly depthScale: number;
    readonly on: boolean;
}

/** One collider: its lines, a closed one's last point being its first. */
export interface Collider {
    readonly gameObject: number;
    readonly name: string;
    readonly isTrigger: boolean;
    readonly isClosed: boolean;
    readonly paths: ReadonlyArray<readonly Point[]>;
}

/* a 2D collider starts with its GameObject, a padded enabled flag, its density, its material and
 * seven words of what it touches; whether it is a trigger follows, then its offset */
const TRIGGER_AT = 60;
const COLLIDER_OFFSET_AT = 72;
/* the sprite tiling, and a padded flag, before a polygon's paths or a box's size */
const SPRITE_TILING_BYTES = 52 + 4;

export const apply = (m: Affine, [x, y]: Point): Point => [
    m.a * x + m.b * y + m.e,
    m.c * x + m.d * y + m.f,
];

export const within = (outer: Affine, m: Affine): Affine => {
    const [e, f] = apply(outer, [m.e, m.f]);
    return {
        a: outer.a * m.a + outer.b * m.c,
        b: outer.a * m.b + outer.b * m.d,
        c: outer.c * m.a + outer.d * m.c,
        d: outer.c * m.b + outer.d * m.d,
        e,
        f,
    };
};

/* the x and y rows of a rotation (a quaternion), a scale and a move */
function readTransform(r: ByteReader): TransformRow {
    const gameObject = r.ref().id;
    const [qx, qy, qz, qw] = [r.f32(), r.f32(), r.f32(), r.f32()];
    const [e, f, depth] = [r.f32(), r.f32(), r.f32()];
    const [sx, sy, depthScale] = [r.f32(), r.f32(), r.f32()];
    const children = Array.from({ length: r.i32() }, () => r.ref().id);
    const local = {
        a: (1 - 2 * (qy * qy + qz * qz)) * sx,
        b: 2 * (qx * qy - qz * qw) * sy,
        c: 2 * (qx * qy + qz * qw) * sx,
        d: (1 - 2 * (qx * qx + qz * qz)) * sy,
        e,
        f,
    };
    return { gameObject, local, depth, depthScale, children, parent: r.ref().id };
}

function readGameObject(r: ByteReader): GameObjectRow {
    const components = componentsOf(r);
    const layer = r.u32();
    const name = r.string();
    r.u16();
    return { name, layer, on: r.bool(), components };
}

/** Reads only what is asked for: a scene holds thousands of objects a map never needs. */
export class Scene {
    private readonly gameObjects = new Map<number, GameObjectRow>();
    private readonly transforms = new Map<number, TransformRow>();
    private readonly placed = new Map<number, Place>();

    constructor(readonly file: SerializedFile) {}

    gameObject(id: number): GameObjectRow {
        const held = this.gameObjects.get(id) ?? readGameObject(this.file.reader(id));
        this.gameObjects.set(id, held);
        return held;
    }

    /** Where a GameObject stands in the world. */
    place(gameObject: number): Place {
        return this.placeOf(this.transformOf(gameObject));
    }

    /** The GameObjects that hang from this one. */
    childrenOf(gameObject: number): number[] {
        return this.transform(this.transformOf(gameObject)).children.map(
            id => this.transform(id).gameObject,
        );
    }

    /** The GameObject it hangs from; null for one that hangs from none. */
    parentOf(gameObject: number): number | null {
        const { parent } = this.transform(this.transformOf(gameObject));
        return parent === 0 ? null : this.transform(parent).gameObject;
    }

    /** The name of the GameObject it hangs from; null for one that hangs from none. */
    parentNameOf(gameObject: number): string | null {
        const parent = this.parentOf(gameObject);
        return parent === null ? null : this.gameObject(parent).name;
    }

    /** A component of a GameObject, by its class; null with none. */
    component(gameObject: number, classId: number): number | null {
        const { components } = this.gameObject(gameObject);
        return components.find(c => this.file.classOf(c.id) === classId)?.id ?? null;
    }

    /** The colliders that are switched on when the scene loads, on this layer. */
    colliders(layer: number): Collider[] {
        const out: Collider[] = [];
        for (const classId of [CLASS.boxCollider, CLASS.polygonCollider, CLASS.edgeCollider])
            for (const id of this.file.idsOf(classId)) {
                const r = this.file.reader(id);
                const gameObject = r.ref().id;
                const row = this.gameObject(gameObject);
                if (row.layer !== layer || !r.bool()) continue;
                const { at, on } = this.place(gameObject);
                if (on) out.push({ gameObject, name: row.name, ...readCollider(r, classId, at) });
            }
        return out;
    }

    /** Unity keeps every GameObject's Transform as its first component. */
    private transformOf(gameObject: number): number {
        const [first] = this.gameObject(gameObject).components;
        return need(first, 'a GameObject with no components').id;
    }

    private transform(id: number): TransformRow {
        const held = this.transforms.get(id) ?? readTransform(this.file.reader(id));
        this.transforms.set(id, held);
        return held;
    }

    private placeOf(transform: number): Place {
        const held = this.placed.get(transform);
        if (held) return held;
        const row = this.transform(transform);
        const self = this.gameObject(row.gameObject).on;
        const parent = row.parent === 0 ? undefined : this.placeOf(row.parent);
        const place = parent
            ? {
                  at: within(parent.at, row.local),
                  depth: parent.depth + parent.depthScale * row.depth,
                  depthScale: parent.depthScale * row.depthScale,
                  on: self && parent.on,
              }
            : { at: row.local, depth: row.depth, depthScale: row.depthScale, on: self };
        this.placed.set(transform, place);
        return place;
    }
}

function readCollider(
    r: ByteReader,
    classId: number,
    at: Affine,
): Pick<Collider, 'isTrigger' | 'isClosed' | 'paths'> {
    r.at = TRIGGER_AT;
    const isTrigger = r.bool();
    r.at = COLLIDER_OFFSET_AT;
    const offset: Point = [r.f32(), r.f32()];
    const paths = pathsOf(r, classId).map(path =>
        path.map(([x, y]) => apply(at, [x + offset[0], y + offset[1]])),
    );
    const isClosed = classId !== CLASS.edgeCollider || paths.every(isLoop);
    return { isTrigger, isClosed, paths };
}

function isLoop(path: readonly Point[]): boolean {
    const [first, last] = [path[0], path.at(-1)];
    return path.length > 3 && first !== undefined && last?.[0] === first[0] && last[1] === first[1];
}

const readPoints = (r: ByteReader): Point[] =>
    Array.from({ length: r.i32() }, (): Point => [r.f32(), r.f32()]);

function pathsOf(r: ByteReader, classId: number): Point[][] {
    if (classId === CLASS.edgeCollider) {
        r.skip(4);
        return [readPoints(r)];
    }
    r.skip(SPRITE_TILING_BYTES);
    if (classId === CLASS.boxCollider) {
        const [w, h] = [r.f32() / 2, r.f32() / 2];
        return [
            [
                [-w, -h],
                [w, -h],
                [w, h],
                [-w, h],
            ],
        ];
    }
    const paths = Array.from({ length: r.i32() }, () => readPoints(r));
    guard(
        paths.every(p => p.length > 0),
        'a polygon collider with an empty path',
    );
    return paths;
}
