import { expect, it } from 'vitest';
import { UnityGame } from './game-files.js';
import { FakeFolder, texture } from './game.fixtures.js';
import { CLASS } from './serialized-file.js';
import { readTexture } from './texture.js';

const DXT5 = 12;
/* more than are kept unpacked, one above the other */
const BLOCKS = 5000;

it('HK-45: a texture of more blocks than are kept unpacked reads the same, there and back', () => {
    const folder = new FakeFolder();
    /* each block one solid red, in five bits */
    const at = folder.stream(
        Uint8Array.from({ length: BLOCKS * 16 }, (_, i) =>
            i % 16 < 2 ? 255 : i % 16 === 9 ? (Math.floor(i / 16) % 32) << 3 : 0,
        ),
    );
    const id = folder.resources.object(CLASS.texture, texture([4, BLOCKS * 4], DXT5, at));
    const game = new UnityGame(folder.inputs());
    const sheet = readTexture(game, { file: game.file('resources.assets'), id });
    const out = new Uint8Array(4);
    const down = Array.from({ length: BLOCKS }, (_, n) => n);
    for (const block of [...down, ...down.reverse()]) {
        sheet.copyPixel(1, block * 4 + 2, out, 0);
        const red = block % 32;
        if (out[0] !== ((red << 3) | (red >> 2)) || out[3] !== 255)
            expect.fail(`block ${block} reads ${out.join(' ')}`);
    }
});
