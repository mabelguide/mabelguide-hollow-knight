import { describe, expect, it } from 'vitest';
import { UnityGame } from '../unity/game-files.js';
import {
    ByteWriter,
    FakeFolder,
    renderer,
    sprite,
    type FakeLook,
    type FakeThing,
} from '../unity/game.fixtures.js';
import { Scene } from '../unity/scene.js';
import { CLASS } from '../unity/serialized-file.js';
import { stateMachine } from '../unity/state-machine.fixtures.js';
import { coversOf } from './covers.js';
import { firstLook } from './first-look.js';
import { FADES } from './world.fixtures.js';

/* HK-59, on a made-up room: what covers its hidden places. */

const ROOM = 'a room';
const MATERIAL = 21;
const remembered = { PersistentBoolItem: new ByteWriter().zeros(16) };
const fades = { PlayMakerFSM: stateMachine(FADES) };

function coversIn(
    fill: (dark: (look?: FakeLook) => FakeThing['parts'], glow: number) => FakeThing,
) {
    const folder = new FakeFolder();
    const file = folder.scene(ROOM);
    const drawn = file.object(CLASS.sprite, sprite('the dark', [2, 1]));
    const glow = file.object(MATERIAL, new ByteWriter().string('UIBlendScreen'));
    file.add(fill(look => [renderer(drawn, look)], glow));
    const game = new UnityGame(folder.inputs());
    const scene = new Scene(game.scene(ROOM));
    return coversOf(game, scene, firstLook(game, scene));
}
const namesIn = (...given: Parameters<typeof coversIn>) => coversIn(...given).map(c => c.record);

describe('what covers a room’s hidden places (HK-59)', () => {
    it('HK-59: is where its pictures are, turned as they are, by the name the save has', () => {
        const [cover] = coversIn(dark => ({
            name: 'Secret Mask',
            at: [10, 20],
            scale: [2, 2],
            scripts: { ...remembered, ...fades },
            parts: dark({ isAcross: true }),
        }));
        expect(cover?.record).toBe('Secret Mask');
        /* two by one, twice its size, its right angle at the right */
        expect(cover?.triangles).toEqual([
            [
                [12, 19],
                [8, 19],
                [12, 21],
            ],
        ]);
    });

    it('HK-59: goes by the record of the wall it hangs from, and has what hangs from it', () => {
        const names = namesIn(dark => ({
            name: 'Breakable Wall',
            scripts: remembered,
            children: [
                { name: 'dark', scripts: fades, children: [{ name: 'more', parts: dark() }] },
            ],
        }));
        expect(names).toEqual(['Breakable Wall']);
    });

    it('HK-59: is none of what the save has no record of, a glow, or what is hardly there or off', () => {
        const look = { name: 'Secret Mask', scripts: { ...remembered, ...fades } };
        expect(namesIn(dark => ({ ...look, parts: dark() }))).toHaveLength(1);
        expect(namesIn(dark => ({ ...look, scripts: fades, parts: dark() }))).toEqual([]);
        expect(namesIn((dark, material) => ({ ...look, parts: dark({ material }) }))).toEqual([]);
        expect(namesIn(dark => ({ ...look, parts: dark({ colour: [0, 0, 0, 0.4] }) }))).toEqual([]);
        /* nor does what goes with one that does cover it, a glow or a haze, make it any bigger */
        const triangles = coversIn((dark, material) => ({
            ...look,
            parts: dark(),
            children: [
                { name: 'glow', scale: [9, 9], parts: dark({ material }) },
                { name: 'haze', scale: [9, 9], parts: dark({ colour: [0, 0, 0, 0.4] }) },
            ],
        })).flatMap(c => c.triangles);
        expect(triangles).toHaveLength(1);
        expect(namesIn(dark => ({ ...look, parts: dark({ isOff: true }) }))).toEqual([]);
        expect(
            namesIn(dark => ({ name: 'up', isOff: true, children: [{ ...look, parts: dark() }] })),
        ).toEqual([]);
    });

    it('HK-59: stops the build where the running game’s record of it isn’t one that is read', () => {
        const named = { name: 'Curtain', scripts: { ...remembered, ...fades } };
        expect(() => coversIn(dark => ({ ...named, parts: dark() }))).toThrow(/Curtain isn't read/);
        /* one that draws nothing is only a sound */
        expect(coversIn(() => named)).toEqual([]);
    });
});
