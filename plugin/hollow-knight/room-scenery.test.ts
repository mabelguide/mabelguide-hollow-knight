import { describe, expect, it } from 'vitest';
import { UnityGame } from '../unity/game-files.js';
import {
    box,
    ByteWriter,
    FakeFolder,
    renderer,
    sprite,
    type FakeFile,
    type FakeLook,
    type FakeThing,
} from '../unity/game.fixtures.js';
import { Scene } from '../unity/scene.js';
import { CLASS } from '../unity/serialized-file.js';
import {
    stateMachine,
    type FakeAction,
    type FakeMachine,
} from '../unity/state-machine.fixtures.js';
import { sceneryOf } from './room-scenery.js';
import { GROUND_LAYER } from './room-file.js';

/* HK-57 and HK-58, on a made-up room: every thing in it draws one sprite, and is told by its name. */

const ROOM = 'a room';
const MATERIAL = 21;

interface Drawn extends Omit<FakeThing, 'parts'> {
    readonly look?: FakeLook;
    readonly machine?: FakeMachine;
}

function sceneryIn(fill: (add: (thing: Drawn) => number, file: FakeFile) => void) {
    const folder = new FakeFolder();
    const file = folder.scene(ROOM);
    const drawn = file.object(CLASS.sprite, sprite('a picture', [1, 1]));
    fill(({ look, machine, scripts, ...thing }) => {
        const parts = [renderer(drawn, look), ...(thing.layer === GROUND_LAYER ? [box(1, 1)] : [])];
        const own: FakeThing['scripts'] = machine ? { PlayMakerFSM: stateMachine(machine) } : {};
        return file.add({ ...thing, parts, scripts: { ...scripts, ...own } });
    }, file);
    const game = new UnityGame(folder.inputs());
    const scene = new Scene(game.scene(ROOM));
    const said = new Map<string, string | null>();
    const { pieces, leftOut } = sceneryOf(game, scene, (id, why) =>
        said.set(scene.gameObject(id).name, why),
    );
    return { pieces, leftOut, said: Object.fromEntries(said) };
}

const act = (name: string, given: FakeAction['given']): FakeAction => ({ name, given });
const MINE = { owner: true } as const;
const leave = act('DestroySelf', {});
const show = (object: number, on = true) =>
    act('ActivateGameObject', { gameObject: { object }, activate: { flag: on } });
/* on a word of the save it does one thing, and without it another */
const asks = (word: string, yes: FakeAction[], no: FakeAction[] = []): FakeMachine => ({
    states: [
        {
            name: 'Ask',
            actions: [
                act('PlayerDataBoolTest', {
                    boolName: { text: word },
                    isTrue: { event: 'YES' },
                    isFalse: { event: 'NO' },
                }),
            ],
            ways: { YES: 'Yes', NO: 'No' },
        },
        { name: 'Yes', actions: yes },
        { name: 'No', actions: no },
    ],
});
const PERSISTENT = { PersistentBoolItem: new ByteWriter().zeros(16) };
const wordScript = (word: string) => new ByteWriter().string(word);

describe('what a room’s picture shows (HK-58)', () => {
    it('HK-58: what the game switches on once the save says something isn’t there yet', () => {
        const { said } = sceneryIn(add => {
            const vines = add({ name: 'vines', isOff: true });
            add({ name: 'asks', machine: asks('laterOn', [show(vines)]) });
            add({
                name: 'by a script',
                scripts: { DeactivateIfPlayerdataFalse: wordScript('laterOn') },
            });
            const both = add({ name: 'both', isOff: true });
            /* what a new save already has is there: one word of it is true from the start */
            add({ name: 'town', machine: asks('openedTown', [show(both)]) });
        });
        expect(said).toEqual({
            vines: 'comes later',
            asks: null,
            'by a script': 'comes later',
            both: null,
            town: null,
        });
    });

    it('HK-58: nor what the player takes, breaks or beats, unless it is ground', () => {
        const goes: FakeMachine = {
            states: [
                {
                    name: 'Told',
                    actions: [
                        act('BoolTest', {
                            boolVariable: { flagNamed: 'Activated' },
                            isTrue: { event: 'GONE' },
                        }),
                    ],
                    ways: { GONE: 'Gone' },
                },
                { name: 'Gone', actions: [leave] },
            ],
            flags: { Activated: false },
        };
        const { said } = sceneryIn(add => {
            add({ name: 'an item', scripts: PERSISTENT, machine: goes });
            add({ name: 'a wall', scripts: PERSISTENT, machine: goes, layer: GROUND_LAYER });
            /* it sets the very word it goes by */
            const beaten = asks(
                'beatIt',
                [leave],
                [act('SetPlayerDataBool', { boolName: { text: 'beatIt' } })],
            );
            add({ name: 'a boss', machine: beaten });
        });
        expect(said).toEqual({ 'an item': 'is taken', 'a wall': null, 'a boss': 'is taken' });
    });

    it('HK-58: nor when something else in the room sets the word it goes by', () => {
        const { said } = sceneryIn(add => {
            const taking = act('SetPlayerDataBool', { boolName: { text: 'hasIt' } });
            add({
                name: 'where it is taken',
                machine: { states: [{ name: 'Take', actions: [taking] }] },
            });
            add({
                name: 'an item',
                scripts: { DeactivateIfPlayerdataTrue: wordScript('hasIt') },
            });
            add({ name: 'its glow', machine: asks('hasIt', [leave]) });
            add({ name: 'someone', machine: asks('theyLeft', [leave]) });
        });
        expect(said).toEqual({
            'where it is taken': null,
            'an item': 'is taken',
            'its glow': 'is taken',
            someone: null,
        });
    });

    it('HK-58: a thing the story takes away later is there, as a new save has it', () => {
        const { said, pieces } = sceneryIn(add => {
            add({ name: 'someone', machine: asks('theyLeft', [leave]) });
            add({
                name: 'by a script',
                scripts: { DeactivateIfPlayerdataTrue: wordScript('theyLeft') },
            });
        });
        expect(said).toEqual({ someone: null, 'by a script': null });
        expect(pieces).toHaveLength(2);
    });

    it('HK-58: what covers a hidden place, what is alive, and all that hangs from either is left out', () => {
        const { said } = sceneryIn(add => {
            const fades: FakeMachine = {
                states: [
                    { name: 'Wait', actions: [act('Trigger2dEvent', {})], ways: { IN: 'Fade' } },
                    {
                        name: 'Fade',
                        actions: [act('iTweenFadeTo', { gameObject: MINE, alpha: { count: 0 } })],
                    },
                ],
            };
            add({ name: 'the dark over it', machine: fades });
            add({ name: 'a bug', scripts: { HealthManager: new ByteWriter() } });
            add({ name: 'an orb', scripts: { DreamPlantOrb: new ByteWriter() } });
            add({ name: 'off', isOff: true });
        });
        expect(said).toEqual({
            'the dark over it': 'is a cover',
            'a bug': 'is alive',
            'an orb': 'is gathered',
            off: 'off',
        });
    });

    it('HK-57: from the back to the front, without what hangs before the player', () => {
        const { said, pieces, leftOut } = sceneryIn((add, file) => {
            const dark = file.object(MATERIAL, new ByteWriter().string('Sprites-Darkness-Cutout'));
            const look = (red: number): FakeLook => ({ colour: [red, 1, 1, 1] });
            add({ name: 'near', depth: 0, look: look(0.75) });
            add({ name: 'far', depth: 30, look: look(0.25) });
            add({ name: 'top layer', depth: 40, look: { ...look(1), layer: 1 } });
            add({ name: 'middle', depth: 5, look: look(0.5) });
            add({ name: 'before', depth: -2 });
            add({ name: 'black', depth: -0.5, look: { colour: [0, 0, 0, 1] } });
            add({ name: 'round the player', look: { material: dark } });
            add({ name: 'its picture is off', look: { isOff: true } });
        });
        expect(pieces.map(p => p.colour[0])).toEqual([0.25, 0.5, 0.75, 1]);
        expect(said).toEqual({
            near: null,
            far: null,
            'top layer': null,
            middle: null,
            before: 'is in front',
            black: 'is in front',
            'round the player': 'is the dark',
        });
        expect(Object.fromEntries(leftOut)).toEqual({ 'is in front': 2, 'is the dark': 1 });
    });
});
