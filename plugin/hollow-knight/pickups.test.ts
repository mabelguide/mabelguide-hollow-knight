import {
    cellWithheld,
    cellViewFor,
    evaluate,
    GameStateSchema,
    type GameState,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { layerOf } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { roomKey } from './hash.js';
import { CHARMS } from './items.js';
import { PIN_CATEGORIES } from './pin-categories.js';
import { pinIn } from './pins.js';
import { PICKUPS, PICKUPS_KNOWN } from './pickups.js';
import { findRoom } from './rooms.js';
import { FakeGame, type FakeState } from './running.fixtures.js';
import { source } from './source.js';
import { fakeWorld, PICKUP_AT, SECRET_AT, SECRET_WALL } from './world.fixtures.js';

/*
 * From what the running game says to the pins of the maps: made-up records, made-up rooms. Every
 * case is a thing in the open, one behind a cover, or one that only comes later.
 */

const row = (scene: string, name: string) =>
    need(
        PICKUPS.find(p => p.scene === scene && p.name === name),
        name,
    );
const OPEN = row('Fungus2_01', 'Heart Piece');
const COVERED = row('Crossroads_01', 'Shiny Item');
const COVER = need(COVERED.covers[0], 'no cover');
const TWICE_COVERED = row('Ruins1_17', 'Shiny Item');
const LATER = row('Crossroads_10', 'Shiny Item');
const CHARM = row('Crossroads_22', 'Shiny Item');
const BY_FIELD = row('GG_Lurker', 'Shiny Item Key');
const LATER_BY_FIELD = row('Town', 'Shiny Item');
const ELSEWHERE = 'Crossroads_07';

const world = fakeWorld([], 0, { rooms: 60 }).inputs();
const extractor = hollowKnightExtractor();
type Layer = ReturnType<typeof layerOf>;
const built = new Map<string, ReadonlyMap<string, Layer>>();
/** The maps of the area this room is in, by its places. */
function locationsWith(scene: string): ReadonlyMap<string, Layer> {
    const { area } = need(findRoom(scene), scene);
    const held = built.get(area);
    if (held) return held;
    const places = new Map(
        extractor
            .buildAsset(area, world)
            .flatMap(o => (o.kind === 'location' ? [[o.id, layerOf(o.location)] as const] : [])),
    );
    built.set(area, places);
    return places;
}
const layerWith = (scene: string): Layer =>
    need(locationsWith(scene).get(need(findRoom(scene), scene).area), scene);

type Row = typeof OPEN;
/* a pin's id says nothing of it: an area's come room by room, in the order of the rows */
function pinOf(
    pickup: Row,
    landmarks = layerWith(pickup.scene).landmarks,
    { exploredWhen }: Layer = layerWith(pickup.scene),
) {
    const inOrder = Object.keys(exploredWhen ?? {}).flatMap(key =>
        PICKUPS.filter(p => roomKey(p.scene) === key),
    );
    const pins = landmarks.filter(l => l.category === PIN_CATEGORIES.pickups);
    expect(pins).toHaveLength(inOrder.length);
    return need(pins[inOrder.indexOf(pickup)], 'no pin');
}

function play(state: Partial<FakeState>) {
    const game = new FakeGame({ scene: ELSEWHERE, ...state });
    const session = need(source.createSession(game.memory), 'no session');
    const poll = (): GameState => GameStateSchema.parse(session.poll());
    poll();
    return { game, poll, now: poll() };
}
const record = ({ scene, name }: Row, isDone: boolean) => ({ scene, id: name, isDone });
const cover = (isDone: boolean, { scene, covers }: Row = COVERED) =>
    covers.map(id => ({ scene, id, isDone }));

/** What the Map draws of one: nothing, a "?" or its name. */
function drawn(
    pickup: Row,
    now: GameState,
    level: SpoilerLevel = 'left',
    layer = layerWith(pickup.scene),
) {
    const pin = pinOf(pickup, layer.landmarks, layer);
    if (evaluate(need(pin.hiddenWhen, 'hiddenWhen'), now) === 'met') return 'nothing';
    if (cellWithheld(cellViewFor(layer, now, level), pin.cell)) return 'nothing';
    const isDone = evaluate(need(pin.collectedBy, 'collectedBy'), now) === 'met';
    expect(evaluate(need(pin.revealWhen, 'revealWhen'), now) === 'met').toBe(isDone);
    return isDone ? 'taken' : '?';
}
describe('things to pick up (HK-50)', () => {
    it('HK-50: each is pinned once, where its room’s file has it', () => {
        for (const pickup of [OPEN, LATER, CHARM, BY_FIELD, LATER_BY_FIELD]) {
            const pins = locationsWith(pickup.scene).get(roomKey(pickup.scene))?.landmarks ?? [];
            const pin = pinOf(pickup, pins);
            const nth = PICKUPS.filter(p => p.scene === pickup.scene).indexOf(pickup);
            expect(pin.label).toBe(pickup.label);
            expect(pin.world[0]).toBeCloseTo(PICKUP_AT[0] + nth, 3);
            expect(pin.world[2]).toBeCloseTo(PICKUP_AT[1], 3);
            expect(new Set(pins.map(p => p.id)).size).toBe(pins.length);
        }
    });

    it('HK-50: to a thousandth of a tile, for every digit is loaded again with each room', () => {
        const pin = { id: 'a', label: 'A', kind: 'poi' } as const;
        const { world } = pinIn({ at: [1, 2], pin }, { sx: 3, sy: 7, dx: 0, dy: 0 });
        expect([world[0], Math.abs(world[2])]).toEqual([0.333, 0.286]);
    });

    it('HK-50: one that isn’t in its room’s file stops the build', () => {
        const files = fakeWorld([], 0, { rooms: 3, without: 'Heart Piece' }).inputs();
        expect(() => extractor.buildAsset('fungal-wastes', files)).toThrow(
            /0 of Heart Piece in Fungus2_01/,
        );
    });

    it('HK-51: is a "?" while it is there, and named once the save has it taken', () => {
        const visited = [OPEN.scene];
        const left = play({ visited, things: [record(OPEN, false)] }).now;
        expect(drawn(OPEN, left)).toBe('?');
        const taken = play({ visited, things: [record(OPEN, true)] }).now;
        expect(drawn(OPEN, taken)).toBe('taken');
        /* another room's thing of the same name is another thing */
        const other = { scene: 'Fungus2_25', id: OPEN.name, isDone: true };
        expect(drawn(OPEN, play({ visited, things: [record(OPEN, false), other] }).now)).toBe('?');
    });

    it('HK-51: a charm is taken the moment the player has it, before its room is left', () => {
        const things = [record(CHARM, false)];
        const field = need(CHARM.field, 'no field');
        expect(drawn(CHARM, play({ visited: [CHARM.scene], things }).now)).toBe('?');
        const now = play({ visited: [CHARM.scene], things, held: { [field]: true } }).now;
        expect(drawn(CHARM, now)).toBe('taken');
    });

    it('HK-51: a charm is named as Items names it', () => {
        expect(CHARM.label).toBe('Glowing Womb');
        const names = new Set(CHARMS.map(c => c.label));
        const charms = PICKUPS.filter(p => p.field?.startsWith('gotCharm_'));
        expect(charms.length).toBeGreaterThan(20);
        for (const { label } of charms) expect(names).toContain(label);
        expect(PICKUPS.filter(p => p.label === 'Charm')).toEqual([]);
    });

    it('HK-52: with no word of it in a room been in, it is nothing at all', () => {
        expect(drawn(OPEN, play({ visited: [] }).now)).toBe('?');
        const been = play({ visited: [OPEN.scene] }).now;
        for (const level of ['found', 'left', 'all'] as const)
            expect(drawn(OPEN, been, level)).toBe('nothing');
    });

    it('HK-52: nor is any drawn while the save can’t be read', () => {
        const { game, poll } = play({ visited: [], things: [] });
        expect(poll().flags?.[PICKUPS_KNOWN]).toBe(true);
        game.enter('Menu_Title');
        const menu = poll();
        expect(menu.flags?.[PICKUPS_KNOWN]).toBe(false);
        expect([OPEN, CHARM, BY_FIELD].map(p => drawn(p, menu, 'all'))).toEqual(
            Array(3).fill('nothing'),
        );
    });

    it('HK-52: in a room come to for the first time it stays, though nothing is written down yet', () => {
        const { game, poll } = play({ visited: [ELSEWHERE] });
        expect(drawn(OPEN, poll())).toBe('?');
        game.enter(OPEN.scene);
        /* the game counts the room as visited from the first moment */
        expect(drawn(OPEN, poll())).toBe('?');
        expect(drawn(OPEN, poll())).toBe('?');
        /* begun in it, there is no telling */
        const begun = play({ scene: OPEN.scene, visited: [OPEN.scene] }).now;
        expect(drawn(OPEN, begun)).toBe('nothing');
    });

    it('HK-53: one that only comes later isn’t drawn before the save has seen it', () => {
        expect(drawn(LATER, play({ visited: [] }).now, 'all')).toBe('nothing');
        expect(drawn(LATER, play({ visited: [LATER.scene] }).now)).toBe('nothing');
        const there = play({ visited: [LATER.scene], things: [record(LATER, false)] }).now;
        expect(drawn(LATER, there)).toBe('?');
    });

    it('HK-54: one in a hidden place gives nothing away until the place is found', () => {
        const at = (...things: FakeState['things']) =>
            play({ visited: [COVERED.scene], things }).now;
        expect(COVER).toBeDefined();
        for (const level of ['found', 'left'] as const) {
            expect(drawn(COVERED, play({ visited: [] }).now, level)).toBe('nothing');
            expect(drawn(COVERED, at(record(COVERED, false)), level)).toBe('nothing');
            expect(drawn(COVERED, at(record(COVERED, false), ...cover(false)), level)).toBe(
                'nothing',
            );
        }
        expect(drawn(COVERED, at(record(COVERED, false), ...cover(true)))).toBe('?');
        expect(drawn(COVERED, at(record(COVERED, true)))).toBe('taken');
    });

    it('HK-54: under two covers, both must be gone', () => {
        const [one, two] = cover(true, TWICE_COVERED);
        const { scene } = TWICE_COVERED;
        const at = (...things: FakeState['things']) =>
            play({ visited: [scene], things: [record(TWICE_COVERED, false), ...things] }).now;
        if (!one || !two) throw new Error('two covers');
        expect(drawn(TWICE_COVERED, at(one))).toBe('nothing');
        expect(drawn(TWICE_COVERED, at(one, two))).toBe('?');
    });

    it('HK-54: behind a wall to break, it waits for the wall', () => {
        const inWall = row('Cliffs_01', 'Shiny Item');
        const files = fakeWorld([], 0, { pickupAt: SECRET_AT }).inputs();
        const layer = layerOf(
            extractor
                .buildAsset('howling-cliffs', files)
                .flatMap(o => (o.kind === 'location' ? [o.location] : []))[0],
        );
        const visited = [inWall.scene];
        const wall = { scene: inWall.scene, id: SECRET_WALL, isDone: true };
        const left = record(inWall, false);
        expect(drawn(inWall, play({ visited, things: [left] }).now, 'left', layer)).toBe('nothing');
        expect(drawn(inWall, play({ visited, things: [left, wall] }).now, 'left', layer)).toBe('?');
    });

    it('HK-55: one the save keeps no record of goes by its own field', () => {
        const field = need(BY_FIELD.field, 'no field');
        const visited = [BY_FIELD.scene, LATER_BY_FIELD.scene];
        expect(drawn(BY_FIELD, play({ visited }).now)).toBe('?');
        expect(drawn(BY_FIELD, play({ visited, held: { [field]: true } }).now)).toBe('taken');
    });

    it('HK-55: and one that shares its record with another thing isn’t taken by it', () => {
        const visited = [LATER_BY_FIELD.scene];
        const things = [record(LATER_BY_FIELD, true)];
        expect(drawn(LATER_BY_FIELD, play({ visited, things }).now)).toBe('nothing');
        const held = { [need(LATER_BY_FIELD.field, 'no field')]: true };
        expect(drawn(LATER_BY_FIELD, play({ visited, held }).now)).toBe('taken');
    });

    it('HK-28: nothing of the last save’s is said of the next', () => {
        const { game, poll, now } = play({ visited: [OPEN.scene], things: [record(OPEN, true)] });
        expect(drawn(OPEN, now)).toBe('taken');
        game.play({ scene: ELSEWHERE, visited: [OPEN.scene], things: [] });
        poll();
        expect(drawn(OPEN, poll())).toBe('nothing');
        /* a room the last save hadn't been in is not a new one of this save's */
        const next = play({ visited: [ELSEWHERE] });
        next.game.play({ scene: OPEN.scene, visited: [OPEN.scene], things: [] });
        next.poll();
        expect(drawn(OPEN, next.poll())).toBe('nothing');
    });

    it('HK-12: the page is told of none of them by the game’s names', () => {
        const page = JSON.stringify(layerWith(COVERED.scene));
        for (const { scene, name } of [COVERED, LATER, CHARM])
            for (const own of [scene, name, COVER]) expect(page).not.toContain(own);
    });
});
