import {
    createEvaluationContext,
    guard,
    layoutCounterIds,
    layoutSlotViews,
    slotItemIds,
    type Catalogue,
    type GameState,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { BAG_COUNTS, BAG_YESES, CHARM_YESES, ITEM_LAYOUTS, ITEMS, WORN_FIELDS } from './items.js';
import { pack } from './pack.js';
import { FakeGame, type FakeState } from './running.fixtures.js';
import { source } from './source.js';

type Held = FakeState['held'];

function stateOf(held: Held, over: Partial<FakeState> = {}): GameState {
    const session = need(
        source.createSession(new FakeGame({ held, ...over }).memory),
        'no session',
    );
    session.poll();
    return need(session.poll(), 'no state');
}
const inventoryOf = (held: Held) => need(stateOf(held).inventory, 'no inventory');

/** The ids drawn by name in each grid, "Only what I've found" ticked: what is held. */
function drawn(held: Held): Record<string, string[]> {
    const state = stateOf(held);
    const ctx = createEvaluationContext(pack.catalogue, state);
    return Object.fromEntries(
        grids(pack.catalogue).map(layout => [
            layout.id,
            layoutSlotViews(layout, state, ctx)
                .filter(s => s.status === 'collected')
                .map(s => s.id),
        ]),
    );
}
const grids = ({ inventoryLayouts }: Pick<Catalogue, 'inventoryLayouts'>) =>
    inventoryLayouts.flatMap(l => (l.kind === 'slotGrid' ? [l] : []));

const NOTHING = {
    nail: ['old_nail'],
    spells: [],
    abilities: [],
    charms_worn: [],
    charms: [],
    carried: [],
};
const ALL_CHARMS = Object.fromEntries(
    CHARM_YESES.filter(f => f.startsWith('got')).map(f => [f, true]),
);

describe('what is held (HK-30)', () => {
    it('HK-30: a new save holds the first nail and nothing else', () => {
        expect(drawn({})).toEqual(NOTHING);
    });

    it.each<[string, Held, string[]]>([
        ['a cloak', { hasDash: true }, ['mothwing_cloak']],
        ['the better cloak in its place', { hasDash: true, hasShadowDash: true }, ['shade_cloak']],
        ['the dream nail', { hasDreamNail: true }, ['dream_nail']],
        [
            'the dream nail, awoken',
            { hasDreamNail: true, dreamNailUpgraded: true },
            ['awoken_dream_nail'],
        ],
        /* the game's fields are named for each other's */
        ['the art its field calls upward', { hasUpwardSlash: true }, ['dash_slash']],
        ['the art its field calls dash', { hasDashSlash: true }, ['great_slash']],
        ['a spell', { fireballLevel: 1 }, ['vengeful_spirit']],
        ['a spell grown', { quakeLevel: 2 }, ['descending_dark']],
        ['another', { screamLevel: 1 }, ['howling_wraiths']],
        ['a key', { hasWhiteKey: true }, ['elegant_key']],
        ['a key once used', { hasWhiteKey: true, usedWhiteKey: true }, []],
        ['a flower', { hasXunFlower: true }, ['delicate_flower']],
        ['a flower once dropped', { hasXunFlower: true, xunFlowerBroken: true }, ['ruined_flower']],
        ['an egg', { rancidEggs: 3 }, ['rancid_egg']],
        ['a charm', { gotCharm_2: true }, ['wayward_compass']],
        ['a charm broken', { gotCharm_24: true, brokenCharm_24: true }, ['fragile_greed_broken']],
        [
            'a charm mended for good',
            { gotCharm_25: true, fragileStrength_unbreakable: true },
            ['unbreakable_strength'],
        ],
        ['half a charm', { gotCharm_36: true, royalCharmState: 2 }, ['white_fragment']],
        ['the charm made whole', { gotCharm_36: true, royalCharmState: 3 }, ['kingsoul']],
        ['what it turns into', { gotCharm_36: true, royalCharmState: 4 }, ['void_heart']],
        ['a child', { gotCharm_40: true, grimmChildLevel: 4 }, ['grimmchild']],
        ['a song for a child', { gotCharm_40: true, grimmChildLevel: 5 }, ['carefree_melody']],
    ])('HK-30: %s', (_, held, expected) => {
        expect(inventoryOf(held)).toEqual(['old_nail', ...expected]);
    });

    it('HK-30: the nail is the one the smith last made, and the only one', () => {
        const nails = [0, 1, 2, 3, 4].map(n => inventoryOf({ nailSmithUpgrades: n }));
        expect(nails).toEqual([
            ['old_nail'],
            ['sharpened_nail'],
            ['channelled_nail'],
            ['coiled_nail'],
            ['pure_nail'],
        ]);
    });

    it('HK-30: each field alone gives its own thing, and no two the same', () => {
        const forms = ['usedWhiteKey', 'xunFlowerBroken'];
        const yeses = [...BAG_YESES, ...CHARM_YESES].filter(
            f => !forms.includes(f) && !/^(broken|fragile)/.test(f),
        );
        const counts = BAG_COUNTS.filter(f => f !== 'nailSmithUpgrades');
        const given = [
            ...yeses.map(f => inventoryOf({ [f]: true })),
            ...counts.map(f => inventoryOf({ [f]: 1 })),
        ];
        for (const held of given) expect(held).toHaveLength(2);
        expect(new Set(given.map(held => held[1])).size).toBe(given.length);
    });

    it('HK-30: what is carried in number says how many', () => {
        const state = stateOf({ simpleKeys: 2, ore: 1, trinket3: 7, dreamOrbs: 340 });
        expect(state.counters).toMatchObject({
            simpleKeys: 2,
            ore: 1,
            trinket3: 7,
            dreamOrbs: 340,
        });
        const { count } = need(
            ITEMS.find(i => i.id === 'kings_idol'),
            'no idol',
        );
        expect(count).toBe('trinket3');
    });
});

describe('the charms (HK-31)', () => {
    it('HK-31: those equipped are apart from the rest, with the notches they take', () => {
        const held = {
            gotCharm_2: true,
            gotCharm_7: true,
            gotCharm_40: true,
            equippedCharm_7: true,
            equippedCharm_40: true,
            charmSlots: 5,
            charmSlotsFilled: 4,
        };
        const { charms, charms_worn } = drawn(held);
        expect(charms_worn).toEqual(['quick_focus', 'grimmchild']);
        expect(charms).toEqual(['wayward_compass']);
        const state = stateOf(held);
        expect(state.counters).toMatchObject({ notches: 5, notchesUsed: 4 });
        expect(pack.describeState?.(state)).toContain('4 of 5 charm notches used');
    });

    it('HK-31: each is equipped by its own number', () => {
        for (const [i, field] of WORN_FIELDS.entries()) {
            const { charms, charms_worn } = drawn({ ...ALL_CHARMS, [field]: true });
            expect(charms_worn).toHaveLength(1);
            expect(charms).toHaveLength(WORN_FIELDS.length - 1);
            expect(charms_worn).toEqual(drawn({ [`gotCharm_${i + 1}`]: true }).charms);
        }
    });
});

describe('what isn’t held gives nothing away (HK-32)', () => {
    const held = { hasDash: true, gotCharm_2: true, simpleKeys: 1 };
    const slotsIn = (state: GameState, id: string) => {
        const layout = need(
            grids(pack.catalogue).find(l => l.id === id),
            id,
        );
        return layoutSlotViews(layout, state, createEvaluationContext(pack.catalogue, state));
    };

    it.each(['charms_worn', 'charms', 'carried'])(
        'HK-32: %s has no empty place, at any spoiler level',
        id => {
            const missing = slotsIn(stateOf(held), id).filter(s => s.status !== 'collected');
            expect(missing).toEqual([]);
        },
    );

    it('HK-32: a nail, spell or ability to come is held back by name, and said by no other text', () => {
        /* the core masks an item with no reveal until it is held */
        for (const item of ITEMS) expect(item.revealWhen).toBeUndefined();
        const names = ITEMS.map(i => i.label.toLowerCase());
        const shown = [
            ...ITEM_LAYOUTS.map(l => l.title),
            ...pack.catalogue.counters.filter(c => isDrawnAlone(c.id)).map(c => c.label),
        ];
        for (const text of shown)
            expect(names.filter(name => text.toLowerCase().includes(name))).toEqual([]);
    });
    const isDrawnAlone = (counter: string): boolean => !ITEMS.some(i => i.count === counter);

    it('HK-32: notches are left out until there is a first charm', () => {
        const layout = pack.catalogue.inventoryLayouts.find(l => l.id === 'charm_notches');
        guard(layout?.kind === 'counters', 'no notches');
        const notches = (held: Held) => layoutCounterIds(layout, stateOf(held));
        expect(notches({ charmSlots: 3 })).toEqual([]);
        expect(notches({ charmSlots: 3, gotCharm_1: true })).toEqual(['notchesUsed']);
    });
});

it('HK-27: every thing has its place in Items, so that nothing is left over for "Gear"', () => {
    const placed = new Set(grids(pack.catalogue).flatMap(l => l.slots.flatMap(slotItemIds)));
    expect(ITEMS.map(i => i.id).filter(id => !placed.has(id))).toEqual([]);
    expect(new Set(ITEMS.map(i => i.id)).size).toBe(ITEMS.length);
});

it('HK-23: with no save open nothing is said to be held, or not to be', () => {
    const state = stateOf({ hasDash: true, gotCharm_2: true }, { scene: 'Menu_Title' });
    expect(state.inventory).toBeUndefined();
    const ctx = createEvaluationContext(pack.catalogue, state);
    const views = grids(pack.catalogue).flatMap(l => layoutSlotViews(l, state, ctx));
    expect([...new Set(views.map(v => v.status))]).toEqual(['untracked']);
});
