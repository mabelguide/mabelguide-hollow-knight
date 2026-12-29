import { type AssetOutput, type InputFile } from '@gameslate/sdk';
import type { AssetExtractor } from '@gameslate/sdk/plugin';
import { GAME_MANAGERS, UnityGame } from '../unity/game-files.js';
import { AREAS, type Area } from './areas.js';
import { readGameMap, type GameMap } from './game-map.js';
import { roomKey } from './hash.js';
import { buildItemPictures, RESOURCE_PIXELS } from './item-pictures.js';
import {
    areaById,
    buildAreaMap,
    buildWholeMap,
    paintArea,
    paintWhole,
    planArea,
    WHOLE_MAP_ID,
} from './map.js';
import { Drawings } from './map-pictures.js';
import { Textures, type Picture } from '../unity/cut-sprite.js';
import type { RoomPlan } from './room-drawing.js';
import { ROOMS } from './rooms.js';

/** What is built from the player's own game folder: a map of each area, one of them all, and the
 * pictures in Items. */

export const PICTURES_ID = 'item-pictures';

/** The game's files opened once for all the parts one run builds. */
class Source {
    readonly game: UnityGame;
    readonly drawings: Drawings;
    private map: GameMap | undefined;
    private readonly plans = new Map<string, RoomPlan[]>();

    constructor(inputs: readonly InputFile[]) {
        this.game = new UnityGame(inputs);
        this.drawings = new Drawings(this.game, new Textures(this.game));
    }

    get gameMap(): GameMap {
        this.map ??= readGameMap(this.game);
        return this.map;
    }

    plan(area: Area): RoomPlan[] {
        const held = this.plans.get(area.id) ?? planArea(this.game, this.gameMap, area);
        this.plans.set(area.id, held);
        return held;
    }
}

const painted = (id: string, picture: Picture): AssetOutput => ({
    kind: 'image',
    id,
    purpose: 'map',
    encoding: { format: 'webp', quality: 90 },
    ...picture,
});

function buildArea(source: Source, area: Area): AssetOutput[] {
    const plans = source.plan(area);
    const { drawing, locations } = buildAreaMap(plans, source.gameMap, area, source.drawings);
    return [
        painted(area.id, paintArea(plans, source.drawings)),
        { kind: 'floorplan', id: area.id, drawing },
        ...locations.map(({ id, location }): AssetOutput => ({ kind: 'location', id, location })),
    ];
}

function buildWhole(source: Source): AssetOutput[] {
    const areas = AREAS.map(area => [area, source.plan(area)] as const);
    const { drawing, layer } = buildWholeMap(areas, source.drawings);
    const plans = areas.flatMap(([, own]) => own);
    return [
        painted(WHOLE_MAP_ID, paintWhole(plans, source.drawings)),
        { kind: 'floorplan', id: WHOLE_MAP_ID, drawing },
        { kind: 'sharedLayers', id: WHOLE_MAP_ID, layers: [layer] },
    ];
}

const placesOf = (area: Area): string[] => [
    area.id,
    ...ROOMS.filter(r => r.area === area.id).map(r => roomKey(r.scene)),
];

const has = (inputs: readonly InputFile[], file: string) =>
    inputs.some(({ name }) => name.split('/').at(-1) === file);

export function hollowKnightExtractor(): AssetExtractor {
    let opened: { readonly files: string; readonly source: Source } | undefined;
    /* the core lists the same files anew for each part, and lets each be read only a few times over */
    const open = (inputs: readonly InputFile[]): Source => {
        const files = inputs.map(i => `${i.name}:${i.size}`).join('\n');
        if (opened?.files !== files) opened = { files, source: new Source(inputs) };
        return opened.source;
    };
    return {
        listAssets: inputs => {
            if (!has(inputs, GAME_MANAGERS))
                return { assets: [], notes: [`no ${GAME_MANAGERS} here`] };
            const maps = [
                ...AREAS.map(area => ({
                    id: area.id,
                    label: area.name,
                    locations: placesOf(area),
                })),
                { id: WHOLE_MAP_ID, label: 'Whole map' },
            ];
            return has(inputs, RESOURCE_PIXELS)
                ? { assets: [...maps, { id: PICTURES_ID, label: 'Pictures in Items' }], notes: [] }
                : { assets: maps, notes: [`no pictures in Items: no ${RESOURCE_PIXELS} here`] };
        },
        buildAsset: (id, inputs) => {
            const source = open(inputs);
            if (id === PICTURES_ID) return buildItemPictures(source.game);
            return id === WHOLE_MAP_ID ? buildWhole(source) : buildArea(source, areaById(id));
        },
    };
}
