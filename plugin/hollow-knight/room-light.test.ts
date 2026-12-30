import { expect, it } from 'vitest';
import { UnityGame } from '../unity/game-files.js';
import { FakeFolder } from '../unity/game.fixtures.js';
import { readRoomLight, valueAt } from './room-light.js';
import { sceneManager } from './world.fixtures.js';

const read = (...rooms: Array<Parameters<typeof sceneManager>[0]>) => {
    const folder = new FakeFolder();
    const file = folder.scene('a room');
    rooms.forEach(room => file.add(sceneManager(room)));
    const game = new UnityGame(folder.inputs());
    return readRoomLight(game, game.scene('a room'));
};

it('HK-57: a room’s light is what its scene says, half its brightness and a little more colour', () => {
    const { ambient, curves, saturation } = read({
        ambient: [0.2, 0.4, 0.6],
        brightness: 1.5,
        saturation: 0.7,
        curve: [0.25, 0.75],
    });
    expect(ambient.map(v => Number(v.toFixed(4)))).toEqual([0.25, 0.5, 0.75]);
    expect(saturation).toBeCloseTo(0.87);
    expect(curves).toHaveLength(3);
    expect([curves[0]?.[0], curves[0]?.[255]]).toEqual([0.25, 0.75]);
    expect(curves[0]?.[51]).toBeCloseTo(0.35);
});

it('HK-57: a curve bends as its keys lean, and is flat past its ends', () => {
    const flat = { slopeIn: 0, slopeOut: 0 };
    const keys = [
        { at: 0.2, value: 0, ...flat },
        { at: 0.6, value: 1, ...flat },
    ];
    expect([0, 0.2, 0.4, 0.6, 1].map(at => Number(valueAt(keys, at).toFixed(6)))).toEqual([
        0, 0, 0.5, 1, 1,
    ]);
    /* a quarter of the way along, eased in */
    expect(valueAt(keys, 0.3)).toBeCloseTo(0.15625);
});

it('stops at a scene with no light of its own, or two', () => {
    expect(() => read()).toThrow('not one scene manager');
    expect(() => read({}, {})).toThrow('not one scene manager');
});
