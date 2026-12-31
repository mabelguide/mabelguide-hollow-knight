import { extent } from '@mabelguide/sdk';
import type { Point } from '../unity/scene.js';
import type { Grid } from './grid.js';
import { GROUND, gridOf, OPEN, PER_UNIT, REACHED, SKY } from './grid.js';
import type { RoomFile } from './room-file.js';

/*
 * Which of a room's open squares the player walks: those joined to a door, those shut off by a gate
 * or a lift, and, apart, the hidden places behind a wall to break. What is open past the room's own
 * edge is nobody's.
 */

/* the first number a hidden place's squares are given: each place has its own */
export const FIRST_POCKET = 8;
const MOST_POCKETS = 200;
/** past the last number a hidden place's squares can have */
export const PAST_HIDDEN = 210;
/* a gap this small, in squares, is a seam between two shapes */
const SMALLEST = 4 * PER_UNIT * PER_UNIT;
/* open along more of the room's edge than a door is: the outside */
const MOST_EDGE = 12 * PER_UNIT;
/* a wall touches what it hides within this many squares */
const TOUCH = 2;

export interface Pocket {
    readonly cell: number;
    /** any of these broken, it is open */
    readonly walls: readonly string[];
}

export interface OpenGround {
    readonly grid: Grid;
    readonly pockets: readonly Pocket[];
    /** where a player comes to be in the room */
    readonly seeds: readonly Point[];
}

export function openGroundOf(room: RoomFile): OpenGround {
    const grid = gridOf(room);
    const seeds = [...room.ways.map(w => w.at), ...room.stands];
    seeds.forEach(at => grid.flood(at, REACHED));
    const walls = wallsOf(room);
    const pockets: Pocket[] = [];
    for (let i = 0; i < grid.cells.length; i++) {
        if (grid.cells[i] !== OPEN) continue;
        const cell = Math.min(FIRST_POCKET + pockets.length, FIRST_POCKET + MOST_POCKETS);
        const { count, edge } = grid.floodFrom(i, cell);
        const touching = walls.filter(w => touches(grid, w, cell)).map(w => w.wall);
        if (count < SMALLEST || edge > MOST_EDGE) grid.turn(cell, GROUND);
        else if (touching.length === 0) grid.turn(cell, REACHED);
        else pockets.push({ cell, walls: [...new Set(touching)] });
    }
    cutSky(
        grid,
        [...room.ways, ...room.things].map(t => t.at),
    );
    return { grid, pockets, seeds };
}

/*
 * A room open to the outside is drawn where the player can be and a little past it: over a floor to
 * about twice a jump, beside a wall they can climb, round a door or a thing, and under it, where they
 * drop to the floor. In the game's units.
 */
const OVER_FLOOR = 10;
const BESIDE_WALL = 4;
const ROUND_THING = 6;
const UNDER_THING = 4;

/* the squares of the room's top and sides that are open for longer than a door: a shaft or a hole
 * in the roof is no sky */
function outside({ cells, width, height }: Grid): number[] {
    const along = (count: number, at: (i: number) => number): number[] => {
        const all = Array.from({ length: count }, (_, i) => at(i)).filter(
            i => cells[i] === REACHED,
        );
        return all.length > MOST_EDGE ? all : [];
    };
    return [
        ...along(width, x => (height - 1) * width + x),
        ...along(height, y => y * width),
        ...along(height, y => y * width + width - 1),
    ];
}

function cutSky(grid: Grid, things: readonly Point[]): void {
    const { cells, width, height } = grid;
    const edge = outside(grid);
    if (edge.length === 0) return;
    const fromFloor = grid.distancesFrom('floor');
    const fromGround = grid.distancesFrom('ground');
    /* a way out can stand far past the room's own edge */
    const marked = things.map(([x, y]): Point => [
        Math.min(Math.max(x * PER_UNIT, 0), width),
        Math.min(Math.max(y * PER_UNIT, 0), height),
    ]);
    const isByThing = (at: number) => {
        const [column, row] = [at % width, Math.floor(at / width)];
        return marked.some(
            ([x, y]) =>
                Math.hypot(x - column, y - row) <= ROUND_THING * PER_UNIT ||
                (row <= y && Math.abs(x - column) <= UNDER_THING * PER_UNIT),
        );
    };
    const waiting: number[] = [];
    const seen = new Uint8Array(cells.length);
    const see = (at: number) => {
        if (seen[at] || cells[at] !== REACHED) return;
        seen[at] = 1;
        const isNear =
            (fromFloor[at] ?? 0) <= OVER_FLOOR * PER_UNIT ||
            (fromGround[at] ?? 0) <= BESIDE_WALL * PER_UNIT ||
            isByThing(at);
        if (isNear) return;
        cells[at] = SKY;
        waiting.push(at);
    };
    edge.forEach(see);
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
        const x = at % width;
        if (x > 0) see(at - 1);
        if (x < width - 1) see(at + 1);
        if (at >= width) see(at - width);
        if (at < (height - 1) * width) see(at + width);
    }
}

interface Wall {
    readonly wall: string;
    readonly low: Point;
    readonly high: Point;
}

function wallsOf({ breakables, ground }: RoomFile): Wall[] {
    const names = new Map(breakables.map(b => [b.gameObject, b.wall]));
    return ground.flatMap(({ gameObject, paths }) => {
        const wall = names.get(gameObject);
        const points = paths.flat();
        if (wall === undefined || points.length === 0) return [];
        const across = extent(
            points.map(p => p[0]),
            wall,
        );
        const up = extent(
            points.map(p => p[1]),
            wall,
        );
        return [{ wall, low: [across.min, up.min], high: [across.max, up.max] }];
    });
}

function touches(grid: Grid, { low, high }: Wall, cell: number): boolean {
    const [left, bottom] = [low[0] * PER_UNIT - TOUCH, low[1] * PER_UNIT - TOUCH].map(Math.floor);
    const [right, top] = [high[0] * PER_UNIT + TOUCH, high[1] * PER_UNIT + TOUCH].map(Math.ceil);
    for (let y = bottom ?? 0; y <= (top ?? 0); y++)
        for (let x = left ?? 0; x <= (right ?? 0); x++) if (grid.at(x, y) === cell) return true;
    return false;
}
