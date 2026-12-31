import { guard } from '@mabelguide/sdk';
import type { Point } from '../unity/scene.js';
import { Grid, GROUND, OPEN, PER_UNIT, REACHED, SKY } from './grid.js';
import { FIRST_POCKET, PAST_HIDDEN, type OpenGround } from './open-ground.js';

/*
 * Which of a room's open squares the game keeps in the dark until the player steps in. The save has a
 * record of each such cover, and a room can have several over each other: the squares under the same
 * ones are a place of their own.
 */

/** One picture of what covers a place, in the room's own world. */
export interface Cover {
    /** the name the save remembers it by */
    readonly record: string;
    readonly triangles: ReadonlyArray<readonly Point[]>;
}

export interface CoveredPlace {
    /** the number of its squares */
    readonly cell: number;
    /** which hidden place behind a wall it is in, null for none */
    readonly pocket: number | null;
    /** the covers over it: it is found once each of them is gone, or of any one of these where the only
     * ways to it are under more than one */
    readonly covers: ReadonlyArray<readonly string[]>;
}

export interface CoveredGround {
    /** the room's squares, those under a cover by their place's number */
    readonly cells: Uint8Array;
    readonly places: readonly CoveredPlace[];
}

/* a cover reaches a little past what it hides: over fewer squares than this it hides nothing */
const SMALLEST = 4 * PER_UNIT * PER_UNIT;
/* and leaves an edge or a corner of it bare: fewer squares than this, cut off between two covers, go
 * with one of them, and more are a place of their own */
const BARE = 8 * PER_UNIT * PER_UNIT;
/* a bit each in a whole number */
const MOST_COVERS = 31;

export function coveredGround(
    { grid, pockets, seeds }: Pick<OpenGround, 'grid' | 'pockets' | 'seeds'>,
    covers: readonly Cover[],
): CoveredGround {
    const cells = grid.cells.slice();
    if (covers.length === 0) return { cells, places: [] };
    const records = [...new Set(covers.map(c => c.record))].sort();
    guard(records.length <= MOST_COVERS, 'a room of too many covers');
    const masks = squaresUnder(grid, covers, records);
    const places = new Map<string, CoveredPlace>();
    /* the hidden places are numbered one after another */
    const first = FIRST_POCKET + pockets.length;
    masks.forEach((mask, at) => {
        if (mask === 0) return;
        const pocket = pockets.findIndex(p => p.cell === cells[at]);
        const key = `${pocket}|${mask}`;
        const held = places.get(key);
        /* a wall's own dark goes with the wall */
        const walls = pockets[pocket]?.walls ?? [];
        const over = records.filter((r, n) => (mask & (1 << n)) !== 0 && !walls.includes(r));
        if (over.length === 0) return;
        const place = held ?? {
            cell: first + places.size,
            pocket: pocket < 0 ? null : pocket,
            covers: [over],
        };
        places.set(key, place);
        cells[at] = place.cell;
    });
    const under = [...places.values()];
    const all = under.concat(placesPast({ grid, cells, seeds }, under, first + under.length));
    guard(first + all.length <= PAST_HIDDEN, 'a room of too many covered places');
    return { cells, places: all };
}

/* which covers are over each open square, a bit for each record */
function squaresUnder(
    grid: Grid,
    covers: readonly Cover[],
    records: readonly string[],
): Uint32Array {
    const under = new Uint32Array(grid.cells.length);
    const isOpen = (cell = 0) => cell === REACHED || cell >= FIRST_POCKET;
    for (const { record, triangles } of covers) {
        const bit = 1 << records.indexOf(record);
        grid.eachRunIn(triangles, (from, to) => {
            for (let at = from; at < to; at++)
                if (isOpen(grid.cells[at])) under[at] = (under[at] ?? 0) | bit;
        });
    }
    const seen = new Uint8Array(under.length);
    for (let at = 0; at < under.length; at++) {
        if (under[at] === 0 || seen[at]) continue;
        const patch = joined(grid, at, next => under[next] !== 0 && !seen[next], Infinity);
        for (const one of patch) seen[one] = 1;
        if (patch.length < SMALLEST) for (const one of patch) under[one] = 0;
    }
    return under;
}

/*
 * What a cover cuts off from every door is found with it, though nothing is over it: seen before, it
 * would say that there is something in between. Its squares are numbered here.
 */
function placesPast(
    { grid, cells, seeds }: Pick<OpenGround, 'grid' | 'seeds'> & { readonly cells: Uint8Array },
    places: readonly CoveredPlace[],
    firstNew: number,
): CoveredPlace[] {
    const covers = new Map(places.flatMap(p => (p.pocket === null ? [[p.cell, p] as const] : [])));
    if (covers.size === 0) return [];
    const isBare = (cell: number) => cell === REACHED || cell === SKY;
    const before = areasOf(grid, at => isBare(cells[at] ?? 0) || covers.has(cells[at] ?? 0));
    const after = areasOf(grid, at => isBare(cells[at] ?? 0));
    /* a door under a cover says nothing: the cover lifts as the player comes in by it */
    const withDoor = new Set(
        seeds.map(([x, y]) => before.open.openNear(x * PER_UNIT, y * PER_UNIT)).map(after.at),
    );
    const joinedToDoor = new Set(
        after.starts.flatMap((start, n) => (withDoor.has(n) ? [before.at(start)] : [])),
    );
    const past: CoveredPlace[] = [];
    after.starts.forEach((start, n) => {
        if (withDoor.has(n) || !joinedToDoor.has(before.at(start))) return;
        const squares = joined(grid, start, at => isBare(cells[at] ?? 0), Infinity);
        const beside = new Set(squares.flatMap(at => grid.beside(at).map(b => cells[b] ?? 0)));
        const ways = [...covers.values()].filter(p => beside.has(p.cell));
        const [way] = ways;
        if (!way) return;
        const isPart = ways.length === 1 || squares.length < BARE;
        const cell = isPart ? way.cell : firstNew + past.length;
        if (!isPart) past.push({ cell, pocket: null, covers: ways.flatMap(p => p.covers) });
        for (const at of squares) if (cells[at] === REACHED) cells[at] = cell;
    });
    return past;
}

/* which of these squares are joined to each other: `at` gives the number of a square's area, -1 for
 * none, and `starts` a square of each */
function areasOf(grid: Grid, isIn: (at: number) => boolean) {
    const sizeOf = (squares: number) => squares / PER_UNIT;
    const open = new Grid(sizeOf(grid.width), sizeOf(grid.height));
    for (let at = 0; at < open.cells.length; at++) open.cells[at] = isIn(at) ? OPEN : GROUND;
    const areas = new Grid(sizeOf(grid.width), sizeOf(grid.height));
    areas.cells.set(open.cells);
    const starts: number[] = [];
    for (let at = 0; at < areas.cells.length; at++) {
        if (areas.cells[at] !== OPEN) continue;
        areas.floodFrom(at, FIRST_AREA + starts.length);
        starts.push(at);
        guard(FIRST_AREA + starts.length < 256, 'a room of too many parts');
    }
    return { open, starts, at: (at: number) => (areas.cells[at] ?? GROUND) - FIRST_AREA };
}
const FIRST_AREA = 2;

/* the squares joined to this one, no more than `most` */
function joined(grid: Grid, from: number, isIn: (at: number) => boolean, most: number): number[] {
    const found = [from];
    const met = new Set(found);
    for (let n = 0; n < found.length && found.length < most; n++)
        for (const next of grid.beside(found[n] ?? from)) {
            if (met.has(next) || !isIn(next)) continue;
            met.add(next);
            found.push(next);
        }
    return found;
}
