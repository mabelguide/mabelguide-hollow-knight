import fs from 'node:fs';
import path from 'node:path';
import {
    isValidAssetOutput,
    MIN_ICON_CONTRAST,
    slotIconContrast,
    type AssetOutput,
    type InputFile,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { FakeFolder } from '../unity/game.fixtures.js';
import { hollowKnightExtractor, PICTURES_ID } from './extractor.js';
import { RESOURCE_PIXELS } from './item-pictures.js';
import { CHARMS, ITEMS } from './items.js';
import { pack } from './pack.js';
import { addPictures, NAMED, redOf } from './pictures.fixtures.js';
import { PICTURED } from './pictures.js';
import { fakeWorld } from './world.fixtures.js';

const build = (inputs: InputFile[]) => hollowKnightExtractor().buildAsset(PICTURES_ID, inputs);

function folderWith(names?: string[]): InputFile[] {
    const folder = new FakeFolder();
    addPictures(folder, names);
    return folder.inputs();
}

describe('the pictures in Items (HK-34)', () => {
    const built = build(folderWith());
    const redIn = (output: AssetOutput) => (output.kind === 'image' ? output.pixels[0] : null);

    it('HK-34: each thing has its own: a charm by its number, the rest by name', () => {
        const numbers = new Map(CHARMS.map(({ id, n }) => [id, n]));
        const expected = ITEMS.flatMap(({ id, icon }) =>
            icon === undefined ? [] : [[id, redOf(PICTURED.get(id) ?? numbers.get(id) ?? -1)]],
        );
        expect(built.map(o => [o.id, redIn(o)])).toEqual(expected);
        expect(built.filter(o => !isValidAssetOutput(o))).toEqual([]);
    });

    it('HK-34: all are of one kind of file, as the core asks of a game', () => {
        const kinds = built.map(o => o.kind === 'image' && [o.purpose, o.encoding]);
        expect(new Set(kinds.map(k => JSON.stringify(k)))).toEqual(
            new Set([JSON.stringify(['icon', { format: 'webp', lossless: true }])]),
        );
    });

    it('HK-35: three things go by name alone', () => {
        const bare = ITEMS.filter(i => i.icon === undefined).map(i => i.id);
        expect(bare).toEqual(['hunters_journal', 'godtuner', 'essence']);
        /* and nothing is drawn for a thing that isn't in Items */
        const ids = new Set(ITEMS.map(i => i.id));
        expect([...PICTURED.keys()].filter(id => !ids.has(id))).toEqual([]);
    });

    it('a picture the game no longer has, or has twice, stops the build and is named', () => {
        const [first = ''] = NAMED;
        expect(() => build(folderWith(NAMED.slice(1)))).toThrow(first);
        expect(() => build(folderWith([...NAMED, first]))).toThrow(first);
    });
});

it('HK-35: without the file of its pixels the maps are still built, and it is said why', () => {
    const inputs = fakeWorld()
        .inputs()
        .filter(f => !f.name.endsWith(RESOURCE_PIXELS));
    const { assets, notes } = hollowKnightExtractor().listAssets(inputs, 'folder');
    expect(assets.length).toBeGreaterThan(1);
    expect(assets.map(a => a.id)).not.toContain(PICTURES_ID);
    expect(notes.join()).toContain(RESOURCE_PIXELS);
});

/* The real pictures on the slots they are drawn on: your own copy of the game, as every-room.test.ts
 * reads it. */
const GAME = process.env['HOLLOW_KNIGHT_GAME'];
describe.skipIf(!GAME)('the real pictures', () => {
    it('HK-34: stand out from the slots behind them', () => {
        const dir = path.join(GAME ?? '', 'hollow_knight_Data');
        const files = ['globalgamemanagers', 'globalgamemanagers.assets', 'resources.assets'];
        const inputs = [...files, RESOURCE_PIXELS].map((name): InputFile => {
            const fd = fs.openSync(path.join(dir, name), 'r');
            const read = (offset: number, length: number) => {
                const bytes = new Uint8Array(length);
                fs.readSync(fd, bytes, 0, length, offset);
                return bytes;
            };
            return { name, size: fs.fstatSync(fd).size, read };
        });
        const pictures = build(inputs).flatMap(o => (o.kind === 'image' ? [o] : []));
        expect(pictures).toHaveLength(ITEMS.filter(i => i.icon !== undefined).length);
        const bright = pictures.map(p => luminanceOf(p.pixels));
        const mean = bright.reduce((sum, l) => sum + l, 0) / bright.length;
        expect(slotIconContrast(pack.theme ?? {}, mean)).toBeGreaterThan(MIN_ICON_CONTRAST);
    });
});

/** WCAG's, over the pixels that aren't see-through. */
function luminanceOf(pixels: Uint8Array): number {
    const linear = (value: number) =>
        value <= 10 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
    let [sum, count] = [0, 0];
    for (let i = 0; i < pixels.length; i += 4) {
        const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray(i, i + 4);
        if (a < 200) continue;
        sum += 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
        count++;
    }
    return sum / count;
}
