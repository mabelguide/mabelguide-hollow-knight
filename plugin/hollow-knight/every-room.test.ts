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
import { UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { layerOf, onPaper, readDrawing } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { partShown, put, takeBack, type Fit } from './frame.js';
import { readGameMap, type Box, type MapRoom } from './game-map.js';
import { GROUND, gridOf, OPEN, PER_UNIT } from './grid.js';
import { roomKey } from './hash.js';
import { openGroundOf } from './open-ground.js';
import { readRoomFile, type RoomFile } from './room-file.js';
import { pack } from './pack.js';
import { ROOMS } from './rooms.js';
import { FakeGame } from './running.fixtures.js';
import { source } from './source.js';
import { fakeWorld, FLOOR, HEIGHT, roomOf } from './world.fixtures.js';

/*
 * HK-08 and HK-20, over the built maps' own data: what a room's file has against what was drawn of
 * it, and where the arrow goes when the running game says the player stands there. On a made-up world
 * always, and on every room of the game where its files are at hand.
 */

const GAME = process.env.HOLLOW_KNIGHT_GAME;
/* the whole game is read twice: no time budget is under test */
const WHOLE_GAME_MS = 900_000;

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
            const { rooms, floors, cut, lost, gap, gapWhole } = cutFrom(filesOf(GAME ?? ''));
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
            const files = filesOf(GAME ?? '');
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
