import type { FoundObject, UnityGame } from '../unity/game-files.js';
import type { ObjectRef } from '../unity/byte-reader.js';
import type { Affine, Scene } from '../unity/scene.js';
import { CLASS, type SerializedFile } from '../unity/serialized-file.js';
import { readSpriteRenderer } from '../unity/sprite-renderer.js';
import type { FirstLook } from './first-look.js';
import { GROUND_LAYER } from './room-file.js';

/*
 * What of a room its picture shows: its scenery as a new save first finds it. What comes later, what
 * is there to be taken or beaten, and what covers a hidden place is told by the scene's own scripts
 * and state machines, never by a name. A cover the save remembers is left out, for the place under it
 * has a picture of its own (`covered-ground.ts`); one it doesn't is painted over what it hides.
 */

/** Why a sprite is left out. */
export type LeftOut =
    /** switched off in the scene, and nothing switches it on */
    | 'off'
    /** switched on by what the save says later: the infection, remains, what is built or opened */
    | 'comes later'
    /** the save remembers it taken, opened or beaten, and it is no ground */
    | 'is taken'
    /** alive, or a part of what the game animates */
    | 'is alive'
    /** loose in the air until it is gathered */
    | 'is gathered'
    /** fades away for good as the player comes to a hidden place, which the save remembers */
    | 'is a cover'
    /** fades in only as the player comes */
    | 'is faded'
    /** between the player and the camera */
    | 'is in front'
    /** the dark round the player */
    | 'is the dark';

export interface Piece {
    readonly sprite: FoundObject;
    readonly material: string;
    readonly colour: readonly [number, number, number, number];
    readonly flipped: { readonly across: boolean; readonly up: boolean };
    readonly at: Affine;
}

export interface Scenery {
    /** from the back to the front */
    readonly pieces: readonly Piece[];
    readonly leftOut: ReadonlyMap<LeftOut, number>;
}

/* the player stands at 0; what is nearer the camera than this would lie over the room */
const NEAREST = -1.25;
/* a sprite before the player this black is a shape of the dark, not a thing */
const BLACK = 0.1;
const DARK = 'Sprites-Darkness-Cutout';
const ALIVE = new Set(['HealthManager', 'tk2dSpriteAnimator']);
const GATHERED = new Set(['DreamPlantOrb']);

export function sceneryOf(
    game: UnityGame,
    scene: Scene,
    first: FirstLook,
    seen?: (gameObject: number, why: LeftOut | null) => void,
): Scenery {
    const { file } = scene;
    const why = whyLeftOut(game, scene, first);
    /* what covers a place hangs before the player, and is there all the same */
    const isCover = (id: number | null): boolean =>
        id !== null && (first.covers.has(id) || isCover(scene.parentOf(id)));
    const rows: Array<{ piece: Piece; layer: number; depth: number }> = [];
    const leftOut = new Map<LeftOut, number>();
    for (const id of file.idsOf(CLASS.spriteRenderer)) {
        const { gameObject, on, sprite, material, layer, ...look } = readSpriteRenderer({
            file,
            id,
        });
        if (!on || !sprite) continue;
        const { at, depth } = scene.place(gameObject);
        const name = materialName(game, file, material);
        const isBlack = look.colour[0] + look.colour[1] + look.colour[2] < BLACK;
        const isBefore = depth < NEAREST || (depth < 0 && isBlack);
        const reason =
            name === DARK
                ? 'is the dark'
                : (why(gameObject) ?? (isBefore && !isCover(gameObject) ? 'is in front' : null));
        seen?.(gameObject, reason);
        if (reason) {
            leftOut.set(reason, (leftOut.get(reason) ?? 0) + 1);
            continue;
        }
        const piece = { sprite: game.follow(file, sprite), material: name, at, ...look };
        rows.push({ piece, layer, depth });
    }
    /* a sort keeps the file's order where two are as near */
    rows.sort((a, b) => a.layer - b.layer || b.depth - a.depth);
    return { pieces: rows.map(row => row.piece), leftOut };
}

/* What a sprite's own object and those it hangs from say of it. */
function whyLeftOut(
    game: UnityGame,
    scene: Scene,
    first: FirstLook,
): (gameObject: number) => LeftOut | null {
    const { file } = scene;
    const [alive, gathered] = [new Set<number>(), new Set<number>()];
    for (const { id, script } of game.scripts(file, new Set([...ALIVE, ...GATHERED])))
        (ALIVE.has(script) ? alive : gathered).add(file.reader(id).ref().id);
    const ground = new Set<number>();
    for (const { gameObject, isTrigger } of scene.colliders(GROUND_LAYER)) {
        if (isTrigger) continue;
        for (let up: number | null = gameObject; up !== null; up = scene.parentOf(up))
            ground.add(up);
    }
    const own = (id: number): LeftOut | null => {
        if (first.comes.has(id)) return 'comes later';
        if (!first.isOn(id)) return 'off';
        if (first.goes.has(id) && !ground.has(id)) return 'is taken';
        if (first.faded.has(id)) return 'is faded';
        if (first.covers.get(id)) return 'is a cover';
        if (gathered.has(id)) return 'is gathered';
        return alive.has(id) ? 'is alive' : null;
    };
    const known = new Map<number, LeftOut | null>();
    const why = (id: number): LeftOut | null => {
        const held = known.get(id);
        if (held !== undefined) return held;
        const parent = scene.parentOf(id);
        const answer = own(id) ?? (parent === null ? null : why(parent));
        known.set(id, answer);
        return answer;
    };
    return why;
}

const namesIn = new WeakMap<UnityGame, Map<string, string>>();
/** What a material a file names is called: '' for none. */
export function materialName(
    game: UnityGame,
    from: SerializedFile,
    material: ObjectRef | null,
): string {
    if (material === null) return '';
    const { file, id } = game.follow(from, material);
    const names = namesIn.get(game) ?? new Map<string, string>();
    namesIn.set(game, names);
    const key = `${file.name}:${id}`;
    const name = names.get(key) ?? file.reader(id).string();
    names.set(key, name);
    return name;
}
