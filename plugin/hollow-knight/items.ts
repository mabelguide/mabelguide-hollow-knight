import type { Catalogue, CatalogueSlot, Condition } from '@mabelguide/sdk';
import { setBits } from './bits.js';
import { PICTURED } from './pictures.js';

/*
 * What the player holds, and where Items draws it. Each row names the field of the game's own save
 * object that says so; the names are the ones its inventory page prints. What the game's inventory
 * replaces by something better (a cloak, a spell) is one place here too.
 */

type Item = Catalogue['items'][number];

/** One of the save object's fields that is a yes or a no, or a number. */
export type HasField = `has${string}` | 'dreamNailUpgraded' | 'usedWhiteKey' | 'xunFlowerBroken';
export type CountField = (typeof BAG_COUNTS)[number];

/* one place, its first form to its last: the last whose field says yes is the one held */
interface Upgrades {
    readonly forms: ReadonlyArray<readonly [field: HasField, id: string, label: string]>;
}
const one = (field: HasField, id: string, label: string): Upgrades => ({
    forms: [[field, id, label]],
});

const ABILITIES: readonly Upgrades[] = [
    {
        forms: [
            ['hasDash', 'mothwing_cloak', 'Mothwing Cloak'],
            ['hasShadowDash', 'shade_cloak', 'Shade Cloak'],
        ],
    },
    one('hasWalljump', 'mantis_claw', 'Mantis Claw'),
    one('hasSuperDash', 'crystal_heart', 'Crystal Heart'),
    one('hasDoubleJump', 'monarch_wings', 'Monarch Wings'),
    one('hasAcidArmour', 'ismas_tear', 'Isma’s Tear'),
    {
        forms: [
            ['hasDreamNail', 'dream_nail', 'Dream Nail'],
            ['dreamNailUpgraded', 'awoken_dream_nail', 'Awoken Dream Nail'],
        ],
    },
    one('hasDreamGate', 'dreamgate', 'Dreamgate'),
    one('hasCyclone', 'cyclone_slash', 'Cyclone Slash'),
    /* the fields are named for each other's: the game prints these names for them */
    one('hasUpwardSlash', 'dash_slash', 'Dash Slash'),
    one('hasDashSlash', 'great_slash', 'Great Slash'),
];

const NAILS = [
    ['old_nail', 'Old Nail'],
    ['sharpened_nail', 'Sharpened Nail'],
    ['channelled_nail', 'Channelled Nail'],
    ['coiled_nail', 'Coiled Nail'],
    ['pure_nail', 'Pure Nail'],
] as const;

type Level = readonly [id: string, label: string];
const SPELLS: ReadonlyArray<{
    readonly field: 'fireballLevel' | 'quakeLevel' | 'screamLevel';
    readonly levels: readonly [Level, Level];
}> = [
    {
        field: 'fireballLevel',
        levels: [
            ['vengeful_spirit', 'Vengeful Spirit'],
            ['shade_soul', 'Shade Soul'],
        ],
    },
    {
        field: 'quakeLevel',
        levels: [
            ['desolate_dive', 'Desolate Dive'],
            ['descending_dark', 'Descending Dark'],
        ],
    },
    {
        field: 'screamLevel',
        levels: [
            ['howling_wraiths', 'Howling Wraiths'],
            ['abyss_shriek', 'Abyss Shriek'],
        ],
    },
];

/* held or not */
const KEY_ITEMS: ReadonlyArray<readonly [field: HasField, id: string, label: string]> = [
    ['hasLantern', 'lumafly_lantern', 'Lumafly Lantern'],
    ['hasTramPass', 'tram_pass', 'Tram Pass'],
    ['hasCityKey', 'city_crest', 'City Crest'],
    ['hasSlykey', 'shopkeepers_key', 'Shopkeeper’s Key'],
    ['hasWhiteKey', 'elegant_key', 'Elegant Key'],
    ['hasLoveKey', 'love_key', 'Love Key'],
    ['hasKingsBrand', 'kings_brand', 'King’s Brand'],
    ['hasXunFlower', 'delicate_flower', 'Delicate Flower'],
    ['hasQuill', 'quill', 'Quill'],
    ['hasJournal', 'hunters_journal', 'Hunter’s Journal'],
    ['hasGodfinder', 'godtuner', 'Godtuner'],
];
const RUINED_FLOWER = ['ruined_flower', 'Ruined Flower'] as const;

/* held in some number, and spent */
const COUNTED = [
    ['simpleKeys', 'simple_key', 'Simple Key'],
    ['ore', 'pale_ore', 'Pale Ore'],
    ['rancidEggs', 'rancid_egg', 'Rancid Egg'],
    ['heartPieces', 'mask_shard', 'Mask Shard'],
    ['vesselFragments', 'vessel_fragment', 'Vessel Fragment'],
    ['trinket1', 'wanderers_journal', 'Wanderer’s Journal'],
    ['trinket2', 'hallownest_seal', 'Hallownest Seal'],
    ['trinket3', 'kings_idol', 'King’s Idol'],
    ['trinket4', 'arcane_egg', 'Arcane Egg'],
    ['dreamOrbs', 'essence', 'Essence'],
] as const;

/** The numbers read beside them. */
export const BAG_COUNTS = [
    'nailSmithUpgrades',
    'fireballLevel',
    'quakeLevel',
    'screamLevel',
    'dreamOrbs',
    'simpleKeys',
    'ore',
    'rancidEggs',
    'heartPieces',
    'vesselFragments',
    'trinket1',
    'trinket2',
    'trinket3',
    'trinket4',
] as const;
export const BAG_YESES: readonly HasField[] = [
    ...ABILITIES.flatMap(a => a.forms.map(([field]) => field)),
    ...KEY_ITEMS.map(([field]) => field),
    'usedWhiteKey',
    'xunFlowerBroken',
];

/* the game's own numbers for its charms, from 1 */
const CHARM_NAMES = [
    'Gathering Swarm',
    'Wayward Compass',
    'Grubsong',
    'Stalwart Shell',
    'Baldur Shell',
    'Fury of the Fallen',
    'Quick Focus',
    'Lifeblood Heart',
    'Lifeblood Core',
    'Defender’s Crest',
    'Flukenest',
    'Thorns of Agony',
    'Mark of Pride',
    'Steady Body',
    'Heavy Blow',
    'Sharp Shadow',
    'Spore Shroom',
    'Longnail',
    'Shaman Stone',
    'Soul Catcher',
    'Soul Eater',
    'Glowing Womb',
    'Fragile Heart',
    'Fragile Greed',
    'Fragile Strength',
    'Nailmaster’s Glory',
    'Joni’s Blessing',
    'Shape of Unn',
    'Hiveblood',
    'Dream Wielder',
    'Dashmaster',
    'Quick Slash',
    'Spell Twister',
    'Deep Focus',
    'Grubberfly’s Elegy',
    'White Fragment',
    'Sprintmaster',
    'Dreamshield',
    'Weaversong',
    'Grimmchild',
];
/** What Items calls a charm by the save's word for having it; undefined for any other word. */
export const charmOf = (field: string): string | undefined =>
    CHARM_NAMES[Number(/^gotCharm_(\d+)$/.exec(field)?.[1]) - 1];
const CHARM_NUMBERS = CHARM_NAMES.map((_, i) => i + 1);

type CharmForm = (now: CharmRead) => boolean;
/* a charm that is mended, broken or joined goes by another name; the last that is so */
const FRAGILE = [
    ['Heart', 23, 'brokenCharm_23', 'fragileHealth_unbreakable'],
    ['Greed', 24, 'brokenCharm_24', 'fragileGreed_unbreakable'],
    ['Strength', 25, 'brokenCharm_25', 'fragileStrength_unbreakable'],
] as const;
const [ROYAL, GRIMM] = [36, 40];
/* `royalCharmState`: 1 and 2 are its halves; `grimmChildLevel`: 5 is the other end of that story */
const [WHOLE, VOID, MOST_ROYAL] = [3, 4, 4];
const [CAREFREE, MOST_GRIMM] = [5, 5];
const OTHER_FORMS: ReadonlyArray<readonly [charm: number, label: string, is: CharmForm]> = [
    ...FRAGILE.flatMap(([what, n, broken, mended]) => [
        [n, `Fragile ${what} (broken)`, (now: CharmRead) => now.is(broken)] as const,
        [n, `Unbreakable ${what}`, (now: CharmRead) => now.is(mended)] as const,
    ]),
    [ROYAL, 'Kingsoul', now => now.count('royalCharmState', MOST_ROYAL) >= WHOLE],
    [ROYAL, 'Void Heart', now => now.count('royalCharmState', MOST_ROYAL) >= VOID],
    [GRIMM, 'Carefree Melody', now => now.count('grimmChildLevel', MOST_GRIMM) === CAREFREE],
];

export type GotField = `gotCharm_${number}`;
export type WornField = `equippedCharm_${number}`;
export type CharmYes = GotField | (typeof FRAGILE)[number][2 | 3];
export const CHARM_COUNTS = [
    'royalCharmState',
    'grimmChildLevel',
    'charmSlots',
    'charmSlotsFilled',
] as const;
export type CharmCount = (typeof CHARM_COUNTS)[number];
export const CHARM_YESES: readonly CharmYes[] = [
    ...CHARM_NUMBERS.map((n): GotField => `gotCharm_${n}`),
    ...FRAGILE.flatMap(([, , broken, mended]) => [broken, mended]),
];
export const WORN_FIELDS: readonly WornField[] = CHARM_NUMBERS.map(
    (n): WornField => `equippedCharm_${n}`,
);

/** The save object as the rows above ask it; a number past `most` is a misread. */
export interface Read<Yes extends string, Count extends string> {
    readonly is: (field: Yes) => boolean;
    readonly count: (field: Count, most?: number) => number;
}
export type BagRead = Read<HasField, CountField>;
export type CharmRead = Read<CharmYes, CharmCount>;

const idOf = (label: string): string =>
    label.toLowerCase().replace(/[’()]/g, '').replace(/ /g, '_');
/** Every form of every charm, in the game's order. */
export const CHARMS = CHARM_NAMES.flatMap((label, i) => {
    const n = i + 1;
    const others = OTHER_FORMS.filter(([charm]) => charm === n);
    return [
        { n, id: idOf(label), label, is: null },
        ...others.map(([, name, is]) => ({ n, id: idOf(name), label: name, is })),
    ];
});

/** Whether the save's things are read at all: with no save open, no charm has a place. */
export const ITEMS_KNOWN = 'itemsKnown';
/** the charms worn, by the game's numbers */
export const WORN_SET = 'worn';

const isWorn = (n: number): Condition => ({
    bit: { set: WORN_SET, index: n >> 3, mask: 1 << (n & 7) },
});

export interface HeldNow {
    readonly inventory: readonly string[];
    readonly counters: Readonly<Record<string, number>>;
}

export function bagHeld({ is, count }: BagRead): HeldNow {
    const nail = NAILS[count('nailSmithUpgrades', NAILS.length - 1)];
    const spells = SPELLS.map(({ field, levels }) => levels[count(field, levels.length) - 1]);
    const abilities = ABILITIES.map(
        ({ forms }) => forms.filter(([field]) => is(field)).at(-1)?.[1],
    );
    const keys = KEY_ITEMS.filter(([field]) => is(field)).flatMap(([field, id]) => {
        /* given away, or carried and dropped: the game keeps both beside "has" */
        if (field === 'hasWhiteKey' && is('usedWhiteKey')) return [];
        if (field === 'hasXunFlower' && is('xunFlowerBroken')) return [RUINED_FLOWER[0]];
        return [id];
    });
    const counted = COUNTED.map(([field, id]) => ({ field, id, held: count(field) })).filter(
        ({ held }) => held > 0,
    );
    return {
        inventory: [
            ...[nail?.[0], ...spells.map(s => s?.[0]), ...abilities].filter(id => id !== undefined),
            ...keys,
            ...counted.map(c => c.id),
        ],
        counters: Object.fromEntries(counted.map(c => [c.field, c.held])),
    };
}

export interface CharmsNow extends HeldNow {
    /** by the game's numbers */
    readonly worn: readonly number[];
}

export function charmsHeld(read: CharmRead, isOn: (field: WornField) => boolean): CharmsNow {
    const held = CHARM_NUMBERS.filter(n => read.is(`gotCharm_${n}`));
    return {
        inventory: held.flatMap(
            n =>
                CHARMS.filter(form => form.n === n && (!form.is || form.is(read))).at(-1)?.id ?? [],
        ),
        worn: held.filter(n => isOn(`equippedCharm_${n}`)),
        /* with no charm there are no notches to speak of: Items leaves their card out */
        counters:
            held.length === 0
                ? {}
                : {
                      notches: read.count('charmSlots'),
                      notchesUsed: read.count('charmSlotsFilled'),
                  },
    };
}

export const wornBits = (worn: readonly number[]): number[] =>
    setBits(CHARM_NAMES.length + 1, worn);

/* the catalogue's half */

/* its picture goes by its own id; one with none keeps its name on the page */
const item = (id: string, label: string): Item => ({
    id,
    label,
    ...(PICTURED.has(id) ? { icon: id } : {}),
});

export const ITEMS: Item[] = [
    ...NAILS.map(([id, label]) => item(id, label)),
    ...SPELLS.flatMap(s => s.levels.map(([id, label]) => item(id, label))),
    ...ABILITIES.flatMap(a => a.forms.map(([, id, label]) => item(id, label))),
    ...KEY_ITEMS.map(([, id, label]) => item(id, label)),
    item(RUINED_FLOWER[0], RUINED_FLOWER[1]),
    ...COUNTED.map(([field, id, label]) => ({ ...item(id, label), count: field })),
    ...CHARMS.map(({ id, label }) => ({ ...item(id, label), icon: id })),
];

export const ITEM_COUNTERS: Catalogue['counters'] = [
    { id: 'notchesUsed', label: 'Notches used', max: 'notches', amount: true },
    { id: 'notches', label: 'Charm notches', amount: true },
    ...COUNTED.map(([field, , label]) => ({ id: field, label, amount: true as const })),
];

const chain = (first: string, rest: readonly string[]): CatalogueSlot =>
    rest.length === 0 ? first : { chain: [first, ...rest] };
const chainOf = ([first, ...rest]: readonly string[]): CatalogueSlot[] =>
    first === undefined ? [] : [chain(first, rest)];

/* what is held and nothing else: no empty place tells of a thing not found, at any level */
const heldOnly = (id: string, ...also: Condition[]): CatalogueSlot => ({
    id,
    when: { all: [{ flag: ITEMS_KNOWN }, { has: id }, ...also] },
});

/* a heading with nothing under it yet tells of what is to come */
const onceHeld = (ids: readonly string[]) => ({ revealWhen: { any: ids.map(has => ({ has })) } });

export const ITEM_LAYOUTS: Catalogue['inventoryLayouts'] = [
    {
        kind: 'slotGrid',
        id: 'nail',
        title: 'Nail',
        columns: 4,
        count: false,
        slots: chainOf(NAILS.map(([id]) => id)),
    },
    {
        kind: 'slotGrid',
        id: 'spells',
        title: 'Spells',
        columns: 4,
        slots: SPELLS.flatMap(s => chainOf(s.levels.map(([id]) => id))),
        ...onceHeld(SPELLS.flatMap(s => s.levels.map(([id]) => id))),
    },
    {
        kind: 'slotGrid',
        id: 'abilities',
        title: 'Abilities',
        columns: 4,
        slots: ABILITIES.flatMap(a => chainOf(a.forms.map(([, id]) => id))),
        ...onceHeld(ABILITIES.flatMap(a => a.forms.map(([, id]) => id))),
    },
    {
        kind: 'slotGrid',
        id: 'carried',
        title: 'Carried',
        columns: 4,
        count: false,
        slots: [
            ...KEY_ITEMS.map(([, id]) => heldOnly(id)),
            heldOnly(RUINED_FLOWER[0]),
            ...COUNTED.map(([, id]) => heldOnly(id)),
        ],
    },
    {
        kind: 'counters',
        id: 'charm_notches',
        title: 'Charms',
        counters: ['notchesUsed'],
        hideMissing: true,
    },
    {
        kind: 'slotGrid',
        id: 'charms_worn',
        title: 'Equipped',
        columns: 4,
        count: false,
        slots: CHARMS.map(({ id, n }) => heldOnly(id, isWorn(n))),
    },
    {
        kind: 'slotGrid',
        id: 'charms',
        title: 'Not equipped',
        columns: 4,
        count: false,
        slots: CHARMS.map(({ id, n }) => heldOnly(id, { not: isWorn(n) })),
    },
];
