import { evaluate, GameStateSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { BROKEN_SET, roomBits, VISITED_SET, wallBit, wallBits } from './bits.js';
import { isPlaceFound } from './room-drawing.js';
import { ROOMS } from './rooms.js';

/* HK-59: when a place the game keeps covered is found. */

const room = need(ROOMS[0], 'no rooms');
const pockets = [{ walls: ['Break Wall'] }];

function found(
    place: Parameters<typeof isPlaceFound>[1],
    gone: readonly string[],
    been = [room.scene],
) {
    const state = GameStateSchema.parse({
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'a room',
        position: null,
        objectives: {},
        flags: {},
        flagSets: {
            [VISITED_SET]: roomBits(been),
            [BROKEN_SET]: wallBits(gone.map(name => wallBit(room.scene, name))),
        },
    });
    return evaluate(isPlaceFound({ room, pockets }, place), state) === 'met';
}

describe('when a covered place is found (HK-59)', () => {
    it('HK-59: one under two covers waits for both', () => {
        const place = { pocket: null, covers: [['a mask', 'b mask']] };
        expect(found(place, [])).toBe(false);
        expect(found(place, ['a mask'])).toBe(false);
        expect(found(place, ['b mask'])).toBe(false);
        expect(found(place, ['a mask', 'b mask'])).toBe(true);
        expect(found(place, ['a mask', 'b mask'], [])).toBe(false);
    });

    it('HK-59: one shut off between two shows once either is gone', () => {
        const place = { pocket: null, covers: [['a mask'], ['b mask', 'c mask']] };
        expect(found(place, [])).toBe(false);
        expect(found(place, ['b mask'])).toBe(false);
        expect(found(place, ['a mask'])).toBe(true);
        expect(found(place, ['b mask', 'c mask'])).toBe(true);
    });

    it('HK-59: one behind a wall waits for the wall too', () => {
        const place = { pocket: 0, covers: [['a mask']] };
        expect(found(place, ['a mask'])).toBe(false);
        expect(found(place, ['Break Wall'])).toBe(false);
        expect(found(place, ['a mask', 'Break Wall'])).toBe(true);
    });
});
