import type { AreaId } from './areas.js';

/** A stag station: the save's word that it is open, the room of the map it is in or whose door leads
 * to it, and what it is called. The Stag Nest is on no map of the game's, so it isn't here. */
export interface Station {
    readonly field: `opened${string}`;
    readonly scene: string;
    readonly area: AreaId;
    readonly name: string;
}

/** Opened from the inside, by whoever comes on a stag; every other one by its own toll. Not by
 * `openedTown`, which is so in every new save. */
export const TOWN_STATION = {
    field: 'openedTownBuilding',
    scene: 'Town',
    area: 'dirtmouth',
    name: 'Dirtmouth',
} as const satisfies Station;

export const TOLL_STATIONS = [
    {
        field: 'openedCrossroads',
        scene: 'Crossroads_47',
        area: 'crossroads',
        name: 'Forgotten Crossroads',
    },
    { field: 'openedGreenpath', scene: 'Fungus1_16_alt', area: 'greenpath', name: 'Greenpath' },
    {
        field: 'openedFungalWastes',
        scene: 'Fungus2_02',
        area: 'fungal-wastes',
        name: 'Queen’s Station',
    },
    {
        field: 'openedRuins1',
        scene: 'Ruins1_29',
        area: 'city-of-tears',
        name: 'City Storerooms',
    },
    { field: 'openedRuins2', scene: 'Ruins2_08', area: 'city-of-tears', name: 'King’s Station' },
    {
        field: 'openedRestingGrounds',
        scene: 'RestingGrounds_09',
        area: 'resting-grounds',
        name: 'Resting Grounds',
    },
    {
        field: 'openedRoyalGardens',
        scene: 'Fungus3_40',
        area: 'queens-gardens',
        name: 'Queen’s Gardens',
    },
    { field: 'openedDeepnest', scene: 'Deepnest_09', area: 'deepnest', name: 'Distant Village' },
    {
        field: 'openedHiddenStation',
        scene: 'Abyss_22',
        area: 'ancient-basin',
        name: 'Hidden Station',
    },
] as const satisfies readonly Station[];

export const STATIONS = [TOWN_STATION, ...TOLL_STATIONS] as const;
