import { guard } from '@mabelguide/sdk';
import type { UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { apply, type Point, type Scene } from '../unity/scene.js';
import { CLASS } from '../unity/serialized-file.js';
import { readSpriteRenderer } from '../unity/sprite-renderer.js';
import { readSprite } from '../unity/sprite.js';
import { isHider } from './bits.js';
import type { Cover } from './covered-ground.js';
import type { FirstLook } from './first-look.js';
import { BLENDS } from './room-paint.js';
import { materialName } from './room-scenery.js';

/*
 * What a room's own file covers its hidden places with, where the save remembers the player there. Only
 * what can't be seen through covers one. A glow or a haze that goes with a cover shows what is behind it
 * from the first, so nothing is hidden by it; it is out of the picture all the same (`room-scenery.ts`), as
 * it is out of the game once the player has been there.
 */

/* fainter than this, what is behind it shows */
const SOLID = 0.5;

export function coversOf(game: UnityGame, scene: Scene, first: FirstLook): Cover[] {
    const { file } = scene;
    const read = (id: number, record: string): Cover[] => {
        const { gameObject, sprite, on, colour, material, flipped } = readSpriteRenderer({
            file,
            id,
        });
        if (!on || !sprite || colour[3] < SOLID) return [];
        if (BLENDS.has(materialName(game, file, material))) return [];
        const { corners, triangles } = readSprite(game.follow(file, sprite));
        const { at } = scene.place(gameObject);
        const [across, up] = [flipped.across ? -1 : 1, flipped.up ? -1 : 1];
        const placed = corners.map(([x, y]) => apply(at, [x * across, y * up]));
        const corner = (i: number): Point =>
            need(placed[triangles[i] ?? -1], 'a triangle with no such corner');
        return [
            {
                record,
                triangles: Array.from({ length: Math.floor(triangles.length / 3) }, (_, n) =>
                    [0, 1, 2].map(k => corner(3 * n + k)),
                ),
            },
        ];
    };
    const under = (id: number, record: string): Cover[] => {
        /* one that isn't there on a new save, or has another cover's own record, is not this one's */
        if (!first.isOn(id) || first.comes.has(id) || first.faded.has(id)) return [];
        const drawing = scene.component(id, CLASS.spriteRenderer);
        return [
            ...(drawing === null ? [] : read(drawing, record)),
            ...scene
                .childrenOf(id)
                .filter(child => !first.covers.has(child))
                .flatMap(child => under(child, record)),
        ];
    };
    return [...first.covers].flatMap(([id, record]) => {
        if (record === null) return [];
        for (let up = scene.parentOf(id); up !== null; up = scene.parentOf(up))
            if (!first.isOn(up)) return [];
        const covers = under(id, record);
        /* one that draws nothing is only a sound */
        guard(
            covers.length === 0 || isHider(record),
            () => `the save's record of ${record} isn't read`,
        );
        return covers;
    });
}
