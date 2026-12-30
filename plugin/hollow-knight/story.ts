import { guard, type Condition } from '@mabelguide/sdk';
import { hasBit, setBits } from './bits.js';
import type { Read } from './items.js';
import { findRoom } from './rooms.js';
import { STATIONS } from './stations.js';

/* each goes to yes where the player is told who it is. Sly's is his rescue: his shop is met after */
const PEOPLE_MET = [
    'slyRescued',
    'metIselda',
    'jijiMet',
    'metCharmSlug',
    'metLegEater',
    'metNailsmith',
    'metRelicDealerShop',
    'metBanker',
    'metHunter',
    'metMoth',
    'godseekerUnlocked',
] as const;

/*
 * How far the story is, from the save's own fields and the rooms it says the player has been in. All
 * of it is one set, sent only when both were read: Next goes by what is not done yet, and half an
 * answer would send the player back.
 */

export const STORY_SET = 'story';
/** Whether that set is sent: a set not sent answers nothing, and this always does. */
export const STORY_KNOWN = 'storyKnown';

/* what sets each was read in the game's own scenes: the field goes to yes where the thing happens */
export const STORY_YESES = [
    'hasCityKey',
    'openedCityGate',
    'hasDash',
    'hasWalljump',
    'hasSuperDash',
    'hasDoubleJump',
    'waterwaysAcidDrained',
    'hasAcidArmour',
    'hasDreamNail',
    'lurienDefeated',
    'monomonDefeated',
    'hegemolDefeated',
    'openedBlackEggDoor',
    'killedHollowKnight',
    'killedFinalBoss',
    ...PEOPLE_MET,
    ...STATIONS.map(s => s.field),
] as const;
export const STORY_COUNTS = ['fireballLevel', 'quakeLevel'] as const;
/* a spell has two levels */
const MOST_LEVELS = 2;
type StoryYes = (typeof STORY_YESES)[number];
export type StoryRead = Read<StoryYes, (typeof STORY_COUNTS)[number]>;

/* this room of Crystal Peak is above the floor that shuts the rest of it off */
const PEAK_PORCH = 'Mines_01';
/* the lake beside the Resting Grounds is on their map, and is no way in by itself */
const RESTING_ROOM = /^RestingGrounds_/;
/* before the well: the town, the pass and the cliffs over them */
const ABOVE: readonly string[] = ['dirtmouth', 'howling-cliffs'];

const SPELLS = { hasFirstSpell: 'fireballLevel', hasDive: 'quakeLevel' } as const;

/** What is asked of the rooms been in. */
const ROOM_FACTS = {
    leftKingsPass: scene => scene !== 'Tutorial_01',
    wentBelow: (_, area) => !ABOVE.includes(area),
    inGreenpath: (_, area) => area === 'greenpath',
    inFungalWastes: (_, area) => area === 'fungal-wastes',
    inCity: (_, area) => area === 'city-of-tears',
    inCrystalPeak: (scene, area) => area === 'crystal-peak' && scene !== PEAK_PORCH,
    inRestingGrounds: scene => RESTING_ROOM.test(scene),
    inWaterways: (_, area) => area === 'royal-waterways',
    inBasin: (_, area) => area === 'ancient-basin',
} as const satisfies Record<string, (scene: string, area: string) => boolean>;

const isSpell = (name: string): name is keyof typeof SPELLS => name in SPELLS;
const isOfRooms = (name: string): name is keyof typeof ROOM_FACTS => name in ROOM_FACTS;
const SPELL_FACTS = Object.keys(SPELLS).filter(isSpell);
const ROOM_FACT_NAMES = Object.keys(ROOM_FACTS).filter(isOfRooms);

export type StoryFact = StoryYes | keyof typeof SPELLS | keyof typeof ROOM_FACTS;
const FACTS: readonly StoryFact[] = [...STORY_YESES, ...SPELL_FACTS, ...ROOM_FACT_NAMES];

/** Whether this is so in the save. */
export function isSo(fact: StoryFact): Condition {
    const bit = FACTS.indexOf(fact);
    guard(bit >= 0, () => `the story has no ${fact}`);
    return hasBit(STORY_SET, bit);
}

/** Not so, or not read: a pin's `hiddenWhen` takes an "unknown" for a no, and would show it. */
export const isNotKnownSo = (fact: StoryFact): Condition => ({
    any: [{ not: { flag: STORY_KNOWN } }, { not: isSo(fact) }],
});

/** What the save's own fields say, read there and then: a misread belongs to that read. */
export const storyHeld = (read: StoryRead): readonly StoryFact[] => [
    ...STORY_YESES.filter(field => read.is(field)),
    ...SPELL_FACTS.filter(spell => read.count(SPELLS[spell], MOST_LEVELS) > 0),
];

export function storyBits(held: readonly StoryFact[], scenes: readonly string[]): number[] {
    /* scenes the game's map leaves out are in no area */
    const rooms = scenes.flatMap(scene => findRoom(scene) ?? []);
    const been = ROOM_FACT_NAMES.filter(name =>
        rooms.some(({ scene, area }) => ROOM_FACTS[name](scene, area)),
    );
    const so = new Set([...held, ...been]);
    return setBits(
        FACTS.length,
        FACTS.flatMap((fact, bit) => (so.has(fact) ? [bit] : [])),
    );
}
