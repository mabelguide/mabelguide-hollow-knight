import type { Point } from '../unity/scene.js';
import { type Grid, PER_UNIT } from './grid.js';

/* The lines around the squares of a grid, as few points as show them truly. */

/* how far, in squares, a line may pass from the corners it leaves out: a slope is made of steps of
 * one square, which this turns back into a slope; a tile's corner is four squares out */
export const TRUE: Detail = { smoothing: 0.75, smallest: 0 };
/** for a map of the whole world, where a tile is a pixel */
export const ROUGH: Detail = { smoothing: 2.5, smallest: 40 };

interface Detail {
    readonly smoothing: number;
    /** a line around fewer squares than this is left out */
    readonly smallest: number;
}

/* right, up, left, down */
const STEPS: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
];
/* the square on the left hand of each step, from the corner it starts at */
const LEFT_HAND: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, -1],
];

/** Closed lines around the squares `isIn` holds, in the game's units, those on the left hand. */
export function outlinesOf(grid: Grid, isIn: (cell: number) => boolean, detail: Detail): Point[][] {
    const { width, height, cells } = grid;
    const inside = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height && isIn(grid.at(x, y));
    /* the bottom sides already walked: every closed line has one */
    const walked = new Uint8Array(width * height);
    const out: Point[][] = [];
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            /* most squares end here, so it calls nothing it needn't: the sandbox is slow at calls */
            if (!isIn(cells[y * width + x] ?? 0) || walked[y * width + x] === 1) continue;
            if (inside(x, y - 1)) continue;
            const line = walk([x, y], inside, (cx, cy) => {
                walked[cy * width + cx] = 1;
            });
            if (areaIn(line) < detail.smallest) continue;
            out.push(
                simpler(line, detail.smoothing).map(([px, py]): Point => [
                    px / PER_UNIT,
                    py / PER_UNIT,
                ]),
            );
        }
    return out;
}

function walk(
    start: Point,
    inside: (x: number, y: number) => boolean,
    onBottom: (x: number, y: number) => void,
): Point[] {
    const line: Point[] = [];
    let [x, y] = start;
    let way = 0;
    do {
        line.push([x, y]);
        if (way === 0) onBottom(x, y);
        const [dx, dy] = STEPS[way] ?? [0, 0];
        [x, y] = [x + dx, y + dy];
        /* the sharpest turn that keeps the squares on the left: left, on, right, back */
        way =
            [1, 0, 3, 2]
                .map(turn => (way + turn) % 4)
                .find(next => {
                    const [lx, ly] = LEFT_HAND[next] ?? [0, 0];
                    const [rx, ry] = LEFT_HAND[(next + 3) % 4] ?? [0, 0];
                    return inside(x + lx, y + ly) && !inside(x + rx, y + ry);
                }) ?? 0;
    } while (x !== start[0] || y !== start[1] || way !== 0);
    return line;
}

function areaIn(line: readonly Point[]): number {
    const twice = line.reduce((sum, [x, y], i) => {
        const [nx, ny] = line[(i + 1) % line.length] ?? [x, y];
        return sum + x * ny - nx * y;
    }, 0);
    return Math.abs(twice) / 2;
}

/* Douglas and Peucker's, on a closed line: from its start to the point furthest from it, and back */
function simpler(line: readonly Point[], smoothing: number): Point[] {
    const corners = line.filter((p, i) => {
        const [before, after] = [line.at(i - 1) ?? p, line[(i + 1) % line.length] ?? p];
        return (after[0] - p[0]) * (p[1] - before[1]) !== (after[1] - p[1]) * (p[0] - before[0]);
    });
    const [first] = corners;
    if (!first || corners.length <= 4) return corners;
    let [half, most] = [0, 0];
    corners.forEach((p, i) => {
        const far = Math.hypot(p[0] - first[0], p[1] - first[1]);
        if (far > most) [half, most] = [i, far];
    });
    const back = [...corners.slice(half), first];
    return [
        ...kept(corners.slice(0, half + 1), smoothing).slice(0, -1),
        ...kept(back, smoothing).slice(0, -1),
    ];
}

function kept(line: readonly Point[], smoothing: number): Point[] {
    const keep = new Uint8Array(line.length);
    keep[0] = keep[line.length - 1] = 1;
    const waiting: Array<readonly [number, number]> = [[0, line.length - 1]];
    for (let span = waiting.pop(); span; span = waiting.pop()) {
        const [from, to] = span;
        const [a, b] = [line[from] ?? [0, 0], line[to] ?? [0, 0]];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let [furthest, most] = [-1, smoothing];
        for (let i = from + 1; i < to; i++) {
            const p = line[i] ?? a;
            const far =
                Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length;
            if (far > most) [furthest, most] = [i, far];
        }
        if (furthest < 0) continue;
        keep[furthest] = 1;
        waiting.push([from, furthest], [furthest, to]);
    }
    return line.filter((_, i) => keep[i] === 1);
}
