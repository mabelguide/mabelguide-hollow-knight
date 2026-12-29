import {
    cellViewFor,
    luminance,
    type AssetOutput,
    type GameState,
    type LocationMeta,
} from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { Picture } from '../unity/cut-sprite.js';
import { need } from '../unity/need.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { reachedBits, REACHED_SET, roomBits, VISITED_KNOWN, VISITED_SET } from './bits.js';
import { AREA_COLOURS, drawingColours } from './colours.js';
import { layerOf, onPaper, readDrawing } from './drawing.fixtures.js';
import { hollowKnightExtractor } from './extractor.js';
import { roomKey } from './hash.js';
import { pieceKey } from './map-pictures.js';
import { WHOLE_MAP_ID } from './map.js';
import { PIECES } from './rooms.js';
import { fakeWorld, HEIGHT, WIDTH, type WorldOptions } from './world.fixtures.js';

/* The game's own drawings, on a made-up world: each room a box with a line round it. */

const PIECE = 'Cliffs_01_b';
const [ROOM, OTHER] = ['Cliffs_01', 'Cliffs_02'];
const AREA = 'howling-cliffs';
/* the grey the app lays over a room not visited, on this pack's pages */
const APP_GREY = '#737677';

function build(options: WorldOptions = {}, id: string = AREA) {
    const outputs = hollowKnightExtractor().buildAsset(id, fakeWorld([], 0, options).inputs());
    const only = <K extends AssetOutput['kind']>(kind: K) =>
        outputs.flatMap(o => (o.kind === kind ? [o as Extract<AssetOutput, { kind: K }>] : []));
    const { drawing } = need(only('floorplan')[0], 'no drawing');
    const areas = need(
        drawing.layers.find(l => l.cellAreas),
        'no areas',
    );
    const places = new Map(only('location').map(o => [o.id, o.location]));
    /* read as shapes that are drawn */
    const { cellsAt } = readDrawing({ ...drawing, layers: [{ ...areas, fill: '#000000' }] });
    return { images: only('image'), drawing, areas, places, cellsAt, outputs };
}
type Built = ReturnType<typeof build>;

/** The colour at a point of a room, and how strong. */
function inkAt({ images, drawing }: Built, place: LocationMeta | undefined, at: Point) {
    const [image] = images;
    const { width, height, pixels }: Picture = need(image, 'no picture');
    const [u, v] = onPaper(place, at);
    const x = Math.floor((u * width) / drawing.width);
    const y = Math.floor((v * height) / drawing.height);
    return [...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
}
const rgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));

const been = (...scenes: string[]): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'x',
    position: null,
    objectives: {},
    flags: { [VISITED_KNOWN]: true },
    flagSets: { [VISITED_SET]: roomBits(scenes), [REACHED_SET]: reachedBits(scenes) },
});

/* past the middle of the room, inside the piece, and short of it */
const [LEFT, RIGHT]: [Point, Point] = [
    [WIDTH * 0.25, HEIGHT / 2],
    [WIDTH * 0.75, HEIGHT / 2],
];

describe('the game’s own drawings (HK-45)', () => {
    it('HK-45: a picture of each area and of the Whole map, of the shape of its outline', () => {
        for (const id of [AREA, WHOLE_MAP_ID]) {
            const { images, drawing } = build({}, id);
            const [image] = images;
            expect(images).toHaveLength(1);
            expect([image?.id, image?.purpose]).toEqual([id, 'map']);
            const shape = need(image, id);
            expect(shape.width / shape.height).toBeCloseTo(drawing.width / drawing.height, 1);
        }
    });

    it('HK-45: each room’s is where the room is, in its area’s own two tones', () => {
        const built = build();
        const place = built.places.get(roomKey(ROOM));
        const { ground, line } = drawingColours(AREA);
        expect(inkAt(built, place, LEFT)).toEqual([...rgb(ground), 255]);
        const edge = inkAt(built, place, [WIDTH / 2, HEIGHT - 0.5]);
        edge.slice(0, 3).forEach((n, i) => expect(n).toBeCloseTo(rgb(line)[i] ?? -1, -1));
        /* past its end there is nothing */
        expect(inkAt(built, place, [WIDTH / 2, HEIGHT + 3])[3]).toBe(0);
        expect(built.cellsAt(onPaper(place, LEFT))).toEqual([roomKey(ROOM)]);
        const other = built.places.get(roomKey(OTHER));
        expect(built.cellsAt(onPaper(other, LEFT))).toEqual([roomKey(OTHER)]);
    });

    it.each(AREAS.map(a => a.id))(
        'HK-46: a room of %s the player has been in is stronger than one they have not',
        id => {
            const { ground, line } = drawingColours(id);
            expect(luminance(ground)).toBeGreaterThan(1.4 * luminance(APP_GREY));
            expect(luminance(line)).toBeGreaterThan(1.8 * luminance(ground));
            expect(luminance(ground)).toBeGreaterThan(luminance(AREA_COLOURS[id].ground));
        },
    );
});

describe('a part of a room that waits to be found (HK-47)', () => {
    const built = build({ piece: PIECE });
    const place = built.places.get(roomKey(ROOM));
    const layer = layerOf(place);
    const shown = (now: GameState, at: Point) =>
        built
            .cellsAt(onPaper(place, at))
            .filter(cell => cellViewFor(layer, now, 'left')(cell) === 'shown');

    it('HK-47: nothing is shown where it is painted until the save has it found', () => {
        expect(shown(been(ROOM), LEFT)).toEqual([roomKey(ROOM)]);
        expect(shown(been(ROOM), RIGHT)).toEqual([]);
        expect(shown(been(ROOM, PIECE), RIGHT)).toEqual([pieceKey(PIECE)]);
        /* nor is there a grey over it, which would say something is there */
        const [cell = ''] = built.cellsAt(onPaper(place, RIGHT));
        expect(cellViewFor(layer, been(), 'left')(cell)).toBe('withheld');
    });

    it('HK-47: a name on the page says nothing of what it is', () => {
        const page = JSON.stringify([...built.places, built.drawing]);
        for (const { name } of PIECES) expect(page).not.toContain(name);
    });
});

describe('a drawing that isn’t there (HK-48)', () => {
    it('HK-48: a blank one stops the build, by the room’s own name for it', () => {
        expect(() => build({ isBlank: true })).toThrow(/a blank is an empty drawing/);
    });

    it('HK-48: but for a room the game draws in pieces alone, which shows with them', () => {
        const built = build({ isBlank: true, piece: PIECE });
        const place = built.places.get(roomKey(ROOM));
        expect(built.cellsAt(onPaper(place, LEFT))).toEqual([]);
        expect(built.cellsAt(onPaper(place, RIGHT))).toEqual([pieceKey(PIECE)]);
        /* it has its area, and that is empty: without one the app would cut it to the outline */
        const n = built.areas.cells?.indexOf(roomKey(ROOM)) ?? -1;
        expect(built.areas.paths[n]).toBe('M0 0Z');
    });
});

describe('where the outlines come first (HK-49)', () => {
    /* the layer's own word for it, which the core this plugin is built with doesn't know yet */
    const opensAs = (built: Built, key: string) =>
        (layerOf(built.places.get(key)) as { opensAs?: string }).opensAs;

    it('HK-49: in Dirtmouth and Howling Cliffs, whichever room the player is in', () => {
        for (const id of ['dirtmouth', AREA]) {
            const built = build({}, id);
            for (const key of built.places.keys()) expect(opensAs(built, key)).toBe('outline');
        }
    });

    it('HK-49: elsewhere in the few rooms drawn far from how they are, and in no other', () => {
        const built = build({ rooms: 40 }, 'crystal-peak');
        const first = [...built.places.keys()].filter(k => opensAs(built, k) !== undefined);
        expect(first).toEqual([roomKey('Mines_28')]);
        expect(opensAs(build({}, 'crossroads'), 'crossroads')).toBeUndefined();
    });

    it('HK-49: the Whole map opens on the drawings', () => {
        const shared = build({}, WHOLE_MAP_ID).outputs.flatMap(o =>
            o.kind === 'sharedLayers' ? o.layers : [],
        );
        expect(shared).toHaveLength(1);
        expect(shared[0]).not.toHaveProperty('opensAs');
    });
});
