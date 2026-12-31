import { type AssetOutput, type InputFile } from '@mabelguide/sdk';
import { wasmModule, type AssetExtractor } from '@mabelguide/sdk/plugin';
import { GAME_MANAGERS, UnityGame } from '../unity/game-files.js';
import { Scene } from '../unity/scene.js';
import { AREAS, type Area } from './areas.js';
import { coveredGround } from './covered-ground.js';
import { coversOf } from './covers.js';
import { firstLook } from './first-look.js';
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
import { MODULE, RoomPainter } from './room-paint.js';
import { buildRoomPictures, ROOM_PARTS } from './room-pictures.js';
import { ROOMS } from './rooms.js';

/** What is built from the player's own game folder: a map of each area, one of them all, and the
 * pictures in Items. */

export const PICTURES_ID = 'item-pictures';

/** The game's files opened once for all the parts one run builds. */
class Source {
    readonly game: UnityGame;
    readonly drawings: Drawings;
    private map: GameMap | undefined;
    private painter: RoomPainter | undefined;
    private readonly plans = new Map<string, RoomPlan[]>();

    constructor(inputs: readonly InputFile[]) {
        this.game = new UnityGame(inputs);
        this.drawings = new Drawings(new Textures(this.game));
    }

    get gameMap(): GameMap {
        this.map ??= readGameMap(this.game);
        return this.map;
    }

    buildRoom(scene: string): AssetOutput[] {
        this.painter ??= new RoomPainter(this.game, wasmModule(MODULE));
        const rooms = this.gameMap.rooms.filter(r => r.scene === scene);
        return buildRoomPictures(this.game, rooms, this.drawings, this.painter);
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
    const { game } = source;
    const covered = plans.map(plan => {
        const scene = new Scene(game.scene(plan.room.scene));
        const covers = coversOf(game, scene, firstLook(game, scene));
        return { ...plan, covered: coveredGround(plan, covers) };
    });
    const { drawing, locations } = buildAreaMap(covered, source.gameMap, area, source.drawings);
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

/* the pixels of the first scene's own pictures: a folder without them has none of the rest */
const ROOM_PIXELS = 'sharedassets0.assets.resS';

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
            const items = { id: PICTURES_ID, label: 'Pictures in Items' };
            const hasItems = has(inputs, RESOURCE_PIXELS);
            const hasRooms = has(inputs, ROOM_PIXELS);
            const rooms = ROOM_PARTS.map(({ id, label, locations }) => ({ id, label, locations }));
            return {
                /* the maps first: they are whole without the rest */
                assets: [...maps, ...(hasItems ? [items] : []), ...(hasRooms ? rooms : [])],
                notes: [
                    ...(hasItems ? [] : [`no pictures in Items: no ${RESOURCE_PIXELS} here`]),
                    ...(hasRooms ? [] : [`no pictures of the rooms: no ${ROOM_PIXELS} here`]),
                ],
            };
        },
        buildAsset: (id, inputs) => {
            const source = open(inputs);
            if (id === PICTURES_ID) return buildItemPictures(source.game);
            const part = ROOM_PARTS.find(p => p.id === id);
            if (part) return source.buildRoom(part.room.scene);
            return id === WHOLE_MAP_ID ? buildWhole(source) : buildArea(source, areaById(id));
        },
    };
}
