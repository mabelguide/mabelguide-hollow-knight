import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPlugin } from '@mabelguide/sdk/build';
import { AssetSandbox, InputSet, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import { expect, it } from 'vitest';
import { AREAS } from './hollow-knight/areas.js';
import { PICTURES_ID } from './hollow-knight/extractor.js';
import { GAME_ID } from './hollow-knight/game-id.js';
import { WHOLE_MAP_ID } from './hollow-knight/map.js';
import { ROOM_PARTS } from './hollow-knight/room-pictures.js';
import { fakeWorld } from './hollow-knight/world.fixtures.js';

/* Building the bundle and starting the sandbox ran past vitest's 5 s default under load in
 * mabelguide-n64 (2026-12-06): this test gets room for its own work. */
const BUILD_AND_SANDBOX_TIMEOUT_MS = 60_000;
/* A clock that never moves: this test isn't about the sandbox's time budgets. */
const stillClock = (): number => 0;

/* The extractor as the core runs it: bundled, in the asset sandbox, reading files by range. */
it(
    'lists and builds the maps and pictures in the sandbox from the files on disk',
    async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hollow-knight-assets-'));
        await buildPlugin({ srcDir: path.resolve(__dirname), outDir: out, testedWith: ['test'] });
        const read = readPluginManifest(out);
        if ('problem' in read) throw new Error(read.problem);
        const assetsFile = read.manifest.assets?.file;
        if (assetsFile === undefined) throw new Error('the build made no assets bundle');

        const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollow-knight-files-'));
        /* a file the rooms' pictures are told to be possible by; the made-up rooms draw nothing from it */
        const files = fakeWorld().files().set('sharedassets0.assets.resS', new Uint8Array(1));
        const paths = [...files].map(([name, bytes]) => {
            const file = path.join(gameDir, name);
            fs.writeFileSync(file, bytes);
            return file;
        });
        const inputs = new InputSet(paths, gameDir);
        const sandbox = new AssetSandbox(await loadQuickJs(), {
            name: 'hollow-knight',
            code: fs.readFileSync(path.join(out, assetsFile), 'utf8'),
            inputs,
            log: () => {},
            now: stillClock,
            wasm: (read.manifest.wasm ?? []).map(({ file }) => ({
                file,
                bytes: fs.readFileSync(path.join(out, file)),
            })),
        });
        try {
            expect(sandbox.games()).toEqual([GAME_ID]);
            expect(sandbox.list(GAME_ID, 'folder').assets.map(a => a.id)).toEqual([
                ...AREAS.map(a => a.id),
                WHOLE_MAP_ID,
                PICTURES_ID,
                ...ROOM_PARTS.map(p => p.id),
            ]);
            const { outputs } = sandbox.build(GAME_ID, WHOLE_MAP_ID);
            expect(outputs.map(o => o.kind)).toEqual(['image', 'floorplan', 'sharedLayers']);
            const pictures = sandbox.build(GAME_ID, PICTURES_ID).outputs;
            expect(new Set(pictures.map(o => o.kind))).toEqual(new Set(['image']));
            /* two sizes of one room, by the plugin's WebAssembly; the area's other rooms aren't there */
            const rooms = sandbox.build(GAME_ID, ROOM_PARTS[0]?.id ?? '').outputs;
            expect(rooms.map(o => o.kind)).toEqual(Array.from(rooms, () => 'image'));
            expect(rooms.length).toBeGreaterThanOrEqual(2);
        } finally {
            sandbox.dispose();
            inputs.close();
        }
    },
    BUILD_AND_SANDBOX_TIMEOUT_MS,
);
