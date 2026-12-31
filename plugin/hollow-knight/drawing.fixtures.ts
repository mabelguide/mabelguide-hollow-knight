import { guardNotNull, type FloorplanDrawingOutput, type LocationMeta, type MapLayer } from '@mabelguide/sdk';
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

/** The app reads no shape from an empty path, so a cell with only that has no area at all: `M0 0Z` is one that is empty. */
const shapedCells = ({ paths, cells = [] }: FloorplanDrawingOutput['layers'][number]) =>
    cells.filter((_, n) => paths[n] !== '');

/**
 * Which cells a map's picture is cut to at a point, by the app's own rule (its MAP-590): a cell is the
 * area the drawing gives it, and one with none is all that the outline draws of it, lines too.
 */
export function readCut(
    { layers, ...rest }: FloorplanDrawingOutput,
    map: Pick<MapLayer, 'exploredWhen' | 'secretWhen'>,
) {
    const isNamed = (cell = '') =>
        [map.exploredWhen, map.secretWhen].some(when => when && Object.hasOwn(when, cell));
    const areas = layers.filter(l => l.cellAreas);
    const withArea = new Set(areas.flatMap(shapedCells).filter(isNamed));
    const cut = [
        ...areas,
        ...layers
            .filter(l => !l.cellAreas)
            .map(l => {
                const own = l.paths.map((path, n) => ({ path, cell: l.cells?.[n] ?? '' }));
                const left = own.filter(({ cell }) => !withArea.has(cell));
                return { paths: left.map(r => r.path), cells: left.map(r => r.cell) };
            }),
    ];
    return readDrawing({ ...rest, layers: cut.map(l => ({ ...l, fill: '#000000' })) }).cellsAt;
}

/** The cells the outline draws, and those of them with an area of the picture. */
export function cellsIn({ layers }: FloorplanDrawingOutput) {
    const of = (isArea: boolean) =>
        new Set(layers.filter(l => (l.cellAreas ?? false) === isArea).flatMap(shapedCells));
    return { outlined: of(false), withArea: of(true) };
}
