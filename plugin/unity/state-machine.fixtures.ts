import { ByteWriter } from './game.fixtures.js';

/* A made-up PlayMaker state machine, written field by field as `state-machine.ts` reads it. */

export type FakeValue =
    | { readonly text: string }
    | { readonly event: string }
    | { readonly flag: boolean }
    | { readonly count: number }
    /** a GameObject of the same file; 0 is none */
    | { readonly object: number }
    | { readonly owner: true }
    /** a variable of the machine's own, by name and by what kind it is */
    | { readonly flagNamed: string }
    | { readonly objectNamed: string };

export interface FakeAction {
    readonly name: string;
    readonly isOff?: boolean;
    readonly given?: Readonly<Record<string, FakeValue>>;
}

export interface FakeMachine {
    readonly name?: string;
    readonly start?: string;
    readonly states: ReadonlyArray<{
        readonly name: string;
        readonly actions?: readonly FakeAction[];
        readonly ways?: Readonly<Record<string, string>>;
    }>;
    readonly globalWays?: Readonly<Record<string, string>>;
    readonly flags?: Readonly<Record<string, boolean>>;
    readonly objects?: Readonly<Record<string, number>>;
    /** numbers and flags packed into bytes, as a machine made with an older editor has them */
    readonly isOld?: boolean;
}

/* `ParamDataType` */
const KIND = { text: 18, flag: 17, count: 16, object: 19, owner: 20, event: 23 };

const flag = (w: ByteWriter, on: boolean) => w.i32(on ? 1 : 0);
const variable = (w: ByteWriter, named = '') => {
    flag(w, named !== '')
        .string(named)
        .string('');
    return w.i32(0, 0);
};
const listOf = <T>(w: ByteWriter, all: readonly T[], write: (one: T) => void) => {
    w.i32(all.length);
    all.forEach(write);
};

function writeWays(w: ByteWriter, ways: Readonly<Record<string, string>> = {}): void {
    listOf(w, Object.entries(ways), ([event, to]) =>
        w.string(event).i32(0, 0).string(to).i32(0, 0, 0),
    );
}

class Actions {
    private readonly texts: string[] = [];
    private readonly events: string[] = [];
    private readonly flags: FakeValue[] = [];
    private readonly counts: number[] = [];
    private readonly objects: FakeValue[] = [];
    private readonly owners: boolean[] = [];
    private readonly bytes = new ByteWriter();
    private readonly params: Array<{ kind: number; name: string; at: number; size: number }> = [];

    constructor(
        private readonly actions: readonly FakeAction[],
        private readonly isOld: boolean,
    ) {}

    private keep<T>(list: T[], value: T): { at: number; size: number } {
        return { at: list.push(value) - 1, size: 0 };
    }

    private pack(write: (w: ByteWriter) => ByteWriter): { at: number; size: number } {
        const at = this.bytes.length;
        return { at, size: write(this.bytes).length - at };
    }

    private place(value: FakeValue): { kind: number; at: number; size: number } {
        if ('text' in value) return { kind: KIND.text, ...this.keep(this.texts, value.text) };
        if ('event' in value) {
            const own = new TextEncoder().encode(value.event);
            const at = this.isOld
                ? this.pack(w => w.raw(own))
                : this.keep(this.events, value.event);
            return { kind: KIND.event, ...at };
        }
        if ('flag' in value || 'flagNamed' in value) {
            const name = 'flagNamed' in value ? new TextEncoder().encode(value.flagNamed) : [];
            const on = 'flag' in value && value.flag ? 1 : 0;
            const at = this.isOld
                ? this.pack(w => w.raw([on, 'flagNamed' in value ? 1 : 0]).raw(name))
                : this.keep(this.flags, value);
            return { kind: KIND.flag, ...at };
        }
        if ('count' in value) {
            const at = this.isOld
                ? this.pack(w => w.i32(value.count).u8(0))
                : this.keep(this.counts, value.count);
            return { kind: KIND.count, ...at };
        }
        if ('owner' in value) return { kind: KIND.owner, ...this.keep(this.owners, true) };
        return { kind: KIND.object, ...this.keep(this.objects, value) };
    }

    write(w: ByteWriter): void {
        const starts = this.actions.map(({ given = {} }) => {
            const start = this.params.length;
            for (const [name, value] of Object.entries(given))
                this.params.push({ name, ...this.place(value) });
            return start;
        });
        const none = (count: number) => w.zeros(4 * count);
        listOf(w, this.actions, ({ name }) => w.string(`HutongGames.PlayMaker.Actions.${name}`));
        none(1);
        w.i32(this.actions.length)
            .raw(this.actions.map(a => (a.isOff ? 0 : 1)))
            .align();
        none(1);
        listOf(w, starts, start => w.i32(start));
        none(2);
        listOf(w, this.objects, value =>
            variable(w, 'objectNamed' in value ? value.objectNamed : '').ref(
                'object' in value ? value.object : 0,
            ),
        );
        listOf(w, this.owners, () => variable(w.i32(0)).ref(0));
        /* curves, calls, templates, targets, properties, layouts */
        none(6);
        listOf(w, this.texts, text => variable(w).string(text));
        /* objects, any, arrays, enums, floats */
        none(5);
        listOf(w, this.counts, count => variable(w).i32(count));
        listOf(w, this.flags, value =>
            flag(
                variable(w, 'flagNamed' in value ? value.flagNamed : ''),
                'flag' in value && value.flag,
            ),
        );
        /* vectors, colours and turns */
        none(5);
        listOf(w, this.events, event => w.string(event));
        w.i32(this.bytes.length).raw(this.bytes.bytes()).align();
        none(4);
        listOf(w, this.params, p => w.i32(p.kind));
        listOf(w, this.params, p => w.string(p.name));
        listOf(w, this.params, p => w.i32(p.at));
        listOf(w, this.params, p => w.i32(p.size));
    }
}

/** A `PlayMakerFSM`'s own fields. */
export function stateMachine(machine: FakeMachine): ByteWriter {
    const { name = 'a machine', states, start = states[0]?.name ?? '', isOld = false } = machine;
    const { globalWays, flags = {}, objects = {} } = machine;
    const w = new ByteWriter().i32(1).ref(0).string(name).string(start);
    listOf(w, states, state => {
        w.string(state.name).string('').zeros(20).i32(0, 0, 0);
        writeWays(w, state.ways);
        new Actions(state.actions ?? [], isOld).write(w);
    });
    w.i32(0);
    writeWays(w, globalWays);
    /* floats, counts, flags, texts, vectors, colours and turns, objects, the rest */
    w.zeros(8);
    listOf(w, Object.entries(flags), ([own, on]) =>
        flag(w.i32(0).string(own).string('').i32(0, 0), on),
    );
    w.zeros(4 * 6);
    listOf(w, Object.entries(objects), ([own, id]) =>
        w.i32(0).string(own).string('').i32(0, 0).ref(id),
    );
    w.zeros(4 * 5);
    w.zeros(4 * 2);
    w.string('').string('').i32(0, 0).string('').string('').zeros(16);
    return w
        .i32(0)
        .zeros(16)
        .string('')
        .zeros(26 * 4 + 12)
        .i32(0);
}
