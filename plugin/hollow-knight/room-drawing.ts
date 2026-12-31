import { extent, type Condition } from '@mabelguide/sdk';
import type { Point } from '../unity/scene.js';
import { isBroken, isVisited } from './bits.js';
import { fitPart, onMap, partShown, put, usedPart, type Fit } from './frame.js';
import type { CoveredGround, CoveredPlace } from './covered-ground.js';
import type { Box, MapRoom } from './game-map.js';
import { type Grid, PER_UNIT, REACHED, SKY } from './grid.js';
import { roomKey } from './hash.js';
import { pieceKey } from './map-pictures.js';
import { openGroundOf, type OpenGround, type Pocket } from './open-ground.js';
import { outlinesOf, ROUGH, TRUE } from './outline.js';
import type { RoomFile, Thing, WayOut } from './room-file.js';
import type { RoomRow } from './rooms.js';

/* One room, ready to be drawn on any paper: its open ground and hidden places as lines in its own
 * world, and where that lies on the game's map. */

export interface RoomPlan {
    readonly room: MapRoom;
    readonly part: Box;
    /** what is drawn of it and its doors, on the game's map */
    readonly shown: Box;
    /** the open ground nearest the middle of that, on the game's map */
    readonly middle: Point;
    readonly size: { readonly width: number; readonly height: number };
    readonly ground: ReadonlyArray<readonly Point[]>;
    /** the ground with only what shows at the whole map's size */
    readonly rough: ReadonlyArray<readonly Point[]>;
    /** whether a line between two of its points has only the open sky on its other side */
    readonly isSky: (a: Point, b: Point) => boolean;
    readonly pockets: ReadonlyArray<{
        /** the number of its squares in `grid` */
        readonly cell: number;
        readonly walls: Pocket['walls'];
        readonly lines: ReadonlyArray<readonly Point[]>;
    }>;
    /** which hidden place a point stands in, null for the open room */
    readonly pocketAt: (at: Point) => number | null;
    /** the open ground nearest a point; the point itself in a room with none */
    readonly openAt: (at: Point) => Point;
    readonly ways: readonly WayOut[];
    readonly things: readonly Thing[];
    /** what the story's steps send the player to here */
    readonly spots: readonly Thing[];
    readonly pickups: RoomFile['pickups'];
    readonly grid: Grid;
    readonly seeds: OpenGround['seeds'];
}

/** With the places the game keeps covered until the player steps in: asked only where rooms are seen
 * close up. Null where that can't be told: the room then has no picture, for it could show such a place. */
export interface CoveredPlan extends RoomPlan {
    readonly covered: CoveredGround | null;
}

export function planRoom(room: MapRoom, file: RoomFile): RoomPlan {
    const { grid, pockets, seeds } = openGroundOf(file);
    const { width, height } = file;
    const part = partShown(file, grid, room);
    const ways = file.ways.map(w => ({ ...w, at: within(w.at, width, height) }));
    const drawn = withPoints(
        usedPart(grid) ?? part,
        ways.map(w => w.at),
    );
    const point = ([x, y]: Point): Point => {
        const at = onMap({ x, y, w: 0, h: 0 }, part, room.box);
        return [at.x, at.y];
    };
    return {
        room,
        part,
        shown: onMap(drawn, part, room.box),
        middle: point(openNearest(grid, [drawn.x + drawn.w / 2, drawn.y + drawn.h / 2])),
        size: { width: grid.width / PER_UNIT, height: grid.height / PER_UNIT },
        ground: outlinesOf(grid, cell => cell === REACHED, TRUE),
        rough: outlinesOf(grid, cell => cell === REACHED, ROUGH),
        isSky: skyIn(grid),
        pockets: pockets.map(({ cell, walls }) => ({
            cell,
            walls,
            lines: outlinesOf(grid, c => c === cell, TRUE),
        })),
        pocketAt: pocketIn(grid, pockets),
        openAt: at => openNearest(grid, at),
        ways,
        things: file.things,
        spots: file.spots,
        pickups: file.pickups,
        grid,
        seeds,
    };
}

function withPoints(box: Box, points: readonly Point[]): Box {
    const none = 'a box has corners';
    const across = extent([box.x, box.x + box.w, ...points.map(p => p[0])], none);
    const up = extent([box.y, box.y + box.h, ...points.map(p => p[1])], none);
    return { x: across.min, y: up.min, w: across.max - across.min, h: up.max - up.min };
}

/* the squares this far from one, as a square ring round it */
function ringOf([x, y]: Point, far: number): Point[] {
    if (far === 0) return [[x, y]];
    const ring: Point[] = [];
    for (let i = -far; i < far; i++)
        ring.push([x + i, y - far], [x + far, y + i], [x - i, y + far], [x - far, y - i]);
    return ring;
}

/* the point itself in a room with nothing open */
function openNearest(grid: Grid, [x, y]: Point): Point {
    const from: Point = [Math.floor(x * PER_UNIT), Math.floor(y * PER_UNIT)];
    for (let far = 0; far <= Math.max(grid.width, grid.height); far++) {
        const open = ringOf(from, far).find(([cx, cy]) => grid.at(cx, cy) === REACHED);
        if (open) return [(open[0] + 0.5) / PER_UNIT, (open[1] + 0.5) / PER_UNIT];
    }
    return [x, y];
}

/* a thing's own point can be in the ground it stands on, or in the jar it is in: the open squares
 * nearest it, this far off at most in the game's units, say where it is */
const STANDS_WITHIN = 4;

function pocketIn(grid: Grid, pockets: readonly Pocket[]): RoomPlan['pocketAt'] {
    return ([x, y]) => {
        const [cx, cy] = [Math.floor(x * PER_UNIT), Math.floor(y * PER_UNIT)];
        for (let far = 0; far <= STANDS_WITHIN * PER_UNIT; far++) {
            const ring = ringOf([cx, cy], far).map(([sx, sy]) => grid.at(sx, sy));
            if (ring.some(c => c === REACHED || c === SKY)) return null;
            const n = pockets.findIndex(p => ring.includes(p.cell));
            if (n >= 0) return n;
        }
        return null;
    };
}

/* the square on the right hand of the line's middle: the ground is on its left */
function skyIn(grid: Grid): RoomPlan['isSky'] {
    return ([ax, ay], [bx, by]) => {
        const length = Math.hypot(bx - ax, by - ay) || 1;
        const x = ((ax + bx) / 2) * PER_UNIT + (by - ay) / length;
        const y = ((ay + by) / 2) * PER_UNIT - (bx - ax) / length;
        return grid.at(Math.floor(x), Math.floor(y)) === SKY;
    };
}

/* a way out stands a step past the room's edge */
const within = ([x, y]: Point, width: number, height: number): Point => [
    Math.min(Math.max(x, 0), width),
    Math.min(Math.max(y, 0), height),
];

export const pocketKey = (room: MapRoom, n: number) => `${roomKey(room.scene)}-${n}`;

interface Pockets {
    readonly room: RoomRow;
    readonly pockets: ReadonlyArray<Pick<Pocket, 'walls'>>;
}
/** Seen once the player has been in the room and any of the walls that hide the place is broken. */
export const isPocketOpen = ({ room, pockets }: Pockets, n: number): Condition => ({
    all: [isVisited(room), { any: (pockets[n]?.walls ?? []).map(w => isBroken(room.scene, w)) }],
});

/** Every cell a room has on a map: its own, each hidden place's, each part's and each covered place's. */
export const cellsOf = ({ room, pockets, covered }: CoveredPlan): string[] => [
    roomKey(room.scene),
    ...pockets.map((_, n) => pocketKey(room, n)),
    ...room.pieces.map(({ piece }) => pieceKey(piece.name)),
    ...(covered?.places ?? []).map((_, n) => coveredKey(room, n)),
];

export const coveredKey = (room: MapRoom, n: number) => `${roomKey(room.scene)}-c${n}`;

/** Seen once the player has been in the room, what it is behind is open, and what covers it is lifted. */
export const isPlaceFound = (
    plan: Pockets,
    { pocket, covers }: Pick<CoveredPlace, 'pocket' | 'covers'>,
): Condition => ({
    all: [
        pocket === null ? isVisited(plan.room) : isPocketOpen(plan, pocket),
        { any: covers.map(each => ({ all: each.map(r => isBroken(plan.room.scene, r)) })) },
    ],
});

/** From the room's own world to a paper. */
export const fitOf = (
    { part, room }: { readonly part: Box; readonly room: { readonly box: Box } },
    paper: Fit,
): Fit => fitPart(part, room.box, paper);

const DECIMALS = 10;
const number = (n: number): string => String(Math.round(n * DECIMALS) / DECIMALS);
export const pathPoint = ([x, y]: Point): string => `${number(x)} ${number(y)}`;

/** Closed lines as one shape. */
export const shapeOf = (lines: RoomPlan['ground'], fit: Fit): string =>
    lines.map(line => `M${line.map(p => pathPoint(put(fit, p))).join('L')}Z`).join('');

/** The same lines without what runs along the room's own edge, where a door opens, or the sky. */
export function wallsOf(
    lines: RoomPlan['ground'],
    { size, isSky }: Pick<RoomPlan, 'size' | 'isSky'>,
    fit: Fit,
): string {
    const isEdge = (a: Point, b: Point) =>
        (a[0] === b[0] && (a[0] === 0 || a[0] === size.width)) ||
        (a[1] === b[1] && (a[1] === 0 || a[1] === size.height)) ||
        isSky(a, b);
    return lines
        .map(line => {
            let [d, isDrawing] = ['', false];
            line.forEach((p, i) => {
                const next = line[(i + 1) % line.length] ?? p;
                if (isEdge(p, next)) {
                    isDrawing = false;
                    return;
                }
                if (!isDrawing) d += `M${pathPoint(put(fit, p))}`;
                d += `L${pathPoint(put(fit, next))}`;
                isDrawing = true;
            });
            return d;
        })
        .join('');
}
