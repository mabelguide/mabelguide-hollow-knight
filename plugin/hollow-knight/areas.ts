/*
 * The areas the game's own map is made of: what the running plugin and the map builder both call
 * them, the name a player knows them by, and what the game calls each part of its map.
 */

interface AreaRow {
    readonly name: string;
    /** the part of the game's own map object */
    readonly onGameMap: string;
}

const AREA_ROWS = {
    dirtmouth: { name: 'Dirtmouth', onGameMap: 'Town_Tutorial' },
    crossroads: { name: 'Forgotten Crossroads', onGameMap: 'Crossroads' },
    greenpath: { name: 'Greenpath', onGameMap: 'Green_Path' },
    'fog-canyon': { name: 'Fog Canyon', onGameMap: 'Fog_Canyon' },
    'fungal-wastes': { name: 'Fungal Wastes', onGameMap: 'Fungal Wastes' },
    'city-of-tears': { name: 'City of Tears', onGameMap: 'City of Tears' },
    'royal-waterways': { name: 'Royal Waterways', onGameMap: 'Waterways' },
    'crystal-peak': { name: 'Crystal Peak', onGameMap: 'Crystal Peak' },
    'resting-grounds': { name: 'Resting Grounds', onGameMap: 'Resting_Grounds' },
    'howling-cliffs': { name: 'Howling Cliffs', onGameMap: 'Cliffs' },
    'queens-gardens': { name: 'Queen’s Gardens', onGameMap: 'Queens_Gardens' },
    deepnest: { name: 'Deepnest', onGameMap: 'Deepnest' },
    'kingdoms-edge': { name: 'Kingdom’s Edge', onGameMap: 'Kingdoms_Edge' },
    'ancient-basin': { name: 'Ancient Basin', onGameMap: 'Ancient Basin' },
} as const satisfies Record<string, AreaRow>;

export type AreaId = keyof typeof AREA_ROWS;

export interface Area extends AreaRow {
    readonly id: AreaId;
    /** its number in the state's set of areas reached */
    readonly index: number;
}

const isAreaId = (id: string): id is AreaId => Object.hasOwn(AREA_ROWS, id);

/** Every area; an area's place in the list is its number, so new ones go at the end. */
export const AREAS: readonly Area[] = Object.keys(AREA_ROWS)
    .filter(isAreaId)
    .map((id, index) => ({ id, index, ...AREA_ROWS[id] }));
