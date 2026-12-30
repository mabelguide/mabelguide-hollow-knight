import { guard } from '@mabelguide/sdk';
import { ByteReader, type ObjectRef } from './byte-reader.js';
import { need } from './need.js';

/*
 * One of a Unity 6 player's loose files (a scene's `level12`, `resources.assets`): its object
 * table, and the script each MonoBehaviour runs. Format 22 without type trees.
 */

const FORMAT = 22;
const HEADER_BYTES = 48;
/* after the format and the old 32-bit places: which way round the numbers are, padded */
const ENDIAN_AT = 16;
const HASH_BYTES = 16;
const NO_SCRIPT = -1;

export const CLASS = {
    gameObject: 1,
    transform: 4,
    texture: 28,
    polygonCollider: 60,
    boxCollider: 61,
    edgeCollider: 68,
    monoBehaviour: 114,
    monoScript: 115,
    buildSettings: 141,
    spriteRenderer: 212,
    sprite: 213,
    rectTransform: 224,
    spriteAtlas: 687078895,
} as const;

interface TypeRow {
    readonly classId: number;
    readonly scriptIndex: number;
}
interface ObjectRow {
    readonly offset: number;
    readonly size: number;
    readonly type: TypeRow;
}

/** The game's files, by the name they have on the disc. */
export interface FileStore {
    sizeOf(name: string): number;
    read(name: string, offset: number, length: number): Uint8Array;
}

export class SerializedFile {
    private readonly dataStart: number;
    private readonly objects = new Map<number, ObjectRow>();
    private readonly byClass = new Map<number, number[]>();
    private readonly scripts: ObjectRef[] = [];
    /** the files its references name, by number less one */
    private readonly externals: string[] = [];
    private readonly whole: Uint8Array | undefined;

    constructor(
        private readonly files: FileStore,
        readonly name: string,
        /** a scene's objects are all wanted, so its file is read once */
        isWhole = false,
    ) {
        this.whole = isWhole ? files.read(name, 0, files.sizeOf(name)) : undefined;
        const head = new ByteReader(this.bytes(0, HEADER_BYTES));
        head.skip(8);
        const format = head.beU32();
        guard(format === FORMAT, () => `${name}: serialized format ${format}, not ${FORMAT}`);
        head.at = ENDIAN_AT;
        guard(head.u8() === 0, () => `${name}: its numbers are the other way round`);
        head.skip(3);
        const metadataBytes = head.beU32();
        head.beU64();
        this.dataStart = head.beU64();
        const r = new ByteReader(this.bytes(0, HEADER_BYTES + metadataBytes), HEADER_BYTES);
        r.cString();
        r.i32();
        guard(!r.bool(), () => `${name}: has a type tree, which a player's file doesn't`);
        this.readObjects(r, readTypes(r));
        for (let n = r.i32(); n > 0; n--) {
            const file = r.i32();
            r.align();
            this.scripts.push({ file, id: r.i64() });
        }
        for (let n = r.i32(); n > 0; n--) {
            r.cString();
            r.skip(HASH_BYTES + 4);
            this.externals.push(r.cString());
        }
    }

    private bytes(offset: number, length: number): Uint8Array {
        return this.whole
            ? this.whole.subarray(offset, offset + length)
            : this.files.read(this.name, offset, length);
    }

    private readObjects(r: ByteReader, types: readonly TypeRow[]): void {
        for (let n = r.i32(); n > 0; n--) {
            r.align();
            const id = r.i64();
            const offset = r.i64();
            const size = r.u32();
            const type = need(types[r.i32()], () => `${this.name}: object ${id} has no type`);
            this.objects.set(id, { offset, size, type });
            const like = this.byClass.get(type.classId);
            if (like) like.push(id);
            else this.byClass.set(type.classId, [id]);
        }
    }

    has(id: number): boolean {
        return this.objects.has(id);
    }
    idsOf(classId: number): readonly number[] {
        return this.byClass.get(classId) ?? [];
    }
    /** The one object of its class. */
    onlyOf(classId: number): number {
        const [id, second] = this.idsOf(classId);
        guard(
            id !== undefined && second === undefined,
            `${this.name}: not one of class ${classId}`,
        );
        return id;
    }
    classOf(id: number): number {
        return this.row(id).type.classId;
    }
    reader(id: number): ByteReader {
        const { offset, size } = this.row(id);
        return new ByteReader(this.bytes(this.dataStart + offset, size));
    }
    /** Where in its file an object starts. */
    startOf(id: number): number {
        return this.dataStart + this.row(id).offset;
    }
    /** The script a MonoBehaviour runs, or null where the developers deleted it (Unity keeps the
     * component, as "missing script"). */
    scriptOf(id: number): ObjectRef | null {
        const index = this.row(id).type.scriptIndex;
        if (index === NO_SCRIPT) return null;
        return need(this.scripts[index], () => `${this.name}: ${id} runs no script`);
    }
    /** The name of the file a reference points into. */
    fileName(ref: ObjectRef): string {
        if (ref.file === 0) return this.name;
        return need(this.externals[ref.file - 1], () => `${this.name}: names no file ${ref.file}`);
    }

    private row(id: number): ObjectRow {
        return need(this.objects.get(id), () => `${this.name}: no object ${id}`);
    }
}

function readTypes(r: ByteReader): TypeRow[] {
    return Array.from({ length: r.i32() }, () => {
        const classId = r.i32();
        r.bool();
        const scriptIndex = r.i16();
        r.skip(classId === CLASS.monoBehaviour ? 2 * HASH_BYTES : HASH_BYTES);
        return { classId, scriptIndex };
    });
}
