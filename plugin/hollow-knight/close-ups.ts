import type { Point } from '../unity/scene.js';
import { onMap, put, type Fit } from './frame.js';
import { type Grid, PER_UNIT, REACHED } from './grid.js';
import { roomKey } from './hash.js';
import type { Drawings } from './map-pictures.js';
import type { Pocket } from './open-ground.js';
import { fitOf, pocketKey, type RoomPlan } from './room-drawing.js';
import {
    ELSE_SQUARE,
    HIDDEN_SQUARE,
    OPEN_SQUARE,
    PIXELS_A_UNIT,
    type Squares,
} from './room-paint.js';

/*
 * Which part of a room each of its pictures shows: one for the room as anyone sees it, one for each
 * hidden place and one for each part the game's own map waits to draw. The app asks for a picture
 * only once its cell is shown, so what is hidden is in no other's.
 */

/** A part of a room, by its cell on the map. */
export interface Part {
    readonly cell: string;
    /** where it starts in the room's own world, and its squares */
    readonly from: Point;
    readonly squares: Squares;
}

/* open ground's rim, and a square more for its soft end: the module paints a unit past the ground */
const RIM = PER_UNIT + 1;
/* a room the game's map has this much out of its true shape is a smear in a picture: its flat
 * drawing stays (the tram's last stop, and the lift down to the City of Tears) */
const MOST_SQUEEZED = 3;

/* a piece's squares are numbered past those of any hidden place (`open-ground.ts`) */
const FIRST_PIECE = 210;
const NO_ONES = 255;

type Ink = Pick<Drawings, 'inkOf'>;
type Plan = Pick<RoomPlan, 'room' | 'part' | 'grid'> & {
    readonly pockets: ReadonlyArray<Pick<Pocket, 'cell'>>;
};

export function partsOf(plan: Plan, drawings: Ink): Part[] {
    const { room, part, grid, pockets } = plan;
    const [across, up] = [room.box.w / part.w, room.box.h / part.h];
    if (Math.max(across / up, up / across) > MOST_SQUEEZED) return [];
    const pieces = room.pieces.length > 0 ? pieceSquares(plan, drawings) : null;
    /* a piece's squares have numbers of their own, as a hidden place's have */
    const cells = pieces?.squares ?? grid.cells;
    const numbers = new Map([
        [REACHED, roomKey(room.scene)],
        ...pockets.map(({ cell }, n) => [cell, pocketKey(room, n)] as const),
        ...(pieces?.cells ?? []).map((cell, n) => [FIRST_PIECE + n, cell] as const),
    ]);
    const boxes = boxesIn(cells, grid.width);
    return [...numbers].flatMap(([number, cell]) => {
        const box = boxes.get(number);
        return box ? [{ cell, ...cutOut(grid, cells, number, box) }] : [];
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
function cutOut(grid: Grid, cells: Uint8Array, number: number, box: Bounds): Omit<Part, 'cell'> {
    const [left, bottom] = [Math.max(0, box.left - RIM), Math.max(0, box.bottom - RIM)];
    const width = Math.min(grid.width, box.right + RIM + 1) - left;
    const height = Math.min(grid.height, box.top + RIM + 1) - bottom;
    /* what each number is to this part's picture */
    const kinds = Uint8Array.from({ length: 256 }, (_, n) =>
        n < REACHED ? ELSE_SQUARE : HIDDEN_SQUARE,
    );
    kinds[number] = OPEN_SQUARE;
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
function pieceSquares({ room, part, grid }: Plan, drawings: Ink) {
    const { isOwn, pieces } = drawings.inkOf(room);
    const squares = grid.cells.map(cell => (cell === REACHED ? NO_ONES : cell));
    let edge: number[] = [];
    for (let at = 0; at < squares.length; at++) {
        if (squares[at] !== NO_ONES) continue;
        const x = at % grid.width;
        const place = { x: (x + 0.5) / PER_UNIT, y: ((at - x) / grid.width + 0.5) / PER_UNIT };
        const on = onMap({ ...place, w: 0, h: 0 }, part, room.box);
        const n = pieces.findIndex(p => p.isIn([on.x, on.y]));
        if (n < 0 && !isOwn([on.x, on.y])) continue;
        squares[at] = n < 0 ? REACHED : FIRST_PIECE + n;
        edge.push(at);
    }
    while (edge.length > 0) {
        const next: number[] = [];
        for (const at of edge)
            for (const beside of besideOf(grid, at)) {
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

function besideOf({ width }: Grid, at: number): number[] {
    const x = at % width;
    return [...(x > 0 ? [at - 1] : []), ...(x < width - 1 ? [at + 1] : []), at - width, at + width];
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

/** What the map says of the pictures: where each lies on its drawing, and how big it is. */
export function closeUpOf(plans: readonly RoomPlan[], paper: Fit, drawings: Ink): CloseUp {
    const cells = plans.flatMap(plan => {
        const fit = fitOf(plan, paper);
        return partsOf(plan, drawings).map(({ cell, from, squares }) => {
            const [w, h] = [squares.width / PER_UNIT, squares.height / PER_UNIT];
            const [x, y] = put(fit, [from[0], from[1] + h]);
            const box: [number, number, number, number] = [
                hundredth(x),
                hundredth(y),
                hundredth(w * fit.sx),
                hundredth(h * fit.sy),
            ];
            const [width, height] = [w * PIXELS_A_UNIT, h * PIXELS_A_UNIT];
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
