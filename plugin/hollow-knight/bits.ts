import type { Condition } from '@mabelguide/sdk';
import type { Area } from './areas.js';
import { AREAS } from './areas.js';
import { hashOf } from './hash.js';
import { findPiece, findRoom, ownNameOf, PLACE_BITS, ROOMS, type RoomRow } from './rooms.js';

/*
 * What the save says of whole rooms and areas, as sets of bits: the running game sends them, and the
 * maps ask by number. A set not sent leaves its question open, never "no".
 */

/** the rooms the player has been in */
export const VISITED_SET = 'visited';
/** the areas a room of which they have been in */
export const REACHED_SET = 'reached';
/** the area the player is in now */
export const HERE_SET = 'here';
/** the rooms a grub was freed in, and whether there is one: no count, for one room has three */
export const GRUBS_SET = 'grubs';

/** the walls and floors the player has broken, and the covers they have lifted by stepping in, for the
 * hidden places behind them */
export const BROKEN_SET = 'broken';

export const FLAG_SETS = [VISITED_SET, REACHED_SET, HERE_SET, GRUBS_SET, BROKEN_SET];

/* the game's own names for what hides a place until it is broken */
const BREAKABLE = /break|quake/i;
/* these fall under the player, and hide nothing */
const FALLS = /collapser/i;
export const isWall = (name: string): boolean => BREAKABLE.test(name) && !FALLS.test(name);

/* and for what covers one until the player steps in */
const COVERS = /mask/i;
/** Whether the save's record of this name can be of what hides a place. */
export const isHider = (name: string): boolean => isWall(name) || COVERS.test(name);

/* the running game names a wall or a cover by its room and its own name: a bit by that, so that neither
 * side needs a list. Two of one bit would open together. None of the map's rooms' do, and only their
 * records are read, for one of a room off the map shares its bit with one of theirs. `every-room.test.ts`
 * asks the real game's files. */
const WALL_BITS = 1 << 15;
export const wallBit = (scene: string, wall: string): number =>
    hashOf(`${scene}|${wall}`) % WALL_BITS;

export function setBits(count: number, on: Iterable<number>): number[] {
    const bytes = new Array<number>(Math.ceil(count / 8)).fill(0);
    for (const bit of on) bytes[bit >> 3] = (bytes[bit >> 3] ?? 0) | (1 << (bit & 7));
    return bytes;
}

/** Whether one bit of a set is on. */
export const hasBit = (set: string, bit: number): Condition => ({
    bit: { set, index: bit >> 3, mask: 1 << (bit & 7) },
});

export const isVisited = (room: Pick<RoomRow, 'index'>): Condition =>
    hasBit(VISITED_SET, room.index);
/** Any of these rooms, asked a byte at a time: a map asks it hundreds of times over. */
export function isAnyVisited(rooms: ReadonlyArray<Pick<RoomRow, 'index'>>): Condition {
    const asked = setBits(
        ROOMS.length,
        rooms.map(r => r.index),
    ).flatMap((mask, index): Condition[] =>
        mask === 0 ? [] : [{ bit: { set: VISITED_SET, index, mask } }],
    );
    return { any: asked };
}
export const isReached = (area: Pick<Area, 'index'>): Condition => hasBit(REACHED_SET, area.index);
export const isHere = (area: Pick<Area, 'index'>): Condition => hasBit(HERE_SET, area.index);

/** Whether the rooms visited are read at all: a set not sent answers nothing, and this always does. */
export const VISITED_KNOWN = 'visitedKnown';
export const isVisitedKnown: Condition = { flag: VISITED_KNOWN };

export const isGrubHome = (room: Pick<RoomRow, 'index'>): Condition =>
    hasBit(GRUBS_SET, room.index);
/* some of their rooms are on no map of the game's: a bit of its own, past the rooms' */
const ANY_GRUB = ROOMS.length;
/** Whether any grub at all is home. */
export const isAnyGrubHome: Condition = hasBit(GRUBS_SET, ANY_GRUB);

/** Whether a wall is broken, or a cover lifted. */
export const isBroken = (scene: string, wall: string): Condition =>
    hasBit(BROKEN_SET, wallBit(scene, wall));

/* scenes the game's map leaves out are nobody's bit */
const roomsOf = (scenes: Iterable<string>): RoomRow[] =>
    [...scenes].flatMap(scene => findRoom(scene) ?? []);

/** The rooms, and the pieces of rooms, among these. */
export const roomBits = (scenes: Iterable<string>): number[] =>
    setBits(
        PLACE_BITS,
        [...scenes].flatMap(name => (findRoom(name) ?? findPiece(name))?.index ?? []),
    );

export const grubBits = (scenes: readonly string[]): number[] =>
    setBits(ANY_GRUB + 1, [
        ...roomsOf(scenes).map(r => r.index),
        ...(scenes.length > 0 ? [ANY_GRUB] : []),
    ]);

export const wallBits = (bits: Iterable<number>): number[] => setBits(WALL_BITS, bits);

/** The areas whose names the player has come to by being in these rooms. */
export const reachedBits = (scenes: readonly string[]): number[] =>
    areaBits(scenes.filter(scene => ownNameOf(scene) === undefined));

export function areaBits(scenes: Iterable<string>): number[] {
    const reached = new Set(roomsOf(scenes).map(r => r.area));
    return setBits(
        AREAS.length,
        AREAS.filter(a => reached.has(a.id)).map(a => a.index),
    );
}
