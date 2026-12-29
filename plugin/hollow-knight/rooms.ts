import type { AreaId } from './areas.js';

/*
 * Which area each of the game's rooms is in: the running game says only the room. Room ids and
 * nothing more; where a room is, how big it is and what is in it come from the player's own files.
 * A room's place in this list is its number in the state and on the maps, so new ones go at the end.
 */

const ROOMS_BY_AREA: ReadonlyArray<readonly [AreaId, string]> = [
    [
        'dirtmouth',
        `
        Town Tutorial_01
        `,
    ],
    [
        'crossroads',
        `
        Crossroads_01 Crossroads_02 Crossroads_03 Crossroads_04 Crossroads_05 Crossroads_06
        Crossroads_07 Crossroads_08 Crossroads_09 Crossroads_10 Crossroads_11_alt Crossroads_12
        Crossroads_13 Crossroads_14 Crossroads_15 Crossroads_16 Crossroads_18 Crossroads_19
        Crossroads_21 Crossroads_22 Crossroads_25 Crossroads_27 Crossroads_30 Crossroads_31
        Crossroads_33 Crossroads_35 Crossroads_36 Crossroads_37 Crossroads_38 Crossroads_39
        Crossroads_40 Crossroads_42 Crossroads_43 Crossroads_45 Crossroads_46 Crossroads_47
        Crossroads_48 Crossroads_49 Crossroads_52 Mines_33
        `,
    ],
    [
        'greenpath',
        `
        Fungus1_01 Fungus1_01b Fungus1_02 Fungus1_03 Fungus1_04 Fungus1_05 Fungus1_06
        Fungus1_07 Fungus1_08 Fungus1_09 Fungus1_10 Fungus1_11 Fungus1_12 Fungus1_13 Fungus1_14
        Fungus1_15 Fungus1_16_alt Fungus1_17 Fungus1_19 Fungus1_20_v02 Fungus1_21 Fungus1_22
        Fungus1_25 Fungus1_26 Fungus1_29 Fungus1_30 Fungus1_31 Fungus1_32 Fungus1_34 Fungus1_37
        Fungus1_Slug
        `,
    ],
    [
        'fog-canyon',
        `
        Fungus3_01 Fungus3_02 Fungus3_03 Fungus3_24 Fungus3_25 Fungus3_25b Fungus3_26
        Fungus3_27 Fungus3_28 Fungus3_30 Fungus3_35 Fungus3_44 Fungus3_47
        `,
    ],
    [
        'fungal-wastes',
        `
        Deepnest_01 Fungus2_01 Fungus2_02 Fungus2_03 Fungus2_04 Fungus2_05 Fungus2_06
        Fungus2_07 Fungus2_08 Fungus2_09 Fungus2_10 Fungus2_11 Fungus2_12 Fungus2_13 Fungus2_14
        Fungus2_15 Fungus2_17 Fungus2_18 Fungus2_19 Fungus2_20 Fungus2_21 Fungus2_23 Fungus2_26
        Fungus2_28 Fungus2_29 Fungus2_30 Fungus2_31 Fungus2_32 Fungus2_33 Fungus2_34
        `,
    ],
    [
        'city-of-tears',
        `
        Crossroads_49b Ruins1_01 Ruins1_02 Ruins1_03 Ruins1_04 Ruins1_05 Ruins1_05b Ruins1_05c
        Ruins1_06 Ruins1_09 Ruins1_17 Ruins1_18 Ruins1_23 Ruins1_24 Ruins1_25 Ruins1_27
        Ruins1_28 Ruins1_29 Ruins1_30 Ruins1_31 Ruins1_31b Ruins1_32 Ruins2_01 Ruins2_01_b
        Ruins2_03 Ruins2_03b Ruins2_04 Ruins2_05 Ruins2_06 Ruins2_07 Ruins2_08 Ruins2_09
        Ruins2_10b Ruins2_11 Ruins2_11_b Ruins2_Watcher_Room Ruins_Bathhouse Ruins_Elevator
        `,
    ],
    [
        'royal-waterways',
        `
        Abyss_01 Abyss_02 GG_Pipeway GG_Waterways Waterways_01 Waterways_02 Waterways_03
        Waterways_04 Waterways_04b Waterways_05 Waterways_06 Waterways_07 Waterways_08
        Waterways_09 Waterways_12 Waterways_13 Waterways_14 Waterways_15
        `,
    ],
    [
        'crystal-peak',
        `
        Mines_01 Mines_02 Mines_03 Mines_04 Mines_05 Mines_06 Mines_07 Mines_10 Mines_11
        Mines_13 Mines_16 Mines_17 Mines_18 Mines_19 Mines_20 Mines_23 Mines_24 Mines_25
        Mines_28 Mines_29 Mines_30 Mines_31 Mines_32 Mines_34 Mines_36 Mines_37
        `,
    ],
    [
        'resting-grounds',
        `
        Crossroads_46b Crossroads_50 RestingGrounds_02 RestingGrounds_04 RestingGrounds_05
        RestingGrounds_06 RestingGrounds_08 RestingGrounds_09 RestingGrounds_10
        RestingGrounds_12 RestingGrounds_17 Ruins2_10
        `,
    ],
    [
        'howling-cliffs',
        `
        Cliffs_01 Cliffs_02 Cliffs_04 Cliffs_05 Cliffs_06 Fungus1_28
        `,
    ],
    [
        'queens-gardens',
        `
        Deepnest_43 Fungus1_23 Fungus1_24 Fungus3_04 Fungus3_05 Fungus3_08 Fungus3_10
        Fungus3_11 Fungus3_13 Fungus3_21 Fungus3_22 Fungus3_23 Fungus3_34 Fungus3_39 Fungus3_40
        Fungus3_48 Fungus3_49 Fungus3_50
        `,
    ],
    [
        'deepnest',
        `
        Abyss_03_b Deepnest_01b Deepnest_02 Deepnest_03 Deepnest_09 Deepnest_10 Deepnest_14
        Deepnest_16 Deepnest_17 Deepnest_26 Deepnest_26b Deepnest_30 Deepnest_31 Deepnest_32
        Deepnest_33 Deepnest_34 Deepnest_35 Deepnest_36 Deepnest_37 Deepnest_38 Deepnest_39
        Deepnest_40 Deepnest_41 Deepnest_42 Deepnest_44 Fungus2_25 Room_Mask_Maker
        `,
    ],
    [
        'kingdoms-edge',
        `
        Abyss_03_c Deepnest_East_01 Deepnest_East_02 Deepnest_East_03 Deepnest_East_04
        Deepnest_East_06 Deepnest_East_07 Deepnest_East_08 Deepnest_East_09 Deepnest_East_10
        Deepnest_East_11 Deepnest_East_12 Deepnest_East_13 Deepnest_East_14 Deepnest_East_14b
        Deepnest_East_15 Deepnest_East_16 Deepnest_East_18 Deepnest_East_Hornet GG_Lurker
        Hive_01 Hive_02 Hive_03 Hive_03_c Hive_04 Hive_05
        `,
    ],
    [
        'ancient-basin',
        `
        Abyss_03 Abyss_04 Abyss_05 Abyss_06_Core Abyss_08 Abyss_09 Abyss_10 Abyss_12 Abyss_16
        Abyss_17 Abyss_18 Abyss_19 Abyss_20 Abyss_21 Abyss_22
        `,
    ],
];

export interface RoomRow {
    readonly scene: string;
    readonly area: AreaId;
    /** its number in the state and on the maps */
    readonly index: number;
}

/* a room the game gives a name of its own on arrival: being there doesn't reach its area, whose name
 * is still to come */
const OWN_NAMES: ReadonlyMap<string, string> = new Map([['Tutorial_01', 'King’s Pass']]);
export const ownNameOf = (scene: string): string | undefined => OWN_NAMES.get(scene);

export const ROOMS: readonly RoomRow[] = ROOMS_BY_AREA.flatMap(([area, scenes]) =>
    scenes
        .trim()
        .split(/\s+/)
        .map(scene => ({ scene, area })),
).map((row, index) => ({ ...row, index }));

/*
 * A room the game's map draws in more than one piece: the first shows with the room, and each of
 * these once the player has stood in that part of it, which the game writes down among the rooms they
 * have been in. Their numbers follow the rooms', so new ones go at the end here too.
 */
const PIECE_NAMES = `
    Crossroads_04_b Crossroads_18_b Crossroads_21_b Crossroads_35_b Waterways_02_b Waterways_04_part_b
    Cliffs_01_b Cliffs_02_b Cliffs_06_b Fungus1_28_b Deepnest_East_Hornet_b Hive_01_b Hive_03_b
    Hive_04_b Deepnest_East_02_b Deepnest_East_09_b Fungus1_09_b Fungus1_14_b Fungus2_14_b
    Fungus2_14_c Fungus2_29_b Fungus3_22_b Fungus3_23_b Fungus3_48_bot Fungus3_48_left Fungus3_48_top
    Deepnest_30_b Deepnest_41_b Deepnest_43_b Deepnest_44_b RestingGrounds_10_b RestingGrounds_10_c
    RestingGrounds_10_d Mines_20_b Mines_28_b Abyss_06_Core_b Abyss_18_b Ruins1_18_b Ruins1_31_top
    Ruins1_31_top_2 Ruins2_07_left Ruins2_07_right
`;

export interface PieceRow {
    readonly name: string;
    /** its number among the rooms the player has been in */
    readonly index: number;
}
/* past the rooms of today, with space for more of them */
const FIRST_PIECE = 400;
export const PIECES: readonly PieceRow[] = PIECE_NAMES.trim()
    .split(/\s+/)
    .map((name, n) => ({ name, index: FIRST_PIECE + n }));
export const PLACE_BITS = FIRST_PIECE + PIECES.length;
const byName = new Map(PIECES.map(p => [p.name, p]));
export const findPiece = (name: string): PieceRow | undefined => byName.get(name);

const byScene = new Map(ROOMS.map(r => [r.scene, r]));

/** A room of the game's own map; undefined for the scenes it leaves out (shops, dreams, menus). */
export const findRoom = (scene: string): RoomRow | undefined => byScene.get(scene);
