import type { Collider, Point } from '../unity/scene.js';

/*
 * A room as a grid of small squares, each ground or open. The game's ground is hundreds of shapes
 * that overlap and leave seams; only as squares do they become one outline.
 */

/** squares a unit of the game, across and up: a tile of the game is one unit */
export const PER_UNIT = 4;

export const OPEN = 0;
export const GROUND = 1;
/** open, and part of the room as anyone sees it */
export const REACHED = 2;

/** open, in a room open to the outside, and out of the player's way: not drawn */
export const SKY = 3;

export class Grid {
    readonly cells: Uint8Array;
    readonly width: number;
    readonly height: number;

    /** Of a room this size in the game's units. */
    constructor(roomWidth: number, roomHeight: number) {
        this.width = Math.ceil(roomWidth * PER_UNIT);
        this.height = Math.ceil(roomHeight * PER_UNIT);
        this.cells = new Uint8Array(this.width * this.height);
    }

    at(x: number, y: number): number {
        const isInside = x >= 0 && y >= 0 && x < this.width && y < this.height;
        return isInside ? (this.cells[y * this.width + x] ?? GROUND) : GROUND;
    }

    /** Fills what lies in an odd number of these closed lines. */
    fill(paths: ReadonlyArray<readonly Point[]>): void {
        this.eachRunIn(paths, (from, to) => this.cells.fill(GROUND, from, to));
    }

    /** The squares in an odd number of these closed lines, a run along a row at a time. */
    eachRunIn(
        paths: ReadonlyArray<readonly Point[]>,
        each: (from: number, to: number) => void,
    ): void {
        const edges = paths.flatMap(path =>
            path.map((p, i) => [p, path[(i + 1) % path.length] ?? p] as const),
        );
        let [low, high] = [Infinity, -Infinity];
        for (const [[, y]] of edges) [low, high] = [Math.min(low, y), Math.max(high, y)];
        const first = Math.max(0, Math.ceil(low * PER_UNIT - 0.5));
        const last = Math.min(this.height - 1, Math.floor(high * PER_UNIT - 0.5));
        for (let row = first; row <= last; row++) {
            const y = (row + 0.5) / PER_UNIT;
            const cuts: number[] = [];
            for (const [[ax, ay], [bx, by]] of edges)
                if (ay > y !== by > y) cuts.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
            cuts.sort((a, b) => a - b);
            for (let i = 0; i + 1 < cuts.length; i += 2) {
                const left = Math.max(0, Math.ceil((cuts[i] ?? 0) * PER_UNIT - 0.5));
                const right = Math.min(this.width, Math.ceil((cuts[i + 1] ?? 0) * PER_UNIT - 0.5));
                if (left < right) each(row * this.width + left, row * this.width + right);
            }
        }
    }

    /** Fills an open line, a square thick. */
    line(path: readonly Point[]): void {
        for (let i = 0; i + 1 < path.length; i++) {
            const [ax, ay] = path[i] ?? [0, 0];
            const [bx, by] = path[i + 1] ?? [0, 0];
            const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * PER_UNIT) + 1;
            for (let s = 0; s <= steps; s++) {
                const x = Math.floor((ax + ((bx - ax) * s) / steps) * PER_UNIT);
                const y = Math.floor((ay + ((by - ay) * s) / steps) * PER_UNIT);
                if (x >= 0 && y >= 0 && x < this.width && y < this.height)
                    this.cells[y * this.width + x] = GROUND;
            }
        }
    }

    /** Turns the open squares joined to this point into `as`. */
    flood([x, y]: Point, as: number): void {
        const start = this.openNear(x * PER_UNIT, y * PER_UNIT);
        if (start >= 0) this.floodFrom(start, as);
    }

    /** The same from one open square: how many, and how many of them are on the room's edge. */
    floodFrom(start: number, as: number): { count: number; edge: number } {
        const { cells, width, height } = this;
        const waiting = [start];
        cells[start] = as;
        let [count, edge] = [0, 0];
        for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
            count++;
            const column = at % width;
            const row = (at - column) / width;
            if (column === 0 || row === 0 || column === width - 1 || row === height - 1) edge++;
            const beside = [
                column > 0 ? at - 1 : -1,
                column < width - 1 ? at + 1 : -1,
                at - width,
                at + width,
            ];
            for (const next of beside) {
                if (next < 0 || cells[next] !== OPEN) continue;
                cells[next] = as;
                waiting.push(next);
            }
        }
        return { count, edge };
    }

    /** The squares beside one: left, right, under and over it. */
    beside(at: number): number[] {
        const { width, cells } = this;
        const x = at % width;
        return [
            ...(x > 0 ? [at - 1] : []),
            ...(x < width - 1 ? [at + 1] : []),
            ...(at >= width ? [at - width] : []),
            ...(at + width < cells.length ? [at + width] : []),
        ];
    }

    /** How far each square is from the nearest ground, or only from the nearest floor: ground with
     * open air over it. About. */
    distancesFrom(what: 'ground' | 'floor'): Float32Array {
        const { cells, width, height } = this;
        const far = new Float32Array(cells.length).fill(Infinity);
        for (let i = 0; i < cells.length; i++) {
            const isFloor = cells[i] !== GROUND && i >= width && cells[i - width] === GROUND;
            if (what === 'ground' ? cells[i] === GROUND : isFloor) far[i] = 0;
        }
        const look = (at: number, x: number, up: number) => {
            const row = at + up * width;
            const near = Math.min(
                x > 0 ? (far[at - 1] ?? Infinity) + 1 : Infinity,
                x < width - 1 ? (far[at + 1] ?? Infinity) + 1 : Infinity,
                (far[row] ?? Infinity) + 1,
                x > 0 ? (far[row - 1] ?? Infinity) + Math.SQRT2 : Infinity,
                x < width - 1 ? (far[row + 1] ?? Infinity) + Math.SQRT2 : Infinity,
            );
            if (near < (far[at] ?? 0)) far[at] = near;
        };
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) look(y * width + x, x, -1);
        for (let y = height - 1; y >= 0; y--)
            for (let x = width - 1; x >= 0; x--) look(y * width + x, x, 1);
        return far;
    }

    turn(from: number, to: number): void {
        const { cells } = this;
        for (let i = 0; i < cells.length; i++) if (cells[i] === from) cells[i] = to;
    }

    /* the nearest open square within two units: a door stands just outside its room, a bench in its
     * own ground */
    openNear(x: number, y: number): number {
        const reach = 2 * PER_UNIT;
        let [best, nearest] = [-1, Infinity];
        for (let row = Math.floor(y) - reach; row <= y + reach; row++)
            for (let column = Math.floor(x) - reach; column <= x + reach; column++) {
                if (this.at(column, row) !== OPEN) continue;
                const far = Math.hypot(column + 0.5 - x, row + 0.5 - y);
                if (far < nearest) [best, nearest] = [row * this.width + column, far];
            }
        return best;
    }
}

export function gridOf(room: {
    readonly width: number;
    readonly height: number;
    readonly ground: readonly Collider[];
}): Grid {
    const grid = new Grid(room.width, room.height);
    /* a piece of the tile map is several lines on one object, a hole being a line inside another */
    const loops = new Map<number, Array<readonly Point[]>>();
    for (const { gameObject, isClosed, paths } of room.ground) {
        if (!isClosed) paths.forEach(path => grid.line(path));
        else loops.set(gameObject, [...(loops.get(gameObject) ?? []), ...paths]);
    }
    for (const paths of loops.values()) grid.fill(paths);
    return grid;
}
