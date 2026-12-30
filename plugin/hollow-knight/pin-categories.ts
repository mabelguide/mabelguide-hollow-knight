import type { PinCategory } from '@mabelguide/sdk';

export const PIN_CATEGORIES = {
    benches: 'benches',
    travel: 'travel',
    people: 'people',
    places: 'places',
    grubs: 'grubs',
    dream: 'dream',
    pickups: 'pickups',
    exits: 'exits',
} as const;
export type PinCategoryId = keyof typeof PIN_CATEGORIES;

export const CATEGORY_LIST: PinCategory[] = [
    { id: PIN_CATEGORIES.benches, label: 'Benches', shownByDefault: true, icon: 'start' },
    { id: PIN_CATEGORIES.travel, label: 'Stags and trams', shownByDefault: true, icon: 'door' },
    { id: PIN_CATEGORIES.people, label: 'Shops and people', shownByDefault: true, icon: 'npc' },
    {
        id: PIN_CATEGORIES.places,
        label: 'Springs and cocoons',
        shownByDefault: true,
        icon: 'powerup',
    },
    {
        id: PIN_CATEGORIES.grubs,
        label: 'Grubs',
        shownByDefault: true,
        icon: 'bonus',
        doneWord: 'Found',
    },
    { id: PIN_CATEGORIES.dream, label: 'Dreams', shownByDefault: true, icon: 'secret' },
    {
        id: PIN_CATEGORIES.pickups,
        label: 'Things to pick up',
        shownByDefault: true,
        icon: 'item',
        doneWord: 'Collected',
    },
    { id: PIN_CATEGORIES.exits, label: 'Ways to other areas', shownByDefault: true, icon: 'exit' },
];
