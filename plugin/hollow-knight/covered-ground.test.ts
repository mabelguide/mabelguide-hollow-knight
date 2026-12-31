import { describe, expect, it } from 'vitest';
import type { Point } from '../unity/scene.js';
import { coveredGround, type Cover } from './covered-ground.js';
import { Grid, PER_UNIT, REACHED } from './grid.js';
import { FIRST_POCKET } from './open-ground.js';

/* HK-59, on a made-up corridor: 40 units long and 6 high, a door at its left end. */

const [LONG, HIGH] = [40, 6];
const DOOR: Point = [1, 1];

const over = (record: string, left: number, right: number, [low, high] = [0, HIGH]): Cover => ({
    record,
    triangles: [
        [
            [left, low],
            [right, low],
            [right, high],
        ],
        [
            [left, low],
            [right, high],
            [left, high],
        ],
    ],
});

function cover(covers: readonly Cover[], { doors = [DOOR], pocketFrom = LONG, walls = [''] } = {}) {
    const grid = new Grid(LONG, HIGH);
    grid.cells.fill(REACHED);
    const pockets = pocketFrom < LONG ? [{ cell: FIRST_POCKET, walls }] : [];
    for (let at = 0; at < grid.cells.length; at++)
        if (at % grid.width >= pocketFrom * PER_UNIT) grid.cells[at] = FIRST_POCKET;
    const { cells, places } = coveredGround({ grid, pockets, seeds: doors }, covers);
    /** what must be gone for this far along to show, and the hidden place it is in: null for the room's own */
    const at = (x: number, y = 3) => {
        const cell = cells[y * PER_UNIT * grid.width + x * PER_UNIT];
        const place = places.find(p => p.cell === cell);
        if (place) return place.pocket === null ? place.covers : [place.pocket, place.covers];
        return cell === REACHED ? null : cell;
    };
    return { at, places };
}

describe('the places a room keeps covered (HK-59)', () => {
    it('HK-59: a room with no cover is all its own', () => {
        const { at, places } = cover([]);
        expect(places).toEqual([]);
        expect(at(20)).toBeNull();
    });

    it('HK-59: what is under a cover is a place of its own, and under two waits for both', () => {
        const { at } = cover([over('a', 20, 30), over('b', 26, 40)]);
        expect(at(10)).toBeNull();
        expect(at(22)).toEqual([['a']]);
        expect(at(28)).toEqual([['a', 'b']]);
        expect(at(35)).toEqual([['b']]);
    });

    it('HK-59: what a cover shuts off from every door goes with it, bare as it is', () => {
        const { at, places } = cover([over('a', 20, 30)]);
        expect(at(35)).toEqual([['a']]);
        expect(places).toHaveLength(1);
        /* with a door at that end too it is the room's own */
        expect(cover([over('a', 20, 30)], { doors: [DOOR, [39, 1]] }).at(35)).toBeNull();
        /* and with a way past the cover */
        expect(cover([over('a', 20, 30, [2, HIGH])]).at(35)).toBeNull();
    });

    it('HK-59: what is shut off between two covers shows once either is gone', () => {
        const { at } = cover([over('a', 20, 24), over('b', 30, 34)], {
            doors: [DOOR],
        });
        expect(at(10)).toBeNull();
        expect(at(22)).toEqual([['a']]);
        expect(at(27)).toEqual([['a'], ['b']]);
        expect(at(37)).toEqual([['b']]);
    });

    it('HK-59: a door under a cover opens nothing, and a room covered at its every door keeps its middle', () => {
        const { at } = cover([over('a', 0, 10)]);
        expect(at(5)).toEqual([['a']]);
        expect(at(30)).toBeNull();
    });

    it('HK-59: an edge of a cover hides nothing', () => {
        expect(cover([over('a', 20, 20.5)]).places).toEqual([]);
    });

    it('HK-59: one in a hidden place waits for its wall too, but for the wall’s own dark', () => {
        const pocket = { pocketFrom: 20, walls: ['Break Wall'] };
        const { at } = cover([over('a', 30, 40), over('Break Wall', 20, 40)], pocket);
        expect(at(25)).toBe(FIRST_POCKET);
        expect(at(35)).toEqual([0, [['a']]]);
        /* and the room's own stays so */
        expect(at(10)).toBeNull();
    });
});
