import { Bytes, type MonoAnswer, type MonoFound, type MonoQuery } from '@mabelguide/sdk';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { LIST } from './objects.js';
import { need } from './need.js';

/*
 * A made-up running Mono game: objects of the classes a query names, their fields at places picked
 * here (none a game's, so nothing passes by knowing them). A read of anywhere else fails.
 */

const POINTER = 8;
/* apart enough for the widest field, and off a pointer's own size so a mix-up shows */
const FIELD_SPACE = 12;
const FIRST_FIELD = 40;
const OBJECTS = { stringLength: 12, stringChars: 18, arrayLength: 20, arrayItems: 36 };
/* 'Z's: a text read too long shows */
const AFTER_TEXT = new Uint8Array(128).fill(0x5a);
const STATICS = 0x5000n;
const STATICS_SPACE = 0x100;
const HEAP = 0x1_0000n;
const MEMORY_BYTES = 1024 * 1024;

export type Value = bigint | number | boolean;

/* one class asked for under several keys is one object, its fields in one row */
function rowsOf(query: MonoQuery): Map<string, string[]> {
    const rows = new Map<string, string[]>();
    for (const { name, fields = [] } of Object.values(query)) {
        const row = rows.get(name) ?? [];
        row.push(...fields.filter(f => !row.includes(f)));
        rows.set(name, row);
    }
    return rows;
}

const layoutOf = (query: MonoQuery, rows: ReadonlyMap<string, string[]>): MonoFound => ({
    kind: 'found',
    classes: Object.fromEntries(
        Object.entries(query).map(([key, { name, fields = [], statics = [] }], n) => [
            key,
            {
                fields: Object.fromEntries(
                    fields.map(f => [
                        f,
                        FIRST_FIELD + need(rows.get(name), name).indexOf(f) * FIELD_SPACE,
                    ]),
                ),
                statics: Object.fromEntries(
                    statics.map((f, i) => [f, STATICS + BigInt(n * STATICS_SPACE + i * POINTER)]),
                ),
            },
        ]),
    ),
    objects: OBJECTS,
});

export class FakeMemory {
    readonly found: MonoFound;
    answer: MonoAnswer;
    refreshes = 0;
    /** an address that can't be read now */
    unreadable: bigint | null = null;
    /** the addresses read */
    readonly reads: bigint[] = [];
    readonly said: string[] = [];
    /** where each text is */
    readonly texts = new Set<bigint>();
    private readonly bytes = new Uint8Array(MEMORY_BYTES);
    /* 1 where something is */
    private readonly there = new Uint8Array(MEMORY_BYTES);
    private next = HEAP;
    private readonly rows: ReadonlyMap<string, string[]>;

    constructor(
        private readonly query: MonoQuery,
        private readonly buildId: string,
    ) {
        this.rows = rowsOf(query);
        this.found = layoutOf(query, this.rows);
        this.answer = this.found;
        for (const { statics } of Object.values(this.found.classes))
            for (const at of Object.values(statics)) this.write(at, 0n);
    }

    get memory(): GameMemory {
        const read = (at: bigint, length: number) => this.read(at, length);
        return {
            buildId: this.buildId,
            commandLine: [],
            moduleBase: 0n,
            read,
            readMany: (addresses, length) => addresses.map(at => read(at, length)),
            mono: { find: () => this.answer },
            log: line => this.said.push(line),
            isValidRange: () => true,
            resolveSymbol: () => null,
            refreshMappings: () => {
                this.refreshes++;
            },
        };
    }

    private read(at: bigint, length: number): Bytes | null {
        this.reads.push(at);
        const from = Number(at);
        if (at === this.unreadable || from + length > MEMORY_BYTES) return null;
        if (this.there.subarray(from, from + length).includes(0)) return null;
        return new Bytes(this.bytes.slice(from, from + length));
    }

    private put(at: bigint, bytes: Uint8Array): void {
        this.bytes.set(bytes, Number(at));
        this.there.fill(1, Number(at), Number(at) + bytes.length);
    }

    write(at: bigint, value: Value): void {
        const view = new DataView(new ArrayBuffer(POINTER));
        let length = POINTER;
        if (typeof value === 'bigint') view.setBigUint64(0, value, true);
        else if (typeof value === 'number') [length] = [4, view.setInt32(0, value, true)];
        else [length] = [1, view.setUint8(0, value ? 1 : 0)];
        this.put(at, new Uint8Array(view.buffer, 0, length));
    }

    private alloc(length: number): bigint {
        const at = this.next;
        this.put(at, new Uint8Array(length));
        /* a gap no object fills: reading past one is seen */
        this.next += BigInt(length + 16 - (length % 8));
        return at;
    }

    fieldAt(object: bigint, key: string, field: string): bigint {
        return (
            object + BigInt(need(this.found.classes[key]?.fields[field], `${key} has no ${field}`))
        );
    }
    set(object: bigint, key: string, field: string, value: Value): void {
        this.write(this.fieldAt(object, key, field), value);
    }
    setStatic(key: string, name: string, value: bigint): void {
        this.write(
            need(this.found.classes[key]?.statics[name], `${key} has no static ${name}`),
            value,
        );
    }

    object(key: string, values: Readonly<Record<string, Value>>): bigint {
        const count = need(this.rows.get(this.query[key]?.name ?? ''), `no class ${key}`).length;
        const at = this.alloc(FIRST_FIELD + FIELD_SPACE * count);
        for (const [field, value] of Object.entries(values)) this.set(at, key, field, value);
        return at;
    }

    /** With other things after it, as in a real heap; or the last thing in one. */
    text(value: string, isLast = false): bigint {
        const length = OBJECTS.stringChars + value.length * 2;
        const at = this.alloc(isLast ? length : length + AFTER_TEXT.length);
        if (!isLast) this.put(at + BigInt(length), AFTER_TEXT);
        this.rewriteText(at, value);
        this.texts.add(at);
        return at;
    }
    /** Another text where one was, no longer than it: the game freed that one and used its place. */
    rewriteText(at: bigint, value: string): void {
        this.setLength(at, value.length);
        [...value].forEach((c, i) => {
            const code = c.charCodeAt(0);
            this.put(
                at + BigInt(OBJECTS.stringChars + i * 2),
                Uint8Array.of(code & 0xff, code >> 8),
            );
        });
    }
    setLength(text: bigint, length: number): void {
        this.write(text + BigInt(OBJECTS.stringLength), length);
    }

    /** A list keeps room for more than it holds. */
    list(objects: readonly bigint[]): bigint {
        const items = this.alloc(OBJECTS.arrayItems + (objects.length + 1) * POINTER);
        objects.forEach((o, i) => this.write(items + BigInt(OBJECTS.arrayItems + i * POINTER), o));
        return this.object(LIST, { _items: items, _size: objects.length });
    }

    /** Another object in a list's place, as the game puts one there. */
    setItem(list: bigint, n: number, object: bigint): void {
        const at = this.fieldAt(list, LIST, '_items');
        const items = new DataView(this.bytes.buffer).getBigUint64(Number(at), true);
        this.write(items + BigInt(OBJECTS.arrayItems + n * POINTER), object);
    }

    /** An array of `Vector2`. */
    points(...points: ReadonlyArray<readonly [number, number]>): bigint {
        const at = this.alloc(OBJECTS.arrayItems + points.length * 8);
        this.write(at + BigInt(OBJECTS.arrayLength), points.length);
        const flat = Float32Array.from(points.flat());
        this.put(at + BigInt(OBJECTS.arrayItems), new Uint8Array(flat.buffer));
        return at;
    }
}
