import {
    createEvaluationContext,
    evaluate,
    layoutCounterIds,
    layoutSlotViews,
    spoilerView,
    type CatalogueLayout,
    type GameState,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { hasSideQuests, missionsShown } from './missions.fixtures.js';
import { need } from '../unity/need.js';
import { areaBits, REACHED_SET } from './bits.js';
import { pack } from './pack.js';
import { FakeGame, NEW_SAVE, type FakeState } from './running.fixtures.js';
import { source } from './source.js';

const { catalogue } = pack;

function newSave(over: Partial<FakeState> = {}): GameState {
    const held = { ...NEW_SAVE, ...over.held };
    const { memory } = new FakeGame({ scene: 'Tutorial_01', ...over, held });
    const session = need(source.createSession(memory), 'no session');
    session.poll();
    return need(session.poll(), 'no state');
}

/* What Items draws at "Only what I've found", a line each, as the core decides it: a heading with
 * nothing found under it is left out only where the pack says when it is safe. */
function shownIn(state: GameState): string[] {
    const ctx = createEvaluationContext(catalogue, state);
    const isSafe = (when: CatalogueLayout['revealWhen']) => when && evaluate(when, state, ctx);
    const counters = catalogue.counters.filter(c => state.counters?.[c.id] !== undefined);
    const lineOf = (id: string): string[] =>
        counters.filter(c => c.id === id).map(c => `${c.label} ${state.counters?.[id]}`);
    const linesOf = (layout: CatalogueLayout): string[] => {
        if (layout.kind === 'counters')
            return layoutCounterIds(layout, state).flatMap(id => lineOf(id));
        return layoutSlotViews(layout, state, ctx)
            .filter(s => s.status === 'collected')
            .map(s => need(catalogue.items.find(i => i.id === s.id)?.label, s.id));
    };
    const bars = counters.filter(c => c.role !== undefined).flatMap(c => lineOf(c.id));
    const layouts = catalogue.inventoryLayouts.flatMap(layout => {
        const lines = linesOf(layout);
        const isEmptied = layout.kind === 'counters' && lines.length === 0;
        const view = spoilerView('found', {
            found: lines.length > 0 ? 'met' : 'none',
            safe: isSafe(layout.revealWhen),
            kind: 'title',
        });
        const isThere = view === 'shown' && !isEmptied && hasSlots(layout, state);
        return isThere ? [`[${layout.title}]`, ...lines] : [];
    });
    return [...bars, ...layouts];
}
const hasSlots = (layout: CatalogueLayout, state: GameState): boolean =>
    layout.kind === 'counters' ||
    layoutSlotViews(layout, state, createEvaluationContext(catalogue, state)).length > 0;

const WHOLE = ['Masks 5', 'Soul 0', '[The Knight]', 'Geo 0', '[Nail]', 'Old Nail'];

describe('a save just begun (HK-33)', () => {
    it('HK-33: this is all that Items shows of it', () => {
        expect(shownIn(newSave())).toEqual(WHOLE);
    });

    it('HK-33: nor does the state, or the chat, hold a count of anything else', () => {
        const { counters, inventory, flagSets } = newSave();
        expect(counters).toEqual({ masks: 5, masksMax: 5, soul: 0, soulMax: 99, geo: 0 });
        expect(inventory).toEqual(['old_nail']);
        /* no area's name: the first room has its own */
        expect(flagSets?.[REACHED_SET]).toEqual(areaBits([]));
        const told = pack.describeState?.(newSave());
        expect(told).toEqual(['5 of 5 masks', '0 soul', '0 geo']);
    });

    it.each<[string, Partial<FakeState>, string]>([
        ['lifeblood held', { held: { healthBlue: 2 } }, 'Lifeblood 2'],
        ['a cocoon met, none held now', { cocoons: ['Crossroads_09'] }, 'Lifeblood 0'],
        ['a soul vessel, empty', { held: { MPReserveMax: 33 } }, 'Soul in reserve 0'],
        ['the first grub', { grubs: ['Crossroads_05'] }, 'Grubs freed 1'],
        ['the map that marks them', { held: { hasPinGrub: true } }, 'Grubs freed 0'],
    ])('HK-33: %s adds one line, and nothing else', (_, over, line) => {
        const now = shownIn(newSave(over));
        expect(now).toContain(line);
        expect(now.filter(l => l !== line)).toEqual(WHOLE);
    });

    it.each<[string, string, string[]]>([
        ['fireballLevel', 'Spells', ['Vengeful Spirit']],
        ['hasDash', 'Abilities', ['Mothwing Cloak']],
        ['simpleKeys', 'Carried', ['Simple Key']],
    ])('HK-33: %s brings its heading with it', (field, title, lines) => {
        const value = field.startsWith('has') ? true : 1;
        const now = shownIn(newSave({ held: { [field]: value } }));
        expect(now.slice(WHOLE.length)).toEqual([`[${title}]`, ...lines]);
    });
});

/* A save's Missions, whole, a line each. */
describe('Missions on a save just begun (HK-40)', () => {
    const FIRST = [
        'Next: Find the way out of King’s Pass',
        '# Out of the cliffs and underground',
        '- Find the way out of King’s Pass',
    ];
    const ALL_CHAPTERS = (catalogue.walkthrough?.chapters ?? []).map(c => `# ${c.title}`);

    it.each(['found', 'left'] as const)(
        'HK-40: at "%s" it is one step, and nothing by name',
        level => {
            expect(missionsShown(newSave(), level)).toEqual([
                ...FIRST,
                '- ?',
                '- ?',
                'Still ahead: 9 more chapters',
            ]);
        },
    );

    it('HK-40: at "everything" it is the whole story in order, and no errand before its place is seen', () => {
        const shown = missionsShown(newSave(), 'all');
        expect(shown.slice(0, FIRST.length)).toEqual(FIRST);
        expect(shown.filter(l => l.startsWith('# '))).toEqual(ALL_CHAPTERS);
        expect(shown.filter(l => l.includes('?'))).toEqual([]);
        expect(shown.filter(l => l.startsWith('['))).toEqual([]);
        const steps = (catalogue.walkthrough?.chapters ?? []).flatMap(c => c.steps);
        expect(shown.filter(l => l.startsWith('- '))).toEqual(steps.map(s => `- ${s.title}`));
    });

    it('HK-40: down the well, the area’s own errands come, and nothing further on', () => {
        const visited = ['Tutorial_01', 'Town', 'Crossroads_01', 'Crossroads_47', 'Crossroads_38'];
        const now = newSave({ scene: 'Crossroads_38', visited });
        expect(missionsShown(now, 'left')).toEqual([
            'Next: Win the crest in the middle of the Crossroads',
            '# Out of the cliffs and underground',
            '- Find the way out of King’s Pass (done)',
            '- Climb down the well in Dirtmouth (done)',
            '- Win the crest in the middle of the Crossroads',
            'Still ahead: 9 more chapters',
            '[Along the way]',
            '- Free the grubs',
            '[Stag stations]',
            '- Stags to Forgotten Crossroads',
        ]);
    });

    it('HK-42: there is no Side Quests tab until the first thing beside the story is met', () => {
        expect(hasSideQuests(newSave())).toBe(false);
        expect(hasSideQuests(newSave({ scene: 'Town', visited: ['Tutorial_01', 'Town'] }))).toBe(
            false,
        );
        const freed = newSave({ grubs: ['Crossroads_05'] });
        expect(hasSideQuests(freed)).toBe(true);
        /* a grub is home and nothing else is met: at every level just the one, and no word of more */
        for (const level of ['found', 'left', 'all'] as const)
            expect(missionsShown(freed, level).slice(-2)).toEqual([
                '[Along the way]',
                '- Free the grubs',
            ]);
    });
});
