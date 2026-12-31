import {
    cellViewFor,
    GameStateSchema,
    type AssetOutput,
    type GameState,
    type LocationMeta,
    type MapLayer,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { Picture } from '../unity/cut-sprite.js';
import { need } from '../unity/need.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
import {
    BROKEN_SET,
    reachedBits,
    REACHED_SET,
    roomBits,
    VISITED_KNOWN,
    VISITED_SET,
    wallBit,
    wallBits,
} from './bits.js';
import { layerOf, onPaper, readDrawing } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { roomKey } from './hash.js';
import { pieceKey } from './map-pictures.js';
import { WHOLE_MAP_ID } from './map.js';
import { ROOM_PARTS } from './room-pictures.js';
import { PIECES } from './rooms.js';
import { wasmInputs } from './wasm.fixtures.js';
import {
    COVERED_X,
    fakeWorld,
    FLOOR,
    HEIGHT,
    SCALE,
    SECRET_AT,
    SECRET_WALL,
    WIDTH,
    type WorldOptions,
} from './world.fixtures.js';

/* HK-45, HK-47, HK-49 and HK-59, on a made-up world of two rooms an area: what the app draws of a whole
 * map's picture, which it cuts to the shapes of the cells the player may see. */

const [ROOM, OTHER, PIECE] = ['Cliffs_01', 'Cliffs_02', 'Cliffs_01_b'];
const AREA = 'howling-cliffs';
const SCENERY = 'sharedassets0.assets.resS';
const COVER = 'Secret Mask';

type Of<K extends AssetOutput['kind']> = Extract<AssetOutput, { kind: K }>;
const only = <K extends AssetOutput['kind']>(outputs: readonly AssetOutput[], kind: K) =>
    outputs.flatMap(o => (o.kind === kind ? [o as Of<K>] : []));

/** The colour of a picture at a point of it, 0 to 1 across and down, and how solid. */
function pixelOf({ width, height, pixels }: Picture, [x, y]: Point): number[] {
    const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
    return [...pixels.slice(at, at + 4)];
}

async function build(options: WorldOptions = {}) {
    const files = fakeWorld([], 0, options).files();
    const inputs = await wasmInputs(new Map([...files, [SCENERY, new Uint8Array(1)]]));
    const extractor = hollowKnightExtractor();
    const area = extractor.buildAsset(AREA, inputs);
    const places = new Map(only(area, 'location').map(o => [o.id, o.location]));
    const readMap = (outputs: readonly AssetOutput[], layer: MapLayer) => {
        const { drawing } = need(only(outputs, 'floorplan')[0], 'no drawing');
        const areas = need(
            drawing.layers.find(l => l.cellAreas),
            'no areas',
        );
        const [image, second] = only(outputs, 'image');
        expect(second).toBeUndefined();
        /* read as shapes that are drawn */
        const { cellsAt } = readDrawing({ ...drawing, layers: [{ ...areas, fill: '#000000' }] });
        return { image: need(image, 'no picture'), drawing, layer, cellsAt, areas };
    };
    const areaMap = readMap(area, layerOf(places.get(AREA)));
    /* where a point of a room is on the area's own paper, then on the whole map's */
    const toWhole = (whole: MapLayer, at: Point): Point => {
        const [a, , c, , e, f] = layerOf(places.get(AREA)).affine;
        const [wa, , wc, , we, wf] = whole.affine;
        return [((at[0] - c) / a) * wa + wc, ((at[1] - f) / e) * we + wf];
    };
    const wholeMap = () => {
        const outputs = extractor.buildAsset(WHOLE_MAP_ID, inputs);
        const [layer] = only(outputs, 'sharedLayers')[0]?.layers ?? [];
        return readMap(outputs, need(layer, 'no whole map'));
    };
    const placeOf = (scene: string): LocationMeta | undefined => places.get(roomKey(scene));
    /** what is drawn there for such a player: null for nothing */
    const drawnOn =
        (map: ReturnType<typeof readMap>, toPaper = (at: Point) => at) =>
        (now: GameState, scene: string, at: Point): number[] | null => {
            const { image, drawing, layer, cellsAt } = map;
            const [u, v] = toPaper(onPaper(placeOf(scene), at));
            const view = cellViewFor(layer, now, 'left');
            if (!cellsAt([u, v]).some(cell => view(cell) === 'shown')) return null;
            const ink = pixelOf(image, [u / drawing.width, v / drawing.height]);
            return ink[3] === 0 ? null : ink;
        };
    const closeUp = (scene: string) =>
        only(
            extractor.buildAsset(
                need(
                    ROOM_PARTS.find(p => p.room.scene === scene),
                    scene,
                ).id,
                inputs,
            ),
            'image',
        );
    const whole = () => {
        const map = wholeMap();
        return { map, drawn: drawnOn(map, at => toWhole(map.layer, at)) };
    };
    return { places, area: { map: areaMap, drawn: drawnOn(areaMap) }, whole, closeUp };
}

const been = (scenes: readonly string[], gone: readonly string[] = []): GameState =>
    GameStateSchema.parse({
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'x',
        position: null,
        objectives: {},
        flags: { [VISITED_KNOWN]: true },
        flagSets: {
            [VISITED_SET]: roomBits([...scenes]),
            [REACHED_SET]: reachedBits(scenes.filter(s => !PIECES.some(p => p.name === s))),
            [BROKEN_SET]: wallBits(gone.map(name => wallBit(ROOM, name))),
        },
    });

const OPEN: Point = [30, FLOOR + 5];
const COVERED: Point = [COVERED_X + 4, FLOOR + 3];
const PLANT: Point = [30, FLOOR + 2];

describe('a whole map’s picture (HK-45)', () => {
    it('HK-45: one of each area and of the Whole map, of the shape of its outline, each room where it lies', async () => {
        const { area, whole } = await build();
        for (const { map, drawn } of [area, whole()]) {
            const { image, drawing } = map;
            expect(image.purpose).toBe('map');
            expect(image.width / image.height).toBeCloseTo(drawing.width / drawing.height, 1);
            for (const scene of [ROOM, OTHER]) {
                expect(drawn(been([ROOM, OTHER]), scene, OPEN)?.[3]).toBe(255);
                /* under the floor, and over the roof, past the rim */
                expect(drawn(been([ROOM, OTHER]), scene, [30, FLOOR - 2])).toBeNull();
                expect(drawn(been([ROOM, OTHER]), scene, [30, HEIGHT - 0.5])).toBeNull();
            }
        }
    });

    it('HK-45: it is the room as it is close up, in the same colours: nothing jumps as that comes in', async () => {
        const { area, whole, closeUp, places } = await build({ packed: 4 });
        const full = need(
            closeUp(ROOM).find(i => i.id === `room-${roomKey(ROOM)}`),
            'no close up',
        );
        const all = [area.drawn, whole().drawn];
        const colours = [OPEN, PLANT].map(([x, y]) => {
            const { closeUp: close } = area.map.layer;
            const { box } = need(close?.cells[roomKey(ROOM)], 'no box');
            const [u, v] = onPaper(places.get(roomKey(ROOM)), [x, y]);
            return pixelOf(full, [(u - box[0]) / box[2], (v - box[1]) / box[3]]);
        });
        expect(colours[0]).not.toEqual(colours[1]);
        [OPEN, PLANT].forEach((at, n) => {
            for (const drawn of all) {
                const ink = need(drawn(been([ROOM]), ROOM, at), 'nothing there');
                ink.forEach((v, k) => expect(v).toBeCloseTo(colours[n]?.[k] ?? -1, -1));
            }
        });
    });

    it('HK-45: a folder without the files the rooms are drawn from has its outlines and no picture', () => {
        const extractor = hollowKnightExtractor();
        for (const id of [AREA, WHOLE_MAP_ID]) {
            const outputs = extractor.buildAsset(id, fakeWorld().inputs());
            expect(only(outputs, 'image')).toEqual([]);
            const { layers } = need(only(outputs, 'floorplan')[0], id).drawing;
            expect(layers.length).toBeGreaterThan(0);
            expect(layers.filter(l => l.cellAreas)).toEqual([]);
            for (const { location } of only(outputs, 'location'))
                expect(layerOf(location)).not.toHaveProperty('closeUp');
        }
    });

    it('HK-45, HK-56: a room squeezed out of its shape on the game’s map is there small, and not close up', async () => {
        const { area, closeUp } = await build({ squeeze: 12 });
        expect(area.drawn(been([ROOM]), ROOM, OPEN)?.[3]).toBe(255);
        expect(closeUp(ROOM)).toEqual([]);
    });

    it('HK-49: every map opens on its picture, whichever room the player is in', async () => {
        const { places, whole } = await build();
        for (const place of places.values()) expect(layerOf(place)).not.toHaveProperty('opensAs');
        expect(whole().map.layer).not.toHaveProperty('opensAs');
        expect(AREAS.length).toBeGreaterThan(0);
    });
});

describe('what a whole map’s picture gives away (HK-59)', () => {
    /* what shows a place, and where it is: the marks the close pictures are held to */
    const [LEFT, RIGHT]: [Point, Point] = [
        [WIDTH * 0.3, FLOOR + 5],
        [WIDTH * 0.62, FLOOR + 5],
    ];
    it.each([
        ['a room not visited', {}, been([OTHER]), been([ROOM]), OPEN],
        ['a hidden place', {}, been([ROOM]), been([ROOM], [SECRET_WALL]), SECRET_AT],
        ['a part of a room', { piece: PIECE }, been([ROOM]), been([ROOM, PIECE]), RIGHT],
        ['a covered place', { cover: COVER }, been([ROOM]), been([ROOM], [COVER]), COVERED],
        [
            'a covered place of a part',
            { cover: COVER, piece: PIECE },
            been([ROOM, PIECE]),
            been([ROOM, PIECE], [COVER]),
            COVERED,
        ],
    ] as const)(
        'HK-59: %s is nothing at all until it is found, on its area’s map and on the whole one',
        async (_, options, before, after, at) => {
            const { area, whole } = await build(options);
            for (const { drawn } of [area, whole()]) {
                expect(drawn(before, ROOM, at)).toBeNull();
                expect(drawn(after, ROOM, at)?.[3]).toBe(255);
            }
        },
    );

    it('HK-47: nor is there a grey over a part of a room, which would say something is there', async () => {
        const { area, places } = await build({ piece: PIECE });
        const cells = area.map.cellsAt(onPaper(places.get(roomKey(ROOM)), RIGHT));
        expect(cells).toEqual([pieceKey(PIECE)]);
        expect(cellViewFor(area.map.layer, been([]), 'left')(cells[0] ?? '')).toBe('withheld');
        expect(area.drawn(been([ROOM]), ROOM, LEFT)?.[3]).toBe(255);
        const page = JSON.stringify([...places, area.map.drawing]);
        for (const { name } of PIECES) expect(page).not.toContain(name);
    });

    it('HK-59: where two rooms lie over each other, one shown brings nothing of the other with it', async () => {
        const over = 1.2;
        const { area, whole } = await build({ over });
        /* the first room’s right end is under the second’s left */
        const under = (x: number): Point => [WIDTH - over / SCALE + x, FLOOR + 5];
        for (const { drawn } of [area, whole()]) {
            const [first, second, both] = [been([ROOM]), been([OTHER]), been([ROOM, OTHER])];
            const inside = [3, 5, 7, 9].map(under);
            expect(inside.map(at => drawn(first, ROOM, at))).toEqual(inside.map(() => null));
            for (const at of inside) {
                expect(drawn(second, ROOM, at)?.[3]).toBe(255);
                expect(drawn(both, ROOM, at)).toEqual(drawn(second, ROOM, at));
            }
            expect(drawn(first, ROOM, under(-4))?.[3]).toBe(255);
            /* a bare line between them: a shape's line is true only to about a pixel */
            const border = Array.from({ length: 192 }, (_, n) => under(n / 32 - 3));
            expect(border.some(at => drawn(both, ROOM, at) === null)).toBe(true);
        }
    });

    it('HK-59: a place and the room it opens onto meet with no gap once both are found', async () => {
        /* the Whole map is so small that the two meet inside a pixel */
        const { area, whole } = await build({ cover: COVER });
        const now = been([ROOM], [COVER]);
        for (const { drawn } of [area, whole()])
            for (let x = COVERED_X - 3; x < COVERED_X + 3; x += 1 / 32)
                expect(drawn(now, ROOM, [x, FLOOR + 3])?.[3], `${x}`).toBeGreaterThan(250);
    });

    it('HK-56: a room whose covers can’t be read shows nothing, and the rest of its area shows', async () => {
        const { area } = await build({ cover: 'Curtain' });
        expect(area.drawn(been([ROOM, OTHER]), ROOM, OPEN)).toBeNull();
        expect(area.drawn(been([ROOM, OTHER]), OTHER, OPEN)?.[3]).toBe(255);
    });
});
