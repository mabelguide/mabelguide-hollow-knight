import type { AreaId } from './areas.js';

/*
 * Where the Map opens in Outline, not on the game's own drawing: the game draws some areas far from
 * how they are, and the arrow would stand beside the rooms. Measured by where the player can stand
 * (every-room.test.ts, on the real files), the drawing comes first in an area where three quarters of
 * the floor is on it or within four of its pixels. By area, never by room: a Map that changes its look
 * as the player goes through a door is worse than an arrow a little off.
 */
export const AREA_SHARE = 0.75;

const AREAS_OFF: ReadonlySet<AreaId> = new Set<AreaId>(['dirtmouth', 'howling-cliffs']);

/** For an area's map and those of all its rooms. */
export const opensInOutline = (area: AreaId): boolean => AREAS_OFF.has(area);
