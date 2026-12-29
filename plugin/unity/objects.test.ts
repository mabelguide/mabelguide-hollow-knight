import { describe, expect, it } from 'vitest';
import { FakeMemory } from './memory.fixtures.js';
import { LIST, LIST_CLASS, Objects, Unread } from './objects.js';

const MOST = 40;
const fake = () => new FakeMemory({ [LIST]: LIST_CLASS }, 'x');

describe('texts', () => {
    const game = fake();
    const objects = new Objects(game.memory, game.found);
    const wrong = game.text('RE01');
    game.setLength(wrong, -1);

    it.each<[string, bigint, string | null]>([
        ['a short one with more after it', game.text('RE01'), 'RE01'],
        ['a short one, the last thing in memory', game.text('RE02', true), 'RE02'],
        ['one longer than the piece read first', game.text('R'.repeat(MOST)), 'R'.repeat(MOST)],
        ['an empty one', game.text(''), ''],
        ['letters past the first 256', game.text('Peña ☩'), 'Peña ☩'],
        ['one longer than asked for', game.text('R'.repeat(MOST + 1)), null],
        ['one of a length below nothing', wrong, null],
        ['no string', 0n, null],
    ])('%s', (_, at, text) => {
        /* beside another, so each is read from its own place */
        const other = game.text('QI20');
        expect(objects.texts([other, at, other], MOST)).toEqual(['QI20', text, 'QI20']);
    });
});

it.each([-1, 11])('a list of %i is a misread', size => {
    const game = fake();
    const list = game.object(LIST, { _size: size });
    const objects = new Objects(game.memory, game.found);
    expect(() => objects.held(list, 10)).toThrow(Unread);
});

it('an array of points gives its first, and one of none is a misread', () => {
    const game = fake();
    const objects = new Objects(game.memory, game.found);
    expect(objects.firstPoint(game.points([1.5, -2], [3, 4]))).toEqual([1.5, -2]);
    expect(() => objects.firstPoint(game.points())).toThrow(Unread);
});
