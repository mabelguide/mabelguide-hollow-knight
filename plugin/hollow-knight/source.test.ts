import {
    evaluate,
    GameStateSchema,
    MonoQuerySchema,
    type GameState,
    type MonoAnswer,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { MOST_UNFINISHED } from '../unity/steady.js';
import {
    areaBits,
    BROKEN_SET,
    grubBits,
    GRUBS_SET,
    HERE_SET,
    REACHED_SET,
    roomBits,
    VISITED_KNOWN,
    VISITED_SET,
    wallBit,
    wallBits,
} from './bits.js';
import { roomKey } from './hash.js';
import { PICKUPS } from './pickups.js';
import { ROOMS } from './rooms.js';
import { FakeGame, VITALS, type FakeState } from './running.fixtures.js';
import { QUERY } from './running.js';
import { source } from './source.js';
import { isSo, STORY_KNOWN } from './story.js';

function start(state: Partial<FakeState> = {}) {
    const game = new FakeGame(state);
    const session = need(source.createSession(game.memory), 'no session');
    const poll = (): GameState => GameStateSchema.parse(session.poll());
    /* the first looks its classes up */
    poll();
    return { game, poll };
}

const HERE = 'Crossroads_01';
const THERE = 'Crossroads_07';
const INDOORS = 'Room_temple';

it('asks the core for what a query may hold', () => {
    expect(MonoQuerySchema.safeParse(QUERY).success).toBe(true);
});

describe('before anything can be read (HK-25)', () => {
    it.each<[string, MonoAnswer]>([
        ['its Mono is still starting', { kind: 'waiting', for: ['x'] }],
        ['its Mono is one the core refuses', { kind: 'refused', reason: 'x' }],
    ])('HK-25: nothing is claimed: %s', (_, answer) => {
        const { memory } = Object.assign(new FakeGame(), { answer });
        const session = need(source.createSession(memory), 'no session');
        session.poll();
        const now = GameStateSchema.parse(session.poll());
        expect(now.phase).toBe('title');
        expect(now.position).toBeNull();
        expect(now.flagSets).toBeUndefined();
        expect(now.counters).toBeUndefined();
    });
});

describe('the player on the map (HK-20)', () => {
    it('HK-20: is in their room, where the game has them, facing as they do', () => {
        const { position, locationId, phase } = start().poll();
        expect(locationId).toBe(roomKey(HERE));
        expect(phase).toBe('in_stage');
        const index = ROOMS.findIndex(r => r.scene === HERE);
        expect(position).toEqual({ x: 21.25, y: 0, z: 7.5, roomId: index, headingDeg: 90 });
        expect(start({ facesRight: false }).poll().position?.headingDeg).toBe(270);
    });

    it.each([
        [5, 'paused'],
        [7, 'cutscene'],
    ])('HK-21: state %i is said to be %s, with the player where they are', (state, phase) => {
        const now = start({ state }).poll();
        expect(now.phase).toBe(phase);
        expect(now.position).not.toBeNull();
    });

    it('stands still while they do, though the game trembles in the sixth decimal', () => {
        const at = (x: number, y: number) => start({ at: [x, y] }).poll().position;
        expect(at(21.299999, 7.100002)).toEqual(at(21.300003, 7.100005));
        expect(at(21.3, 7.1)).not.toBeNull();
    });

    it('stays in the last room until the next one is entered', () => {
        const { game, poll } = start();
        const before = poll();
        /* the game names the next room first, and moves the player after */
        for (const state of [6, 2, 3]) {
            game.enter(THERE, state);
            expect(poll().locationId).toBe(before.locationId);
            expect(poll().position).toEqual(before.position);
        }
        game.enter(THERE);
        expect(poll().locationId).toBe(roomKey(THERE));
    });

    it('HK-22: is left where they went in while they are off the game’s map', () => {
        const { game, poll } = start();
        const before = poll();
        game.enter(INDOORS);
        const now = poll();
        expect(now.locationId).toBe(before.locationId);
        expect(now.position).toEqual(before.position);
        /* one begun there is nowhere yet */
        const begun = start({ scene: INDOORS }).poll();
        expect(begun.position).toBeNull();
        expect(begun.locationId).toBe('unknown');
    });

    it.each([false, null])('is nowhere with no player there (%s)', alive => {
        expect(start({ alive }).poll().position).toBeNull();
    });
});

describe('the menu (HK-23)', () => {
    it.each<[string, Partial<FakeState>]>([
        ['the menu’s own scene', { scene: 'Menu_Title' }],
        ['the menu’s own state', { state: 1 }],
    ])('HK-23: nothing of a save is said in %s', (_, state) => {
        const now = start({ ...state, visited: [HERE] }).poll();
        expect(now.phase).toBe('title');
        expect(now.flagSets).toBeUndefined();
        expect(now.counters).toBeUndefined();
        expect(now.position).toBeNull();
    });

    it('forgets the last save’s rooms, whose names’ places may be used again', () => {
        const { game, poll } = start({ visited: [THERE] });
        expect(poll().flagSets?.[VISITED_SET]).toEqual(roomBits([HERE, THERE]));
        game.enter('Menu_Title');
        expect(poll().flagSets).toBeUndefined();
        game.play({ visited: [], scene: INDOORS });
        const now = poll();
        expect(now.flagSets?.[VISITED_SET]).toEqual(roomBits([]));
        expect(now.position).toBeNull();
    });
});

describe('another save opened (HK-28)', () => {
    /* nothing in them alike, so that a word of the first shows */
    const FIRST: Partial<FakeState> = {
        visited: [THERE],
        grubs: [THERE, THERE],
        held: { hasDash: true, gotCharm_2: true, equippedCharm_2: true, simpleKeys: 2 },
        things: [{ scene: HERE, id: 'Breakable Wall', isDone: true }],
    };
    const SECOND: Partial<FakeState> = {
        scene: 'Mines_02',
        at: [5, 6],
        visited: ['Mines_03'],
        grubs: ['Mines_04'],
        held: {
            health: 4,
            maxHealth: 5,
            healthBlue: 1,
            MPCharge: 11,
            maxMP: 98,
            MPReserve: 22,
            MPReserveMax: 44,
            geo: 7,
            hasWalljump: true,
            gotCharm_3: true,
            charmSlots: 4,
            ore: 1,
        },
        things: [{ scene: 'Mines_02', id: 'Breakable Wall', isDone: true }],
    };

    /* the first poll of the second save with one address unreadable, and the one after it */
    function switched(unreadable: bigint | null) {
        const { game, poll } = start(FIRST);
        const before = poll();
        game.enter('Menu_Title');
        poll();
        game.play(SECOND);
        game.reads.length = 0;
        game.unreadable = unreadable;
        const now = poll();
        const asked = [...new Set(game.reads)];
        game.unreadable = null;
        return { before, now, asked, next: poll() };
    }
    const said = ({ provenance: _, counters, flagSets, flags, ...rest }: GameState) =>
        Object.entries({ ...counters, ...flagSets, ...flags, ...rest }).map(([what, value]) =>
            JSON.stringify([what, value]),
        );

    it('HK-28: whichever read fails first, nothing of the last save is said', () => {
        const { before, now: whole, asked } = switched(null);
        const ofLast = said(before).filter(fact => !said(whole).includes(fact));
        for (const what of ['geo', 'visited', 'story', 'broken', 'worn', 'grubs', 'inventory'])
            expect(ofLast.join()).toContain(`["${what}",`);
        expect(asked.length).toBeGreaterThan(20);
        const told = asked.filter(at => {
            const facts = said(switched(at).now);
            return ofLast.some(fact => facts.includes(fact));
        });
        expect(told).toEqual([]);
    });

    it('HK-28: nor where the menu between the two was never seen', () => {
        const { now: whole } = switched(null);
        const { game, poll } = start(FIRST);
        poll();
        game.play(SECOND);
        /* the list of rooms, which the first save's part would answer for */
        game.unreadable = game.fieldAt(game.save, 'save', 'scenesVisited');
        const now = poll();
        expect(now.flags).toMatchObject({ [VISITED_KNOWN]: false });
        game.unreadable = null;
        expect(said(poll())).toEqual(said(whole));
    });

    it('HK-28: and the poll after says all of it', () => {
        const { now: whole, asked } = switched(null);
        for (const at of asked) expect(said(switched(at).next)).toEqual(said(whole));
    });
});

describe('what the save says (HK-24)', () => {
    it('HK-24: masks, soul and geo are the game’s own', () => {
        expect(start({ grubs: [HERE, THERE, THERE] }).poll().counters).toMatchObject({
            masks: VITALS.health,
            masksMax: VITALS.maxHealth,
            lifeblood: VITALS.healthBlue,
            soul: VITALS.MPCharge,
            soulMax: VITALS.maxMP,
            soulReserve: VITALS.MPReserve,
            geo: VITALS.geo,
            grubs: 3,
        });
    });

    it('the rooms been in are the save’s list and the one they are in', () => {
        const { flagSets } = start({ visited: [THERE, INDOORS], grubs: [THERE] }).poll();
        expect(flagSets?.[VISITED_SET]).toEqual(roomBits([HERE, THERE]));
        expect(flagSets?.[REACHED_SET]).toEqual(areaBits([HERE]));
        expect(flagSets?.[GRUBS_SET]).toEqual(grubBits([THERE]));
    });

    it('HK-09: says which area they are in, and whether the rooms visited are read', () => {
        const { game, poll } = start({ visited: [THERE] });
        expect(poll().flagSets?.[HERE_SET]).toEqual(areaBits([HERE]));
        expect(poll().flags).toMatchObject({ [VISITED_KNOWN]: true });
        game.enter('Menu_Title');
        expect(poll().flags).toMatchObject({ [VISITED_KNOWN]: false });
    });

    it('HK-44: who was met is told apart from a story that can’t be read', () => {
        const { game, poll } = start({ held: { slyRescued: true } });
        const now = poll();
        expect(now.flags).toMatchObject({ [STORY_KNOWN]: true });
        expect([isSo('slyRescued'), isSo('jijiMet')].map(c => evaluate(c, now))).toEqual([
            'met',
            'unmet',
        ]);
        game.enter('Menu_Title');
        expect(poll().flags).toMatchObject({ [STORY_KNOWN]: false });
    });

    it('HK-59: the covers lifted are with them, those over a thing to pick up too', () => {
        const row = need(
            PICKUPS.find(p => p.covers.length > 0),
            'none is covered',
        );
        const [over = ''] = row.covers;
        const things = [
            { scene: HERE, id: 'Remasker', isDone: true },
            { scene: HERE, id: 'Secret Mask', isDone: false },
            { scene: row.scene, id: over, isDone: true },
        ];
        const now = start({ things }).poll().flagSets;
        const lifted = [wallBit(HERE, 'Remasker'), wallBit(row.scene, over)];
        expect(now?.[BROKEN_SET]).toEqual(wallBits(lifted));
        const left = things.map(t => ({ ...t, isDone: false }));
        expect(start({ things: left }).poll().flagSets?.[BROKEN_SET]).toEqual(wallBits([]));
    });

    it('the walls broken are those the save has as broken, and nothing else in a room', () => {
        const things = [
            { scene: HERE, id: 'Breakable Wall', isDone: true },
            { scene: THERE, id: 'Breakable Wall', isDone: false },
            { scene: HERE, id: 'Shiny Item', isDone: true },
            { scene: HERE, id: 'Collapser Small', isDone: true },
            /* its bit can be that of a wall on the map */
            { scene: 'a room off the map', id: 'Breakable Wall', isDone: true },
        ];
        const broken = wallBits([wallBit(HERE, 'Breakable Wall')]);
        expect(start({ things }).poll().flagSets?.[BROKEN_SET]).toEqual(broken);
    });

    describe('a place in memory the game uses again', () => {
        const shiny = { scene: HERE, id: 'Shiny Item', isDone: true };
        const none = wallBits([]);

        it('HK-11: a wall broken shows where another thing’s record was', () => {
            const { game, poll } = start({ things: [shiny] });
            expect(poll().flagSets?.[BROKEN_SET]).toEqual(none);
            const [record] = game.things;
            game.set(need(record, 'no record'), 'thing', 'id', game.text('Breakable Wall'));
            const broken = wallBits([wallBit(HERE, 'Breakable Wall')]);
            expect(poll().flagSets?.[BROKEN_SET]).toEqual(broken);
        });

        it('HK-11: and where its name was too, once the record has been off the list', () => {
            const { game, poll } = start();
            const id = game.text(shiny.id);
            const record = game.object('thing', {
                id,
                sceneName: game.text(HERE),
                activated: true,
            });
            game.record([record]);
            expect(poll().flagSets?.[BROKEN_SET]).toEqual(none);
            game.record([]);
            poll();
            game.rewriteText(id, 'Break Wall');
            game.record([record]);
            const broken = wallBits([wallBit(HERE, 'Break Wall')]);
            expect(poll().flagSets?.[BROKEN_SET]).toEqual(broken);
        });

        it('HK-10: a room visited goes by the name that is there now', () => {
            const { game, poll } = start();
            const name = game.text(THERE);
            const visited = (...names: bigint[]) =>
                game.set(game.save, 'save', 'scenesVisited', game.list(names));
            visited(name);
            expect(poll().flagSets?.[VISITED_SET]).toEqual(roomBits([HERE, THERE]));
            visited();
            poll();
            game.rewriteText(name, 'Mines_01');
            visited(name);
            expect(poll().flagSets?.[VISITED_SET]).toEqual(roomBits([HERE, 'Mines_01']));
        });
    });

    describe('a late save’s many records (HK-29)', () => {
        const WALL = 'Breakable Wall';
        const broken = (...scenes: string[]) => wallBits(scenes.map(s => wallBit(s, WALL)));
        /* no more than a save can be read whole in, a poll that fails included */
        const A_SWEEP = MOST_UNFINISHED;

        /* every one finished and a wall, which takes the most reads */
        function late(count: number) {
            const { game, poll } = start();
            const record = (scene: string, activated = true) =>
                game.object('thing', {
                    id: game.text(WALL),
                    sceneName: game.text(scene),
                    activated,
                });
            const [id, sceneName] = [game.text(WALL), game.text(HERE)];
            const records = Array.from({ length: count }, () =>
                game.object('thing', { id, sceneName, activated: true }),
            );
            game.record(records);
            const sweep = () => Array.from({ length: A_SWEEP }, poll);
            return { game, poll, record, sweep };
        }

        function mostReads(count: number): number {
            const { game, poll, sweep } = late(count);
            sweep();
            const reads = Array.from({ length: A_SWEEP }, () => {
                game.reads.length = 0;
                expect(poll().flagSets?.[BROKEN_SET]).toEqual(broken(HERE));
                return game.reads.length;
            });
            return Math.max(...reads);
        }

        it('HK-29: a poll reads no more of 5,000 records than of 500', () => {
            const reads = mostReads(500);
            expect(reads).toBeLessThan(700);
            expect(mostReads(5000)).toBe(reads);
        });

        it.each([0, 2499, 4999])('HK-29: a wall whose record is number %i shows in a sweep', n => {
            const { game, poll, record, sweep } = late(5000);
            sweep();
            /* the game puts a new record in the place of the old one */
            game.setItem(game.records, n, record(THERE));
            sweep();
            expect(poll().flagSets?.[BROKEN_SET]).toEqual(broken(HERE, THERE));
        });

        it('HK-29: nothing is said of them until all are read, and then it stays said', () => {
            const { poll, sweep } = late(5000);
            expect(poll().flagSets?.[BROKEN_SET]).toBeUndefined();
            sweep();
            for (const { flagSets } of sweep())
                expect(flagSets?.[BROKEN_SET]).toEqual(broken(HERE));
        });

        it('HK-29: none of them outlives its save, wherever the reading had come to', () => {
            const things = [{ scene: THERE, id: WALL, isDone: true }];
            for (const polls of [1, 3, A_SWEEP]) {
                const { game, poll } = late(1000);
                for (let i = 0; i < polls; i++) poll();
                game.play({ things });
                expect(poll().flagSets?.[BROKEN_SET]).toEqual(broken(THERE));
            }
        });
    });

    it('a long list is read over some polls, and nothing is said of it until it is whole', () => {
        const visited = ROOMS.slice(0, 250).map(r => r.scene);
        const { poll } = start({ visited });
        expect(poll().flagSets?.[VISITED_SET]).toBeUndefined();
        expect(poll().flagSets?.[VISITED_SET]).toBeUndefined();
        expect(poll().flagSets?.[VISITED_SET]).toEqual(roomBits([...visited, HERE]));
    });
});

describe('a read that fails (HK-26)', () => {
    const state: Partial<FakeState> = {
        visited: [THERE],
        grubs: [THERE],
        held: { hasDash: true, gotCharm_2: true, equippedCharm_2: true, simpleKeys: 2 },
        things: [{ scene: HERE, id: 'Breakable Wall', isDone: true }],
    };
    const strip = ({ provenance: _, ...rest }: GameState) => rest;

    it('HK-26: keeps what was last said, whichever it is, and the next poll is whole', () => {
        const { game, poll } = start(state);
        const whole = strip(poll());
        poll();
        game.reads.length = 0;
        poll();
        const asked = [...new Set(game.reads)];
        expect(asked.length).toBeGreaterThan(20);
        const heardAgain: bigint[] = [];
        for (const at of asked) {
            game.unreadable = at;
            const refreshes = game.refreshes;
            expect(strip(poll())).toEqual(whole);
            if (game.refreshes === refreshes) heardAgain.push(at);
            game.unreadable = null;
            expect(strip(poll())).toEqual(whole);
        }
        /* a text's first piece may run past the heap's end: texts alone are asked for again, shorter */
        expect(heardAgain).toContain(game.sceneText);
        expect(heardAgain.filter(at => !game.texts.has(at))).toEqual([]);
    });

    it('says nothing of a part that can’t be read for long, and says why', () => {
        const { game, poll } = start(state);
        poll();
        game.unreadable = game.fieldAt(game.hero, 'hero', 'm_CachedPtr');
        for (let i = 0; i <= MOST_UNFINISHED; i++) poll();
        expect(game.said.join()).toMatch(/the player's place can't be read/);
        expect(poll().counters?.geo).toBe(VITALS.geo);
    });

    it.each([
        ['health', -1],
        ['geo', 2_000_000_000],
        ['maxHealth', 0],
        ['nailSmithUpgrades', 5],
        ['fireballLevel', 3],
        ['royalCharmState', 5],
        ['simpleKeys', -1],
    ])('a %s of %i is a misread', (field, value) => {
        const { game, poll } = start({ held: { gotCharm_36: true } });
        const before = strip(poll());
        game.hold(field, value);
        expect(strip(poll())).toEqual(before);
        expect(game.refreshes).toBeGreaterThan(0);
    });
});
