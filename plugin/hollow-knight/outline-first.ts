import type { AreaId } from './areas.js';

/*
 * Where the Map opens in Outline, not on the game's own drawing: the game draws some places far from
 * how they are, and the arrow would stand beside the room. Measured by where the player can stand in
 * each room (every-room.test.ts, on the real files), a drawing comes first in an area where three
 * quarters of its floor is on the drawing or within four of its pixels, and in a room of such an area
 * where half of it is.
 */
export const AREA_SHARE = 0.75;
export const ROOM_SHARE = 0.5;

const AREAS_OFF: ReadonlySet<AreaId> = new Set<AreaId>(['dirtmouth', 'howling-cliffs']);
const ROOMS_OFF: ReadonlySet<string> = new Set([
    'Mines_28',
    'Hive_05',
    'Fungus3_50',
    'Waterways_14',
    'Deepnest_26',
    'Abyss_03_b',
    'Abyss_05',
    'Ruins2_11_b',
    'Hive_04',
    'Ruins1_18',
]);

/** For a room's own map, or its area's. */
export const opensInOutline = (area: AreaId, scene?: string): boolean =>
    AREAS_OFF.has(area) || (scene !== undefined && ROOMS_OFF.has(scene));
