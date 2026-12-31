import { guard, type Condition } from '@mabelguide/sdk';
import { need } from '../unity/need.js';
import { hasBit, setBits } from './bits.js';
import { charmOf } from './items.js';
import { findRoom } from './rooms.js';

/*
 * The things to pick up on the game's map, but for geo rocks: which there are, by the names the game's
 * own files give them, and what the save says of each. The save writes a thing down as the player leaves
 * its room or rests. One it says nothing of may be taken or not, and is never called either.
 */

/** Taken, by the numbers of the rows below. */
export const TAKEN_SET = 'taken';
/** There, and not taken. */
export const LEFT_SET = 'left';
/** The dark over the hidden place it is in is gone. */
export const UNCOVERED_SET = 'uncovered';
/** Whether the save's word on them is read at all. */
export const PICKUPS_KNOWN = 'pickupsKnown';
export const PICKUP_SETS = [TAKEN_SET, LEFT_SET, UNCOVERED_SET];

const LABELS = {
    charm: 'Charm',
    notch: 'Charm notch',
    mask: 'Mask Shard',
    vessel: 'Vessel Fragment',
    ore: 'Pale Ore',
    rancid: 'Rancid Egg',
    journal: 'Wanderer’s Journal',
    seal: 'Hallownest Seal',
    idol: 'King’s Idol',
    egg: 'Arcane Egg',
    key: 'Simple Key',
    crest: 'City Crest',
    love: 'Love Key',
    shop: 'Shopkeeper’s Key',
    tram: 'Tram Pass',
    cloak: 'Mothwing Cloak',
    claw: 'Mantis Claw',
    hunter: 'Hunter’s Journal',
    mark: 'Hunter’s Mark',
    collector: 'Collector’s Map',
    godtuner: 'Godtuner',
    chest: 'Chest',
} as const;
type Kind = keyof typeof LABELS;
const isKind = (word: string): word is Kind => Object.hasOwn(LABELS, word);

/*
 * Its room, its name (after the one it is under, where two share a name) and what it is. Then:
 * `later`: it isn't there when its room is first come to;
 * `field`: the save's own word for it, which is there the moment it is taken;
 * `unrecorded`: the save has no record of it, or one record for two things;
 * `cover`: what covers the hidden place it is in until the player steps there, which the save records.
 * New ones go at the end: a row's number is its number in the state and on the maps.
 */
const ROWS = `
    Tutorial_01 | Chest | chest | cover=fury charm_remask | cover=inverse_remask_right
    Tutorial_01 | Shiny Item (1) | charm | field=gotCharm_6 | later | cover=fury charm_remask | cover=inverse_remask_right
    Town | Charm Notch/Shiny Item | notch | later | field=gotGrimmNotch | unrecorded
    Crossroads_01 | Shiny Item | seal | cover=Secret Mask
    Crossroads_09 | Heart Piece | mask
    Crossroads_10 | Shiny Item | crest | later
    Crossroads_10 | Chest | chest
    Crossroads_13 | Heart Piece | mask
    Crossroads_22 | Shiny Item | charm | field=gotCharm_22
    Crossroads_37 | Vessel Fragment | vessel
    Crossroads_38 | Shiny Item Rancid Egg | rancid | later
    Crossroads_38 | Shiny Item Grubsong | charm | field=gotCharm_3 | later
    Crossroads_38 | Shiny Item Relic2 | seal | later
    Crossroads_38 | Shiny Item Ore | ore | later
    Crossroads_38 | Shiny Item Grubberfly | charm | later | field=gotCharm_35 | unrecorded
    Crossroads_38 | Heart Piece | mask | later
    Crossroads_38 | Shiny Item Relic3 | idol | later
    Ruins_Elevator | Shiny Item | rancid | cover=Remasker
    Ruins_Elevator | Shiny Item (1) | journal | cover=Remasker (2) | cover=Remasker (3)
    Ruins1_03 | Shiny Item | seal
    Ruins1_05c | Shiny Item | rancid | cover=Remasker
    Ruins1_17 | Shiny Item | key | cover=Remasker full top | cover=remask_half_bot (2)
    Ruins1_30 | Shiny Item Stand | charm | field=gotCharm_33 | cover=Remasker | cover=Secret Mask | cover=Secret Mask (2) | cover=Secret Mask (3)
    Ruins1_28 | Shiny Item | journal
    Ruins1_32 | Chest | chest
    Ruins1_32 | Shiny Item | seal
    Ruins2_03 | Shiny Item | seal
    Ruins2_03 | Chest | chest
    Ruins2_05 | Shiny Item | journal
    Ruins2_08 | Shiny Item | seal
    Ruins2_09 | Vessel Fragment | vessel
    Ruins2_11 | Shiny Item CollectorMap | collector
    Fungus1_04 | Shiny Item | cloak | field=hasDash | later
    Fungus1_08 | Shiny Item | hunter | field=hasJournal | later
    Fungus1_08 | Shiny Item HunterMark | mark | later
    Fungus1_10 | Shiny Item | seal
    Fungus1_11 | Shiny Item | journal | cover=Secret Mask
    Fungus1_13 | Chest | chest
    Fungus1_13 | Vessel Fragment | vessel
    Fungus1_14 | Shiny Item | charm | field=gotCharm_12
    Fungus1_15 | Shiny Item | rancid
    Fungus1_22 | Shiny Item | journal
    Fungus1_28 | Chest | chest
    Fungus1_28 | Shiny Item | charm | field=gotCharm_5
    Fungus1_Slug | Shiny Item | charm | later | field=gotCharm_28
    Fungus2_01 | Heart Piece | mask
    Fungus2_03 | Shiny Item | seal
    Fungus2_04 | Shiny Item | journal
    Fungus2_05 | Completed/Shiny Item | notch | later | field=notchShroomOgres
    Fungus2_14 | Shiny Item Stand | claw | field=hasWalljump
    Fungus2_17 | Shiny Item | journal
    Fungus2_20 | Shiny Item Stand | charm | field=gotCharm_17
    Fungus2_23 | Shiny Item Stand | charm | field=gotCharm_31
    Fungus2_25 | Heart Piece | mask
    Fungus2_29 | Shiny Item | rancid | cover=Secret Mask (2)
    Fungus2_31 | Mantis Chest (1) | chest
    Fungus2_31 | Mantis Chest (2) | chest | cover=Remasker (2)
    Fungus2_31 | Shiny Item Charm | charm | field=gotCharm_13 | later
    Fungus2_31 | Mantis Chest | chest
    Fungus2_31 | Shiny Item | seal | later
    Fungus2_34 | Shiny Item | seal | cover=Remasker
    Fungus3_26 | Shiny Item | seal
    Fungus3_28 | Shiny Item | notch | later
    Fungus3_30 | Shiny Item | seal
    Fungus3_39 | Shiny Item Stand | love | cover=Remasker
    Fungus3_48 | Shiny Item | seal
    Cliffs_01 | Shiny Item | idol
    Cliffs_01 | Shiny Item (1) | journal
    Cliffs_05 | Shiny Item Stand | charm | field=gotCharm_27
    RestingGrounds_08 | Shiny Item | idol
    RestingGrounds_10 | Shiny Item Stand | charm | field=gotCharm_21
    RestingGrounds_10 | Chest | chest
    RestingGrounds_10 | Shiny Item | journal | cover=Secret Mask (1)
    RestingGrounds_10 | Shiny Item (1) | seal
    RestingGrounds_17 | Shiny Item Stand | charm | field=gotCharm_38
    Mines_11 | Shiny Item Stand | shop
    Mines_20 | Shiny Item (1) | journal
    Mines_29 | Shiny Item | rancid
    Mines_30 | Shiny Item Stand | idol
    Mines_32 | Heart Piece | mask
    Mines_34 | Shiny Item Stand | ore | cover=Remasker
    Mines_36 | Shiny Item Stand | charm | field=gotCharm_34
    Mines_37 | Chest | chest
    Deepnest_16 | Shiny Item | seal
    Deepnest_26b | Shiny Item | tram | field=hasTramPass | cover=mask tram left front | cover=tram_inverse mask
    Deepnest_32 | Shiny Item Stand | ore
    Deepnest_33 | Shiny Item | idol
    Deepnest_38 | Vessel Fragment | vessel
    Deepnest_44 | Shiny Item Stand | charm | field=gotCharm_16 | cover=Secret Mask
    Deepnest_East_07 | Shiny Item (1) | rancid | cover=Remasker | cover=Secret Mask (1)
    Deepnest_East_07 | Shiny Item | journal | cover=Secret Mask
    Deepnest_East_08 | Shiny Item | idol
    Deepnest_East_13 | Shiny Item | journal
    Deepnest_East_14b | Shiny Item | charm | field=gotCharm_32 | cover=Remasker | cover=Secret Mask (1)
    Deepnest_East_18 | Shiny Item | journal | cover=Secret Mask
    Abyss_02 | Shiny Item | journal
    Abyss_04 | Vessel Fragment | vessel | later | cover=wish inverse remask | cover=wish_remask
    Abyss_08 | Shiny Item (1) | egg
    Abyss_08 | Shiny Item | charm | field=gotCharm_9
    Abyss_10 | Shiny Item | egg
    Abyss_17 | Shiny Item Stand | ore
    Abyss_20 | Shiny Item Stand | key | cover=Remasker | cover=Remasker (1) | cover=Remasker (2)
    Waterways_03 | Shiny Item | rancid
    Waterways_04b | Shiny Item | rancid
    Waterways_04b | Heart Piece | mask | cover=Secret Mask
    Waterways_05 | Shiny Item | charm | later | field=gotCharm_10
    Waterways_12 | Shiny Item | charm | field=gotCharm_11 | later
    Waterways_15 | Shiny Item Stand | idol | cover=Remasker (1)
    Hive_04 | Heart Piece | mask
    Hive_05 | Shiny Item Stand | charm | field=gotCharm_29
    GG_Waterways | Chest (1) | chest
    GG_Waterways | Chest (3) | chest
    GG_Waterways | Chest | chest
    GG_Waterways | Chest (4) | chest
    GG_Waterways | Chest (2) | chest
    GG_Waterways | Shiny Item Godfinder | godtuner | field=hasGodfinder
    GG_Lurker | Shiny Item Key | key | field=gotLurkerKey | unrecorded
    GG_Lurker | Shiny Item | idol | cover=Secret Mask | cover=Secret Mask (1)
`;

export interface Pickup {
    /** its number in the state */
    readonly n: number;
    readonly scene: string;
    readonly name: string;
    /** the object it hangs from, where the name alone is two things' */
    readonly under: string | undefined;
    /** a charm's is its own name: the map says it only once it is taken */
    readonly label: string;
    readonly isLater: boolean;
    readonly field: PickupField | undefined;
    readonly isRecorded: boolean;
    readonly covers: readonly string[];
}

export const PICKUP_FIELDS = [
    'gotCharm_3',
    'gotCharm_5',
    'gotCharm_6',
    'gotCharm_9',
    'gotCharm_10',
    'gotCharm_11',
    'gotCharm_12',
    'gotCharm_13',
    'gotCharm_16',
    'gotCharm_17',
    'gotCharm_21',
    'gotCharm_22',
    'gotCharm_27',
    'gotCharm_28',
    'gotCharm_29',
    'gotCharm_31',
    'gotCharm_32',
    'gotCharm_33',
    'gotCharm_34',
    'gotCharm_35',
    'gotCharm_38',
    'gotGrimmNotch',
    'gotLurkerKey',
    'hasDash',
    'hasGodfinder',
    'hasJournal',
    'hasTramPass',
    'hasWalljump',
    'notchShroomOgres',
] as const;
export type PickupField = (typeof PICKUP_FIELDS)[number];

function rowOf(line: string, n: number): Pickup {
    const [scene = '', path = '', kind = '', ...marks] = line.split('|').map(part => part.trim());
    const [name = '', under] = path.split('/').reverse();
    const valuesOf = (key: string) =>
        marks.flatMap(m => (m.startsWith(`${key}=`) ? [m.slice(key.length + 1)] : []));
    guard(findRoom(scene) && isKind(kind), () => `not a thing to pick up: ${line}`);
    const [field] = valuesOf('field');
    return {
        n,
        scene,
        name,
        under,
        label: (field && charmOf(field)) ?? LABELS[kind],
        isLater: marks.includes('later'),
        field:
            field === undefined
                ? undefined
                : need(
                      PICKUP_FIELDS.find(f => f === field),
                      `the save's ${field}`,
                  ),
        isRecorded: !marks.includes('unrecorded'),
        covers: valuesOf('cover'),
    };
}

export const PICKUPS: readonly Pickup[] = ROWS.trim().split('\n').map(rowOf);

/* what the save's record of a thing in a room is of, by both names */
const recordKey = (scene: string, name: string): string => `${scene}|${name}`;
const recordKeys = new Set(
    PICKUPS.flatMap(({ scene, name, isRecorded, covers }) =>
        [...(isRecorded ? [name] : []), ...covers].map(own => recordKey(scene, own)),
    ),
);
const recordNames = new Set([...recordKeys].map(key => key.slice(key.indexOf('|') + 1)));

/** Whether a record of this name can be of one of them: asked before its room is read. */
export const isPickupName = (name: string): boolean => recordNames.has(name);

/** What the save says of a thing or of what covers it: undefined for a record of neither. */
export const pickupKey = (scene: string, name: string): string | undefined => {
    const key = recordKey(scene, name);
    return recordKeys.has(key) ? key : undefined;
};

export interface PickupsAsked {
    /** what the save has written down, by `pickupKey`: whether it is taken, or uncovered */
    readonly records: ReadonlyMap<string, boolean>;
    readonly fields: (field: PickupField) => boolean;
    /** the rooms the player has been in */
    readonly been: ReadonlySet<string>;
    /** the room they are in for the first time, of which nothing is written down yet */
    readonly newRoom: string | null;
}

/** Each of the sets, as the numbers in it. */
export function pickupsNow({ records, fields, been, newRoom }: PickupsAsked) {
    const recordOf = ({ scene, name }: Pickup) => records.get(recordKey(scene, name));
    const isTaken = (p: Pickup): boolean =>
        recordOf(p) === true || (p.field !== undefined && fields(p.field));
    const isLeft = (p: Pickup): boolean => {
        if (isTaken(p)) return false;
        /* its field says no, and it was there from the start */
        if (!p.isRecorded) return !p.isLater;
        if (recordOf(p) === false) return true;
        const isUntouched = !been.has(p.scene) || p.scene === newRoom;
        return !p.isLater && recordOf(p) === undefined && isUntouched;
    };
    const isUncovered = ({ scene, covers }: Pickup): boolean =>
        covers.every(cover => records.get(recordKey(scene, cover)) === true);
    const bits = (is: (p: Pickup) => boolean) =>
        setBits(
            PICKUPS.length,
            PICKUPS.filter(is).map(p => p.n),
        );
    return {
        [TAKEN_SET]: bits(isTaken),
        [LEFT_SET]: bits(isLeft),
        [UNCOVERED_SET]: bits(isUncovered),
    };
}

export const isTaken = ({ n }: Pickup): Condition => hasBit(TAKEN_SET, n);

/** Neither known to be taken nor known to be there: a set not sent answers nothing, so its flag is
 * asked first. */
export const isUnknown = (p: Pickup): Condition => ({
    any: [{ not: { flag: PICKUPS_KNOWN } }, { not: { any: [isTaken(p), hasBit(LEFT_SET, p.n)] } }],
});

export const isUncovered = ({ n }: Pickup): Condition => hasBit(UNCOVERED_SET, n);
