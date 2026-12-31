import {
    guard,
    type Condition,
    type FloorplanDrawingOutput,
    type LocationMeta,
    type MapLandmark,
    type MapLayer,
    type SharedLayer,
} from '@mabelguide/sdk';
import type { UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { Scene, type Point } from '../unity/scene.js';
import { AREAS, type Area } from './areas.js';
import {
    hasBit,
    isAnyVisited,
    isHere,
    isReached,
    isVisited,
    isVisitedKnown,
    VISITED_SET,
} from './bits.js';
import { AREA_COLOURS, DOOR, LINK } from './colours.js';
import { paperFor, put, takeBack, type Fit } from './frame.js';
import type { GameMap, MapRoom } from './game-map.js';
import { roomKey } from './hash.js';
import { closeUpOf } from './close-ups.js';
import { coveredGround } from './covered-ground.js';
import { coversOf } from './covers.js';
import { firstLook } from './first-look.js';
import type { FloorPicture, OpenRoom, Paper, ReadRoom } from './floor-picture.js';
import { boxesOf, laidIn, pieceKey, type Drawings } from './map-pictures.js';
import { hiddenPickups, pinIn, pinsOf, stepPins, toWorld } from './pins.js';
import {
    coveredKey,
    fitOf,
    isPlaceFound,
    isPocketOpen,
    pathPoint,
    pocketKey,
    planRoom,
    shapeOf,
    wallsOf,
    type CoveredPlan,
    type RoomPlan,
} from './room-drawing.js';
import { ownNameOf, type RoomRow } from './rooms.js';
import { readRoomFile } from './room-file.js';
import { STEP_PLACES } from './walkthrough.js';

/*
 * An area's map. The running game gives a place in a room's own world and nothing says live where
 * that room lies, so each room is a place of the app's with the area's one drawing, and its own way
 * onto it (`affine`). The area is a place too, for opening it from the whole map.
 */

const WORLD = 'Hallownest';
/* about four of the drawing's units to one of the game's */
const AREA_PAPER = { perUnit: 170, margin: 40 };
const HYSTERESIS_MS = 0;
/* the app keeps a line's width on the screen at any zoom: any wider and a phone shows only lines */
const WALL_WIDTH = 1.25;
export const DOOR_WIDTH = 4;
const LINK_WIDTH = 1.5;
/* a door is about four of the game's units tall */
const DOOR_REACH = 2.2;
/* two doors this near on paper need no line between them */
const NEAR = 14;
/* and two this far apart would have it cross half the area */
const FAR = 260;

type Layer = FloorplanDrawingOutput['layers'][number];

export interface AreaMap {
    readonly area: Area;
    readonly drawing: FloorplanDrawingOutput;
    readonly locations: ReadonlyArray<{ readonly id: string; readonly location: LocationMeta }>;
}

export function roomsIn(map: GameMap, area: Area): MapRoom[] {
    const rooms = map.rooms.filter(r => r.area === area.id);
    guard(rooms.length > 0, () => `the game's map has no ${area.name}`);
    return rooms;
}

/** An area's rooms, `known` if they were planned before; `floor` is given each as it is read. A room's
 * scene is big: each is let go before the next is read. */
export function planArea(
    game: UnityGame,
    rooms: readonly MapRoom[],
    floor: Pick<FloorPicture, 'read' | 'expect' | 'lay'> | null = null,
    known?: readonly CoveredPlan[],
): CoveredPlan[] {
    if (known && !floor) return [...known];
    return rooms.map((room, n) => {
        const scene = new Scene(game.scene(room.scene));
        const plan =
            known?.[n] ??
            planRoom(room, readRoomFile(game, room.scene, spotsIn(room.scene), scene));
        const { covered, read } = readForPicture(game, plan, scene, floor);
        floor?.expect(covered);
        /* what stops here stops the map, by the room's name: no other part of the build would say it */
        if (read) floor?.lay(read);
        return covered;
    });
}

function readForPicture(
    game: UnityGame,
    plan: RoomPlan | CoveredPlan,
    scene: Scene,
    floor: Pick<FloorPicture, 'read'> | null,
): { readonly covered: CoveredPlan; readonly read: ReadRoom | null } {
    try {
        const open = { scene, first: firstLook(game, scene) };
        const covered = withCovers(game, plan, open);
        return { covered, read: floor?.read(covered, open) ?? null };
    } catch {
        /* this room goes without its picture, and the area keeps its map. There is no log to write
         * to here: the room's own part of the build reads the same and fails with why, which the
         * build's report says. A file read too often fails the whole part in the core, caught or not */
        return { covered: { ...plan, covered: null }, read: null };
    }
}

const withCovers = (
    game: UnityGame,
    plan: RoomPlan | CoveredPlan,
    { scene, first }: OpenRoom,
): CoveredPlan =>
    'covered' in plan
        ? plan
        : { ...plan, covered: coveredGround(plan, coversOf(game, scene, first)) };

/* what the story's steps look for in a room, but for its doors, which are read anyway */
const DOOR_NAME = /^(left|right|top|bot|door)/;
const spotsIn = (scene: string): string[] =>
    STEP_PLACES.filter(s => s.scene === scene && !DOOR_NAME.test(s.spot)).map(s => s.spot);

/** Cells and what draws each: a cell with nothing to draw is left out. */
function layerOf(
    paint: Omit<Layer, 'paths' | 'cells'>,
    rows: ReadonlyArray<{ readonly cell: string; readonly path: string }>,
): Layer {
    const drawn = rows.filter(r => r.path !== '');
    return { ...paint, paths: drawn.map(r => r.path), cells: drawn.map(r => r.cell) };
}

function drawingOf(plans: readonly RoomPlan[], area: Area, paper: Paper, shapes: Layer | null) {
    const { ground, line } = AREA_COLOURS[area.id];
    const wall = { stroke: line, strokeWidth: WALL_WIDTH, lineCap: 'round' } as const;
    const fill = { fill: ground, fillRule: 'evenodd' } as const;
    const each = (path: (plan: RoomPlan, fit: Fit) => string) =>
        plans.map(plan => ({
            cell: roomKey(plan.room.scene),
            path: path(plan, fitOf(plan, paper.fit)),
        }));
    const hidden = plans.flatMap(plan =>
        plan.pockets.map((pocket, n) => ({
            cell: pocketKey(plan.room, n),
            lines: pocket.lines,
            plan,
            fit: fitOf(plan, paper.fit),
        })),
    );
    const layers = [
        layerOf(
            { stroke: LINK, strokeWidth: LINK_WIDTH, strokeOpacity: 0.7, lineCap: 'round' },
            linksOf(plans, paper.fit),
        ),
        layerOf(
            fill,
            each((plan, fit) => shapeOf(plan.ground, fit)),
        ),
        layerOf(
            fill,
            hidden.map(({ cell, lines, fit }) => ({ cell, path: shapeOf(lines, fit) })),
        ),
        layerOf(
            wall,
            each((plan, fit) => wallsOf(plan.ground, plan, fit)),
        ),
        layerOf(
            wall,
            hidden.map(({ cell, lines, plan, fit }) => ({
                cell,
                path: wallsOf(lines, plan, fit),
            })),
        ),
        layerOf(
            { stroke: DOOR, strokeWidth: DOOR_WIDTH, lineCap: 'round' },
            each((plan, fit) => plan.ways.map(w => doorPath(w, plan, fit)).join('')),
        ),
    ];
    return {
        width: paper.width,
        height: paper.height,
        layers: [
            ...layers.filter(l => l.paths.length > 0),
            ...(shapes ? [shapes] : []),
        ],
    };
}

/* a short bar across the way: upright at a room's side, flat at its top or floor and at a door in
 * the room's back wall */
function doorPath({ name, at }: RoomPlan['ways'][number], { size }: RoomPlan, fit: Fit): string {
    const [x, y] = at;
    const isSide = /^(left|right)/.test(name) && (x === 0 || x === size.width);
    const reach = DOOR_REACH * (isSide ? 1 : 0.7);
    const ends: Point[] = isSide
        ? [
              [x, y - reach],
              [x, y + reach],
          ]
        : [
              [x - reach, y],
              [x + reach, y],
          ];
    return `M${ends.map(p => pathPoint(put(fit, p))).join('L')}`;
}

/* The way between two doors the map draws apart, half with each room: a room not visited keeps its
 * own half. */
function linksOf(plans: readonly RoomPlan[], paper: Fit) {
    const byScene = new Map(plans.map(p => [p.room.scene, p]));
    return plans.map(plan => {
        const path = plan.ways
            .map(way => {
                const other = byScene.get(way.to);
                const backs = other?.ways.filter(w => w.to === plan.room.scene) ?? [];
                if (!other || backs.length === 0) return '';
                const from = put(fitOf(plan, paper), way.at);
                const far = ([x, y]: Point) => Math.hypot(x - from[0], y - from[1]);
                const [to] = backs
                    .map(w => put(fitOf(other, paper), w.at))
                    .sort((a, b) => far(a) - far(b));
                if (!to || far(to) < NEAR || far(to) > FAR) return '';
                const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
                return `M${pathPoint(from)}L${pathPoint(middle)}`;
            })
            .join('');
        return { cell: roomKey(plan.room.scene), path };
    });
}

const explored = (plans: readonly RoomPlan[]) =>
    Object.fromEntries(plans.map(({ room }) => [roomKey(room.scene), isVisited(room)]));

type When = readonly [cell: string, shows: Condition];
const secret = (plans: readonly RoomPlan[]): Record<string, Condition> =>
    Object.fromEntries(
        plans.flatMap((plan): When[] => [
            ...plan.pockets.map((_, n): When => [pocketKey(plan.room, n), isPocketOpen(plan, n)]),
            ...plan.room.pieces.map(({ piece }): When => [
                pieceKey(piece.name),
                hasBit(VISITED_SET, piece.index),
            ]),
        ]),
    );

/* cells that are only in the pictures: the outlines say nothing of what is covered */
const coveredPlaces = (plans: readonly CoveredPlan[]): When[] =>
    plans.flatMap(plan =>
        (plan.covered?.places ?? []).map((place, n): When => [
            coveredKey(plan.room, n),
            isPlaceFound(plan, place),
        ]),
    );

/* a layer needs three points that say where it lies */
const cornersOf = ({ width, height }: { width: number; height: number }, fit: Fit) =>
    [
        [0, 0],
        [width, 0],
        [0, height],
    ].map(([u = 0, v = 0], n): MapLandmark => ({
        id: `ref_${n}`,
        label: 'Map corner',
        world: toWorld(takeBack(fit, [u, v])),
        kind: 'calibration',
    }));

const affineOf = ({ sx, sy, dx, dy }: Fit): MapLayer['affine'] => [sx, 0, dx, 0, -sy, dy];

/* the longest side: a phone takes the whole of a bigger one apart to show a corner */
const LONGEST = 3072;
const scaleOf = ({ width, height }: { width: number; height: number }, most: number): number =>
    Math.min(most, LONGEST / Math.max(width, height));

/* known before any room is read, so that each can be painted while its scene is open: every room is
 * drawn inside its box on the game's map (every-room.test.ts, on the real files) */
const paperOf = (rooms: readonly MapRoom[], size: { perUnit: number; margin: number }) =>
    paperFor(boxesOf(laidIn(rooms)), size);

/** A map's paper, and the pixels of its picture to one of the paper's units. */
export interface Sheet {
    readonly paper: Paper;
    readonly scale: number;
}
const sheetOf = (paper: Paper, most: number): Sheet => ({ paper, scale: scaleOf(paper, most) });
export const areaSheet = (rooms: readonly MapRoom[]) => sheetOf(paperOf(rooms, AREA_PAPER), 1);
export const wholeSheet = (rooms: readonly MapRoom[]) => sheetOf(paperOf(rooms, WHOLE_PAPER), 2);

/** What a room is called, and when that name is known. */
function calledIn(area: Area, room?: RoomRow): { name: string; reachedWhen: Condition } {
    const own = room && ownNameOf(room.scene);
    return room && own !== undefined
        ? { name: own, reachedWhen: isVisited(room) }
        : { name: area.name, reachedWhen: isReached(area) };
}

/** `shapes`: what of its picture is each cell's, null with no pictures of the rooms. */
export function buildAreaMap(
    { plans, map, area }: { plans: readonly CoveredPlan[]; map: GameMap; area: Area },
    paper: Paper,
    drawings: Drawings,
    shapes: Layer | null,
): AreaMap {
    const own = <T extends { readonly area: Area }>(all: readonly T[]) =>
        all.filter(m => m.area.id === area.id);
    const pins = pinsOf(plans, { marks: own(map.marks), grubs: own(map.grubs) }, paper.fit);
    const closeUp = shapes && closeUpOf(plans, paper.fit, drawings);
    const secretWhen = {
        ...secret(plans),
        ...Object.fromEntries([...coveredPlaces(plans), ...hiddenPickups(plans)]),
    };
    /* a room goes by its area's name, so it is as reached as its area: the app keeps back the name
     * of any place not reached, wherever it stands */
    const locationWith = (fit: Fit, room?: RoomRow): LocationMeta => {
        const { name, reachedWhen } = calledIn(area, room);
        return {
            name,
            levels: [WORLD, name],
            reachedWhen,
            map: {
                viewBox: [paper.width, paper.height],
                hysteresisMs: HYSTERESIS_MS,
                layers: [
                    {
                        id: area.id,
                        name,
                        levels: [WORLD, name],
                        priority: 0,
                        rooms: [],
                        svg: `maps/${area.id}.svg`,
                        affine: affineOf(fit),
                        headingOffsetDeg: 0,
                        headingSign: 1,
                        landmarks: [...cornersOf(paper, fit), ...pins.map(p => pinIn(p, fit))],
                        exploredWhen: explored(plans),
                        ...(closeUp ? { closeUp } : {}),
                        ...(Object.keys(secretWhen).length > 0 ? { secretWhen } : {}),
                    },
                ],
            },
        };
    };
    return {
        area,
        drawing: drawingOf(plans, area, paper, shapes),
        locations: [
            { id: area.id, location: locationWith(paper.fit) },
            ...plans.map(plan => ({
                id: roomKey(plan.room.scene),
                location: locationWith(fitOf(plan, paper.fit), plan.room),
            })),
        ],
    };
}

export const WHOLE_MAP_ID = 'whole-map';
/* a phone shows the whole of it: a room is a few dozen of these across */
const WHOLE_PAPER = { perUnit: 40, margin: 40 };
const WHOLE_WALL_WIDTH = 0.75;

export function buildWholeMap(
    areas: ReadonlyArray<readonly [Area, readonly CoveredPlan[]]>,
    paper: Paper,
    shapes: Layer | null,
): {
    drawing: FloorplanDrawingOutput;
    layer: SharedLayer;
} {
    const plans = areas.flatMap(([, own]) => own);
    const layers = areas.flatMap(([area, own]): Layer[] => {
        const { ground, line } = AREA_COLOURS[area.id];
        const each = (path: (plan: RoomPlan, fit: Fit) => string) =>
            own.map(plan => ({
                cell: roomKey(plan.room.scene),
                path: path(plan, fitOf(plan, paper.fit)),
            }));
        return [
            layerOf(
                { fill: ground, fillRule: 'evenodd' },
                each((plan, fit) => shapeOf(plan.rough, fit)),
            ),
            layerOf(
                { stroke: line, strokeWidth: WHOLE_WALL_WIDTH, lineCap: 'round' },
                each((plan, fit) => wallsOf(plan.rough, plan, fit)),
            ),
        ];
    });
    return {
        drawing: {
            width: paper.width,
            height: paper.height,
            layers: [...layers, ...(shapes ? [shapes] : [])],
        },
        layer: {
            id: WHOLE_MAP_ID,
            name: 'Whole map',
            levels: ['Whole map'],
            priority: 1,
            rooms: [],
            svg: `maps/${WHOLE_MAP_ID}.svg`,
            viewBox: [paper.width, paper.height],
            affine: affineOf(paper.fit),
            headingOffsetDeg: 0,
            headingSign: 1,
            landmarks: [
                ...cornersOf(paper, paper.fit),
                ...areas.flatMap(([area, own]) => areaPins(area, own)),
                ...stepPins(plans, paper.fit).map(p => pinIn(p, paper.fit)),
            ],
            exploredWhen: explored(plans),
            secretWhen: { ...secret(plans), ...Object.fromEntries(coveredPlaces(plans)) },
        },
    };
}

/*
 * An area's name: on the player's own room in the area they are in, where the app marks it "you are
 * here", and elsewhere on the visited room nearest the area's middle. A pin can't move, so each room
 * has one and all but one are hidden; with none visited, or that not known, it is the nearest room's.
 * Two pins of a map can't stand for one place: the nearest room's opens the area and any other its
 * own room, which is the same drawing.
 */
function areaPins(area: Area, plans: readonly RoomPlan[]): MapLandmark[] {
    const mean = (k: 0 | 1) => plans.reduce((sum, p) => sum + p.middle[k], 0) / plans.length;
    const [x, y] = [mean(0), mean(1)];
    const far = ({ middle }: RoomPlan) => Math.hypot(middle[0] - x, middle[1] - y);
    const isOwn = ({ room }: RoomPlan) => Number(ownNameOf(room.scene) !== undefined);
    /* one with a name of its own stands for the area only where nothing else can */
    const byMiddle = [...plans].sort((a, b) => isOwn(a) - isOwn(b) || far(a) - far(b));
    return byMiddle.map((plan, n): MapLandmark => {
        const isFirst = n === 0;
        const { name, reachedWhen } = calledIn(area, plan.room);
        const notBeen: Condition = { not: isVisited(plan.room) };
        const isBetter: Condition = isFirst
            ? { all: [isVisitedKnown, notBeen, isReached(area)] }
            : {
                  any: [
                      { not: isVisitedKnown },
                      notBeen,
                      isAnyVisited(byMiddle.slice(0, n).map(p => p.room)),
                  ],
              };
        const isElsewhere: Condition = {
            all: [{ not: { at: roomKey(plan.room.scene) } }, { any: [isHere(area), isBetter] }],
        };
        return {
            id: isFirst ? `area-${area.id}` : `area-${area.id}-${n}`,
            label: name,
            kind: 'entry',
            world: toWorld(plan.middle),
            area: area.id,
            opensPlace: isFirst ? area.id : roomKey(plan.room.scene),
            ...(isFirst ? { standsFor: [roomKey(plan.room.scene)] } : {}),
            revealWhen: reachedWhen,
            ...(plans.length > 1 ? { hiddenWhen: isElsewhere } : {}),
        };
    });
}

export const areaById = (id: string): Area =>
    need(
        AREAS.find(a => a.id === id),
        () => `there is no area ${id}`,
    );
