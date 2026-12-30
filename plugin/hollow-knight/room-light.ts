import { guard } from '@mabelguide/sdk';
import type { ByteReader } from '../unity/byte-reader.js';
import { fieldsOf, type UnityGame } from '../unity/game-files.js';
import type { SerializedFile } from '../unity/serialized-file.js';
import { need } from '../unity/need.js';

/* How a room is lit, as its own scene says: the light on its scenery, and the curves and saturation
 * the game puts the whole picture through. */

export type Rgb = readonly [red: number, green: number, blue: number];

export interface RoomLight {
    /** what a lit material's colours are multiplied by */
    readonly ambient: Rgb;
    /** red, green and blue: what each of 256 steps of a channel becomes, 0 to 1 */
    readonly curves: readonly Float32Array[];
    readonly saturation: number;
}

export const STEPS = 256;
/* the game adds this to every room's own */
const MORE_SATURATION = 0.17;
/* how much of a room's brightness reaches its scenery */
const BRIGHTNESS_SHARE = 0.5;

interface Key {
    readonly at: number;
    readonly value: number;
    readonly slopeIn: number;
    readonly slopeOut: number;
}

/* an AnimationCurve: its keys, each with two weights that aren't used, then how it goes on */
function readCurve(r: ByteReader): Key[] {
    const keys = Array.from({ length: r.i32() }, (): Key => {
        const [at, value, slopeIn, slopeOut] = [r.f32(), r.f32(), r.f32(), r.f32()];
        r.skip(3 * 4);
        return { at, value, slopeIn, slopeOut };
    });
    r.skip(3 * 4);
    return keys;
}

/* Hermite's curve between the two keys around a place; flat past the ends */
export function valueAt(keys: readonly Key[], at: number): number {
    const next = keys.findIndex(k => k.at >= at);
    const b = need(keys[next === -1 ? keys.length - 1 : next], 'a curve with no keys');
    const a = next > 0 ? keys[next - 1] : undefined;
    if (!a || next === -1) return b.value;
    const span = b.at - a.at;
    const t = (at - a.at) / span;
    const [t2, t3] = [t * t, t * t * t];
    return (
        (2 * t3 - 3 * t2 + 1) * a.value +
        (t3 - 2 * t2 + t) * span * a.slopeOut +
        (3 * t2 - 2 * t3) * b.value +
        (t3 - t2) * span * b.slopeIn
    );
}

const within01 = (v: number): number => Math.min(1, Math.max(0, v));

export function readRoomLight(game: UnityGame, file: SerializedFile): RoomLight {
    const [manager, second] = game.scripts(file, new Set(['SceneManager']));
    guard(manager && !second, () => `${file.name}: not one scene manager`);
    const r = fieldsOf(file, manager.id);
    /* what kind of room it is, where, its wind and tremors, its floor, its dark and its lantern: a
     * word each */
    r.skip(7 * 4);
    const saturation = r.f32() + MORE_SATURATION;
    r.skip(4);
    const curves = [readCurve(r), readCurve(r), readCurve(r)].map(keys =>
        Float32Array.from({ length: STEPS }, (_, i) => within01(valueAt(keys, i / (STEPS - 1)))),
    );
    const light: Rgb = [r.f32(), r.f32(), r.f32()];
    r.skip(4);
    const share = 1 + (r.f32() - 1) * BRIGHTNESS_SHARE;
    return {
        ambient: [light[0] * share, light[1] * share, light[2] * share],
        curves,
        saturation,
    };
}
