import type { Point } from '../unity/scene.js';
import { onMap, put, type Fit } from './frame.js';
import type { CoveredGround } from './covered-ground.js';
import type { Box } from './game-map.js';
import { type Grid, PER_UNIT, REACHED, SKY } from './grid.js';
import { roomKey } from './hash.js';
import type { Drawings, Places } from './map-pictures.js';
import { PAST_HIDDEN, type Pocket } from './open-ground.js';
import { coveredKey, fitOf, pocketKey, type CoveredPlan } from './room-drawing.js';
import {
    ELSE_SQUARE,
    HIDDEN_SQUARE,
    NEXT_SQUARE,
    OPEN_SQUARE,
    PIXELS_A_UNIT,
    type Squares,
} from './room-paint.js';

/*
 * Which part of a room each of its pictures shows: one for the room as anyone sees it, one for each
 * hidden place, one for each the game keeps covered until the player steps in, and one for each part
 * the game's own map waits to draw. The app asks for a picture
 * only once its cell is shown, so what is hidden is in no other's.
 */

/** A part of a room, by its cell on the map. */
export interface Part {
    readonly cell: string;
    /** where it starts in the room's own world, and its squares */
    readonly from: Point;
    readonly squares: Squares;
    /** its place behind a wall, by its number: null for the open room */
    readonly pocket: number | null;
    /** covered until the player steps in: it opens onto the rest of its pocket, or of the room */
    readonly isPlace: boolean;
}

/* open ground's rim, and a square more for its soft end: the module paints a unit past the ground */
const RIM = PER_UNIT + 1;
/* a room the game's map has this much out of its true shape is a smear close up: it keeps its small
 * picture (the tram's last stop, and the lift down to the City of Tears) */
const MOST_SQUEEZED = 3;
export function isSqueezed({ room, part }: Pick<CoveredPlan, 'room' | 'part'>): boolean {
    const [across, up] = [room.box.w / part.w, room.box.h / part.h];
    return Math.max(across / up, up / across) > MOST_SQUEEZED;
}

/* a piece's squares are numbered past those of any hidden place (`open-ground.ts`) */
const FIRST_PIECE = PAST_HIDDEN;
const NO_ONES = 255;

type Ink = Pick<Drawings, 'inkOf'>;
type Plan = Pick<CoveredPlan, 'room' | 'part' | 'grid'> & {
    readonly covered: CoveredGround;
    readonly pockets: ReadonlyArray<Pick<Pocket, 'cell'>>;
};

export function partsOf(plan: Plan, drawings: Ink): Part[] {
    const { room, grid, pockets, covered } = plan;
    const pieces = room.pieces.length > 0 ? pieceSquares(plan, drawings) : null;
    /* a piece's squares have numbers of their own, as a hidden place's have */
    const cells = pieces?.squares ?? covered.cells;
    const numbers = new Map([
        [REACHED, roomKey(room.scene)],
        ...pockets.map(({ cell }, n) => [cell, pocketKey(room, n)] as const),
        ...covered.places.map(({ cell }, n) => [cell, coveredKey(room, n)] as const),
        ...(pieces?.cells ?? []).map((cell, n) => [FIRST_PIECE + n, cell] as const),
    ]);
    const boxes = boxesIn(cells, grid.width);
    const { pocketOf, isPlace } = placesIn(plan);
    return [...numbers].flatMap(([number, cell]) => {
        const box = boxes.get(number);
        if (!box) return [];
        const cut = cutOut(grid, cells, kindsFor(number, plan), box);
        return [{ cell, ...cut, pocket: pocketOf(number), isPlace: isPlace(number) }];
    });
}

function placesIn({ pockets, covered }: Pick<Plan, 'pockets' | 'covered'>) {
    const placeOf = (n: number) => covered.places.find(p => p.cell === n);
    return {
        pocketOf: (n: number): number | null => {
            const pocket = pockets.findIndex(p => p.cell === n);
            return pocket < 0 ? (placeOf(n)?.pocket ?? null) : pocket;
        },
        isPlace: (n: number) => placeOf(n) !== undefined,
    };
}

/*
 * What each number of square is to the picture of one of them. A covered place opens onto what it is
 * part of, the room or a place behind a wall: with both found, their pictures meet with no line and no
 * gap. Any other part is hidden from it.
 */
function kindsFor(number: number, plan: Pick<Plan, 'pockets' | 'covered'>) {
    const { pocketOf, isPlace } = placesIn(plan);
    const isNext = (n: number) =>
        n !== SKY && pocketOf(n) === pocketOf(number) && (isPlace(n) || isPlace(number));
    return Uint8Array.from({ length: 256 }, (_, n) => {
        if (n < REACHED) return ELSE_SQUARE;
        if (n === number) return OPEN_SQUARE;
        return isNext(n) ? NEXT_SQUARE : HIDDEN_SQUARE;
    });
}

interface Bounds {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

/* how far each number of square reaches, a stretch at a time: the plugin's sandbox is slow at single
 * steps */
function boxesIn(cells: Uint8Array, width: number): Map<number, Bounds> {
    const boxes = new Map<number, Bounds>();
    for (let start = 0; start < cells.length;) {
        const number = cells[start] ?? 0;
        const x = start % width;
        const y = (start - x) / width;
        const rowEnd = start - x + width;
        let end = start + 1;
        while (end < rowEnd && cells[end] === number) end++;
        const last = x + end - start - 1;
        const box = boxes.get(number);
        if (!box) boxes.set(number, { left: x, right: last, bottom: y, top: y });
        else {
            box.left = Math.min(box.left, x);
            box.right = Math.max(box.right, last);
            box.top = y;
        }
        start = end;
    }
    return boxes;
}

/* its squares with the rim, no wider than the room */
function cutOut(grid: Grid, cells: Uint8Array, kinds: Uint8Array, box: Bounds): Pick<Part, 'from' | 'squares'> {
    const [left, bottom] = [Math.max(0, box.left - RIM), Math.max(0, box.bottom - RIM)];
    const width = Math.min(grid.width, box.right + RIM + 1) - left;
    const height = Math.min(grid.height, box.top + RIM + 1) - bottom;
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const row = (bottom + y) * grid.width + left;
        out.set(
            cells.subarray(row, row + width).map(n => kinds[n] ?? ELSE_SQUARE),
            y * width,
        );
    }
    return { from: [left / PER_UNIT, bottom / PER_UNIT], squares: { width, height, cells: out } };
}

/*
 * Which part of the game's own drawing each open square is by. The drawings are not quite where the
 * ground is, so a square under none goes with the squares beside it.
 */
function pieceSquares(plan: Plan, drawings: Ink) {
    const { room, grid, covered } = plan;
    const { isOwn, pieces } = drawings.inkOf(room, squaresOnMap(plan));
    const squares = covered.cells.map(cell => (cell === REACHED ? NO_ONES : cell));
    let edge: number[] = [];
    for (let at = 0; at < squares.length; at++) {
        if (squares[at] !== NO_ONES) continue;
        const x = at % grid.width;
        const y = (at - x) / grid.width;
        const n = pieces.findIndex(p => p.isIn(x, y));
        if (n < 0 && !isOwn(x, y)) continue;
        squares[at] = n < 0 ? REACHED : FIRST_PIECE + n;
        edge.push(at);
    }
    while (edge.length > 0) {
        const next: number[] = [];
        for (const at of edge)
            for (const beside of grid.beside(at)) {
                if (squares[beside] !== NO_ONES) continue;
                squares[beside] = squares[at] ?? REACHED;
                next.push(beside);
            }
        edge = next;
    }
    return {
        cells: pieces.map(p => p.cell),
        /* ground under no drawing, joined to none: the room's */
        squares: squares.map(cell => (cell === NO_ONES ? REACHED : cell)),
    };
}

/* the middle of each column of squares, and of each row */
function squaresOnMap({ room, part, grid }: Plan): Places {
    const middle = (n: number) => (n + 0.5) / PER_UNIT;
    const at = (x: number, y: number) => onMap({ x, y, w: 0, h: 0 }, part, room.box);
    return {
        across: Float64Array.from({ length: grid.width }, (_, x) => at(middle(x), 0).x),
        up: Float64Array.from({ length: grid.height }, (_, y) => at(0, middle(y)).y),
    };
}

/** The pictures of a part: the app's names for them, the smallest first. */
export const pictureIds = (cell: string) => ({ half: `room-${cell}-half`, full: `room-${cell}` });

/** From this zoom of the map on the rooms are pictures: a tap on a room's name goes a little closer. */
const FROM_ZOOM = 2;

interface CloseUp {
    from: number;
    cells: Record<
        string,
        {
            box: [x: number, y: number, width: number, height: number];
            images: Array<{ id: string; width: number; height: number }>;
        }
    >;
}

/* every room's page repeats its area's list, and a phone loads them all: finer than this is no
 * part of a pixel that shows at the closest zoom */
const hundredth = (at: number): number => Math.round(at * 100) / 100;

/** Where a part of a room lies on a paper, from its top left. */
export function boxOn({ from, squares }: Part, fit: Fit): Box {
    const [w, h] = [squares.width / PER_UNIT, squares.height / PER_UNIT];
    const [x, y] = put(fit, [from[0], from[1] + h]);
    return { x, y, w: w * fit.sx, h: h * fit.sy };
}

/** What the map says of the pictures: where each lies on its drawing, and how big it is. */
export function closeUpOf(plans: readonly CoveredPlan[], paper: Fit, drawings: Ink): CloseUp {
    const cells = plans.flatMap(plan => {
        const { covered } = plan;
        if (covered === null || isSqueezed(plan)) return [];
        const fit = fitOf(plan, paper);
        return partsOf({ ...plan, covered }, drawings).map(part => {
            const { cell, squares } = part;
            const { x, y, w, h } = boxOn(part, fit);
            const box: [number, number, number, number] = [
                hundredth(x),
                hundredth(y),
                hundredth(w),
                hundredth(h),
            ];
            const each = PIXELS_A_UNIT / PER_UNIT;
            const [width, height] = [squares.width * each, squares.height * each];
            const { half, full } = pictureIds(cell);
            const images = [
                { id: half, width: width / 2, height: height / 2 },
                { id: full, width, height },
            ];
            return [cell, { box, images }] as const;
        });
    });
    return { from: FROM_ZOOM, cells: Object.fromEntries(cells) };
}
