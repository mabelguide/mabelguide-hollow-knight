import { guardNotNull, type FloorplanDrawingOutput, type LocationMeta } from '@mabelguide/sdk';
import { need } from '../unity/need.js';
import type { Point } from '../unity/scene.js';

/* Reading a built map back, for the tests. */

export const layerOf = (location: LocationMeta | undefined) =>
    need(need(location, 'no such place').map?.layers[0], 'a place with no map');

/** A point of a room, on the drawing. */
export function onPaper(location: LocationMeta | undefined, [x, y]: Point): Point {
    const [a, b, c, d, e, f] = layerOf(location).affine;
    return [a * x + b * y + c, d * x + e * y + f];
}

type Shape = ReadonlyArray<ReadonlyArray<Point>>;

const shapeOf = (path: string): Shape =>
    path
        .split('M')
        .slice(1)
        .map(line =>
            line
                .replace('Z', '')
                .split('L')
                .map((at): Point => {
                    const [x, y] = at.split(' ').map(Number);
                    guardNotNull(x, 'a point has an x');
                    guardNotNull(y, 'a point has a y');
                    return [x, y];
                }),
        );

function holds(shape: Shape, [px, py]: Point): boolean {
    let isIn = false;
    for (const line of shape)
        line.forEach(([ax, ay], n) => {
            const [bx, by] = line[(n + 1) % line.length] ?? [ax, ay];
            if (ay > py !== by > py && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) isIn = !isIn;
        });
    return isIn;
}

/** Says which cells' filled shapes hold a point, or whether a cell is drawn there. */
export function readDrawing({ layers }: FloorplanDrawingOutput) {
    const shapes = layers
        .filter(l => l.fill)
        .flatMap(l =>
            l.paths.map((path, i) => ({ cell: l.cells?.[i] ?? '', shape: shapeOf(path) })),
        );
    return {
        cellsAt: (at: Point) => shapes.filter(s => holds(s.shape, at)).map(s => s.cell),
        isDrawn: (cell: string, at: Point) =>
            shapes.some(s => s.cell === cell && holds(s.shape, at)),
    };
}
