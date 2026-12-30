import type { PluginAssetsModule } from '@mabelguide/sdk/plugin';
import { hollowKnightExtractor } from './hollow-knight/extractor.js';
import { GAME_ID } from './hollow-knight/game-id.js';

const assets: PluginAssetsModule = {
    id: 'hollow-knight',
    extractors: new Map([[GAME_ID, hollowKnightExtractor]]),
};
export default assets;
