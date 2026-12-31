import { type AssetOutput, type InputFile } from '@mabelguide/sdk';
import { wasmModule, type AssetExtractor } from '@mabelguide/sdk/plugin';
import { GAME_MANAGERS, UnityGame } from '../unity/game-files.js';
import { AREAS, type Area } from './areas.js';
import { readGameMap, type GameMap } from './game-map.js';
import { roomKey } from './hash.js';
import { buildItemPictures, RESOURCE_PIXELS } from './item-pictures.js';
import {
    areaById,
    buildAreaMap,
    buildWholeMap,
    areaSheet,
    planArea,
    roomsIn,
    wholeSheet,
    type Sheet,
    WHOLE_MAP_ID,
} from './map.js';
import { Drawings } from './map-pictures.js';
import { Textures } from '../unity/cut-sprite.js';
import { FloorPicture } from './floor-picture.js';
import type { CoveredPlan } from './room-drawing.js';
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
    private ownPainter: RoomPainter | undefined;
    private readonly plans = new Map<string, CoveredPlan[]>();
    private readonly hasRooms: boolean;

    constructor(inputs: readonly InputFile[]) {
        this.hasRooms = has(inputs, ROOM_PIXELS);
        this.game = new UnityGame(inputs);
        this.drawings = new Drawings(new Textures(this.game));
    }

    get gameMap(): GameMap {
        this.map ??= readGameMap(this.game);
        return this.map;
    }

    private get painter(): RoomPainter {
        this.ownPainter ??= new RoomPainter(this.game, wasmModule(MODULE));
        return this.ownPainter;
    }

    /** A map's picture, to be made as its rooms are read: null for a folder without their pixels. */
    floor(id: string, { paper, scale }: Sheet): FloorPicture | null {
        const { game, drawings } = this;
        if (!this.hasRooms) return null;
        return new FloorPicture({ game, drawings, painter: this.painter }, id, paper, scale);
    }

    buildRoom(scene: string): AssetOutput[] {
        const rooms = this.gameMap.rooms.filter(r => r.scene === scene);
        return buildRoomPictures(this.game, rooms, this.drawings, this.painter);
    }

    /** Kept: the same rooms are asked for by their area's map and by the whole one. */
    plan(area: Area, floor: FloorPicture | null): CoveredPlan[] {
        const rooms = roomsIn(this.gameMap, area);
        const plans = planArea(this.game, rooms, floor, this.plans.get(area.id));
        this.plans.set(area.id, plans);
        return plans;
    }
}

function buildArea(source: Source, area: Area): AssetOutput[] {
    const { gameMap: map, drawings } = source;
    const sheet = areaSheet(roomsIn(map, area));
    const floor = source.floor(area.id, sheet);
    const plans = source.plan(area, floor);
    const picture = floor?.finish();
    const { drawing, locations } = buildAreaMap(
        { plans, map, area },
        sheet.paper,
        drawings,
        picture?.shapes ?? null,
    );
    return [
        ...(picture ? [picture.image] : []),
        { kind: 'floorplan', id: area.id, drawing },
        ...locations.map(({ id, location }): AssetOutput => ({ kind: 'location', id, location })),
    ];
}

function buildWhole(source: Source): AssetOutput[] {
    const sheet = wholeSheet(AREAS.flatMap(area => roomsIn(source.gameMap, area)));
    const floor = source.floor(WHOLE_MAP_ID, sheet);
    const areas = AREAS.map(area => [area, source.plan(area, floor)] as const);
    const picture = floor?.finish();
    const { drawing, layer } = buildWholeMap(areas, sheet.paper, picture?.shapes ?? null);
    return [
        ...(picture ? [picture.image] : []),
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
