import { extent } from '@mabelguide/sdk';
import type { Point } from '../unity/scene.js';
import type { Box, MapRoom } from './game-map.js';
import type { Grid } from './grid.js';
import { PER_UNIT, REACHED, SKY } from './grid.js';

/*
 * How a room lies on its map. The game's map gives it a box; most rooms fill it whole, and one with
 * a great deal of nothing in its file (a shaft past its floor) is drawn there without that.
 */

/** Of a map's drawing, or of a room's own world: a scale and a move, up being down on paper. */
export interface Fit {
    readonly sx: number;
    readonly sy: number;
    readonly dx: number;
    readonly dy: number;
}

export const put = ({ sx, sy, dx, dy }: Fit, [x, y]: Point): Point => [x * sx + dx, dy - y * sy];
export const takeBack = ({ sx, sy, dx, dy }: Fit, [u, v]: Point): Point => [
    (u - dx) / sx,
    (dy - v) / sy,
];

/* how much squarer the room must come out for its empty part to be left out */
const MUCH_TRUER = 1.2;

const squeeze = (box: Box, part: Box): number => {
    const ratio = box.w / part.w / (box.h / part.h);
    return Math.max(ratio, 1 / ratio);
};

/** The part of the room's own world that its box on the game's map shows. */
export function partShown(
    room: { width: number; height: number },
    grid: Grid,
    { box, fillsBox }: Pick<MapRoom, 'box' | 'fillsBox'>,
): Box {
    const whole: Box = { x: 0, y: 0, w: room.width, h: room.height };
    const used = fillsBox ? usedPart(grid) : null;
    return used && squeeze(box, used) * MUCH_TRUER < squeeze(box, whole) ? used : whole;
}

/** The part of a room's world that is drawn, null for a room with nothing in it. */
export function usedPart(grid: Grid): Box | null {
    const { cells, width, height } = grid;
    const isDrawn = (at: number) => (cells[at] ?? 0) >= REACHED && cells[at] !== SKY;
    /* only its edges are looked at: the plugin's sandbox is slow at single steps */
    const hasRow = (y: number) => {
        for (let x = 0; x < width; x++) if (isDrawn(y * width + x)) return true;
        return false;
    };
    let [bottom, top] = [0, height - 1];
    while (bottom < height && !hasRow(bottom)) bottom++;
    if (bottom === height) return null;
    while (!hasRow(top)) top--;
    let [left, right] = [width, -1];
    for (let row = bottom * width; row <= top * width; row += width) {
        let [from, to] = [0, width - 1];
        while (from < left && !isDrawn(row + from)) from++;
        while (to > right && !isDrawn(row + to)) to--;
        [left, right] = [from, to];
    }
    return {
        x: left / PER_UNIT,
        y: bottom / PER_UNIT,
        w: (right + 1 - left) / PER_UNIT,
        h: (top + 1 - bottom) / PER_UNIT,
    };
}

/** Where a part of a room's own world is on the game's map. */
export function onMap(some: Box, part: Box, box: Box): Box {
    const [sx, sy] = [box.w / part.w, box.h / part.h];
    return {
        x: box.x + (some.x - part.x) * sx,
        y: box.y + (some.y - part.y) * sy,
        w: some.w * sx,
        h: some.h * sy,
    };
}

/** From a room's own world to the paper its box is on. */
export function fitPart(part: Box, box: Box, paper: Fit): Fit {
    const [sx, sy] = [box.w / part.w, box.h / part.h];
    const [u, v] = put(paper, [box.x - part.x * sx, box.y - part.y * sy]);
    return { sx: sx * paper.sx, sy: sy * paper.sy, dx: u, dy: v };
}

/** The paper that shows all these boxes, `perUnit` of its own units to one of the game's map. */
export function paperFor(
    boxes: readonly Box[],
    { perUnit, margin }: { perUnit: number; margin: number },
): { fit: Fit; width: number; height: number } {
    const none = 'a map of no rooms';
    const left = extent(
        boxes.map(b => b.x),
        none,
    ).min;
    const right = extent(
        boxes.map(b => b.x + b.w),
        none,
    ).max;
    const bottom = extent(
        boxes.map(b => b.y),
        none,
    ).min;
    const top = extent(
        boxes.map(b => b.y + b.h),
        none,
    ).max;
    return {
        fit: {
            sx: perUnit,
            sy: perUnit,
            dx: margin - left * perUnit,
            dy: margin + top * perUnit,
        },
        width: Math.ceil((right - left) * perUnit + 2 * margin),
        height: Math.ceil((top - bottom) * perUnit + 2 * margin),
    };
}
