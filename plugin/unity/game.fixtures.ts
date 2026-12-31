import type { InputFile } from '@mabelguide/sdk';
import { need } from './need.js';
import type { Point } from './scene.js';
import { CLASS } from './serialized-file.js';

/*
 * A made-up Unity 6 game's loose files, written as `serialized-file.ts`, `scene.ts` and `sprite.ts`
 * read them. Nothing in it is a game's.
 */

export class ByteWriter {
    private readonly out: number[] = [];

    get length(): number {
        return this.out.length;
    }
    bytes(): Uint8Array {
        return Uint8Array.from(this.out);
    }
    raw(bytes: Iterable<number>): this {
        for (const b of bytes) this.out.push(b);
        return this;
    }
    zeros(count: number): this {
        return this.raw(new Uint8Array(count));
    }
    u8(value: number): this {
        return this.raw([value & 0xff]);
    }
    private view(length: number, set: (view: DataView) => void): this {
        const view = new DataView(new ArrayBuffer(length));
        set(view);
        return this.raw(new Uint8Array(view.buffer));
    }
    i16(value: number): this {
        return this.view(2, v => v.setInt16(0, value, true));
    }
    i32(...values: readonly number[]): this {
        values.forEach(value => this.view(4, v => v.setInt32(0, value, true)));
        return this;
    }
    f32(...values: readonly number[]): this {
        values.forEach(value => this.view(4, v => v.setFloat32(0, value, true)));
        return this;
    }
    i64(value: number): this {
        return this.view(8, v => v.setBigInt64(0, BigInt(value), true));
    }
    be32(value: number): this {
        return this.view(4, v => v.setUint32(0, value));
    }
    be64(value: number): this {
        return this.view(8, v => v.setBigUint64(0, BigInt(value)));
    }
    align(): this {
        return this.zeros((4 - (this.length % 4)) % 4);
    }
    cString(text: string): this {
        return this.raw(new TextEncoder().encode(text)).u8(0);
    }
    string(text: string): this {
        const bytes = new TextEncoder().encode(text);
        return this.i32(bytes.length).raw(bytes).align();
    }
    ref(id: number, file = 0): this {
        return this.i32(file).i64(id);
    }
}

const FORMAT = 22;
const HEADER_BYTES = 48;
const SCRIPTS_FILE = 'globalgamemanagers.assets';
/** the name of a made-up script that is the engine's own, in a file no folder has */
export const ENGINE_SCRIPT = 'an engine script';
const ENGINE_FILE = 'Library/unity default resources';

interface FakeObject {
    readonly classId: number;
    readonly script: number;
    readonly data: Uint8Array;
}

/** The scripts of a game, in the file the others name them in. */
class Scripts {
    private readonly names: string[] = [];
    numberOf(name: string): number {
        if (!this.names.includes(name)) this.names.push(name);
        return this.names.indexOf(name);
    }
    file(): FakeFile {
        const file = new FakeFile(this);
        for (const name of this.names)
            file.object(CLASS.monoScript, new ByteWriter().string(name).zeros(20).string(name));
        return file;
    }
    /** which file each is in, by number */
    get files(): number[] {
        return this.names.map(name => (name === ENGINE_SCRIPT ? 2 : 1));
    }
}

export interface FakeThing {
    readonly name: string;
    readonly at?: Point;
    /** how far behind the player it is; before them, less than 0 */
    readonly depth?: number;
    readonly scale?: Point;
    readonly layer?: number;
    readonly isOff?: boolean;
    /** scripts by name, each with its own fields */
    readonly scripts?: Readonly<Record<string, ByteWriter>>;
    /** engine components: a class and the bytes after its GameObject */
    readonly parts?: ReadonlyArray<readonly [classId: number, data: ByteWriter]>;
    readonly children?: readonly FakeThing[];
}

export class FakeFile {
    private readonly objects: FakeObject[] = [];

    constructor(private readonly scripts: Scripts) {}

    object(classId: number, data: ByteWriter, script = -1): number {
        return this.objects.push({ classId, script, data: data.bytes() });
    }

    /** A GameObject with its transform and components, and those under it. */
    add(thing: FakeThing, parent = 0): number {
        const { name, at = [0, 0], depth = 0, scale = [1, 1], layer = 0, isOff = false } = thing;
        const { scripts = {}, parts = [], children = [] } = thing;
        /* its places first, since each names the others */
        const own = this.object(CLASS.gameObject, new ByteWriter());
        const transform = this.object(CLASS.transform, new ByteWriter());
        const components = [
            ...parts.map(([classId, data]) =>
                this.object(classId, new ByteWriter().ref(own).raw(data.bytes())),
            ),
            ...Object.entries(scripts).map(([script, fields]) =>
                this.object(
                    CLASS.monoBehaviour,
                    new ByteWriter().ref(own).i32(1).ref(1, 1).string('').raw(fields.bytes()),
                    this.scripts.numberOf(script),
                ),
            ),
        ];
        const under = children.map(child => this.add(child, transform) + 1);
        const all = [transform, ...components];
        const row = new ByteWriter().i32(all.length);
        all.forEach(id => row.ref(id));
        this.fill(
            own,
            row
                .i32(layer)
                .string(name)
                .i16(0)
                .u8(isOff ? 0 : 1),
        );
        const place = new ByteWriter().ref(own).f32(0, 0, 0, 1, ...at, depth, ...scale, 1);
        place.i32(under.length);
        under.forEach(id => place.ref(id));
        this.fill(transform, place.ref(parent));
        return own;
    }

    private fill(id: number, data: ByteWriter): void {
        const object = need(this.objects[id - 1], `no object ${id}`);
        this.objects[id - 1] = { ...object, data: data.bytes() };
    }

    build(): Uint8Array {
        const meta = new ByteWriter().cString('6000.0.0f1').i32(19).u8(0);
        /* one type an object: the reader doesn't mind */
        meta.i32(this.objects.length);
        for (const { classId, script } of this.objects)
            meta.i32(classId)
                .u8(0)
                .i16(script)
                .zeros(classId === CLASS.monoBehaviour ? 32 : 16);
        const data = new ByteWriter();
        meta.i32(this.objects.length);
        this.objects.forEach((object, i) => {
            /* the header is a multiple of four, so the table is as aligned here as in the file */
            meta.align()
                .i64(i + 1)
                .i64(data.length)
                .i32(object.data.length, i);
            data.raw(object.data).align();
        });
        meta.i32(this.scripts.files.length);
        this.scripts.files.forEach((file, i) =>
            meta
                .i32(file)
                .align()
                .i64(i + 1),
        );
        meta.i32(2);
        for (const file of [SCRIPTS_FILE, ENGINE_FILE]) meta.cString('').zeros(20).cString(file);
        const start = HEADER_BYTES + meta.length;
        const head = new ByteWriter().zeros(8).be32(FORMAT).zeros(4).zeros(4).be32(meta.length);
        return head
            .be64(start + data.length)
            .be64(start)
            .zeros(8)
            .raw(meta.bytes())
            .raw(data.bytes())
            .bytes();
    }
}

export class FakeFolder {
    readonly scripts = new Scripts();
    readonly resources = new FakeFile(this.scripts);
    private readonly scenes: Array<{ name: string; file: FakeFile }> = [];
    private readonly pixels = new ByteWriter();

    /** Bytes in the file beside `resources`, and where they are. */
    stream(bytes: Iterable<number>): { offset: number; size: number } {
        const offset = this.pixels.length;
        return { offset, size: this.pixels.raw(bytes).length - offset };
    }

    scene(name: string): FakeFile {
        const file = new FakeFile(this.scripts);
        this.scenes.push({ name, file });
        return file;
    }

    /** The files by their names in the game's data folder. */
    files(): Map<string, Uint8Array> {
        const paths = new ByteWriter().i32(this.scenes.length);
        this.scenes.forEach(({ name }) => paths.string(`Assets/Scenes/${name}.unity`));
        const managers = new FakeFile(this.scripts);
        managers.object(CLASS.buildSettings, paths);
        return new Map([
            ['globalgamemanagers', managers.build()],
            [SCRIPTS_FILE, this.scripts.file().build()],
            ['resources.assets', this.resources.build()],
            ...(this.pixels.length > 0
                ? [['resources.assets.resS', this.pixels.bytes()] as const]
                : []),
            ...this.scenes.map(({ file }, i) => [`level${i}`, file.build()] as const),
        ]);
    }

    inputs(): InputFile[] {
        return [...this.files()].map(([name, bytes]) => ({
            name: `made_up_Data/${name}`,
            size: bytes.length,
            read: (offset, length) => bytes.slice(offset, offset + length),
        }));
    }
}

/* what comes before a collider's trigger flag, less its GameObject */
const collider = (isTrigger: boolean) => {
    const w = new ByteWriter().i32(1).zeros(60 - 12 - 4);
    return w
        .u8(isTrigger ? 1 : 0)
        .zeros(11)
        .f32(0, 0);
};

/** A box this big round where its object stands. */
export const box = (width: number, height: number, isTrigger = false) =>
    [CLASS.boxCollider, collider(isTrigger).zeros(56).f32(width, height)] as const;

export const polygon = (...paths: ReadonlyArray<readonly Point[]>) => {
    const w = collider(false).zeros(56).i32(paths.length);
    for (const path of paths) {
        w.i32(path.length);
        path.forEach(p => w.f32(...p));
    }
    return [CLASS.polygonCollider, w] as const;
};

export const edge = (...points: readonly Point[]) => {
    const w = collider(false).f32(0).i32(points.length);
    points.forEach(p => w.f32(...p));
    return [CLASS.edgeCollider, w] as const;
};

/** Where a made-up sprite's pixels are. */
export interface FakePlace {
    /** a texture, by its id in the same file */
    readonly texture: number;
    readonly from: Point;
    /** `SpriteSettings`: how the packer turned it */
    readonly turn?: number;
}
const settings = (turn = 0): number => 65 | (turn << 2);

/** What an atlas knows a made-up sprite by. */
const spriteKey = (number: number): Uint8Array => new ByteWriter().i32(number).zeros(20).bytes();

/** A sprite this big, whose drawing fills `drawn` of it from its bottom left: a triangle, its right
 * angle there. Its pixels are at `place`, or where the atlas has its number. */
export function sprite(
    name: string,
    [width, height]: Point,
    drawn: Point = [1, 1],
    pixels: FakePlace | { readonly atlas: number; readonly key: number } | null = null,
): ByteWriter {
    const inAtlas = pixels && 'atlas' in pixels ? pixels : { atlas: 0, key: 0 };
    const place = pixels && 'texture' in pixels ? pixels : { texture: 0, from: [0, 0] as const };
    const size = [width * SPRITE_PIXELS, height * SPRITE_PIXELS] as const;
    const w = new ByteWriter()
        .string(name)
        .zeros(8)
        .f32(...size);
    w.zeros(24).f32(SPRITE_PIXELS, 0.5, 0.5).i32(0).i32(0).raw(spriteKey(inAtlas.key)).i32(0);
    w.ref(inAtlas.atlas).ref(place.texture).ref(0).i32(0).i32(0);
    w.i32(6).i16(0).i16(1).i16(2).align();
    w.i32(3).i32(0).i32(36);
    const [right, top] = [(drawn[0] - 0.5) * width, (drawn[1] - 0.5) * height];
    w.f32(-width / 2, -height / 2, 0, right, -height / 2, 0, -width / 2, top, 0);
    return w
        .i32(0)
        .f32(...place.from, ...size, 0, 0)
        .zeros(8)
        .i32(settings(place.turn));
}
/** a made-up sprite's pixels to one of the game's units */
export const SPRITE_PIXELS = 10;

/** An atlas: each row the number a sprite goes by, how big it is and where it is. */
export function atlas(
    rows: ReadonlyArray<FakePlace & { readonly key: number; readonly size: Point }>,
): ByteWriter {
    const w = new ByteWriter().string('an atlas').i32(1).ref(1).i32(1).string('a sprite');
    w.i32(rows.length);
    for (const { key, texture, from, size, turn } of rows)
        w.raw(spriteKey(key))
            .ref(texture)
            .ref(0)
            .f32(...from, ...size, 0, 0)
            .zeros(24)
            .f32(1)
            .i32(settings(turn))
            .i32(0);
    return w;
}

/** A texture whose pixels are in the folder's stream (`FakeFolder.stream`). */
export const texture = (
    [width, height]: Point,
    format: number,
    { offset, size }: { readonly offset: number; readonly size: number },
    file = 'resources.assets.resS',
): ByteWriter =>
    new ByteWriter()
        .string('a texture')
        .zeros(4)
        .i32(width, height, size, 0, format, 1, 0, 0, 0, 0)
        .zeros(40)
        .i32(0, 0)
        .i64(offset)
        .i32(size)
        .string(`archive:/${file}`);

export interface FakeLook {
    /** a material, by its id in the same file */
    readonly material?: number;
    readonly colour?: readonly [number, number, number, number];
    readonly isAcross?: boolean;
    readonly layer?: number;
    readonly isOff?: boolean;
}

/** What draws that sprite. */
export function renderer(spriteId: number, look: FakeLook = {}) {
    const { material, colour = [1, 1, 1, 1], isAcross = false, layer = 0, isOff } = look;
    const w = new ByteWriter().u8(isOff ? 0 : 1).zeros(28 - 12 - 1 + 44);
    if (material === undefined) w.i32(0);
    else w.i32(1).ref(material);
    w.zeros(44).i16(layer).i16(0).ref(spriteId);
    return [CLASS.spriteRenderer, w.f32(...colour).raw([isAcross ? 1 : 0, 0])] as const;
}
