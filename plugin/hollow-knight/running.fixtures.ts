import { FakeMemory } from '../unity/memory.fixtures.js';
import type { Value } from '../unity/memory.fixtures.js';
import { BUILD_ID } from './game-id.js';
import { QUERY } from './running.js';

/* A made-up game being played, in the shape the plugin reads. Its numbers are invented, and each
 * is its own, so that one read for another shows. */

export interface FakeState {
    /** `GlobalEnums.GameState` */
    state: number;
    scene: string;
    at: readonly [number, number];
    facesRight: boolean;
    /** false: the player's object is destroyed; null: there is none */
    alive: boolean | null;
    visited: readonly string[];
    /** the room of each grub freed: a room of three is here three times */
    grubs: readonly string[];
    /** the rooms a lifeblood cocoon was met in */
    cocoons: readonly string[];
    /** the save's other fields that aren't 0 or no, by their names */
    held: Readonly<Record<string, Value>>;
    /** what the save remembers of each room's things */
    things: ReadonlyArray<{
        readonly scene: string;
        readonly id: string;
        readonly isDone: boolean;
    }>;
}

export const PLAYING = 4;
export const VITALS = {
    health: 3,
    maxHealth: 6,
    healthBlue: 2,
    MPCharge: 55,
    maxMP: 99,
    MPReserve: 33,
    MPReserveMax: 66,
    geo: 1234,
};

/** A save just begun, but for the room it is in. */
export const NEW_SAVE: Readonly<Record<string, Value>> = {
    health: 5,
    maxHealth: 5,
    healthBlue: 0,
    MPCharge: 0,
    MPReserve: 0,
    MPReserveMax: 0,
    geo: 0,
    charmSlots: 3,
};

export class FakeGame extends FakeMemory {
    game = 0n;
    hero = 0n;
    save = 0n;
    /** the save's record of each of the rooms' things, in order */
    things: readonly bigint[] = [];
    /** the list they are on */
    records = 0n;
    /** the name of the room they are in */
    sceneText = 0n;

    constructor(state: Partial<FakeState> = {}) {
        super(QUERY, BUILD_ID);
        this.play(state);
    }

    /** All of it anew, as after another save is opened. */
    play(over: Partial<FakeState>): void {
        const now: FakeState = {
            state: PLAYING,
            scene: 'Crossroads_01',
            at: [21.25, 7.5],
            facesRight: true,
            alive: true,
            visited: [],
            grubs: [],
            cocoons: [],
            held: {},
            things: [],
            ...over,
        };
        this.hero =
            now.alive === null
                ? 0n
                : this.object('hero', {
                      positionHistory: this.points(now.at, [-1, -1]),
                      cState: this.object('heroState', { facingRight: now.facesRight }),
                      m_CachedPtr: now.alive ? 0x77n : 0n,
                  });
        this.save = this.object('save', {
            ...VITALS,
            scenesVisited: this.scenes(now.visited),
            /* as the game keeps them: a count of all, and each room once */
            grubsCollected: now.grubs.length,
            scenesGrubRescued: this.scenes([...new Set(now.grubs)]),
            scenesEncounteredCocoon: this.scenes(now.cocoons),
            hasPinGrub: false,
        });
        for (const [field, value] of Object.entries(now.held)) this.hold(field, value);
        this.sceneText = this.text(now.scene);
        this.game = this.object('game', {
            gameState: now.state,
            sceneName: this.sceneText,
            '<hero_ctrl>k__BackingField': this.hero,
            playerData: this.save,
        });
        this.setStatic('game', '_instance', this.game);
        this.things = now.things.map(({ scene, id, isDone }) =>
            this.object('thing', {
                id: this.text(id),
                sceneName: this.text(scene),
                activated: isDone,
            }),
        );
        this.record(this.things);
    }

    /** The records the save has now, on a list of their own: the game makes one for each save. */
    record(things: readonly bigint[]): void {
        this.records = this.list(things);
        const rooms = this.object('rooms', { persistentBoolItems: this.records });
        this.setStatic('rooms', '_instance', rooms);
    }

    scenes(names: readonly string[]): bigint {
        return this.list(names.map(name => this.text(name)));
    }

    /** The save's field, under each of the keys that ask for it. */
    hold(field: string, value: Value): void {
        const keys = Object.keys(QUERY).filter(
            key => QUERY[key]?.name === 'PlayerData' && QUERY[key].fields?.includes(field),
        );
        if (keys.length === 0) throw new Error(`nothing asks the save for ${field}`);
        for (const key of keys) this.set(this.save, key, field, value);
    }

    enter(scene: string, state = PLAYING): void {
        this.set(this.game, 'game', 'sceneName', this.text(scene));
        this.set(this.game, 'game', 'gameState', state);
    }
}
