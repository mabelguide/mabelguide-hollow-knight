import { fieldsOf, type UnityGame } from '../unity/game-files.js';
import type { Scene } from '../unity/scene.js';
import {
    readStateMachine,
    type Action,
    type StateMachine,
    type Value,
} from '../unity/state-machine.js';
import { CLASS } from '../unity/serialized-file.js';

/*
 * What of a room is there on a new save, and what of that the game takes away later: its scene says
 * so itself. A script switches its object by a word of the save; a state machine asks the save as the
 * room loads and switches things on and off. Each is followed twice: as on a save where nothing has
 * happened, and as on one where everything has. No name of a thing decides anything.
 */

export interface FirstLook {
    /** the GameObjects switched on when the room loads on a new save, by themselves alone */
    isOn(gameObject: number): boolean;
    /** switched on only once the save says something */
    readonly comes: ReadonlySet<number>;
    /** there, until the player takes, breaks or beats that very thing */
    readonly goes: ReadonlySet<number>;
    /** there, until the story moves on */
    readonly passes: ReadonlySet<number>;
    /** what is there and fades away as the player comes to it, and the name the save remembers that by:
     * null for one it doesn't */
    readonly covers: ReadonlyMap<number, string | null>;
    /** what fades in only as the player comes */
    readonly faded: ReadonlySet<number>;
}

const MACHINE = 'PlayMakerFSM';
const OFF_ONCE_TRUE = 'DeactivateIfPlayerdataTrue';
const OFF_UNTIL_TRUE = 'DeactivateIfPlayerdataFalse';
/* what the save remembers each of by itself: once true, or used up, it is changed for good */
const YES_OR_NO = 'PersistentBoolItem';
const REMEMBERED = new Set([YES_OR_NO, 'PersistentIntItem']);
const WANTED = new Set([MACHINE, OFF_ONCE_TRUE, OFF_UNTIL_TRUE, ...REMEMBERED]);
/* the words of the save that are true from the start; the rest are false, and its counts 0 */
const TRUE_AT_FIRST = new Set(['openedTown', 'isFirstGame', 'mapDirtmouth', 'cityLift2']);
/* a remembered thing's machine is told so in this variable of its own */
const TOLD = 'Activated';

type Save = 'new' | 'told' | 'done';
type Switched = Map<number, boolean>;

export function firstLook(game: UnityGame, scene: Scene): FirstLook {
    const { file } = scene;
    const machines: Array<{ readonly owner: number; readonly machine: StateMachine }> = [];
    const [remembered, recorded] = [new Set<number>(), new Set<number>()];
    const words: Array<{ owner: number; word: string; onceTrue: boolean }> = [];
    for (const { id, script } of game.scripts(file, WANTED)) {
        const owner = file.reader(id).ref().id;
        if (script === MACHINE) machines.push({ owner, machine: readStateMachine(file, id) });
        else if (REMEMBERED.has(script)) {
            remembered.add(owner);
            if (script === YES_OR_NO) recorded.add(owner);
        } else {
            const word = fieldsOf(file, id).string();
            words.push({ owner, word, onceTrue: script === OFF_UNTIL_TRUE });
        }
    }
    const [fading, faded] = [new Set<number>(), new Set<number>()];
    /* the words of the save each object goes by, and those set in this room */
    const asked: Array<readonly [owner: number, word: string]> = words.map(w => [w.owner, w.word]);
    const setHere = new Set<string>();
    const after = (save: Save): Switched => {
        const switched: Switched = new Map();
        for (const { owner, word, onceTrue } of words)
            if (truthOf(word, save) !== onceTrue) switched.set(owner, false);
        for (const { owner, machine } of machines) {
            const isTold = save !== 'new' && remembered.has(owner);
            const run = new Run(scene, owner, machine, save, isTold, switched);
            run.go();
            if (save !== 'new') continue;
            run.fadedAway().forEach(id => fading.add(id));
            run.faded.forEach(id => faded.add(id));
            run.wordsIn('PlayerDataBoolTest').forEach(word => asked.push([owner, word]));
            run.wordsIn('SetPlayerDataBool').forEach(word => setHere.add(word));
        }
        return switched;
    };
    const [first, told, done] = [after('new'), after('told'), after('done')];
    /* what goes by a word that is set in this very room is taken, opened or beaten here */
    const gives = new Set(asked.filter(([, word]) => setHere.has(word)).map(([owner]) => owner));
    const isOnIn = (switched: Switched) => (id: number) =>
        switched.get(id) ?? scene.gameObject(id).on;
    const [isOn, isLeft, isStill] = [first, told, done].map(isOnIn);
    const [comes, goes, passes] = [new Set<number>(), new Set<number>(), new Set<number>()];
    for (const id of new Set([...first.keys(), ...told.keys(), ...done.keys()])) {
        if (!isOn?.(id)) {
            if (isLeft?.(id) || isStill?.(id)) comes.add(id);
        } else if (!isLeft?.(id)) goes.add(id);
        else if (!isStill?.(id)) (gives.has(id) ? goes : passes).add(id);
    }
    /* its own record, or that of what it hangs from: a wall to break has its dark with it */
    const recordOf = (id: number): string | null => {
        for (let up: number | null = id; up !== null; up = scene.parentOf(up))
            if (recorded.has(up)) return scene.gameObject(up).name;
        return null;
    };
    const covers = new Map(
        [...fading].filter(id => !faded.has(id)).map(id => [id, recordOf(id)] as const),
    );
    return { isOn: id => isOn?.(id) ?? false, comes, goes, passes, covers, faded };
}

const truthOf = (word: string, save: Save): boolean => save === 'done' || TRUE_AT_FIRST.has(word);

/* these wait for something to happen in the room: a state that has one doesn't end by itself */
const WAITS =
    /Trigger|Collision|Damage|Listen|Watch|Distance|Range|Hero|WithEvents|Tween|Ease|Chase|Fly|RayCast/;
const MOST_STATES = 60;

/** One machine followed from its first state, as far as it goes with nobody in the room. */
class Run {
    /** what it has faded to nothing by the time it waits for the player */
    readonly faded = new Set<number>();
    private readonly variables: Map<string, Value>;
    private readonly save: 'new' | 'done';

    constructor(
        private readonly scene: Scene,
        private readonly owner: number,
        private readonly machine: StateMachine,
        save: Save,
        isTold: boolean,
        private readonly switched: Switched,
    ) {
        this.save = save === 'done' ? save : 'new';
        this.variables = new Map(machine.variables);
        if (isTold) this.variables.set(TOLD, true);
    }

    go(): void {
        const { states, start, globalWays } = this.machine;
        let state = states.get(start);
        for (let n = 0; state && n < MOST_STATES; n++) {
            const event = this.enter(state.actions);
            const next = event && (state.ways.get(event) ?? globalWays.get(event));
            state = next ? states.get(next) : undefined;
        }
    }

    private get actions(): Action[] {
        return [...this.machine.states.values()].flatMap(state => state.actions);
    }

    /** What it fades to nothing once something happens in the room. */
    fadedAway(): number[] {
        return this.actions.flatMap(action => {
            if (action.name !== 'iTweenFadeTo' || this.valueOf(action, 'alpha') !== 0) return [];
            const object = this.objectOf(action);
            return object === null ? [] : [object];
        });
    }

    /** The words of the save its actions of this name are given. */
    wordsIn(name: string): string[] {
        return this.actions
            .filter(action => action.name === name)
            .map(action => this.valueOf(action, 'boolName'))
            .filter(word => typeof word === 'string')
            .filter(word => word !== '');
    }

    /* the first event sent at once, or the one that comes by itself after */
    private enter(actions: readonly Action[]): string | null {
        let later: string | null = null;
        let waits = false;
        for (const action of actions) {
            const answer = this.asked(action);
            if (answer) return answer;
            if (answer === null) this.act(action);
            const after = AFTER[action.name];
            if (after) {
                const event = this.valueOf(action, after);
                if (typeof event === 'string' && event !== '') later ??= event;
            } else waits ||= WAITS.test(action.name);
        }
        return later ?? (waits ? null : 'FINISHED');
    }

    private valueOf(action: Action, name: string): Value {
        const param = action.params.get(name);
        if (!param) return null;
        if (param.isOwner) return { file: 0, id: this.owner };
        const { variable, value } = param;
        return variable === null ? value : (this.variables.get(variable) ?? null);
    }

    private objectOf(action: Action, name = 'gameObject'): number | null {
        const ref = this.valueOf(action, name);
        if (ref === null || typeof ref !== 'object' || ref.file !== 0) return null;
        const { file } = this.scene;
        return file.has(ref.id) && file.classOf(ref.id) === CLASS.gameObject ? ref.id : null;
    }

    private keep(action: Action, name: string, value: Value): void {
        const variable = action.params.get(name)?.variable;
        if (variable) this.variables.set(variable, value);
    }

    /* the event a question's answer sends: '' for none, null for an action that asks nothing */
    private asked(action: Action): string | null {
        const word = (name: string) => {
            const asked = this.valueOf(action, name);
            return typeof asked === 'string' && truthOf(asked, this.save);
        };
        const send = (name: string) => {
            const event = this.valueOf(action, name);
            return typeof event === 'string' ? event : '';
        };
        switch (action.name) {
            case 'PlayerDataBoolTest':
                return send(word('boolName') ? 'isTrue' : 'isFalse');
            case 'PlayerDataBoolTrueAndFalse':
                return send(word('trueBool') && !word('falseBool') ? 'isTrue' : 'isFalse');
            case 'PlayerDataBoolAllTrue':
                return send(this.save === 'done' ? 'trueEvent' : 'falseEvent');
            case 'BoolTest': {
                const value = this.valueOf(action, 'boolVariable');
                return send(value === true ? 'isTrue' : 'isFalse');
            }
            case 'IntCompare': {
                const [a, b] = [this.count(action, 'integer1'), this.count(action, 'integer2')];
                return send(a === b ? 'equal' : a < b ? 'lessThan' : 'greaterThan');
            }
            case 'GameObjectIsNull':
                return send(this.objectOf(action) === null ? 'isNull' : 'isNotNull');
            default:
                return null;
        }
    }

    private count(action: Action, name: string): number {
        const value = this.valueOf(action, name);
        return typeof value === 'number' ? value : 0;
    }

    private act(action: Action): void {
        const object = this.objectOf(action);
        const toRef = (id: number | null | undefined): Value => (id ? { file: 0, id } : null);
        const isOn = (name: string) => this.valueOf(action, name) === true;
        switch (action.name) {
            case 'GetOwner':
                return this.keep(action, 'storeGameObject', toRef(this.owner));
            case 'GetParent':
                return this.keep(
                    action,
                    'storeResult',
                    toRef(object && this.scene.parentOf(object)),
                );
            case 'FindChild': {
                const name = this.valueOf(action, 'childName');
                const child = object
                    ? this.scene
                          .childrenOf(object)
                          .find(c => this.scene.gameObject(c).name === name)
                    : null;
                return this.keep(action, 'storeResult', toRef(child));
            }
            case 'GetPlayerDataBool': {
                const word = this.valueOf(action, 'boolName');
                const value = typeof word === 'string' && truthOf(word, this.save);
                return this.keep(action, 'storeValue', value);
            }
            case 'GetPlayerDataInt':
                return this.keep(action, 'storeValue', this.save === 'done' ? MANY : 0);
            case 'SetBoolValue':
                return this.keep(action, 'boolVariable', isOn('boolValue'));
            case 'ActivateGameObject':
                if (object) this.switched.set(object, isOn('activate'));
                return;
            case 'SetSpriteRenderer':
                if (object) this.switched.set(object, isOn('active'));
                return;
            case 'ActivateAllChildren':
                if (object)
                    for (const child of this.scene.childrenOf(object))
                        this.switched.set(child, isOn('activate'));
                return;
            case 'iTweenFadeTo':
                if (object === null) return;
                if (this.valueOf(action, 'alpha') === 0) this.faded.add(object);
                else this.faded.delete(object);
                return;
            case 'DestroySelf':
                this.switched.set(this.owner, false);
                return;
            case 'DestroyObject':
                if (object) this.switched.set(object, false);
                return;
            default:
        }
    }
}
/* a count of the save on which everything is done */
const MANY = 1_000_000;

/** the actions that send an event of themselves, a moment later, and what they call it */
const AFTER: Readonly<Record<string, string | undefined>> = {
    NextFrameEvent: 'sendEvent',
    Wait: 'finishEvent',
    WaitRandom: 'finishEvent',
    /* the player is in the room by then */
    WaitForHeroInPosition: 'sendEvent',
};
