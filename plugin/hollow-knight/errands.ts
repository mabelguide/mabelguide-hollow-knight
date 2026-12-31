import type { Catalogue, Condition } from '@mabelguide/sdk';
import { isAnyGrubHome, isVisited } from './bits.js';
import { need } from '../unity/need.js';
import type { AreaId } from './areas.js';
import { markId, namedId } from './marks.js';
import { findRoom } from './rooms.js';
import { TOLL_STATIONS, TOWN_STATION, type Station } from './stations.js';
import { isSo } from './story.js';

/*
 * What a player does beside the story, where the save has a field for it and the map a place. Each is
 * there once its own place has been seen, so none tells of a place to come.
 */

type Errand = Catalogue['missions'][number];

/* both guides read give this number, and the game tells a player when the last is home */
const ALL_GRUBS = 46;
const NAILS = ['sharpened_nail', 'channelled_nail', 'coiled_nail', 'pure_nail'] as const;
const UPGRADES = ['First', 'Second', 'Third', 'Last'] as const;

const ASIDE = 'Along the way';
const STAGS = 'Stag stations';

const seen = (scene: string): Condition =>
    isVisited(need(findRoom(scene), () => `no room ${scene}`));
const there = (mark: string, scene: string, area: AreaId): Pick<Errand, 'pins'> => ({
    pins: [{ locationId: area, pinId: markId(mark, scene) }],
});

/* Off the page till then: `when` alone takes the Side Quests tab away with the last of them, and
 * leaves nothing counted as kept back. `availableWhen` is the sign that the player has got there. */
const onceMet = (met: Condition): Pick<Errand, 'when' | 'availableWhen' | 'revealWhen'> => ({
    when: met,
    availableWhen: met,
    revealWhen: met,
});

const HOME = 'Crossroads_38';
const FORGE = 'Ruins1_04';
const SMITH = markId('pin_shop_nailsmith', FORGE);

const station = (
    { field, scene, area, name }: Station & { field: Parameters<typeof isSo>[0] },
    when: Condition,
    detail?: string,
): Errand => ({
    id: `stags-${field.slice('opened'.length).toLowerCase()}`,
    title: `Stags to ${name}`,
    group: 'side',
    section: STAGS,
    ...(detail ? { detail } : {}),
    done: isSo(field),
    ...onceMet(when),
    ...there('pin_stag_station', scene, area),
});

const aside: Errand[] = [
    {
        id: 'grubs',
        title: 'Free the grubs',
        group: 'side',
        section: ASIDE,
        detail: 'Break the jar a grub is shut in and it goes home. Its father thanks you for each one when you call on him.',
        /* the count isn't sent before the first is free (HK-33), and none free is "not done", not "not known" */
        done: { all: [isAnyGrubHome, { counter: 'grubs', gte: ALL_GRUBS }] },
        progress: { counter: 'grubs', target: ALL_GRUBS },
        ...onceMet({ any: [isAnyGrubHome, seen(HOME)] }),
        /* his home may be somewhere the player hasn't been when the first is freed */
        pins: [
            {
                when: seen(HOME),
                locationId: 'crossroads',
                pinId: markId('pin_grub_king', HOME),
            },
        ],
    },
    {
        id: 'nail',
        title: 'Have the nail reforged',
        group: 'side',
        section: ASIDE,
        detail: 'The smith in the west of the city works for geo, and from the second time on for pale ore too.',
        done: { has: 'pure_nail' },
        steps: NAILS.map((_, n) => ({
            id: `nail-${n + 1}`,
            label: `${UPGRADES[n]} time`,
            done: { any: NAILS.slice(n).map(nail => ({ has: nail })) },
        })),
        ...onceMet(seen(FORGE)),
        /* his pin, by whichever of its names the Map has it */
        pins: [
            { when: isSo('metNailsmith'), locationId: 'city-of-tears', pinId: namedId(SMITH) },
            { locationId: 'city-of-tears', pinId: SMITH },
        ],
    },
];

const stags: Errand[] = [
    ...TOLL_STATIONS.map(s => station(s, seen(s.scene))),
    station(
        TOWN_STATION,
        { any: TOLL_STATIONS.map(s => isSo(s.field)) },
        'It opens from the inside only: ride a stag there from any other station, and let yourself out.',
    ),
];

export const ERRANDS: Errand[] = [...aside, ...stags];

const anyOf = (errands: readonly Errand[]): Condition => ({
    any: errands.flatMap(e => e.when ?? []),
});

/** A heading comes with the first thing under it. */
export const ERRAND_SECTIONS: NonNullable<Catalogue['missionSections']> = [
    { section: ASIDE, revealWhen: anyOf(aside) },
    {
        section: STAGS,
        note: 'Open one, for its toll if it asks one, and ring the bell. The stag that comes can carry you to any other open station.',
        revealWhen: anyOf(stags),
    },
];
