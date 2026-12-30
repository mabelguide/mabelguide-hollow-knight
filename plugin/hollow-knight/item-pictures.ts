import { guard, type AssetOutput } from '@mabelguide/sdk';
import { cropped, cutSprite, Textures } from '../unity/cut-sprite.js';
import { fieldsOf, type FoundObject, type UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { CLASS } from '../unity/serialized-file.js';
import { CHARMS, ITEMS } from './items.js';
import { PICTURED } from './pictures.js';

/* the things in Items, each as the game's own inventory draws it */

const RESOURCES = 'resources.assets';
/** beside it: the pixels of its textures */
export const RESOURCE_PIXELS = 'resources.assets.resS';
const CHARM_LIST = 'CharmIconList';

export function buildItemPictures(game: UnityGame): AssetOutput[] {
    const textures = new Textures(game);
    const spriteOf = finder(game);
    return ITEMS.flatMap(({ icon }): AssetOutput[] => {
        if (icon === undefined) return [];
        const picture = cropped(cutSprite(game, spriteOf(icon), textures));
        const encoding = { format: 'webp', lossless: true } as const;
        return [{ kind: 'image', id: icon, purpose: 'icon', encoding, ...picture }];
    });
}

function finder(game: UnityGame): (id: string) => FoundObject {
    const file = game.file(RESOURCES);
    const names = new Set(PICTURED.values());
    const named = new Map<string, number[]>();
    for (const id of file.idsOf(CLASS.sprite)) {
        const name = file.reader(id).string();
        if (names.has(name)) named.set(name, [...(named.get(name) ?? []), id]);
    }
    const charms = charmSprites(game);
    return id => {
        const name = PICTURED.get(id);
        if (name === undefined) {
            const { n } = need(
                CHARMS.find(c => c.id === id),
                () => `${id} is drawn as nothing`,
            );
            return need(charms[n], () => `the game has no picture of charm ${n}`);
        }
        const [sprite, second] = named.get(name) ?? [];
        guard(
            sprite !== undefined && second === undefined,
            () => `the game has not one picture ${name}`,
        );
        return { file, id: sprite };
    };
}

/* the game's own list, by its numbers: the first is no charm's */
function charmSprites(game: UnityGame): FoundObject[] {
    const file = game.file(RESOURCES);
    const [list, second] = game.scripts(file, new Set([CHARM_LIST]));
    guard(list && !second, () => `the game has not one ${CHARM_LIST}`);
    const r = fieldsOf(file, list.id);
    return Array.from({ length: r.i32() }, () => game.follow(file, r.ref()));
}
