import { themeFromSeeds, type Catalogue, type GamePack, type GameState } from '@mabelguide/sdk';
import { FLAG_SETS } from './bits.js';
import { ERRANDS, ERRAND_SECTIONS } from './errands.js';
import { GAME_ID } from './game-id.js';
import { ITEM_COUNTERS, ITEM_LAYOUTS, ITEMS, WORN_SET } from './items.js';
import { PICKUP_SETS } from './pickups.js';
import { CATEGORY_LIST } from './pin-categories.js';
import { STORY_SET } from './story.js';
import { WALKTHROUGH } from './walkthrough.js';

/* the game shows it from the start: a nought is shown too, at every spoiler level */
const always = (id: string) => ({ revealWhen: { counter: id, gte: 0 } });

const COUNTERS: Catalogue['counters'] = [
    { id: 'masks', label: 'Masks', role: 'health', max: 'masksMax' },
    { id: 'masksMax', label: 'Masks, full', amount: true },
    { id: 'soul', label: 'Soul', role: 'magic', max: 'soulMax' },
    { id: 'soulMax', label: 'Soul, full', amount: true },
    { id: 'geo', label: 'Geo', amount: true, ...always('geo') },
    { id: 'lifeblood', label: 'Lifeblood', amount: true },
    { id: 'soulReserve', label: 'Soul in reserve', amount: true },
    { id: 'grubs', label: 'Grubs freed', amount: true },
    ...ITEM_COUNTERS,
];

const catalogue: Catalogue = {
    items: ITEMS,
    counters: COUNTERS,
    flagSets: [...FLAG_SETS, WORN_SET, STORY_SET, ...PICKUP_SETS],
    inventoryLayouts: [
        {
            kind: 'counters',
            id: 'vitals',
            title: 'The Knight',
            counters: ['geo', 'lifeblood', 'soulReserve', 'grubs'],
            /* the state leaves out what the player hasn't met: its name would tell of it */
            hideMissing: true,
            ...always('geo'),
        },
        ...ITEM_LAYOUTS,
    ],
    missions: ERRANDS,
    missionSections: ERRAND_SECTIONS,
    walkthrough: WALKTHROUGH,
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
    pinCategories: CATEGORY_LIST,
};

/** What the chat is told beside the items themselves. */
function describe({ counters, inventory }: Pick<GameState, 'counters' | 'inventory'>): string[] {
    const { masks, masksMax, soul, geo, notches, notchesUsed } = counters ?? {};
    if (masks === undefined || masksMax === undefined) return [];
    return [
        `${masks} of ${masksMax} masks`,
        `${soul ?? 0} soul`,
        `${geo ?? 0} geo`,
        ...(notches === undefined ? [] : [`${notchesUsed ?? 0} of ${notches} charm notches used`]),
        ...(inventory ? [] : ['charms, abilities and items carried: not read']),
    ];
}

export const pack: GamePack = {
    id: GAME_ID,
    title: 'Hollow Knight',
    world: { unitsPerMeter: 1 },
    /* near the look of its title screen: night blue, pale lantern light, and stone in mist */
    theme: themeFromSeeds({ base: '#0d141f', accent: '#dfe9f5', page: ['#a9b8cc', '#8292ab'] }),
    catalogue,
    describeState: describe,
};
