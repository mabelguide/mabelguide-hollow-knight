import {
    checkCatalogue,
    createEvaluationContext,
    evaluate,
    findNextStep,
    getStepStatus,
    goalPinProblems,
    knownGoalPins,
    type GameState,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { AREAS, type AreaId } from './areas.js';
import { pack } from './pack.js';
import { FakeGame, NEW_SAVE } from './running.fixtures.js';
import type { Value } from '../unity/memory.fixtures.js';
import { source } from './source.js';
import { STORY_SET, storyBits, type StoryFact } from './story.js';

/*
 * The story played over made-up saves, in the usual order, in others, and with things done long
 * before they are asked for. What each step takes is written here apart from the plugin's own order:
 * the abilities both guides say the way there asks for.
 */

const walkthrough = need(pack.catalogue.walkthrough, 'no walkthrough');
const STEPS = walkthrough.chapters.flatMap(c => c.steps);

interface Deed {
    /** any of these ways, each needing all it names; none for a way open to everybody */
    readonly ways: ReadonlyArray<readonly string[]>;
    /** what the save says once it is done */
    readonly fields?: Readonly<Record<string, Value>>;
    readonly rooms?: readonly string[];
}

/* by the step's id: what the player must have done to get there, and what the game then writes down */
const DEEDS: Readonly<Record<string, Deed>> = {
    'leave-pass': { ways: [[]], rooms: ['Tutorial_01', 'Town'] },
    well: { ways: [['leave-pass']], rooms: ['Crossroads_01'] },
    crest: { ways: [['well']], rooms: ['Crossroads_10'], fields: { hasCityKey: true } },
    mound: { ways: [['well']], rooms: ['Crossroads_06'], fields: { fireballLevel: 1 } },
    greenpath: { ways: [['mound']], rooms: ['Crossroads_11_alt', 'Fungus1_01'] },
    cloak: { ways: [['greenpath']], rooms: ['Fungus1_04'], fields: { hasDash: true } },
    fog: { ways: [['cloak']], rooms: ['Fungus1_11', 'Fungus3_01', 'Fungus2_01'] },
    claw: { ways: [['fog', 'cloak']], rooms: ['Fungus2_14'], fields: { hasWalljump: true } },
    gate: {
        ways: [['claw', 'crest']],
        rooms: ['Fungus2_21', 'Ruins1_01'],
        fields: { hasCityKey: false, openedCityGate: true },
    },
    sanctum: { ways: [['gate', 'claw']], rooms: ['Ruins1_24'], fields: { quakeLevel: 1 } },
    mines: { ways: [['sanctum']], rooms: ['Mines_01', 'Mines_02'] },
    heart: { ways: [['mines', 'claw', 'cloak']], fields: { hasSuperDash: true } },
    chasm: { ways: [['mines', 'heart']], rooms: ['Mines_28', 'RestingGrounds_02'] },
    memorial: { ways: [['chasm']], rooms: ['RestingGrounds_04'], fields: { hasDreamNail: true } },
    shaft: { ways: [['chasm'], ['gate']], rooms: ['Ruins2_04', 'Abyss_01'] },
    /* the shaft's own door to it opens from the inside only, so the way is by the tunnels */
    crank: {
        ways: [['shaft', 'claw']],
        rooms: ['Waterways_06', 'Waterways_05'],
        fields: { waterwaysAcidDrained: true },
    },
    grove: { ways: [['crank', 'heart']], fields: { hasAcidArmour: true } },
    bridge: { ways: [['shaft']], rooms: ['Abyss_02', 'Abyss_03'] },
    wings: { ways: [['bridge', 'heart']], rooms: ['Abyss_21'], fields: { hasDoubleJump: true } },
    spire: {
        ways: [
            ['gate', 'wings', 'memorial'],
            ['chasm', 'wings', 'memorial'],
        ],
        fields: { lurienDefeated: true },
    },
    archives: { ways: [['fog', 'grove', 'memorial']], fields: { monomonDefeated: true } },
    den: {
        ways: [['fog', 'claw', 'memorial']],
        rooms: ['Deepnest_01b'],
        fields: { hegemolDefeated: true },
    },
    temple: { ways: [['spire', 'archives', 'den']], fields: { openedBlackEggDoor: true } },
    end: { ways: [['temple']], fields: { killedHollowKnight: true } },
};
const deed = (id: string): Deed => need(DEEDS[id], () => `nothing says what ${id} takes`);

/* a thing that opens another way to later steps, done by nobody who follows the list */
const BY_ANOTHER_WAY: Readonly<
    Record<string, { rooms: readonly string[]; stands: readonly string[] }>
> = {
    /* the gate that opens with a lantern */
    lantern: { rooms: ['Mines_33', 'Mines_02'], stands: ['mines'] },
    /* the tram to the graves, and their lift to the city's other half */
    tram: { rooms: ['RestingGrounds_06', 'Ruins2_01'], stands: ['chasm', 'gate'] },
    /* a careful way round, with neither the spell nor the crest */
    lake: { rooms: ['Crossroads_50'], stands: [] },
    /* the room over the mines, whose floor is still whole */
    porch: { rooms: ['Mines_01'], stands: [] },
};

function play() {
    const done = new Set<string>();
    const rooms = new Set<string>(['Tutorial_01']);
    const fields: Record<string, Value> = {};
    const state = (): GameState => {
        const { memory } = new FakeGame({
            scene: [...rooms].at(-1) ?? 'Tutorial_01',
            visited: [...rooms],
            held: { ...NEW_SAVE, ...fields },
        });
        const session = need(source.createSession(memory), 'no session');
        session.poll();
        return need(session.poll(), 'no state');
    };
    const go = (more: readonly string[]) => more.forEach(r => rooms.add(r));
    return {
        done,
        state,
        next: () => {
            const now = state();
            return findNextStep(walkthrough, now, createEvaluationContext(pack.catalogue, now));
        },
        do: (id: string) => {
            const { rooms: seen = [], fields: written = {} } = deed(id);
            done.add(id);
            go(seen);
            Object.assign(fields, written);
        },
        round: (id: string) => {
            const way = need(BY_ANOTHER_WAY[id], id);
            way.stands.forEach(s => done.add(s));
            go(way.rooms);
        },
        can: (id: string) => deed(id).ways.some(way => way.every(w => done.has(w))),
    };
}
type Play = ReturnType<typeof play>;

/* follows Next to the end, each time checking what it says; the steps it named, in order */
function follow(game: Play): string[] {
    const named: string[] = [];
    while (!game.done.has('end')) {
        const at = game.next();
        const id = need(at, () => `nothing is next after ${named.join()}`).step.id;
        expect(at?.tracked, id).toBe(true);
        expect(game.done.has(id), `${id} is done already`).toBe(false);
        expect(game.can(id), `${id} is out of reach after ${named.join()}`).toBe(true);
        named.push(id);
        game.do(id);
    }
    expect(game.next()).toBeNull();
    return named;
}

const IDS = STEPS.map(s => s.id);
const SEALS = ['spire', 'archives', 'den'];
const SEAL_FACTS: readonly StoryFact[] = ['lurienDefeated', 'monomonDefeated', 'hegemolDefeated'];

describe('the main story (HK-36)', () => {
    it('is a sound list, and every step says what it takes', () => {
        expect(checkCatalogue(pack.catalogue)).toEqual([]);
        expect(Object.keys(DEEDS)).toEqual(IDS);
        expect(STEPS.filter(s => s.done === undefined)).toEqual([]);
    });

    it('HK-36: followed from a new save, each step is next in turn, once, to the first ending', () => {
        expect(follow(play())).toEqual(IDS);
    });

    it('HK-36: at each step those before are over, and none after', () => {
        const game = play();
        IDS.forEach((id, n) => {
            const now = game.state();
            const ctx = createEvaluationContext(pack.catalogue, now);
            const over = STEPS.filter(s => getStepStatus(s, now, ctx) === 'done').map(s => s.id);
            expect(over, id).toEqual(IDS.slice(0, n));
            game.do(id);
        });
    });
});

describe('an order of the player’s own (HK-37)', () => {
    it.each([
        ['spire', 'archives', 'den'],
        ['spire', 'den', 'archives'],
        ['archives', 'spire', 'den'],
        ['archives', 'den', 'spire'],
        ['den', 'spire', 'archives'],
        ['den', 'archives', 'spire'],
    ])('HK-37: the seals broken %s, %s, %s: the ones left stay open till the last', (...order) => {
        const game = play();
        while (game.next()?.chapter.id !== 'seals') game.do(need(game.next(), 'no next').step.id);
        for (const [n, id] of order.entries()) {
            const left = SEALS.filter(s => !order.slice(0, n).includes(s));
            const now = game.state();
            const ctx = createEvaluationContext(pack.catalogue, now);
            const open = STEPS.filter(
                s => SEALS.includes(s.id) && getStepStatus(s, now, ctx) === 'not_done',
            );
            expect(open.map(s => s.id)).toEqual(left);
            expect(open.every(s => game.can(s.id))).toBe(true);
            expect(left).toContain(game.next()?.step.id);
            game.do(id);
        }
        expect(follow(game)).toEqual(['temple', 'end']);
    });

    it.each<[string, (game: Play) => void]>([
        [
            'through the lantern’s gate to the graves first of all, before any spell',
            game => {
                ['leave-pass', 'well'].forEach(game.do);
                ['lantern', 'tram'].forEach(game.round);
                game.do('memorial');
            },
        ],
        [
            'a seal broken long before the other two, with no wings',
            game => {
                ['leave-pass', 'well', 'mound', 'greenpath', 'cloak', 'fog', 'claw'].forEach(
                    game.do,
                );
                game.round('tram');
                ['memorial', 'den'].forEach(game.do);
            },
        ],
        [
            'into the city from below, the crest never won',
            game => {
                ['leave-pass', 'well', 'mound', 'greenpath', 'cloak', 'fog', 'claw'].forEach(
                    game.do,
                );
                game.round('tram');
                game.do('shaft');
            },
        ],
        [
            'the lake seen before the graves',
            game => {
                ['leave-pass', 'well'].forEach(game.do);
                game.round('lake');
            },
        ],
        [
            'the room over the mines seen with no way through its floor',
            game => {
                ['leave-pass', 'well'].forEach(game.do);
                game.round('porch');
            },
        ],
    ])('HK-37: %s: Next is never empty, over or out of reach to the end', (_, begin) => {
        const game = play();
        begin(game);
        expect(follow(game).at(-1)).toBe('end');
    });

    it('HK-37: a hundred games that wander off wherever they can, too', () => {
        /* a made-up chance that is the same each run */
        let seed = 20261229;
        const upTo = (n: number) => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return Math.floor((seed / 2 ** 32) * n);
        };
        for (let n = 0; n < 100; n++) {
            const game = play();
            game.do('leave-pass');
            game.do('well');
            for (let steps = upTo(IDS.length); steps > 0; steps--) {
                const open = IDS.filter(id => !game.done.has(id) && game.can(id));
                const id = open[upTo(open.length)];
                if (id !== undefined && id !== 'end') game.do(id);
                if (upTo(12) === 0)
                    game.round(['lantern', 'tram', 'lake', 'porch'][upTo(4)] ?? 'lake');
                if (!game.done.has('temple')) {
                    const next = need(game.next(), 'nothing is next').step.id;
                    expect(game.done.has(next), next).toBe(false);
                    expect(game.can(next), `${next} after ${[...game.done].join()}`).toBe(true);
                }
            }
            follow(game);
        }
    });

    it('HK-37: what a player did without is not asked for once it is behind them', () => {
        const all = (held: readonly StoryFact[], scenes: readonly string[]) => {
            const now: GameState = {
                ...play().state(),
                flagSets: { [STORY_SET]: storyBits(held, scenes) },
            };
            return findNextStep(walkthrough, now, createEvaluationContext(pack.catalogue, now))
                ?.step.id;
        };
        const seals: StoryFact[] = ['lurienDefeated', 'monomonDefeated', 'hegemolDefeated'];
        expect(all(seals, ['Tutorial_01'])).toBe('temple');
        expect(all(['openedBlackEggDoor'], ['Tutorial_01'])).toBe('end');
        expect(all(['killedHollowKnight'], ['Tutorial_01'])).toBeUndefined();
        /* the ending in the dream, which is without the other's field */
        const dreamt: StoryFact[] = ['openedBlackEggDoor', 'killedFinalBoss'];
        expect(all(dreamt, ['Tutorial_01'])).toBeUndefined();
        /* the crest goes when the gate opens, and a better spell takes the first one's place */
        expect(all(['openedCityGate'], ['Crossroads_01'])).toBe('mound');
    });
});

describe('what can’t be read (HK-38)', () => {
    it('HK-38: no step is next, or over, in the menu', () => {
        const { memory } = new FakeGame({ scene: 'Menu_Title' });
        const session = need(source.createSession(memory), 'no session');
        session.poll();
        const now = need(session.poll(), 'no state');
        const ctx = createEvaluationContext(pack.catalogue, now);
        expect(findNextStep(walkthrough, now, ctx)).toBeNull();
        expect(new Set(STEPS.map(s => getStepStatus(s, now, ctx)))).toEqual(new Set(['untracked']));
    });

    it('HK-38: with either half of it missing, the whole of the story is left out', () => {
        const game = new FakeGame({ visited: ['Town'], held: { ...NEW_SAVE, hasDash: true } });
        for (const at of [
            game.fieldAt(game.save, 'story', 'hasDash'),
            game.fieldAt(game.save, 'save', 'scenesVisited'),
        ]) {
            const session = need(source.createSession(game.memory), 'no session');
            session.poll();
            game.unreadable = at;
            const now = need(session.poll(), 'no state');
            game.unreadable = null;
            expect(now.flagSets?.[STORY_SET]).toBeUndefined();
            expect(session.poll()?.flagSets?.[STORY_SET]).toBeDefined();
        }
    });
});

describe('where a step sends the player (HK-39)', () => {
    it('HK-39: every step has its area and a mark there, no two the same', () => {
        const areas = AREAS.map(a => a.id as string);
        for (const step of STEPS) {
            expect(areas, step.id).toContain(step.locationId);
            expect(step.pinId, step.id).toMatch(/^s[a-z0-9]+$/);
        }
        expect(new Set(STEPS.map(s => s.pinId)).size).toBe(STEPS.length);
        expect(goalPinProblems([], knownGoalPins(walkthrough))).toEqual([]);
    });

    it('HK-40: no step’s words are shown ahead of it, but the seals’ together', () => {
        const game = play();
        const ahead = () => {
            const now = game.state();
            const ctx = createEvaluationContext(pack.catalogue, now);
            const nextId = game.next()?.step.id;
            const open = STEPS.filter(
                s => evaluate(need(s.revealWhen, s.id), now, ctx) === 'met' && s.id !== nextId,
            );
            return open.map(s => s.id).filter(id => !game.done.has(id));
        };
        for (const id of IDS.slice(0, IDS.indexOf('memorial') + 1)) {
            expect(ahead(), id).toEqual([]);
            game.do(id);
        }
        expect(ahead()).toEqual(SEALS);
    });
});

/* where a player who has each of these has been, at the least */
const HAS_SEEN: Readonly<Partial<Record<StoryFact, readonly AreaId[]>>> = {
    openedCityGate: ['fungal-wastes', 'city-of-tears'],
    inCity: ['city-of-tears'],
    inGreenpath: ['greenpath'],
    hasDash: ['greenpath'],
    inFungalWastes: ['fungal-wastes'],
    hasWalljump: ['fungal-wastes'],
    hasDive: ['city-of-tears'],
    inCrystalPeak: ['crystal-peak'],
    hasSuperDash: ['crystal-peak'],
    inRestingGrounds: ['resting-grounds'],
    hasDreamNail: ['resting-grounds'],
    inWaterways: ['royal-waterways'],
    waterwaysAcidDrained: ['royal-waterways'],
    hasAcidArmour: ['royal-waterways'],
    inBasin: ['ancient-basin'],
    hasDoubleJump: ['ancient-basin'],
    lurienDefeated: ['city-of-tears', 'resting-grounds'],
    monomonDefeated: ['fog-canyon', 'resting-grounds'],
    hegemolDefeated: ['deepnest', 'resting-grounds'],
};
const FROM_THE_START: readonly AreaId[] = ['dirtmouth', 'crossroads'];
/* the memorial names where each sleeper is, so their steps may too */
const TOLD: Readonly<Record<string, AreaId>> = {
    spire: 'city-of-tears',
    archives: 'fog-canyon',
    den: 'deepnest',
};

describe('a step over by another way (HK-43)', () => {
    /* "Royal Waterways" is given away by "the Waterways" too */
    const namedIn = (text: string): AreaId[] =>
        AREAS.filter(({ name }) => {
            const short = name.split(' ').at(-1) ?? name;
            return new RegExp(`\\b${short}\\b`).test(text);
        }).map(a => a.id);

    it.each([
        ...Object.entries(HAS_SEEN).map(([fact, seen]) => [fact, [fact], seen] as const),
        [
            'all three seals',
            SEAL_FACTS,
            ['city-of-tears', 'fog-canyon', 'deepnest', 'resting-grounds'] as const,
        ] as const,
    ])('HK-43: with %s, no step that is over names an area not come to', (_, facts, seen) => {
        const now: GameState = {
            ...play().state(),
            flagSets: { [STORY_SET]: storyBits(facts as readonly StoryFact[], []) },
        };
        const ctx = createEvaluationContext(pack.catalogue, now);
        const over = STEPS.filter(s => getStepStatus(s, now, ctx) === 'done');
        expect(over).not.toEqual([]);
        const known = (id: string) => [...FROM_THE_START, ...seen, ...(TOLD[id] ? [TOLD[id]] : [])];
        const told = over.flatMap(({ id, title, text }) =>
            namedIn(`${title} ${text}`)
                .filter(area => !known(id).includes(area))
                .map(area => `${id}: ${area}`),
        );
        expect(told).toEqual([]);
    });
});
