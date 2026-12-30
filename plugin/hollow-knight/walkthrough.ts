import type { Condition, Walkthrough } from '@mabelguide/sdk';
import type { AreaId } from './areas.js';
import { hashOf } from './hash.js';
import { isSo, type StoryFact } from './story.js';

/*
 * The main story, from the first room to the first ending. The world is open, so the order is the one
 * in which each step can be reached with what the steps before it give; the three seals wait only on
 * those, never on each other. A step is over by its own field, or by what can only come after it.
 */

/** Where a step sends the player: a door of a room or a thing in it, by the name the room's own file
 * gives it. */
export interface StepPlace {
    readonly area: AreaId;
    readonly scene: string;
    readonly spot: string;
}

interface Step extends StepPlace {
    readonly id: string;
    readonly title: string;
    readonly text: string;
    /** any of these: its own first, then what makes it needless */
    readonly over: readonly [StoryFact, ...StoryFact[]];
}

interface Chapter {
    readonly id: string;
    readonly title: string;
    /** once the last is over the app leaves the chapter behind, open steps and all: it is the one the
     * rest are for */
    readonly steps: readonly [Step, ...Step[]];
}

/* with these the whole road to the last door is behind the player, whatever they did without */
const SEALS = ['lurienDefeated', 'monomonDefeated', 'hegemolDefeated'] as const;
const DONE_WITH: readonly StoryFact[] = ['openedBlackEggDoor', 'killedHollowKnight'];

const CHAPTERS: readonly Chapter[] = [
    {
        id: 'below',
        title: 'Out of the cliffs and underground',
        steps: [
            {
                id: 'leave-pass',
                title: 'Find the way out of King’s Pass',
                text: 'The door out is high on the eastern side. Where the way up seems shut, try the nail on planks and loose rock.',
                over: ['leftKingsPass'],
                area: 'dirtmouth',
                scene: 'Tutorial_01',
                spot: 'right1',
            },
            {
                id: 'well',
                title: 'Climb down the well in Dirtmouth',
                text: 'East of the last house. For now it is the only road that leads on.',
                over: ['wentBelow'],
                area: 'dirtmouth',
                scene: 'Town',
                spot: 'bot1',
            },
            {
                id: 'crest',
                title: 'Win the crest in the middle of the Crossroads',
                text: 'The big hall there shuts you in until its guard is beaten. The City Crest is yours after that: keep it, for the city will ask for it.',
                over: ['hasCityKey', 'openedCityGate', 'inCity'],
                area: 'crossroads',
                scene: 'Crossroads_10',
                spot: 'Key Giver',
            },
        ],
    },
    {
        id: 'west',
        title: 'The green country to the west',
        steps: [
            {
                id: 'mound',
                title: 'Visit the Ancestral Mound',
                text: 'Look for a small door on a ledge, just west of where the crest was. Whoever lives behind it gives you a first spell, paid for in soul, and the road west needs one.',
                over: ['hasFirstSpell'],
                area: 'crossroads',
                scene: 'Crossroads_06',
                spot: 'door1',
            },
            {
                id: 'greenpath',
                title: 'Open the road west',
                text: 'The last room to the west is blocked by a shell with something alive in it. Bring soul enough for a few casts: when the shell opens is the moment for them.',
                over: ['inGreenpath'],
                area: 'crossroads',
                scene: 'Crossroads_11_alt',
                spot: 'left1',
            },
            {
                id: 'cloak',
                title: 'Catch up with the stranger in the green',
                text: 'Someone here keeps running ahead of you, to the west and higher up. Where she stops, you have to win a fight; the cloak on the body beside you is your dash.',
                over: ['hasDash'],
                area: 'greenpath',
                scene: 'Fungus1_04',
                spot: 'Cloak Corpse',
            },
        ],
    },
    {
        id: 'wastes',
        title: 'Among the mushrooms',
        steps: [
            {
                id: 'fog',
                title: 'Go down through the fog',
                text: 'The drop at the south-eastern corner of the green country lands you in thick fog. Go out of it by the stag station to the east: the mushrooms begin on the station’s other side.',
                over: ['inFungalWastes'],
                area: 'greenpath',
                scene: 'Fungus1_11',
                spot: 'bot1',
            },
            {
                id: 'claw',
                title: 'Search the Mantis Village',
                text: 'The village is at the bottom of the mushroom country, and what you want is in its western half: a claw that holds you to walls. The lords’ challenge can wait.',
                over: ['hasWalljump'],
                area: 'fungal-wastes',
                scene: 'Fungus2_14',
                spot: 'Shiny Item Stand',
            },
        ],
    },
    {
        id: 'city',
        title: 'A city in the rain',
        steps: [
            {
                id: 'gate',
                title: 'Open the city’s western gate',
                text: 'It is at the eastern edge of the mushroom country, up where only the claw takes you. The stone knight there has a hollow the size of your City Crest.',
                over: ['inCity'],
                area: 'fungal-wastes',
                scene: 'Fungus2_21',
                spot: 'City Gate Control',
            },
            {
                id: 'sanctum',
                title: 'Climb the Soul Sanctum',
                text: 'It fills the tower at the city’s north-western corner. Save some soul for the fight near its roof, which starts again just when it looks won. You leave with a dive that breaks weak floors.',
                over: ['hasDive', 'hasSuperDash'],
                area: 'city-of-tears',
                scene: 'Ruins1_24',
                spot: 'Quake Pickup',
            },
        ],
    },
    {
        id: 'peak',
        title: 'Up into the mines',
        steps: [
            {
                id: 'mines',
                title: 'Break into the mountain',
                text: 'Your dive makes a door of any cracked floor, and the mountain has one for a roof. It is over the old mine, at the eastern edge of the Crossroads.',
                over: ['inCrystalPeak', 'hasSuperDash'],
                area: 'crossroads',
                scene: 'Crossroads_45',
                spot: 'right1',
            },
            {
                id: 'heart',
                title: 'Cross the mines to their eastern end',
                text: 'The eastern side of the mines is all machinery and spikes, so set out with full masks. The great figure slumped at the end of it still has its heart: with that you fly straight across a whole room.',
                over: ['hasSuperDash'],
                area: 'crystal-peak',
                scene: 'Mines_31',
                spot: 'Super Dash Get',
            },
        ],
    },
    {
        id: 'graves',
        title: 'Where the dead rest',
        steps: [
            {
                id: 'chasm',
                title: 'Drop down the chasm under the mines',
                text: 'The mines have a hole in their lowest floor, in the eastern corner. It is a long way down and does no harm: you land among the graves.',
                over: ['inRestingGrounds', 'hasDreamNail'],
                area: 'crystal-peak',
                scene: 'Mines_28',
                spot: 'bot1',
            },
            {
                id: 'memorial',
                title: 'Read the memorial in the Resting Grounds',
                text: 'The tablet under the three stone faces puts whoever reads it to sleep. See that dream through to its end, and you wake with a nail made for dreams.',
                over: ['hasDreamNail'],
                area: 'resting-grounds',
                scene: 'RestingGrounds_04',
                spot: 'Dreamer Plaque Inspect',
            },
        ],
    },
    {
        id: 'pipes',
        title: 'Under the city',
        steps: [
            {
                id: 'shaft',
                title: 'Drop down the broken lift shaft',
                text: 'The graves have a lift of their own, down to the city’s eastern half. At street level, west of King’s Station, is another that gave way long ago: its empty shaft is your road to the pipes under the streets.',
                over: ['inWaterways', 'hasAcidArmour', 'monomonDefeated'],
                area: 'city-of-tears',
                scene: 'Ruins2_04',
                spot: 'left2',
            },
            {
                id: 'crank',
                title: 'Turn the great crank among the pipes',
                text: 'Acid bars the way to the grove until this crank is turned. It is on their western side, behind a hall whose owner won’t let you by. The tunnels to it leave the shaft westward, well below the streets.',
                over: ['waterwaysAcidDrained', 'hasAcidArmour', 'monomonDefeated'],
                area: 'royal-waterways',
                scene: 'Waterways_05',
                spot: 'Waterways_Crank_Lever',
            },
            {
                id: 'grove',
                title: 'Fly across to the grove',
                text: 'East of the shaft the last tunnel is spikes on every side: take it in one flight and touch nothing. The grove is behind it, and after what waits there acid is only water to you.',
                over: ['hasAcidArmour', 'monomonDefeated'],
                area: 'royal-waterways',
                scene: 'Waterways_13',
                spot: 'Shiny Item Acid',
            },
        ],
    },
    {
        id: 'basin',
        title: 'The bottom of the kingdom',
        steps: [
            {
                id: 'bridge',
                title: 'Go down where the bridge fell in',
                text: 'The empty shaft goes deeper than the pipes. A ruined bridge runs west from its floor, and where that ends you fall to the lowest caves of all.',
                over: ['inBasin', 'hasDoubleJump', 'lurienDefeated'],
                area: 'royal-waterways',
                scene: 'Abyss_02',
                spot: 'bot1',
            },
            {
                id: 'wings',
                title: 'Cross the lowest caves to their western end',
                text: 'A gap wider than any jump cuts these caves in two, and only the crystal heart carries you over it. One more fight, and at the far west of that side are the wings: with them you can jump off thin air.',
                over: ['hasDoubleJump', 'lurienDefeated'],
                area: 'ancient-basin',
                scene: 'Abyss_21',
                spot: 'Shiny Item DJ',
            },
        ],
    },
    {
        id: 'seals',
        title: 'Three sleepers, in any order',
        steps: [
            {
                id: 'spire',
                title: 'Climb the Watcher’s Spire',
                text: 'The Watcher sleeps at the top of the tallest tower, just east of the city’s middle. Its way in is too high without the second jump, and his guards are the last thing before him. The dream nail does the rest.',
                over: ['lurienDefeated'],
                area: 'city-of-tears',
                scene: 'Ruins2_Watcher_Room',
                spot: 'Dreamer Lurien',
            },
            {
                id: 'archives',
                title: 'Swim to the Teacher’s Archives',
                text: 'The Teacher sleeps in a house that stands in Fog Canyon’s acid, and now you can swim there. Start from the cave where fragile charms are sold, up among the mushrooms: the pool behind it leads the right way. She is at the bottom of the house, below a fight. Use the dream nail on her.',
                over: ['monomonDefeated'],
                area: 'fog-canyon',
                scene: 'Fungus3_47',
                spot: 'door1',
            },
            {
                id: 'den',
                title: 'Find the Beast’s Den',
                text: 'The Beast sleeps in a village of webs, at the far western end of Deepnest. The Fungal Core, at the foot of the mushroom country, has one way down to it. Much of Deepnest has no light, so the Lumafly Lantern sold in Dirtmouth is well worth its price. Use the dream nail on her.',
                over: ['hegemolDefeated'],
                area: 'deepnest',
                scene: 'Deepnest_10',
                spot: 'door1',
            },
            {
                id: 'temple',
                title: 'Return to the Black Egg’s temple',
                text: 'It is a little east of the well, up in the Crossroads. The three sleepers were what held its door shut: walk up to it now, and it opens.',
                over: ['openedBlackEggDoor'],
                area: 'crossroads',
                scene: 'Crossroads_02',
                spot: 'door1',
            },
        ],
    },
    {
        id: 'egg',
        title: 'Behind the great door',
        steps: [
            {
                id: 'end',
                title: 'Go inside the Black Egg',
                text: 'There is a bench in the temple, and you will want it. One road leads on from the door, and the last fight of this story is at its end.',
                /* whichever ending comes first: the one in the dream sets the second alone */
                over: ['killedHollowKnight', 'killedFinalBoss'],
                area: 'crossroads',
                scene: 'Crossroads_02',
                spot: 'door1',
            },
        ],
    },
];

/** The mark a step has on the maps: a name that says nothing of it, and stays when steps are added. */
export const stepPin = (id: string): string => `s${hashOf(`step|${id}`).toString(36)}`;

export interface StepMark extends StepPlace {
    readonly pinId: string;
    readonly title: string;
}
export const STEP_PLACES: readonly StepMark[] = CHAPTERS.flatMap(c => c.steps).map(
    ({ id, title, area, scene, spot }) => ({
        pinId: stepPin(id),
        title,
        area,
        scene,
        spot,
    }),
);

const isOver = ({ over }: Step): Condition => {
    const isSeal = SEALS.some(seal => over[0] === seal);
    const later = DONE_WITH.filter(
        fact => !over.includes(fact) && over[0] !== 'killedHollowKnight',
    );
    return {
        any: [
            ...over.map(isSo),
            ...later.map(isSo),
            /* all three gone: nothing on the way to them is needed any more */
            ...(isSeal || DONE_WITH.includes(over[0]) ? [] : [{ all: SEALS.map(isSo) }]),
        ],
    };
};

/* The sleepers may be woken in any order, so their steps show together once the dream nail is held.
 * Every other step keeps its words back until it is next or over. */
const revealOf = (step: Step): Condition =>
    SEALS.some(seal => step.over[0] === seal) ? isSo('hasDreamNail') : isOver(step);

export const WALKTHROUGH: Walkthrough = {
    chapters: CHAPTERS.map(({ id, title, steps }) => ({
        id,
        title,
        /* a chapter ahead is counted, never named */
        revealWhen: { any: steps.map(isOver) },
        steps: steps.map(step => ({
            id: step.id,
            title: step.title,
            text: step.text,
            done: isOver(step),
            revealWhen: revealOf(step),
            locationId: step.area,
            pinId: stepPin(step.id),
        })),
    })),
};
