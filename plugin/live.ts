import type { PluginModule } from '@mabelguide/sdk/plugin';
import { pack } from './hollow-knight/pack.js';
import { source } from './hollow-knight/source.js';

const plugin: PluginModule = { id: 'hollow-knight', packs: [pack], sources: [source] };
export default plugin;
