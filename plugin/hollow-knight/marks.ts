import { guard, type MapLandmark } from '@gameslate/sdk';
import { hashOf } from './hash.js';
import { PIN_CATEGORIES } from './pin-categories.js';

/* What each mark on the game's own map stands for, by the name of its picture. */

export type MarkKind = Required<Pick<MapLandmark, 'label' | 'category'>>;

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
    pin_shop_dream_moth: { label: 'Seer', category: PIN_CATEGORIES.people },
    pin_shop_sly: { label: 'Sly', category: PIN_CATEGORIES.people },
    pin_shop_mapper: { label: 'Iselda, map maker', category: PIN_CATEGORIES.people },
    pin_shop_jiji: { label: 'Confessor Jiji', category: PIN_CATEGORIES.people },
    pin_charm_slug: { label: 'Salubra, charm seller', category: PIN_CATEGORIES.people },
    pin_grub_king: { label: 'Grubfather', category: PIN_CATEGORIES.people },
    pin_shop_hunter: { label: 'Hunter', category: PIN_CATEGORIES.people },
    pin_shop_banker: { label: 'Millibelle, banker', category: PIN_CATEGORIES.people },
    pin_shop_leg_eater: { label: 'Leg Eater', category: PIN_CATEGORIES.people },
    pin_shop_nailsmith: { label: 'Nailsmith', category: PIN_CATEGORIES.people },
    pin_shop_relic_dealer: { label: 'Lemm, relic seeker', category: PIN_CATEGORIES.people },
    pin_god_seeker: { label: 'Godseeker', category: PIN_CATEGORIES.people },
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

export function markKind(picture: string): MarkKind {
    const kind = MARKS[picture];
    guard(
        kind !== undefined,
        () => `the game's map has a mark this plugin doesn't know: ${picture}`,
    );
    return kind;
}
