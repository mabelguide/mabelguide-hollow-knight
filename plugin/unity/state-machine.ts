import { guard } from '@mabelguide/sdk';
import { ByteReader, utf8, type ObjectRef } from './byte-reader.js';
import { fieldsOf } from './game-files.js';
import type { SerializedFile } from './serialized-file.js';

/*
 * A PlayMaker state machine as a scene has it (`PlayMakerFSM`): its states, what each does on
 * entering, and where each event leads. The fields follow `PlayMaker.dll`'s own classes, in order:
 * a machine read wrong doesn't end at its object's last byte, which is refused.
 */

export type Value = string | number | boolean | ObjectRef | null;

/** What an action is given: a value of its own, or one of the machine's variables by name. */
export interface Param {
    readonly value: Value;
    readonly variable: string | null;
    /** the machine's own object, for an action that takes one */
    readonly isOwner: boolean;
}

export interface Action {
    readonly name: string;
    readonly params: ReadonlyMap<string, Param>;
}

export interface State {
    readonly name: string;
    readonly actions: readonly Action[];
    /** event to state */
    readonly ways: ReadonlyMap<string, string>;
}

export interface StateMachine {
    readonly name: string;
    readonly start: string;
    readonly states: ReadonlyMap<string, State>;
    readonly globalWays: ReadonlyMap<string, string>;
    /** its variables as it starts */
    readonly variables: ReadonlyMap<string, Value>;
}

/* the order its lists of parameters are kept in by number: `ParamDataType` */
const KIND = {
    boolean: 1,
    string: 3,
    fsmFloat: 15,
    fsmInt: 16,
    fsmBool: 17,
    fsmString: 18,
    fsmGameObject: 19,
    fsmOwnerDefault: 20,
    fsmEvent: 23,
} as const;

const flag = (r: ByteReader): boolean => {
    const on = r.bool();
    r.align();
    return on;
};
function listOf<T>(r: ByteReader, read: (r: ByteReader) => T): T[] {
    return Array.from({ length: r.i32() }, () => read(r));
}
function skipList(r: ByteReader, bytesEach: number): void {
    r.skip(r.i32() * bytesEach);
    r.align();
}
const text = (r: ByteReader): string => r.string();
const number = (r: ByteReader): number => r.i32();

interface Variable {
    readonly name: string;
    readonly param: Param;
}

function variable(r: ByteReader, value: (r: ByteReader) => Value): Variable {
    const usesVariable = flag(r);
    const name = r.string();
    skipText(r);
    flag(r);
    flag(r);
    const own = value(r);
    return {
        name,
        param: { value: own, variable: usesVariable ? name : null, isOwner: false },
    };
}
/* a tooltip can be long: its text is not wanted */
function skipText(r: ByteReader): void {
    r.skip(r.i32());
    r.align();
}
const words =
    (count: number) =>
    (r: ByteReader): Value => {
        r.skip(4 * count);
        return null;
    };
const aFloat = (r: ByteReader) => variable(r, x => x.f32());
const anInt = (r: ByteReader) => variable(r, x => x.i32());
const aBool = (r: ByteReader) => variable(r, flag);
const aString = (r: ByteReader) => variable(r, text);
const aGameObject = (r: ByteReader) => variable(r, x => x.ref());
const aVector2 = (r: ByteReader) => variable(r, words(2));
const aVector3 = (r: ByteReader) => variable(r, words(3));
/* a colour, a rectangle or a turn */
const aFour = (r: ByteReader) => variable(r, words(4));
const anObject = (r: ByteReader) =>
    variable(r, x => {
        skipText(x);
        return x.ref();
    });
const anEnum = (r: ByteReader) =>
    variable(r, x => {
        skipText(x);
        return x.i32();
    });
const REF_BYTES = 12;
function skipArrayValues(r: ByteReader): Value {
    r.i32();
    skipText(r);
    skipList(r, 4);
    skipList(r, 4);
    skipList(r, 1);
    listOf(r, skipText);
    skipList(r, 16);
    skipList(r, REF_BYTES);
    return null;
}
const anArray = (r: ByteReader) => variable(r, skipArrayValues);

function ownerDefault(r: ByteReader): Param {
    const isOwner = r.i32() === 0;
    const { param } = aGameObject(r);
    return isOwner ? { value: null, variable: null, isOwner } : param;
}

const KEY_BYTES = 28;
function skipCurve(r: ByteReader): void {
    r.skip(r.i32() * KEY_BYTES + 3 * 4);
}

function skipCall(r: ByteReader): void {
    skipText(r);
    skipText(r);
    [aBool, aFloat, anInt, aGameObject, anObject, aString, aVector2, aVector3].forEach(f => f(r));
    [aFour, aFour, anObject, anObject, aFour, anEnum, anArray].forEach(f => f(r));
}

/* FsmVar */
function skipVar(r: ByteReader): void {
    skipText(r);
    skipText(r);
    flag(r);
    r.skip(3 * 4);
    flag(r);
    skipText(r);
    r.skip(16 + REF_BYTES);
    anArray(r);
}

function skipTemplate(r: ByteReader): void {
    r.skip(REF_BYTES);
    listOf(r, x => {
        variable(x, () => null);
        skipVar(x);
        flag(x);
    });
}

function skipEventTarget(r: ByteReader): void {
    r.i32();
    aBool(r);
    ownerDefault(r);
    aString(r);
    aBool(r);
    r.skip(REF_BYTES);
}

function skipProperty(r: ByteReader): void {
    anObject(r);
    skipText(r);
    skipText(r);
    [aBool, aFloat, anInt, aGameObject, aString, aVector2, aVector3].forEach(f => f(r));
    [aFour, aFour, anObject, anObject, anObject, aFour, anEnum, anArray].forEach(f => f(r));
    flag(r);
}

function skipLayout(r: ByteReader): void {
    r.i32();
    aFloat(r);
    aBool(r);
}

/* a number or a flag, whether it is a variable, and that one's name; an event is only its name */
function inBytes(all: Uint8Array, kind: number, at: number, size: number): Param | undefined {
    if (kind === KIND.boolean) return own(all[at] === 1);
    if (kind === KIND.fsmEvent || kind === KIND.string)
        return own(utf8(all.subarray(at, at + size)));
    const width = kind === KIND.fsmBool ? 1 : 4;
    const isNumber = kind === KIND.fsmInt || kind === KIND.fsmFloat;
    if (!isNumber && kind !== KIND.fsmBool) return undefined;
    const r = new ByteReader(all, at);
    const value = kind === KIND.fsmBool ? r.bool() : kind === KIND.fsmInt ? r.i32() : r.f32();
    const isVariable = r.bool();
    const name = utf8(all.subarray(at + width + 1, at + size));
    return { value, variable: isVariable ? name : null, isOwner: false };
}
const own = (value: Value): Param => ({ value, variable: null, isOwner: false });

const paramsOf = (r: ByteReader, read: (r: ByteReader) => Variable): Param[] =>
    listOf(r, read).map(v => v.param);

/* ActionData: the actions' parameters are kept apart, by kind */
function readActions(r: ByteReader): Action[] {
    const names = listOf(r, text);
    listOf(r, skipText);
    const enabled = r.take(r.i32());
    r.align();
    skipList(r, 1);
    const starts = listOf(r, number);
    skipList(r, 4);
    skipList(r, REF_BYTES);
    const byKind = new Map<number, readonly Param[]>();
    byKind.set(KIND.fsmGameObject, paramsOf(r, aGameObject));
    byKind.set(KIND.fsmOwnerDefault, listOf(r, ownerDefault));
    [skipCurve, skipCall, skipTemplate, skipEventTarget, skipProperty, skipLayout].forEach(skip =>
        listOf(r, skip),
    );
    byKind.set(KIND.fsmString, paramsOf(r, aString));
    listOf(r, anObject);
    listOf(r, skipVar);
    listOf(r, anArray);
    listOf(r, anEnum);
    byKind.set(KIND.fsmFloat, paramsOf(r, aFloat));
    byKind.set(KIND.fsmInt, paramsOf(r, anInt));
    byKind.set(KIND.fsmBool, paramsOf(r, aBool));
    [aVector2, aVector3, aFour, aFour, aFour].forEach(read => listOf(r, read));
    const plain = listOf(r, text).map((value): Param => ({
        value,
        variable: null,
        isOwner: false,
    }));
    byKind.set(KIND.string, plain);
    byKind.set(KIND.fsmEvent, plain);
    const bytes = r.take(r.i32());
    r.align();
    skipList(r, 4);
    listOf(r, skipText);
    skipList(r, 4);
    listOf(r, skipText);
    const kinds = listOf(r, number);
    const paramNames = listOf(r, text);
    const places = listOf(r, number);
    const sizes = listOf(r, number);
    const paramAt = (i: number): Param | undefined => {
        const [kind = -1, place = -1] = [kinds[i], places[i]];
        /* the older of its two forms has these in the bytes, and its lists are empty */
        return byKind.get(kind)?.[place] ?? inBytes(bytes, kind, place, sizes[i] ?? 0);
    };
    return names.flatMap((name, n) => {
        if (enabled[n] !== 1) return [];
        const params = new Map<string, Param>();
        const [from = 0, to = kinds.length] = [starts[n], starts[n + 1]];
        for (let i = from; i < to; i++) {
            const param = paramAt(i);
            /* an array's parts have no name of their own */
            const key = paramNames[i] || `${i - from}`;
            if (param) params.set(key, param);
        }
        return [{ name: name.split('.').at(-1) ?? name, params }];
    });
}

function skipEvent(r: ByteReader): void {
    skipText(r);
    r.skip(2 * 4);
}

/* each: its event, where it leads, and how the editor draws it */
function readWays(r: ByteReader): Map<string, string> {
    return new Map(
        listOf(r, x => {
            const event = x.string();
            flag(x);
            flag(x);
            const to = x.string();
            x.skip(3 * 4);
            return [event, to] as const;
        }),
    );
}

const RECTANGLE_BYTES = 16;
function readState(r: ByteReader): State {
    const name = r.string();
    skipText(r);
    /* its colour, padded, and where the editor draws it */
    r.skip(4 + RECTANGLE_BYTES);
    flag(r);
    flag(r);
    flag(r);
    return { name, ways: readWays(r), actions: readActions(r) };
}

function readVariables(r: ByteReader): Map<string, Value> {
    const all = [aFloat, anInt, aBool, aString, aVector2, aVector3, aFour, aFour, aFour]
        .concat([aGameObject, anObject, anObject, anObject, anArray, anEnum])
        .flatMap(read => listOf(r, read));
    listOf(r, skipText);
    skipList(r, 4);
    return new Map(all.map(v => [v.name, v.param.value]));
}

/* after its last named field: what it listens to, a padded flag each but for one word of flags */
const LISTENS_BYTES = 26 * 4;

export function readStateMachine(file: SerializedFile, id: number): StateMachine {
    const r = fieldsOf(file, id);
    r.i32();
    r.skip(REF_BYTES);
    const name = r.string();
    const start = r.string();
    const states = listOf(r, readState);
    listOf(r, skipEvent);
    const globalWays = readWays(r);
    const variables = readVariables(r);
    skipText(r);
    skipText(r);
    flag(r);
    r.i32();
    skipText(r);
    skipText(r);
    r.skip(4 * 4);
    listOf(r, skipEvent);
    r.skip(3 * 4 + 4);
    skipText(r);
    r.skip(LISTENS_BYTES);
    r.skip(REF_BYTES);
    flag(r);
    guard(r.at === r.bytes.length, () => `${name}: ${r.bytes.length - r.at} bytes left over`);
    return { name, start, states: new Map(states.map(s => [s.name, s])), globalWays, variables };
}
