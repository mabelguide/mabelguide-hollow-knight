import { readFileSync } from 'node:fs';
import { GameManifestSchema } from '@mabelguide/sdk';
import { expect, it } from 'vitest';
import { AREAS } from './areas.js';
import { GAME_ID } from './game-id.js';

/* without this file the app has no map of a game to show, however many were built */
it('HK-01: names the areas for the app, before and after their maps are built', () => {
    const file = new URL(`../registry/games/${GAME_ID}/manifest.json`, import.meta.url);
    const { gameId, locations } = GameManifestSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(gameId).toBe(GAME_ID);
    const names = Object.fromEntries(Object.entries(locations).map(([id, l]) => [id, l.name]));
    expect(names).toMatchObject(Object.fromEntries(AREAS.map(a => [a.id, a.name])));
});
