import { describe, expect, it } from 'vitest';
import { UnityGame } from './game-files.js';
import { FakeFolder, type ByteWriter } from './game.fixtures.js';
import { stateMachine, type FakeMachine } from './state-machine.fixtures.js';
import { readStateMachine } from './state-machine.js';

const SCRIPT = 'PlayMakerFSM';

function read(fields: ByteWriter) {
    const folder = new FakeFolder();
    folder.scene('a room').add({ name: 'a thing', scripts: { [SCRIPT]: fields } });
    const game = new UnityGame(folder.inputs());
    const file = game.scene('a room');
    const [found] = game.scripts(file, new Set([SCRIPT]));
    return readStateMachine(file, found?.id ?? 0);
}

const MACHINE: FakeMachine = {
    name: 'a door',
    states: [
        {
            name: 'Ask',
            actions: [
                {
                    name: 'PlayerDataBoolTest',
                    given: {
                        gameObject: { owner: true },
                        boolName: { text: 'openedIt' },
                        isTrue: { event: 'OPEN' },
                    },
                },
                { name: 'Wait', isOff: true, given: { finishEvent: { event: 'SHUT' } } },
                {
                    name: 'ActivateGameObject',
                    given: {
                        gameObject: { object: 1 },
                        other: { objectNamed: 'Door' },
                        activate: { flag: true },
                        recursive: { flagNamed: 'Is Told' },
                        times: { count: -7 },
                    },
                },
            ],
            ways: { OPEN: 'Opened', SHUT: 'Ask' },
        },
        { name: 'Opened' },
    ],
    globalWays: { RESET: 'Ask' },
    flags: { 'Is Told': true, Other: false },
    objects: { Door: 1 },
};

describe('a PlayMaker state machine', () => {
    it.each([false, true])(
        'is its states, what each does and where each leads (older: %s)',
        isOld => {
            const machine = read(stateMachine({ ...MACHINE, isOld }));
            expect([machine.name, machine.start]).toEqual(['a door', 'Ask']);
            expect([...machine.states.keys()]).toEqual(['Ask', 'Opened']);
            expect(Object.fromEntries(machine.globalWays)).toEqual({ RESET: 'Ask' });
            expect(Object.fromEntries(machine.variables)).toEqual({
                'Is Told': true,
                Other: false,
                Door: { file: 0, id: 1 },
            });
            const ask = machine.states.get('Ask');
            expect(Object.fromEntries(ask?.ways ?? [])).toEqual({ OPEN: 'Opened', SHUT: 'Ask' });
            const own = (value: unknown) => ({ value, variable: null, isOwner: false });
            expect(ask?.actions.map(a => [a.name, Object.fromEntries(a.params)])).toEqual([
                [
                    'PlayerDataBoolTest',
                    {
                        gameObject: { value: null, variable: null, isOwner: true },
                        boolName: own('openedIt'),
                        isTrue: own('OPEN'),
                    },
                ],
                [
                    'ActivateGameObject',
                    {
                        gameObject: own({ file: 0, id: 1 }),
                        other: { value: { file: 0, id: 0 }, variable: 'Door', isOwner: false },
                        activate: own(true),
                        recursive: { value: false, variable: 'Is Told', isOwner: false },
                        times: own(-7),
                    },
                ],
            ]);
        },
    );

    it('stops at one that doesn’t end where its object does', () => {
        expect(() => read(stateMachine(MACHINE).i32(0))).toThrow('a door: 4 bytes left over');
    });
});
