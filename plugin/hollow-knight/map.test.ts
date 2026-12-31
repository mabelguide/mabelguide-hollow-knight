import {
    evaluate,
    goalPinProblems,
    knownGoalPins,
    pinStandsOn,
    isValidAssetOutput,
    type Condition,
    type FloorplanDrawingOutput,
    type GameState,
    type MapLandmark,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { AREAS } from './areas.js';
import {
    areaBits,
    BROKEN_SET,
    GRUBS_SET,
    HERE_SET,
    REACHED_SET,
    reachedBits,
    roomBits,
    VISITED_KNOWN,
    VISITED_SET,
    wallBit,
    wallBits,
} from './bits.js';
import { layerOf, onPaper, readDrawing } from './drawing.fixtures.js';
import { hollowKnightExtractor, PICTURES_ID } from './extractor.js';
import type { Box } from './game-map.js';
import { roomKey } from './hash.js';
import { DOOR_WIDTH, WHOLE_MAP_ID } from './map.js';
import { pack } from './pack.js';
import { onGround, spotBeside } from './pins.js';
import { findRoom, ROOMS } from './rooms.js';
import { STORY_KNOWN, STORY_SET, storyBits, type StoryFact } from './story.js';
import { STEP_PLACES } from './walkthrough.js';
import {
    BENCH_AT,
    DOOR_Y,
    FAKE_ROOMS,
    fakeWorld,
    GATED_AT,
    HEIGHT,
    roomOf,
    SECRET_AT,
    SECRET_WALL,
    SPOT_AT,
    WIDTH,
} from './world.fixtures.js';
import type { Point } from '../unity/scene.js';

const inputs = fakeWorld(['pin_bench', 'pin_stag_station', 'pin_shop_sly']).inputs();
const extractor = hollowKnightExtractor();
const [first, second] = AREAS;
if (!first || !second) throw new Error('no areas');

function build(id: string, from = inputs) {
    const outputs = hollowKnightExtractor().buildAsset(id, from);
    expect(outputs.filter(o => !isValidAssetOutput(o))).toEqual([]);
    const plan = outputs.find(o => o.kind === 'floorplan');
    if (plan?.kind !== 'floorplan') throw new Error('no drawing');
    const places = new Map(
        outputs.flatMap(o => (o.kind === 'location' ? [[o.id, o.location] as const] : [])),
    );
    const shared = outputs.flatMap(o => (o.kind === 'sharedLayers' ? o.layers : []));
    return { drawing: plan.drawing, places, shared };
}
const area = build(first.id);
const next = build(second.id);
const whole = build(WHOLE_MAP_ID);

const NOTHING = {
    [VISITED_SET]: roomBits([]),
    [REACHED_SET]: areaBits([]),
    [HERE_SET]: areaBits([]),
    [GRUBS_SET]: roomBits([]),
    [BROKEN_SET]: wallBits([]),
};
const state = (sets: Record<string, number[]>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'x',
    position: null,
    objectives: {},
    flags: { [VISITED_KNOWN]: true },
    flagSets: { ...NOTHING, ...sets },
});
const inRoom = (now: GameState, scene: string): GameState => ({
    ...now,
    locationId: roomKey(scene),
    flagSets: { ...now.flagSets, [HERE_SET]: areaBits([scene]) },
});
const been = (...scenes: string[]) =>
    state({ [VISITED_SET]: roomBits(scenes), [REACHED_SET]: reachedBits(scenes) });
const holds = (when: Condition | undefined, now: GameState) =>
    evaluate(need(when, 'no condition'), now);

const cellsAt = (drawing: FloorplanDrawingOutput, at: Point) => readDrawing(drawing).cellsAt(at);

const [left, right] = [roomOf(0, 0), roomOf(0, 1)];
const leftKey = roomKey(left);
const OWN_NAME = 'King’s Pass';

describe('what is built (HK-01)', () => {
    it('HK-01: a map for each area and one of them all, from the player’s own files', () => {
        const { assets, notes } = extractor.listAssets(inputs, 'folder');
        const maps = [...AREAS.map(a => a.id), WHOLE_MAP_ID];
        expect(assets.map(a => a.id)).toEqual([...maps, PICTURES_ID]);
        /* the made-up folder has none of the files the rooms are drawn from (HK-56) */
        expect(notes).toEqual([expect.stringContaining('no pictures of the rooms')]);
        const rooms = ROOMS.filter(r => r.area === first.id);
        expect(assets[0]?.locations).toEqual([first.id, ...rooms.map(r => roomKey(r.scene))]);
        expect(extractor.listAssets([], 'folder').assets).toEqual([]);
    });

    it('has a place for the area and for each of its rooms, all on its one drawing', () => {
        expect([...area.places.keys()]).toEqual([first.id, leftKey, roomKey(right)]);
        /* the game names one of them itself, on arrival */
        expect([...area.places.values()].map(p => p.name)).toEqual([
            first.name,
            first.name,
            OWN_NAME,
        ]);
        for (const place of area.places.values()) {
            expect(layerOf(place).id).toBe(first.id);
        }
    });

    it('reads each file once for all the maps, though each is asked for with a new list', () => {
        const read = new Map<string, number>();
        const counted = inputs.map(file => ({
            ...file,
            read: (offset: number, length: number) => {
                read.set(file.name, (read.get(file.name) ?? 0) + length);
                return file.read(offset, length);
            },
        }));
        const own = hollowKnightExtractor();
        for (const { id } of own.listAssets(counted, 'folder').assets)
            own.buildAsset(id, [...counted]);
        /* the core stops a build at three times a file's size */
        const over = counted.filter(f => (read.get(f.name) ?? 0) > 2 * f.size);
        expect(over.map(f => f.name)).toEqual([]);
        expect(read.size).toBe(counted.length - 1);
    });

    it('says which mark on the game’s map it doesn’t know', () => {
        const odd = hollowKnightExtractor();
        expect(() => odd.buildAsset(first.id, fakeWorld(['pin_odd']).inputs())).toThrow(/pin_odd/);
    });
});

describe('a room on its area’s map (HK-02)', () => {
    it('HK-02: is drawn where the game’s map puts it, the right way up', () => {
        const at = (key: string, p: Point) => onPaper(area.places.get(key), p);
        /* the rooms lie side by side: one's right edge is the other's left */
        const [x, y] = at(leftKey, [WIDTH, 0]);
        const [nx, ny] = at(roomKey(right), [0, 0]);
        expect(nx).toBeCloseTo(x, 3);
        expect(ny).toBeCloseTo(y, 3);
        expect(at(leftKey, [0, HEIGHT])[1]).toBeLessThan(at(leftKey, [0, 0])[1]);
    });

    it('shows open ground as the room, and nothing where the ground is solid', () => {
        const cells = (p: Point) => cellsAt(area.drawing, onPaper(area.places.get(leftKey), p));
        expect(cells([20, 6])).toEqual([leftKey]);
        expect(cells([20, 2])).toEqual([]);
        /* a shape switched off, and one that isn't ground */
        expect(cells([26, 8])).toEqual([leftKey]);
        /* shut in by a gate, and no secret */
        expect(cells(GATED_AT)).toEqual([leftKey]);
    });

    it('HK-03: leaves the wall out where a door is, and marks the door', () => {
        const strokes = area.drawing.layers.filter(l => l.stroke && l.strokeWidth === DOOR_WIDTH);
        const row = strokes[0]?.cells?.indexOf(leftKey) ?? -1;
        const [x, y] = onPaper(area.places.get(leftKey), [WIDTH, DOOR_Y]);
        const path = strokes[0]?.paths[row] ?? '';
        /* the room's own door comes first, then what a step of the story looks for */
        const [, door = ''] = path.split('M');
        const [from = [], to = []] = door.split('L').map(p => p.split(' ').map(Number));
        expect([from[0], to[0]]).toEqual([x, x]);
        expect(((from[1] ?? 0) + (to[1] ?? 0)) / 2).toBeCloseTo(y, 1);
    });
});

describe('what isn’t known yet (HK-10)', () => {
    const { exploredWhen, secretWhen } = layerOf(area.places.get(leftKey));

    it('HK-10: a room shows once the player has been in it, and not before', () => {
        const when = exploredWhen?.[leftKey];
        expect(holds(when, been(right))).toBe('unmet');
        expect(holds(when, been(left))).toBe('met');
    });

    it('HK-11: a place behind a wall to break shows once that wall is broken', () => {
        const [cell] = cellsAt(area.drawing, onPaper(area.places.get(leftKey), SECRET_AT));
        expect(cell).toBe(`${leftKey}-0`);
        const when = secretWhen?.[cell ?? ''];
        const broken = wallBits([wallBit(left, SECRET_WALL)]);
        expect(holds(when, been(left))).toBe('unmet');
        expect(holds(when, state({ [BROKEN_SET]: broken }))).toBe('unmet');
        expect(holds(when, state({ ...been(left).flagSets, [BROKEN_SET]: broken }))).toBe('met');
        /* the same wall of another room is another wall */
        const other = wallBits([wallBit(right, SECRET_WALL)]);
        expect(holds(when, state({ ...been(left).flagSets, [BROKEN_SET]: other }))).toBe('unmet');
    });

    it('HK-11: a pin in a hidden place waits for the place', () => {
        const hiding = build(first.id, fakeWorld(['pin_dream_tree']).inputs());
        const root = need(
            pinsIn(hiding, leftKey).find(p => p.category === 'dream'),
            'no root',
        );
        expect(root.cell).toBe(`${leftKey}-0`);
        const broken = { [BROKEN_SET]: wallBits([wallBit(left, SECRET_WALL)]) };
        expect(holds(root.revealWhen, been(left))).toBe('unmet');
        expect(holds(root.revealWhen, state({ ...been(left).flagSets, ...broken }))).toBe('met');
    });

    it('HK-13: a room not visited does not keep the name of an area that is', () => {
        /* the app holds back the name of every place not reached, and a room goes by its area's */
        for (const { reachedWhen } of next.places.values())
            expect(holds(reachedWhen, been(roomOf(1, 0)))).toBe('met');
    });

    it('HK-13: the first room goes by its own name, and gives away no other', () => {
        const start = been(right);
        const known = [...area.places.values()].filter(p => holds(p.reachedWhen, start) === 'met');
        expect(known.map(p => p.name)).toEqual([OWN_NAME]);
        const onWhole = (now: GameState) =>
            (whole.shared[0]?.landmarks ?? [])
                .filter(l => l.id.startsWith('area-') && holds(l.revealWhen, now) === 'met')
                .filter(l => l.hiddenWhen && evaluate(l.hiddenWhen, now) !== 'met')
                .map(l => l.label);
        expect(onWhole(inRoom(start, right))).toEqual([OWN_NAME]);
        /* and the area by the area's, once it has been seen */
        expect(onWhole(inRoom(been(left, right), left))).toEqual([first.name]);
        expect(onWhole(inRoom(been(left, right), right))).toEqual([OWN_NAME]);
        expect(onWhole(inRoom(been(left, right, roomOf(1, 0)), roomOf(1, 0)))).toEqual([
            first.name,
            second.name,
        ]);
    });

    it('HK-12: no file name of the game’s is on the page', () => {
        const page = JSON.stringify([...area.places, area.drawing, ...whole.shared]);
        for (const { scene } of FAKE_ROOMS.filter(r => !AREAS.some(a => a.name === r.scene)))
            if (scene !== 'Town') expect(page).not.toContain(scene);
    });

    it('HK-13: an area is named on the whole map, and to another area’s way, once reached', () => {
        const named = need(
            whole.shared[0]?.landmarks.find(l => l.id === `area-${second.id}`),
            'no name',
        );
        expect(named.label).toBe(second.name);
        expect(holds(named.revealWhen, been(left))).toBe('unmet');
        expect(holds(named.revealWhen, been(roomOf(1, 0)))).toBe('met');
        const way = need(
            pinsIn(area, leftKey).find(p => p.category === 'exits'),
            'no way',
        );
        expect(way.label).toBe(`Way to ${second.name}`);
        expect(holds(way.revealWhen, been(left, right))).toBe('unmet');
        expect(holds(way.revealWhen, been(roomOf(1, 0)))).toBe('met');
    });
});

const pinsIn = ({ places }: typeof area, key: string): MapLandmark[] =>
    layerOf(places.get(key)).landmarks.filter(l => l.kind !== 'calibration');

describe('pins (HK-04)', () => {
    it('HK-04: what the game’s own map marks is pinned there, once its room is visited', () => {
        const others = ['exits', 'pickups'];
        const pins = pinsIn(area, leftKey).filter(
            p => p.revealWhen && !others.includes(p.category ?? ''),
        );
        expect(pins.map(p => p.label)).toEqual(['Bench', 'Stag station', 'Shop', 'Sly']);
        for (const pin of pins) {
            expect(holds(pin.revealWhen, been(right))).toBe('unmet');
            expect(holds(pin.revealWhen, been(left))).toBe('met');
        }
        const spots = pins.map(p => p.world.map(n => Math.round(n)));
        /* a bench where the bench stands, not where the game's map hangs its mark */
        expect(spots[0]).toEqual([BENCH_AT[0], 0, BENCH_AT[1]]);
        /* one whose thing is no part of the map's rooms: at the mark, ten of the game's units along */
        expect(spots[1]).toEqual([WIDTH / 2 + 10, 0, HEIGHT / 2]);
    });

    it('a mark that is on no room stops the build, and one a little beside is on its room', () => {
        const at = (marks: string[], step: number) =>
            build(first.id, fakeWorld(marks, step).inputs());
        /* the third is two rooms up from its own */
        const above = ['pin_bench', 'pin_spa', 'pin_spa'];
        expect(() => at(above, 2)).toThrow(/pin_spa is on none/);
        const pins = pinsIn(at(['pin_bench', 'pin_spa'], 1.4), leftKey);
        expect(pins.find(p => p.label === 'Hot spring')?.world[2]).toBeCloseTo(HEIGHT - 2, 3);
    });

    it('HK-03: a mark where one room lies over another is the smaller one’s, in either order', () => {
        const over = (scene: string, box: Box) => ({
            room: { ...need(findRoom(scene), scene), box },
            shown: box,
        });
        const wide = over(left, { x: 0, y: 0, w: 4, h: 2 });
        const small = over(right, { x: 1, y: 0, w: 1, h: 1 });
        const paper = { sx: 1, sy: 1, dx: 0, dy: 0 };
        const mark = { kind: 'pin_stag_station', at: [1.5, 0.5] as Point };
        for (const plans of [
            [wide, small],
            [small, wide],
        ])
            expect(spotBeside(plans, mark, paper).room.scene).toBe(right);
    });

    it('HK-04: a mark with nothing under it goes to the door that isn’t on the map, or to the nearest ground', () => {
        const box = { x: 0, y: 0, w: 40, h: 20 };
        /* open along the bottom only */
        const plan = {
            room: { box },
            part: box,
            ways: [
                { name: 'left1', at: [0, 2], to: right },
                { name: 'door1', at: [34, 2], to: 'Room_not_on_the_map' },
                { name: 'door2', at: [6, 2], to: 'Room_not_on_the_map_too' },
            ],
            openAt: ([x, y]: Point): Point => [x, Math.min(y, 2.5)],
            pocketAt: () => null,
        } as const;
        const paper = { sx: 1, sy: 1, dx: 0, dy: 20 };
        const put = (kind: string, [x, y]: Point) => onGround(plan, { kind, at: [x, 20 - y] }, paper);
        /* up in the nothing over the room */
        expect(put('pin_bench', [30, 15])).toEqual([34, 18]);
        expect(put('pin_bench', [10, 15])).toEqual([6, 18]);
        /* a grave has no door */
        expect(put('pin_backer_ghost', [30, 15])).toEqual([30, 17.5]);
        /* on the ground it stays as it is marked */
        expect(put('pin_bench', [20, 2])).toEqual([20, 18]);
        /* and with no such door it is where the ground is */
        const shut = { ...plan, ways: plan.ways.slice(0, 1) };
        expect(onGround(shut, { kind: 'pin_bench', at: [30, 5] }, paper)).toEqual([30, 17.5]);
        /* nor to a door in a hidden place, which it would tell of: the next one, then the ground */
        const hiddenPast = (from: number) => ({
            ...plan,
            pocketAt: ([x]: Point) => (x > from ? 0 : null),
        });
        const over = { kind: 'pin_bench', at: [30, 5] } as const;
        expect(onGround(hiddenPast(20), over, paper)).toEqual([6, 18]);
        expect(onGround(hiddenPast(3), over, paper)).toEqual([30, 17.5]);
    });

    it('HK-05: a grub is ticked by its own room', () => {
        const grub = need(
            pinsIn(area, leftKey).find(p => p.label === 'Grub'),
            'no grub',
        );
        expect(grub.cell).toBe(roomKey(right));
        expect(holds(grub.collectedBy, state({ [GRUBS_SET]: roomBits([left]) }))).toBe('unmet');
        expect(holds(grub.collectedBy, state({ [GRUBS_SET]: roomBits([right]) }))).toBe('met');
    });

    it('stands at the same place of the drawing whichever room is open', () => {
        const [a, b] = [leftKey, roomKey(right)].map(key => {
            const place = area.places.get(key);
            return pinsIn(area, key).map(p => onPaper(place, [p.world[0], p.world[2]]));
        });
        a?.forEach((p, i) => p.forEach((n, k) => expect(b?.[i]?.[k as 0 | 1]).toBeCloseTo(n, 3)));
    });

    it('HK-06: a way to another area opens it, from both sides', () => {
        const to = (from: typeof area, key: string) =>
            pinsIn(from, key).flatMap(p => (p.opensPlace ? [p.opensPlace] : []));
        /* the second room has two doors side by side to it: one way */
        expect(to(area, leftKey)).toEqual([second.id]);
        expect(to(next, roomKey(roomOf(1, 0)))).toContain(first.id);
    });
});

describe('people the player hasn’t met (HK-44)', () => {
    const PEOPLE = [
        ['pin_shop_sly', 'Sly', 'slyRescued'],
        ['pin_shop_mapper', 'Iselda, map maker', 'metIselda'],
        ['pin_shop_jiji', 'Confessor Jiji', 'jijiMet'],
        ['pin_charm_slug', 'Salubra, charm seller', 'metCharmSlug'],
        ['pin_shop_leg_eater', 'Leg Eater', 'metLegEater'],
        ['pin_shop_nailsmith', 'Nailsmith', 'metNailsmith'],
        ['pin_shop_relic_dealer', 'Lemm, relic seeker', 'metRelicDealerShop'],
        ['pin_shop_banker', 'Millibelle, banker', 'metBanker'],
        ['pin_shop_hunter', 'Hunter', 'metHunter'],
        ['pin_shop_dream_moth', 'Seer', 'metMoth'],
        ['pin_god_seeker', 'Godseeker', 'godseekerUnlocked'],
    ] as const;
    const peopleOf = (mark: string) =>
        pinsIn(build(first.id, fakeWorld([mark]).inputs()), leftKey).filter(
            p => p.category === 'people',
        );
    const told = (...facts: readonly StoryFact[]): GameState => {
        const now = been(left);
        return {
            ...now,
            flags: { ...now.flags, [STORY_KNOWN]: true },
            flagSets: { ...now.flagSets, [STORY_SET]: storyBits(facts, [left]) },
        };
    };
    const there = (pins: readonly MapLandmark[], now: GameState) =>
        pins
            .filter(p => !p.hiddenWhen || evaluate(p.hiddenWhen, now) !== 'met')
            .filter(p => holds(p.revealWhen, now) === 'met')
            .map(p => p.label);

    it.each(PEOPLE)('HK-44: %s is named once met, by a plain word till then', (mark, name, met) => {
        const pins = peopleOf(mark);
        const [plain, ...more] = there(pins, told());
        expect(more).toEqual([]);
        expect(plain).toBeDefined();
        expect(PEOPLE.map(p => p[1])).not.toContain(plain);
        expect(there(pins, told(met))).toEqual([name]);
        /* any other met names nobody here, and nor does a save whose story can't be read */
        const others = PEOPLE.flatMap(p => (p[2] === met ? [] : [p[2]]));
        expect(there(pins, told(...others))).toEqual([plain]);
        const unread = { ...been(left), flags: { [VISITED_KNOWN]: true, [STORY_KNOWN]: false } };
        expect(there(pins, unread)).toEqual([plain]);
        /* one place, two names, and no two pins of one id */
        expect(new Set(pins.map(p => p.world.join())).size).toBe(1);
        expect(new Set(pins.map(p => p.id)).size).toBe(pins.length);
    });

    it('HK-44: the grubs’ father, whom no field says was met, goes by his home', () => {
        expect(peopleOf('pin_grub_king').map(p => p.label)).toEqual(['The grubs’ home']);
    });

    it('HK-44: Missions names none of them', () => {
        const words = JSON.stringify([pack.catalogue.walkthrough, pack.catalogue.missions]);
        const names = PEOPLE.map(([, name]) => name.split(',')[0] ?? name);
        /* the seer and the hunter are words too, and neither is in it */
        for (const name of [...names, 'Jiji', 'Grubfather'])
            expect(words).not.toMatch(new RegExp(`\\b${name}\\b`));
    });
});

describe('where the story’s next step is (HK-39)', () => {
    const walkthrough = need(pack.catalogue.walkthrough, 'no walkthrough');
    const goals = knownGoalPins(walkthrough);
    const story = fakeWorld([], 0, { hasStory: true }).inputs();
    const onWhole = need(build(WHOLE_MAP_ID, story).shared[0], 'no whole map').landmarks;

    it.each(AREAS.map(a => [a.name, a.id] as const))(
        'HK-39: every step of %s is marked on each of its rooms’ maps, for that step alone',
        (_, id) => {
            const { places } = build(id, story);
            const wanted = goals.find(g => g.locationId === id)?.pinIds ?? [];
            for (const key of places.keys()) {
                const marks = layerOf(places.get(key)).landmarks.filter(l => l.goal);
                expect(marks.map(l => l.id)).toEqual(wanted);
                expect(goalPinProblems(marks, goals)).toEqual([]);
                /* one that waited for its room would never show the way to a new one */
                expect(marks.filter(l => l.revealWhen || l.hiddenWhen || l.cell)).toEqual([]);
            }
        },
    );

    it('HK-39: and on the whole map, at the same door or thing', () => {
        const marks = onWhole.filter(l => l.goal);
        expect(marks.map(l => l.id).sort()).toEqual(goals.flatMap(g => g.pinIds).sort());
        expect(goalPinProblems(marks, goals)).toEqual([]);
        /* a door is found by its name, and a thing too */
        const at = (scene: string, spot: string) => {
            const step = need(
                STEP_PLACES.find(s => s.scene === scene && s.spot === spot),
                spot,
            );
            const { places } = build(step.area, story);
            const pin = layerOf(places.get(roomKey(scene))).landmarks.find(
                l => l.id === step.pinId,
            );
            return pin?.world.map(n => Math.round(n));
        };
        expect(at('Crossroads_10', 'Key Giver')).toEqual([SPOT_AT[0], 0, SPOT_AT[1]]);
        expect(at('Tutorial_01', 'right1')).toEqual([WIDTH, 0, DOOR_Y]);
    });

    it('a step whose thing is no longer in its room stops the build', () => {
        const [step] = STEP_PLACES.filter(s => s.scene === 'Crossroads_10');
        const area = need(step, 'no step').area;
        const world = fakeWorld([], 0, { hasStory: true, without: 'Key Giver' });
        expect(() => build(area, world.inputs())).toThrow(/no Key Giver in Crossroads_10/);
    });
});

describe('the whole map (HK-07)', () => {
    it('HK-07: has every room and a name for each area that opens it', () => {
        const [layer] = whole.shared;
        const cells = new Set(whole.drawing.layers.flatMap(l => l.cells ?? []));
        expect(cells.size).toBe(FAKE_ROOMS.length);
        expect(Object.keys(layer?.exploredWhen ?? {}).sort()).toEqual([...cells].sort());
        const names = layer?.landmarks.filter(l => l.id.startsWith('area-')) ?? [];
        const named = AREAS.map(a =>
            names.filter(
                l => l.label === (l.label === OWN_NAME ? OWN_NAME : a.name) && l.area === a.id,
            ),
        );
        expect(named.flat()).toHaveLength(names.length);
        named.forEach((own, i) => {
            expect(own[0]?.opensPlace).toBe(AREAS[i]?.id);
            /* a room is a place on its area's own map */
            const rooms = FAKE_ROOMS.filter(r => r.area === i).map(r => roomKey(r.scene));
            own.slice(1).forEach(l => expect(rooms).toContain(l.opensPlace));
        });
    });

    it('HK-09: an area has one name: on the player’s room, or the one visited nearest its middle', () => {
        const rooms = ROOMS.filter(r => r.area === second.id)
            .slice(0, 3)
            .map(r => r.scene);
        const [a = '', b = '', c = ''] = rooms;
        const [layer] = build(WHOLE_MAP_ID, fakeWorld([], 0, { rooms: 3 }).inputs()).shared;
        const pinsShown = (now: GameState) =>
            (layer?.landmarks ?? [])
                .filter(l => l.label === second.name)
                .filter(l => l.hiddenWhen && evaluate(l.hiddenWhen, now) !== 'met');
        /* in a row, so the second is nearest the middle; each is six of the map's units across */
        const across = (now: GameState) => pinsShown(now).map(l => Math.round(l.world[0] / 6) - 2);
        expect(across(been(a, b, c))).toEqual([1]);
        expect(across(been(a, b))).toEqual([1]);
        expect(across(been(a))).toEqual([0]);
        expect(across(been(c))).toEqual([2]);
        expect(across(been(a, c))).toHaveLength(1);
        expect(across(been(a, c))).not.toEqual([1]);
        /* a map shown whole, of an area not visited */
        expect(across(been())).toEqual([1]);
        /* the player's own room, wherever the middle is, as the app marks "you are here" */
        for (const [n, scene] of rooms.entries()) {
            const now = inRoom(been(a, b, c), scene);
            expect(across(now)).toEqual([n]);
            expect(pinsShown(now).map(l => pinStandsOn(l, now.locationId))).toEqual([true]);
        }
        /* nothing read of the rooms visited: no save open, or a list that can't be read */
        const unread: GameState = { ...been(), flags: { [VISITED_KNOWN]: false }, flagSets: {} };
        expect(across(unread)).toEqual([1]);
        expect(across({ ...inRoom(unread, c), flagSets: { [HERE_SET]: areaBits([c]) } })).toEqual([
            2,
        ]);
    });
});
