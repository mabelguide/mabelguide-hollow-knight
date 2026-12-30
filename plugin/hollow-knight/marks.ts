import { guard, type MapLandmark } from '@mabelguide/sdk';
import { hashOf } from './hash.js';
import { PIN_CATEGORIES } from './pin-categories.js';
import type { StoryFact } from './story.js';

/* What each mark on the game's own map stands for, by the name of its picture. */

export interface MarkKind extends Required<Pick<MapLandmark, 'label' | 'category'>> {
    /** a person's name, and what in the save says they were met: the label is what a stranger sees */
    readonly named?: { readonly label: string; readonly once: StoryFact };
}
const person = (label: string, name: string, once: StoryFact): MarkKind => ({
    label,
    category: PIN_CATEGORIES.people,
    named: { label: name, once },
});
const SHOP = 'Shop';
const SOMEONE = 'Someone to meet';

const MARKS: Readonly<Record<string, MarkKind>> = {
    pin_bench: { label: 'Bench', category: PIN_CATEGORIES.benches },
    pin_stag_station: { label: 'Stag station', category: PIN_CATEGORIES.travel },
    pin_tram_location: { label: 'Tram', category: PIN_CATEGORIES.travel },
    pin_spa: { label: 'Hot spring', category: PIN_CATEGORIES.places },
    pin_blue_health: { label: 'Lifeblood cocoon', category: PIN_CATEGORIES.places },
    pin_colosseum: { label: 'Colosseum of Fools', category: PIN_CATEGORIES.places },
    pin_black_egg: { label: 'Temple of the Black Egg', category: PIN_CATEGORIES.places },
    pin_dream_tree: { label: 'Whispering Root', category: PIN_CATEGORIES.dream },
    pin_backer_ghost: { label: 'Warrior’s grave', category: PIN_CATEGORIES.dream },
    pin_shop_dream_moth: person(SOMEONE, 'Seer', 'metMoth'),
    pin_shop_sly: person(SHOP, 'Sly', 'slyRescued'),
    pin_shop_mapper: person(SHOP, 'Iselda, map maker', 'metIselda'),
    /* in Steel Soul someone else is in there, and Jiji is never met */
    pin_shop_jiji: person('Cave', 'Confessor Jiji', 'jijiMet'),
    pin_charm_slug: person(SHOP, 'Salubra, charm seller', 'metCharmSlug'),
    /* no field says he was met */
    pin_grub_king: { label: 'The grubs’ home', category: PIN_CATEGORIES.people },
    pin_shop_hunter: person(SOMEONE, 'Hunter', 'metHunter'),
    pin_shop_banker: person('Bank', 'Millibelle, banker', 'metBanker'),
    pin_shop_leg_eater: person(SHOP, 'Leg Eater', 'metLegEater'),
    pin_shop_nailsmith: person('Smith', 'Nailsmith', 'metNailsmith'),
    pin_shop_relic_dealer: person(SHOP, 'Lemm, relic seeker', 'metRelicDealerShop'),
    pin_god_seeker: person(SOMEONE, 'Godseeker', 'godseekerUnlocked'),
};

/** What a mark is of, by its script in the room's file or the name of the door it stands at. The game
 * hangs its marks beside or above the thing; the thing itself is where a player looks for it. */
export const MARK_OF: Readonly<Record<string, string>> = {
    pin_bench: 'RestBench',
    pin_dream_tree: 'DreamPlant',
    pin_blue_health: 'HealthCocoon',
    pin_shop_sly: 'door_sly',
    pin_shop_mapper: 'door_mapper',
    pin_shop_jiji: 'door_jiji',
    pin_stag_station: 'door_station',
};

/** A mark's own id: by what it is of and its room, so that an errand can name it. A second of its kind
 * in the room is told apart by how many came before it. */
export const markId = (picture: string, scene: string, before = 0): string =>
    `${markKind(picture).category}-${hashOf(`${picture}|${scene}|${before}`).toString(36)}`;

/** The pin with the person's name, in the place of the one with the plain word. */
export const namedId = (id: string): string => `${id}-named`;

export function markKind(picture: string): MarkKind {
    const kind = MARKS[picture];
    guard(
        kind !== undefined,
        () => `the game's map has a mark this plugin doesn't know: ${picture}`,
    );
    return kind;
}
