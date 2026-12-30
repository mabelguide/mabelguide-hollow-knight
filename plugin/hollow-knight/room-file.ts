import { guard } from '@mabelguide/sdk';
import { fieldsOf, type UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { Scene, type Collider, type Point } from '../unity/scene.js';
import { CLASS } from '../unity/serialized-file.js';
import { isWall } from './bits.js';
import { PICKUPS, type Pickup } from './pickups.js';

/* What a room's own file says of it: its size, its ground, the ways out and where things stand. */

export const GROUND_LAYER = 8;
const TILE_MAP = 'tk2dTileMap';
const WAY_OUT = 'TransitionPoint';
/** what the game's map marks and the room itself places, by script */
const MARKED = new Set(['RestBench', 'DreamPlant', 'HealthCocoon']);
/** the jar a grub is in; the save remembers it by this name */
export const GRUB_JAR = 'Grub Bottle';
/** where a player can be put down, so open ground */
const STANDS = new Set(['RestBench', 'RespawnMarker']);
const REMEMBERED = 'PersistentBoolItem';
const WANTED = new Set([TILE_MAP, WAY_OUT, REMEMBERED, ...STANDS, ...MARKED]);
/* a tile map starts with three references after its editor's id, and a key */
const REF_BYTES = 12;

export interface WayOut {
    /** `left1`, `door2`: a side of the room, or a door inside it */
    readonly name: string;
    readonly at: Point;
    readonly to: string;
}

/** Something the game's own map marks, where it really stands. */
export interface Thing {
    readonly name: string;
    readonly at: Point;
}

/** A wall or a floor the player can break, which the save remembers by its name. */
export interface Breakable {
    readonly wall: string;
    readonly gameObject: number;
}

export interface RoomFile {
    readonly scene: string;
    /** its size in the game's units, from 0, 0 at the bottom left */
    readonly width: number;
    readonly height: number;
    readonly ground: readonly Collider[];
    readonly ways: readonly WayOut[];
    readonly stands: readonly Point[];
    readonly things: readonly Thing[];
    /** the things asked for by their own names */
    readonly spots: readonly Thing[];
    readonly breakables: readonly Breakable[];
    /** where each thing to pick up stands, by its number; one switched off too, for it may come */
    readonly pickups: ReadonlyArray<{ readonly pickup: Pickup; readonly at: Point }>;
}

export function readRoomFile(
    game: UnityGame,
    sceneName: string,
    asked: readonly string[] = [],
    scene = new Scene(game.scene(sceneName)),
): RoomFile {
    const { file } = scene;
    const ways: WayOut[] = [];
    const stands: Point[] = [];
    const things: Thing[] = [];
    const breakables: Breakable[] = [];
    const remembered: number[] = [];
    let size: { width: number; height: number } | null = null;
    for (const { id, script } of game.scripts(file, WANTED)) {
        const gameObject = file.reader(id).ref().id;
        const { at: place, on } = scene.place(gameObject);
        const at: Point = [place.e, place.f];
        if (script === REMEMBERED) remembered.push(gameObject);
        if (script === TILE_MAP) {
            const r = fieldsOf(file, id);
            r.string();
            r.skip(3 * REF_BYTES + 4);
            guard(size === null, `${sceneName} has two tile maps`);
            size = { width: r.i32(), height: r.i32() };
        } else if (!on) continue;
        else if (script === WAY_OUT) {
            const r = fieldsOf(file, id);
            /* two flags, how long it waits, three flags: a word each */
            r.skip(6 * 4);
            ways.push({ name: scene.gameObject(gameObject).name, at, to: r.string() });
        } else if (script === REMEMBERED) {
            const { name: wall } = scene.gameObject(gameObject);
            if (isWall(wall)) breakables.push({ wall, gameObject });
            if (wall.startsWith(GRUB_JAR)) things.push({ name: GRUB_JAR, at });
        } else {
            if (STANDS.has(script)) stands.push(at);
            if (MARKED.has(script)) things.push({ name: script, at });
        }
    }
    return {
        scene: sceneName,
        ...need(size, `${sceneName} has no tile map`),
        ground: scene.colliders(GROUND_LAYER).filter(c => !c.isTrigger),
        ways,
        stands,
        things,
        spots: asked.length > 0 ? namedIn(scene, asked) : [],
        breakables,
        pickups: PICKUPS.filter(p => p.scene === sceneName).map(pickup => ({
            pickup,
            at: placeOf(pickup, scene, remembered),
        })),
    };
}

/* Many things of its name may be in the room: it is the one the save remembers, if it does. */
function placeOf(
    { name, under, isRecorded, scene: room }: Pickup,
    scene: Scene,
    remembered: readonly number[],
): Point {
    const all = isRecorded || under !== undefined ? remembered : scene.file.idsOf(CLASS.gameObject);
    const found = all.filter(
        id =>
            scene.gameObject(id).name === name &&
            (under === undefined || scene.parentNameOf(id) === under),
    );
    const [id] = found;
    guard(id !== undefined && found.length === 1, () => `${found.length} of ${name} in ${room}`);
    const { at } = scene.place(id);
    return [at.e, at.f];
}

/* One of the names met twice would leave its place open. A thing switched off counts: some come only
 * once a fight is won. */
function namedIn(scene: Scene, asked: readonly string[]): Thing[] {
    const found = scene.file.idsOf(CLASS.gameObject).flatMap((id): Thing[] => {
        const { name } = scene.gameObject(id);
        if (!asked.includes(name)) return [];
        const { at } = scene.place(id);
        return [{ name, at: [at.e, at.f] }];
    });
    for (const name of asked)
        guard(
            found.filter(f => f.name === name).length <= 1,
            () => `${name} is in its room more than once`,
        );
    return found;
}
