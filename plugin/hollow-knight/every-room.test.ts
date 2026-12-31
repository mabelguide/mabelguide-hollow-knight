import fs from 'node:fs';
import path from 'node:path';
import {
    createEvaluationContext,
    evaluate,
    guard,
    knownGoalPins,
    type InputFile,
    type LocationMeta,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { fieldsOf, UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { Scene, type Collider, type Point } from '../unity/scene.js';
import { CLASS } from '../unity/serialized-file.js';
import { AREAS } from './areas.js';
import { isHider, wallBit } from './bits.js';
import { cellsIn, layerOf, onPaper, readDrawing } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { partShown, put, takeBack, type Fit } from './frame.js';
import { readGameMap, type Box, type MapRoom } from './game-map.js';
import { GROUND, gridOf, OPEN, PER_UNIT, REACHED } from './grid.js';
import { roomKey } from './hash.js';
import { areaSheet, planArea, roomsIn, WHOLE_MAP_ID } from './map.js';
import { openGroundOf } from './open-ground.js';
import { PICKUPS } from './pickups.js';
import { PIN_CATEGORIES } from './pin-categories.js';
import { pinsOf } from './pins.js';
import { fitOf } from './room-drawing.js';
import { readRoomFile, type RoomFile } from './room-file.js';
import { pack } from './pack.js';
import { coveredGround } from './covered-ground.js';
import { coversOf } from './covers.js';
import { firstLook } from './first-look.js';
import { sceneryOf } from './room-scenery.js';
import { ROOMS } from './rooms.js';
import { FakeGame } from './running.fixtures.js';
import { source } from './source.js';
import { wasmFolder } from './wasm.fixtures.js';
import { fakeWorld, FLOOR, HEIGHT, roomOf } from './world.fixtures.js';

/*
 * HK-08 and HK-20, over the built maps' own data: what a room's file has against what was drawn of
 * it, and where the arrow goes when the running game says the player stands there. On a made-up world
 * always, and on every room of the game where its files are at hand.
 */

const GAME = process.env.HOLLOW_KNIGHT_GAME;
/* the whole game is read twice: no time budget is under test */
const WHOLE_GAME_MS = 900_000;
/* how far over the ground a thing may hang, in the game's units */
const ADRIFT = 4;

function filesOf(game: string): InputFile[] {
    const data = path.join(game, 'hollow_knight_Data');
    return fs
        .readdirSync(data, { withFileTypes: true })
        .filter(f => f.isFile())
        .map(({ name }) => {
            const file = fs.openSync(path.join(data, name), 'r');
            return {
                name: `hollow_knight_Data/${name}`,
                size: fs.fstatSync(file).size,
                read: (offset, length) => {
                    const bytes = new Uint8Array(length);
                    let got = 0;
                    while (got < length) {
                        const n = fs.readSync(file, bytes, got, length - got, offset + got);
                        guard(n > 0, () => `${name} ended early`);
                        got += n;
                    }
                    return bytes;
                },
            };
        });
}

/*
 * The game without the pixels its rooms are drawn with: the maps are laid out the same and only not
 * painted, which takes the builder's own WebAssembly.
 */
const unpaintedFilesOf = (game: string) =>
    filesOf(game).filter(({ name }) => !name.endsWith('/sharedassets0.assets.resS'));

/* the middle of every square a player can stand in: open, with ground under it */
function floorsOf(file: RoomFile): Point[] {
    const seen = openGroundOf(file).grid;
    const ground = gridOf(file);
    const floors: Point[] = [];
    for (let y = 1; y < ground.height; y++)
        for (let x = 0; x < ground.width; x++) {
            /* a seam between two shapes, open to nobody, is filled in */
            const isOpen = ground.at(x, y) === OPEN && seen.at(x, y) !== GROUND;
            if (isOpen && ground.at(x, y - 1) === GROUND)
                floors.push([(x + 0.5) / PER_UNIT, (y + 0.5) / PER_UNIT]);
        }
    return floors;
}

/* the outline is smoothed: a point is drawn when it or one this near it is, in the game's units */
const NEARLY = 0.5;
/* a door stands on its room's edge, a bench in its own ground */
const BESIDE = 1.5;
const around = ([x, y]: Point, by: number): Point[] => [
    [x, y],
    [x, y + by],
    [x, y - by],
    [x - by, y],
    [x + by, y],
];

/* Where the page puts a player standing there, by the state the running game's memory gives. */
function playedIn() {
    const game = new FakeGame();
    const session = need(source.createSession(game.memory), 'no session');
    session.poll();
    return (scene: string, at: Point, places: ReadonlyMap<string, LocationMeta>) => {
        game.play({ scene, at });
        const state = need(session.poll(), 'no state');
        const { x, z } = need(state.position, `nobody in ${scene}`);
        const opened = places.get(state.locationId);
        const shows = need(
            layerOf(opened).exploredWhen?.[state.locationId],
            `${scene} can never be shown`,
        );
        const isShown =
            evaluate(shows, state, createEvaluationContext(pack.catalogue, state)) === 'met';
        return { opened, at: [x, z] as const, isShown };
    };
}

function cutFrom(inputs: readonly InputFile[]) {
    const extractor = hollowKnightExtractor();
    const game = new UnityGame(inputs);
    const { rooms } = readGameMap(game);
    const cut: string[] = [];
    const files = new Map(rooms.map(r => [r.scene, readRoomFile(game, r.scene)]));
    const fileOf = ({ scene }: MapRoom) => need(files.get(scene), scene);
    const [gaps, gapsWhole]: [number[], number[]] = [[], []];
    let floors = 0;
    const lost: string[] = [];
    for (const area of AREAS) {
        const outputs = extractor.buildAsset(area.id, inputs);
        const plan = outputs.find(o => o.kind === 'floorplan');
        guard(plan?.kind === 'floorplan', 'no drawing');
        const drawing = readDrawing(plan.drawing);
        const places = new Map(
            outputs.flatMap(o => (o.kind === 'location' ? [[o.id, o.location] as const] : [])),
        );
        const own = rooms.filter(r => r.area === area.id);
        const isOnPaper = ([x, y]: Point) =>
            x >= 0 && y >= 0 && x <= plan.drawing.width && y <= plan.drawing.height;
        const isDrawnNear = (
            cells: readonly string[],
            place: LocationMeta,
            at: Point,
            by: number,
        ) => around(at, by).some(p => cells.some(c => drawing.isDrawn(c, onPaper(place, p))));
        for (const room of own) {
            const key = roomKey(room.scene);
            const place = places.get(key);
            guard(place, () => `${room.scene} was not built`);
            const file = fileOf(room);
            /* the room and its hidden places */
            const cells = [key, ...Object.keys(layerOf(place).secretWhen ?? {})].filter(
                c => c === key || c.startsWith(`${key}-`),
            );
            const stood = floorsOf(file);
            const play = playedIn();
            /* from one end of the room to the other */
            for (const n of [0, 0.25, 0.5, 0.75, 1]) {
                const from = need(stood[Math.floor(n * (stood.length - 1))], room.scene);
                const { opened, at, isShown } = play(room.scene, from, places);
                if (opened !== place || !isShown || !isDrawnNear(cells, opened, at, NEARLY))
                    lost.push(`${room.scene}: ${from.join()}`);
            }
            for (const at of stood) {
                floors++;
                if (!isDrawnNear(cells, place, at, NEARLY))
                    cut.push(`${room.scene}: floor ${at.join()}`);
            }
            /* a door or a thing that stood on open ground before anything was cut still does */
            const before = gridOf(file);
            for (const { name, at } of [...file.ways, ...file.things]) {
                const spot = inside(at, file, NEARLY);
                /* a seam a square wide is smoothed away */
                const near = around(spot, BESIDE).filter(p =>
                    around(p, 1 / PER_UNIT).every(
                        ([x, y]) =>
                            before.at(Math.floor(x * PER_UNIT), Math.floor(y * PER_UNIT)) === OPEN,
                    ),
                );
                const isShown = near.length === 0 || isDrawnNear(cells, place, spot, BESIDE);
                if (!isShown || !isOnPaper(onPaper(place, spot)))
                    cut.push(`${room.scene}: ${name}`);
            }
        }
        const [first] = places.values();
        for (const pin of layerOf(first).landmarks)
            if (pin.kind !== 'calibration') {
                const at = onPaper(first, [pin.world[0], pin.world[2]]);
                if (!isOnPaper(at)) cut.push(`${area.id}: ${pin.label}`);
            }
        /* where a room's box is on the paper, the same step from the game's map for every room */
        const { affine } = layerOf(places.get(area.id));
        const paper: Fit = { sx: affine[0], sy: -affine[4], dx: affine[2], dy: affine[5] };
        for (const room of own) {
            const file = fileOf(room);
            const part = partShown(file, openGroundOf(file).grid, room);
            const place = places.get(roomKey(room.scene));
            const { box } = room;
            for (const [a, b] of [
                [part.x, part.y, box.x, box.y],
                [part.x + part.w, part.y + part.h, box.x + box.w, box.y + box.h],
            ].map(([x = 0, y = 0, u = 0, v = 0]) => [onPaper(place, [x, y]), put(paper, [u, v])]))
                if (!a || !b || apart(a, b) > 0.01) cut.push(`${room.scene}: out of line`);
        }
        gaps.push(
            ...doorGaps(own, fileOf, (r, at) =>
                takeBack(paper, onPaper(places.get(roomKey(r.scene)), at)),
            ),
        );
        gapsWhole.push(...doorGaps(own, fileOf, (r, at) => filling(r.box, fileOf(r), at)));
    }
    return { rooms: rooms.length, floors, cut, lost, gap: mean(gaps), gapWhole: mean(gapsWhole) };
}

const inside = ([x, y]: Point, { width, height }: RoomFile, by = 0): Point => [
    Math.min(Math.max(x, by), width - by),
    Math.min(Math.max(y, by), height - by),
];

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (all: readonly number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;

/* a point of a room on the game's map, were all of the room to fill its box */
const filling = (box: Box, { width, height }: RoomFile, [x, y]: Point): Point => [
    box.x + (x / width) * box.w,
    box.y + (y / height) * box.h,
];

/* how far each door is, on the game's map, from the one it leads to in the same area */
function doorGaps(
    rooms: readonly MapRoom[],
    fileOf: (room: MapRoom) => RoomFile,
    onGameMap: (room: MapRoom, at: Point) => Point,
): number[] {
    return rooms.flatMap(room =>
        fileOf(room).ways.flatMap(way => {
            const other = rooms.find(r => r.scene === way.to);
            const backs = other ? fileOf(other).ways.filter(w => w.to === room.scene) : [];
            if (!other || backs.length === 0) return [];
            const from = onGameMap(room, inside(way.at, fileOf(room)));
            return [
                Math.min(
                    ...backs.map(b => apart(from, onGameMap(other, inside(b.at, fileOf(other))))),
                ),
            ];
        }),
    );
}

/* the womb in the Crossroads, the vine beside it, and the Ancient Basin */
const INFECTED_FROM_THE_START = [
    'Abyss_17',
    'Abyss_19',
    'Abyss_20',
    'Crossroads_21',
    'Crossroads_22',
];

/* the dark that lifts as the player comes to it is over another part of its room: it stands in plain
 * sight, and only its pin waits */
const DARK_ELSEWHERE = 'Fungus3_39 Shiny Item Stand';

describe('HK-49, HK-54, HK-58: what was settled on the real files still holds', () => {
    it.runIf(GAME)(
        'HK-11, HK-59: no two walls or covers of the map’s rooms share a bit, or one would open the other',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const byBit = new Map<number, Set<string>>();
            for (const { scene: room } of ROOMS) {
                const scene = new Scene(game.scene(room));
                const { file } = scene;
                /* all the running game can have down as done, and all the map asks for */
                const names = [
                    ...game
                        .scripts(file, new Set(['PersistentBoolItem']))
                        .map(({ id }) => scene.gameObject(file.reader(id).ref().id).name)
                        .filter(isHider),
                    ...readRoomFile(game, room, [], scene).breakables.map(b => b.wall),
                    ...coversOf(game, scene, firstLook(game, scene)).map(c => c.record),
                ];
                for (const name of names) {
                    const bit = wallBit(room, name);
                    byBit.set(bit, (byBit.get(bit) ?? new Set()).add(`${room}: ${name}`));
                }
            }
            expect(byBit.size).toBeGreaterThan(0);
            expect([...byBit.values()].filter(all => all.size > 1).map(all => [...all])).toEqual(
                [],
            );
        },
        WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-45: a map’s paper, measured before any room is read, holds all that is drawn of each',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const map = readGameMap(game);
            const out: string[] = [];
            for (const area of AREAS) {
                const rooms = roomsIn(map, area);
                const { paper } = areaSheet(rooms);
                for (const { shown, room } of planArea(game, rooms)) {
                    const [left, top] = put(paper.fit, [shown.x, shown.y + shown.h]);
                    const [right, bottom] = put(paper.fit, [shown.x + shown.w, shown.y]);
                    const isIn = left >= 0 && top >= 0;
                    if (!isIn || right > paper.width || bottom > paper.height) out.push(room.scene);
                }
            }
            expect(out).toEqual([]);
        },
        WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-48: every cell the outline of a map draws has its own area of the picture, if an empty one',
        async () => {
            const game = GAME ?? '';
            const names = filesOf(game).map(({ name }) => path.join(game, name));
            const inputs = await wasmFolder(game, names);
            const extractor = hollowKnightExtractor();
            for (const id of [...AREAS.map(a => a.id), WHOLE_MAP_ID]) {
                const plan = extractor.buildAsset(id, inputs).find(o => o.kind === 'floorplan');
                guard(plan?.kind === 'floorplan', () => `no drawing of ${id}`);
                const { outlined, withArea } = cellsIn(plan.drawing);
                expect(outlined.size).toBeGreaterThan(0);
                expect([...outlined].filter(cell => !withArea.has(cell)), id).toEqual([]);
            }
        },
        /* every map is painted, the Whole one from every room again */
        2 * WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-04: no mark stands over nothing: each is on its room’s ground, or at a door of it',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const map = readGameMap(game);
            const adrift: string[] = [];
            for (const area of AREAS) {
                const rooms = roomsIn(map, area);
                const { fit } = areaSheet(rooms).paper;
                const plans = planArea(game, rooms);
                const marks = map.marks.filter(m => m.area.id === area.id);
                for (const { at, pin } of pinsOf(plans, { marks, grubs: [] }, fit)) {
                    if (!pin.revealWhen || pin.category === PIN_CATEGORIES.pickups) continue;
                    /* one in a hidden place shows with that place */
                    const plan = plans.find(p => pin.cell === roomKey(p.room.scene));
                    if (!plan) continue;
                    const own = takeBack(fitOf(plan, fit), at);
                    const [ground, ...doors] = [plan.openAt(own), ...plan.ways.map(w => w.at)].map(
                        ([x, y]) => Math.hypot(x - own[0], y - own[1]),
                    );
                    /* a thing stands a little in the ground */
                    if ((ground ?? 0) > ADRIFT && !doors.some(far => far < 1))
                        adrift.push(`${plan.room.scene} ${pin.label} ${Math.round(ground ?? 0)}`);
                }
            }
            expect(adrift).toEqual([]);
        },
        WHOLE_GAME_MS,
    );

    /* the rule goes by what the scenes do; the names here only check it */
    it.runIf(GAME)(
        'HK-58: on every room’s picture nothing is there to be taken, and the infection only where a new save has it',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const taken: string[] = [];
            const infected = new Set<string>();
            for (const { scene: name } of ROOMS) {
                const scene = new Scene(game.scene(name));
                sceneryOf(game, scene, firstLook(game, scene), (id, why) => {
                    if (why) return;
                    const { name: thing } = scene.gameObject(id);
                    if (/^infected_/.test(thing)) infected.add(name);
                    if (/^(Shiny Item|Heart Piece|Vessel Fragment|Dream Plant Orb)/.test(thing))
                        taken.push(`${name} ${thing}`);
                });
            }
            expect(taken).toEqual([]);
            expect([...infected].sort()).toEqual(INFECTED_FROM_THE_START);
        },
        WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-59: the picture of no room shows where a thing kept covered is, before it is uncovered',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const shown: string[] = [];
            for (const sceneName of new Set(PICKUPS.map(p => p.scene))) {
                const scene = new Scene(game.scene(sceneName));
                const file = readRoomFile(game, sceneName, [], scene);
                const open = openGroundOf(file);
                const covers = coversOf(game, scene, firstLook(game, scene));
                const { cells } = coveredGround(open, covers);
                for (const { pickup, at } of file.pickups) {
                    if (pickup.covers.length === 0) continue;
                    /* it can stand a little in the ground: the open square nearest to it */
                    const { width } = open.grid;
                    let [nearest, own] = [Infinity, 0];
                    cells.forEach((cell, n) => {
                        const x = (n % width) + 0.5 - at[0] * PER_UNIT;
                        const y = Math.floor(n / width) + 0.5 - at[1] * PER_UNIT;
                        const far = Math.hypot(x, y);
                        if (cell >= REACHED && far < nearest) [nearest, own] = [far, cell];
                    });
                    if (own === REACHED) shown.push(`${sceneName} ${pickup.name}`);
                }
            }
            expect(shown).toEqual([DARK_ELSEWHERE]);
        },
        WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-53, HK-54: each thing to pick up is there from the start or not, and under what, as its room’s file says',
        () => {
            const game = new UnityGame(filesOf(GAME ?? ''));
            const wrong: string[] = [];
            for (const sceneName of new Set(PICKUPS.map(p => p.scene))) {
                const { pickups } = readRoomFile(game, sceneName);
                const file = game.scene(sceneName);
                const scene = new Scene(file);
                const saved = new Set(
                    game
                        .scripts(file, new Set(['PersistentBoolItem']))
                        .map(({ id }) => file.reader(id).ref().id),
                );
                const covers = coversIn(game, scene).filter(c => saved.has(c.gameObject));
                for (const { pickup, at } of pickups) {
                    const own = file
                        .idsOf(CLASS.gameObject)
                        .filter(id => scene.gameObject(id).name === pickup.name)
                        .filter(
                            id => apart([scene.place(id).at.e, scene.place(id).at.f], at) === 0,
                        );
                    const say = (what: string) =>
                        wrong.push(`${sceneName} ${pickup.name}: ${what}`);
                    if (own.some(id => scene.place(id).on === pickup.isLater))
                        say('from the start');
                    if (pickup.isRecorded && !own.some(id => saved.has(id))) say('no record');
                    const over = covers.filter(c => c.paths.some(p => isWithin(p, at)));
                    const names = [...new Set(over.map(c => c.name))].sort();
                    if (names.join() !== [...pickup.covers].sort().join())
                        say(`under ${names.join()}`);
                }
            }
            expect(wrong).toEqual([]);
        },
        WHOLE_GAME_MS,
    );
});

/* a cover is a patch of dark that a state machine of this name takes away once the player is in it;
 * one named for a sound only plays it */
const UNCOVERS = 'unmasker';
function coversIn(game: UnityGame, scene: Scene): Collider[] {
    const { file } = scene;
    const covers = new Set(
        game.scripts(file, new Set(['PlayMakerFSM'])).flatMap(({ id }) => {
            const gameObject = file.reader(id).ref().id;
            const r = fieldsOf(file, id);
            r.skip(4);
            r.ref();
            return r.string() === UNCOVERS ? [gameObject] : [];
        }),
    );
    return Array.from({ length: 32 }, (_, layer) => scene.colliders(layer))
        .flat()
        .filter(c => c.isTrigger && covers.has(c.gameObject) && !/sound/i.test(c.name));
}
function isWithin(line: readonly Point[], [px, py]: Point): boolean {
    let isIn = false;
    line.forEach(([ax, ay], n) => {
        const [bx, by] = line[(n + 1) % line.length] ?? [ax, ay];
        if (ay > py !== by > py && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) isIn = !isIn;
    });
    return isIn;
}

describe('HK-08: a room is drawn to where the player can be', () => {
    const inputs = fakeWorld(['pin_bench', 'pin_stag_station'], 0, { isOpen: true }).inputs();

    it('HK-08, HK-20: cuts no floor, door or pin of a made-up world, and the arrow stands on each room’s floor', () => {
        const { rooms, floors, cut, lost, gap, gapWhole } = cutFrom(inputs);
        expect(cut).toEqual([]);
        expect(lost).toEqual([]);
        expect(rooms).toBe(AREAS.length * 2);
        expect(floors).toBeGreaterThan(rooms);
        expect(gap).toBeLessThanOrEqual(gapWhole + 1e-6);
    });

    it('HK-08: leaves the empty sky over an open room out', () => {
        const [area] = AREAS;
        const outputs = hollowKnightExtractor().buildAsset(area?.id ?? '', inputs);
        const plan = outputs.find(o => o.kind === 'floorplan');
        guard(plan?.kind === 'floorplan', 'no drawing');
        const key = roomKey(roomOf(0, 1));
        const place = outputs.find(o => o.kind === 'location' && o.id === key);
        guard(place?.kind === 'location', 'no room');
        const { isDrawn } = readDrawing(plan.drawing);
        const at = (y: number) => isDrawn(key, onPaper(place.location, [20, y]));
        expect(at(FLOOR + 1)).toBe(true);
        expect(at(FLOOR + 8)).toBe(true);
        expect(at(HEIGHT - 1)).toBe(false);
    });

    it.runIf(GAME)(
        'HK-08, HK-20: cuts no floor, door or pin of any room of the game, and the arrow stands on each one’s floor',
        () => {
            const { rooms, floors, cut, lost, gap, gapWhole } = cutFrom(
                unpaintedFilesOf(GAME ?? ''),
            );
            expect(cut).toEqual([]);
            expect(lost).toEqual([]);
            expect(rooms).toBe(ROOMS.length);
            expect(floors).toBeGreaterThan(rooms);
            /* a room drawn from part of its file meets its neighbours better, not worse */
            expect(gap).toBeLessThanOrEqual(gapWhole);
        },
        WHOLE_GAME_MS,
    );

    it.runIf(GAME)(
        'HK-39, HK-41: every step’s mark and every errand’s is on the maps of the real game',
        () => {
            const extractor = hollowKnightExtractor();
            const files = unpaintedFilesOf(GAME ?? '');
            const pinsOn = new Map(
                AREAS.map(({ id }) => {
                    const outputs = extractor.buildAsset(id, files);
                    const place = outputs.find(o => o.kind === 'location' && o.id === id);
                    guard(place?.kind === 'location', id);
                    return [id as string, layerOf(place.location).landmarks] as const;
                }),
            );
            const walkthrough = need(pack.catalogue.walkthrough, 'no walkthrough');
            const wanted = [
                ...knownGoalPins(walkthrough).flatMap(g =>
                    g.pinIds.map(pinId => ({ locationId: g.locationId, pinId })),
                ),
                ...pack.catalogue.missions.flatMap(m => m.pins ?? []),
            ];
            const lost = wanted.filter(
                ({ locationId, pinId }) =>
                    pinsOn.get(locationId)?.filter(p => p.id === pinId).length !== 1,
            );
            expect(lost).toEqual([]);
        },
        WHOLE_GAME_MS,
    );
});
