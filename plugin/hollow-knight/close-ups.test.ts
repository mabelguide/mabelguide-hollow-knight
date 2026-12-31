import { evaluate, GameStateSchema, type AssetOutput, type LocationMeta } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { need } from '../unity/need.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { BROKEN_SET, roomBits, VISITED_SET, wallBit, wallBits } from './bits.js';
import { layerOf, onPaper } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { roomKey } from './hash.js';
import { pieceKey } from './map-pictures.js';
import { WHOLE_MAP_ID } from './map.js';
import { ROOM_PARTS } from './room-pictures.js';
import { PIECES, ROOMS } from './rooms.js';
import { wasmInputs } from './wasm.fixtures.js';
import {
    COVERED_X,
    fakeWorld,
    FLOOR,
    HEIGHT,
    SECRET_AT,
    WIDTH,
    type WorldOptions,
} from './world.fixtures.js';

/* HK-56 and HK-59, on a made-up world of two rooms an area. */

const CloseUpSchema = z.object({
    from: z.number(),
    cells: z.record(
        z.object({
            box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
            images: z.array(z.object({ id: z.string(), width: z.number(), height: z.number() })),
        }),
    ),
});
type Image = Extract<AssetOutput, { kind: 'image' }>;

const AREA = 'howling-cliffs';
const [ROOM, OTHER, PIECE] = ['Cliffs_01', 'Cliffs_02', 'Cliffs_01_b'];
const SCENERY = 'sharedassets0.assets.resS';

async function build(options: WorldOptions = {}) {
    const files = fakeWorld([], 0, options).files();
    const inputs = await wasmInputs(new Map([...files, [SCENERY, new Uint8Array(1)]]));
    const extractor = hollowKnightExtractor();
    const outputs = extractor.buildAsset(AREA, inputs);
    const places = new Map(
        outputs.flatMap(o => (o.kind === 'location' ? [[o.id, o.location] as const] : [])),
    );
    const closeUpIn = (place: LocationMeta | undefined) =>
        CloseUpSchema.parse(Reflect.get(layerOf(place), 'closeUp'));
    const parts = extractor
        .listAssets(inputs, 'folder')
        .assets.filter(a => a.id.startsWith(`rooms-${AREA}`));
    const images = new Map<string, Image>(
        parts
            .flatMap(({ id }) => extractor.buildAsset(id, inputs))
            .flatMap(o => (o.kind === 'image' ? [[o.id, o] as const] : [])),
    );
    const { from, cells } = closeUpIn(places.get(AREA));
    /** a cell's picture where a point of a room is on the map; null past its end */
    const inkAt = (cell: string, scene: string, at: Point): number[] | null => {
        const { box, images: named } = need(cells[cell], `no picture of ${cell}`);
        const { width, height, pixels } = need(images.get(named.at(-1)?.id ?? ''), 'not built');
        const [u, v] = onPaper(places.get(roomKey(scene)), at);
        const x = Math.floor(((u - box[0]) / box[2]) * width);
        const y = Math.floor(((v - box[1]) / box[3]) * height);
        const isIn = x >= 0 && y >= 0 && x < width && y < height;
        const first = (y * width + x) * 4;
        return isIn ? [...pixels.subarray(first, first + 4)] : null;
    };
    /** and how solid it is there */
    const alphaAt = (...at: Parameters<typeof inkAt>): number | null => inkAt(...at)?.[3] ?? null;
    return { places, closeUpIn, images, from, cells, alphaAt, inkAt };
}

const OPEN: Point = [30, FLOOR + 4];

describe('the rooms close up (HK-56)', () => {
    it('HK-56: every picture a map names is built, of the size it says, and no other is', async () => {
        const { places, closeUpIn, images, cells, from } = await build();
        const named = Object.values(cells).flatMap(c => c.images);
        expect(named.map(n => n.id).sort()).toEqual([...images.keys()].sort());
        for (const { id, width, height } of named)
            expect(images.get(id), id).toMatchObject({ width, height, purpose: 'map' });
        for (const { images: two } of Object.values(cells)) {
            expect(two).toHaveLength(2);
            expect((two[0]?.width ?? 0) * 2).toBe(two[1]?.width);
        }
        /* no longer than they need be: they are said again for every room */
        for (const { box } of Object.values((await build({ squeeze: 1.37 })).cells))
            for (const n of box) expect(`${n}`).toMatch(/^\d+(\.\d{1,2})?$/);
        /* a tap on a room's name goes to 2.1 times: past it */
        expect(from).toBeGreaterThan(1);
        expect(from).toBeLessThan(2.1);
        /* whichever room the player is in, the map says the same */
        for (const place of places.values()) expect(closeUpIn(place).cells).toEqual(cells);
    });

    it('HK-56: each lies where its room is on the outline', async () => {
        const { alphaAt } = await build();
        for (const scene of [ROOM, OTHER]) {
            const cell = roomKey(scene);
            expect(alphaAt(cell, scene, OPEN)).toBe(255);
            /* under the floor, and over the roof, past the rim */
            expect(alphaAt(cell, scene, [30, FLOOR - 2]) ?? 0).toBe(0);
            expect(alphaAt(cell, scene, [30, HEIGHT - 0.5]) ?? 0).toBe(0);
        }
    });

    it('HK-56: a room squeezed out of its shape on the game’s map keeps its flat drawing', async () => {
        const { cells } = await build({ squeeze: 12 });
        expect(cells).toEqual({});
        expect(Object.keys((await build({ squeeze: 2 })).cells)).toContain(roomKey(ROOM));
    });

    it('HK-56: the parts of the build have every room once, after the maps, by its area’s name', () => {
        const rooms = ROOM_PARTS.map(p => p.room.scene);
        expect([...rooms].sort()).toEqual(ROOMS.map(r => r.scene).sort());
        expect(new Set(ROOM_PARTS.map(p => p.id)).size).toBe(ROOM_PARTS.length);
        for (const { label, room } of ROOM_PARTS) {
            const area = need(
                AREAS.find(a => a.id === room.area),
                label,
            );
            expect(label).toContain(area.name);
        }
    });

    it('HK-57: a room with a picture packed in a way that isn’t read is refused, by its name', async () => {
        await expect(build({ packed: 10 })).rejects.toThrow(
            `${ROOM}: 1 pictures are packed in a way that isn't read`,
        );
        expect((await build({ packed: 4 })).images.size).toBeGreaterThan(0);
        /* one with no close picture says it here too: its small one is on the maps */
        await expect(build({ packed: 10, squeeze: 12 })).rejects.toThrow(ROOM);
    });

    it('HK-56: a room whose covers can’t be read has no picture and says why, and the rest of its area has', async () => {
        const files = fakeWorld([], 0, { cover: 'Curtain' }).files();
        const inputs = await wasmInputs(new Map([...files, [SCENERY, new Uint8Array(1)]]));
        const extractor = hollowKnightExtractor();
        const place = extractor
            .buildAsset(AREA, inputs)
            .flatMap(o => (o.kind === 'location' && o.id === AREA ? [o.location] : []));
        const { closeUp, secretWhen } = layerOf(place[0]);
        const { cells } = CloseUpSchema.parse(closeUp);
        const own = roomKey(ROOM);
        expect(Object.keys(cells)).toContain(roomKey(OTHER));
        expect(Object.keys(cells).filter(c => c.startsWith(own))).toEqual([]);
        /* its outline is there as ever, and its hidden place held back */
        expect(Object.keys(secretWhen ?? {})).toContain(`${own}-0`);
        const partOf = (scene: string) =>
            need(
                ROOM_PARTS.find(p => p.room.scene === scene),
                scene,
            ).id;
        expect(() => extractor.buildAsset(partOf(ROOM), inputs)).toThrow(/Curtain isn't read/);
        expect(extractor.buildAsset(partOf(OTHER), inputs).length).toBeGreaterThan(0);
    });

    it('HK-56: a folder without the files the rooms are drawn from has its maps, and says so', () => {
        const extractor = hollowKnightExtractor();
        const { assets, notes } = extractor.listAssets(fakeWorld().inputs(), 'folder');
        expect(assets.map(a => a.id)).toContain(WHOLE_MAP_ID);
        expect(assets.filter(a => a.id.startsWith('rooms-'))).toEqual([]);
        expect(notes).toEqual([expect.stringContaining('no pictures of the rooms')]);
    });
});

describe('what a picture gives away (HK-59)', () => {
    it('HK-59: a hidden place is in no picture but its own', async () => {
        const { alphaAt, cells } = await build();
        const own = `${roomKey(ROOM)}-0`;
        expect(Object.keys(cells)).toContain(own);
        expect(alphaAt(own, ROOM, SECRET_AT)).toBe(255);
        expect(alphaAt(roomKey(ROOM), ROOM, SECRET_AT) ?? 0).toBe(0);
        expect(alphaAt(own, ROOM, OPEN) ?? 0).toBe(0);
    });

    it('HK-59: a part the game’s map waits to draw is in its own, and not in its room’s', async () => {
        const { alphaAt } = await build({ piece: PIECE });
        const [left, right]: [Point, Point] = [
            [WIDTH * 0.3, FLOOR + 4],
            [WIDTH * 0.62, FLOOR + 4],
        ];
        expect(alphaAt(roomKey(ROOM), ROOM, left)).toBe(255);
        expect(alphaAt(roomKey(ROOM), ROOM, right) ?? 0).toBe(0);
        /* nor in the rim just past the end of the room's own, which starts at its middle */
        expect(alphaAt(roomKey(ROOM), ROOM, [WIDTH / 2 + 0.6, FLOOR + 4])).toBe(0);
        expect(alphaAt(pieceKey(PIECE), ROOM, right)).toBe(255);
        expect(alphaAt(pieceKey(PIECE), ROOM, left) ?? 0).toBe(0);
    });

    it('HK-59: a hidden place keeps its own in a room the game’s map draws in parts', async () => {
        const { alphaAt } = await build({ piece: PIECE });
        expect(alphaAt(`${roomKey(ROOM)}-0`, ROOM, SECRET_AT)).toBe(255);
        for (const cell of [roomKey(ROOM), pieceKey(PIECE)])
            expect(alphaAt(cell, ROOM, SECRET_AT) ?? 0, cell).toBe(0);
    });

    it.each([undefined, PIECE])(
        'HK-59: a place the game keeps covered is in no picture but its own, which shows once the save has it uncovered (%s)',
        async piece => {
            const cover = 'Secret Mask';
            const { alphaAt, inkAt, places } = await build({ cover, piece });
            const own = `${roomKey(ROOM)}-c0`;
            const around = piece === undefined ? roomKey(ROOM) : pieceKey(piece);
            const covered: Point = [COVERED_X + 4, FLOOR + 3];
            expect(alphaAt(own, ROOM, covered)).toBe(255);
            for (const cell of [roomKey(ROOM), around, `${roomKey(ROOM)}-0`])
                expect(alphaAt(cell, ROOM, covered) ?? 0, cell).toBe(0);
            /* where the dark ended, the two meet: no gap, no line, no more of the one in the other */
            const ground = inkAt(own, ROOM, covered);
            for (let x = COVERED_X - 1; x < COVERED_X + 1; x += 1 / 32) {
                const both = [around, own].map(c => inkAt(c, ROOM, [x, FLOOR + 3]));
                const solid = both.filter(ink => ink?.[3] === 255);
                expect(solid.length, `${x}`).toBeGreaterThan(0);
                for (const ink of solid) expect(ink, `${x}`).toEqual(ground);
            }
            expect(alphaAt(around, ROOM, [COVERED_X + 0.3, FLOOR + 3])).toBe(0);

            const { secretWhen } = layerOf(places.get(AREA));
            const when = need(secretWhen?.[own], 'not held back');
            const now = (scenes: string[], lifted: string[]) =>
                evaluate(
                    when,
                    GameStateSchema.parse({
                        phase: 'in_stage',
                        provenance: { source: 'ram', asOf: 0 },
                        locationId: roomKey(ROOM),
                        position: null,
                        objectives: {},
                        flags: {},
                        flagSets: {
                            [VISITED_SET]: roomBits(scenes),
                            [BROKEN_SET]: wallBits(lifted.map(name => wallBit(ROOM, name))),
                        },
                    }),
                );
            expect(now([ROOM], [])).toBe('unmet');
            expect(now([ROOM], ['Secret Mask (1)'])).toBe('unmet');
            expect(now([OTHER], [cover])).toBe('unmet');
            expect(now([ROOM], [cover])).toBe('met');
        },
    );

    it('HK-59: no name on the page says what is in a room', async () => {
        const { cells, images } = await build({ piece: PIECE });
        const said = JSON.stringify([
            cells,
            [...images.keys()],
            ROOM_PARTS.map(p => [p.id, p.label]),
        ]);
        for (const { scene } of ROOMS.filter(r => r.scene.includes('_')))
            expect(said).not.toContain(scene);
        for (const { name } of PIECES) expect(said).not.toContain(name);
    });
});
