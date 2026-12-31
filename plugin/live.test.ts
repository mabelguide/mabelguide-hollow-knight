import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    checkCatalogue,
    GameManifestSchema,
    progressCountProblems,
    spoilerProblems,
    type GamePack,
    type GameState,
} from '@mabelguide/sdk';
import { buildPlugin } from '@mabelguide/sdk/build';
import { inspectPlugin, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import { unreadConditions } from '@mabelguide/sdk/testing';
import { expect, it } from 'vitest';
import { FakeGame, VITALS } from './hollow-knight/running.fixtures.js';

/*
 * Building the bundle and loading it in QuickJS took 4.1-4.4 s for mabelguide-n64 at a load average
 * of 30-50, and ran past vitest's 5 s default twice at about 27 (2026-12-06): this test gets room
 * for its own work, not a raised global default.
 */
const BUILD_AND_SANDBOX_TIMEOUT_MS = 30_000;
/*
 * A clock that never moves: this test isn't about the sandbox's time budgets, and on the real
 * clock a first poll slow on a loaded machine was cut off as over its 250 ms budget (2026-12-18).
 * The core holds each budget with its own test. Your guest here must end by itself.
 */
const stillClock = (): number => 0;

/*
 * What a game's conditions ask, its places' too, that this state doesn't say (sdk 0.60.0). Such a
 * condition is `unknown`, not "no": a row reads "not tracked" for good, a pin meant to go stays,
 * and nothing else reports it. What only another moment sends goes in `sentElsewhere`, each with
 * its test there.
 */
function unread(packs: readonly GamePack[], id: string, state: GameState | null | undefined) {
    const pack = packs.find(p => p.id === id);
    if (!pack || state?.phase !== 'in_stage') throw new Error(`no pack, or no state in play: ${id}`);
    const file = path.join(__dirname, 'registry/games', id, 'manifest.json');
    /* a game with no places of its own has no such file */
    const { locations: places, sharedLayers = [] } = fs.existsSync(file)
        ? GameManifestSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
        : { locations: {} };
    return unreadConditions(pack.catalogue, state, { places, sharedLayers });
}

/* The plugin as the core runs it: built, checked and loaded in the core's own sandbox. */
it(
    'reads a game being played in the sandbox',
    async () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hollow-knight-'));
        await buildPlugin({
            srcDir: path.resolve(__dirname),
            outDir: out,
            testedWith: ['test'],
        });
        const read = readPluginManifest(out);
        if ('problem' in read) throw new Error(read.problem);
        const plugin = inspectPlugin(await loadQuickJs(), out, read.manifest, {
            coreVersion: 'test',
            log: () => {},
            now: stillClock,
        });
        if (typeof plugin === 'string') throw new Error(plugin);
        /* the grubs' count is sent from the first one freed (HK-33) */
        const game = new FakeGame({ grubs: ['Crossroads_05'] });
        const session = plugin.live.sources[0]?.createSession(game.memory);
        /* the first looks its classes up */
        session?.poll();
        const state = session?.poll();
        expect(state?.counters?.geo).toBe(VITALS.geo);
        expect(unread(plugin.live.packs, 'hollow-knight', state)).toEqual([]);
        /* the maps built on the player's PC ask these sets too, and aren't here to be asked */
        const { flagSets = {} } = state ?? {};
        const played = plugin.live.packs.find(p => p.id === 'hollow-knight');
        expect(played?.catalogue.flagSets.filter(s => !(s in flagSets))).toEqual([]);
        /* the pack contract: every condition, slot and counter names something the catalogue has */
        for (const pack of plugin.live.packs) expect(checkCatalogue(pack.catalogue)).toEqual([]);
        /* always-drawn text (a chip, a title) names nothing the pack gates with revealWhen: the
         * core's spoiler level would hold the gated thing back and the text would give it away */
        for (const pack of plugin.live.packs) expect(spoilerProblems(pack.catalogue)).toEqual([]);
        /* design rule 12: a count toward a whole opens the checklist of what's left */
        for (const pack of plugin.live.packs)
            expect(progressCountProblems(pack.catalogue)).toEqual([]);
    },
    BUILD_AND_SANDBOX_TIMEOUT_MS,
);
