import { guard } from '@mabelguide/sdk';
import {
    box,
    ByteWriter,
    FakeFolder,
    polygon,
    renderer,
    sprite,
    SPRITE_PIXELS,
    texture,
    type FakeFile,
    type FakeThing,
} from '../unity/game.fixtures.js';
import { CLASS } from '../unity/serialized-file.js';
import { stateMachine, type FakeMachine } from '../unity/state-machine.fixtures.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { PICKUPS } from './pickups.js';
import { addPictures } from './pictures.fixtures.js';
import { ROOMS } from './rooms.js';
import { STEP_PLACES } from './walkthrough.js';

/*
 * A made-up world in the shape of the game's files: two rooms to each area, side by side, and an
 * area's second room opening into the next area's first. Only the ids are the game's; every size,
 * place and thing in a room is invented here.
 */

export const GROUND_LAYER = 8;
export const WIDTH = 60;
export const HEIGHT = 20;
/** the floor is this thick, and the roof and walls */
export const FLOOR = 4;
/** a shut-in place at the left of an area's first room, behind this wall */
export const SECRET_WALL = 'Breakable Wall';
export const SECRET_AT: Point = [8, 7];
export const WALL_X = 12;
/** another at the right of it, behind an ordinary gate */
export const GATED_AT: Point = [44, 14];
export const DOOR_Y = 6;
export const BENCH_AT: Point = [20, FLOOR + 1];
/** a room on the game's map is a tenth of its size in the game */
export const SCALE = 0.1;

export interface FakeRoom {
    readonly scene: string;
    readonly area: number;
    /** 0 for an area's first room, 1 for its second */
    readonly side: number;
}

const RGBA32 = 4;
const isInStory = (scene: string): boolean => STEP_PLACES.some(s => s.scene === scene);
const roomsOf = (perArea: number, hasStory = false): readonly FakeRoom[] =>
    AREAS.flatMap(area =>
        ROOMS.filter(r => r.area === area.id)
            .filter((r, n) => n < perArea || (hasStory && isInStory(r.scene)))
            .map(({ scene }, side) => ({ scene, area: area.index, side })),
    );
export const FAKE_ROOMS = roomsOf(2);

/** Waits for the player, and then fades what it is on to nothing. */
export const FADES: FakeMachine = {
    states: [
        { name: 'Wait', actions: [{ name: 'Trigger2dEvent' }], ways: { IN: 'Fade' } },
        {
            name: 'Fade',
            actions: [
                {
                    name: 'iTweenFadeTo',
                    given: { gameObject: { owner: true }, alpha: { count: 0 } },
                },
            ],
        },
    ],
};
/** the covered end: from here on, up to under the shelf */
export const COVERED_X = 46;
const COVERED_TOP = 10;
const coverOf = (file: FakeFile, name: string): FakeThing => {
    const [w, h] = [WIDTH - 2 - COVERED_X, COVERED_TOP - FLOOR];
    /* a triangle twice as big, so that it fills them */
    const dark = file.object(CLASS.sprite, sprite('the dark', [w, h], [2, 2]));
    return {
        name,
        at: [COVERED_X + w / 2, FLOOR + h / 2],
        depth: -1,
        parts: [renderer(dark, { colour: [0, 0, 0, 1] })],
        scripts: {
            PersistentBoolItem: new ByteWriter().zeros(16),
            PlayMakerFSM: stateMachine(FADES),
        },
    };
};
/* one block of a packed picture, or a plain one of three units, all white */
const sceneryOf = (folder: FakeFolder, file: FakeFile, packed: number): FakeThing => {
    const side = packed === RGBA32 ? 3 * SPRITE_PIXELS : 4;
    const at = folder.stream(new Uint8Array(side * side * 4).fill(255));
    const sheet = file.object(CLASS.texture, texture([side, side], packed, at));
    const place = { texture: sheet, from: [0, 0] as const };
    const size: Point = [side / SPRITE_PIXELS, side / SPRITE_PIXELS];
    const drawn = file.object(CLASS.sprite, sprite('a plant', size, [2, 2], place));
    return { name: 'a plant', at: [30, FLOOR + 2], depth: 1, parts: [renderer(drawn)] };
};

/** the colours of the walls behind an area's first room and its second */
const WALLS = [
    [1, 0.1, 0.1, 1],
    [0.1, 0.1, 1, 1],
] as const;
/* one white block, stretched over the whole of the room by a triangle twice as big */
const wallOf = (folder: FakeFolder, file: FakeFile, side: number): FakeThing => {
    const pixels = 4;
    const at = folder.stream(new Uint8Array(pixels * pixels * 4).fill(255));
    const sheet = file.object(CLASS.texture, texture([pixels, pixels], RGBA32, at));
    const own = pixels / SPRITE_PIXELS;
    const drawn = file.object(
        CLASS.sprite,
        sprite('a wall', [own, own], [2, 2], { texture: sheet, from: [0, 0] }),
    );
    return {
        name: 'a wall',
        at: [WIDTH / 2, HEIGHT / 2],
        scale: [WIDTH / own, HEIGHT / own],
        depth: 2,
        parts: [renderer(drawn, { colour: WALLS[side === 0 ? 0 : 1] })],
    };
};

export interface WorldOptions {
    /** to an area: any past the second is like the second */
    readonly rooms?: number;
    /** an area's second room has no roof and no walls */
    readonly isOpen?: boolean;
    /** every room a step of the story sends the player to is there too */
    readonly hasStory?: boolean;
    /** a thing a step looks for that isn't there */
    readonly without?: string;
    /** where a room's first thing to pick up stands, in place of `PICKUP_AT` */
    readonly pickupAt?: Point;
    /** a piece of a room, drawn over the right half of it, by the name of the piece */
    readonly piece?: string;
    /** the right end of each area's first room is in the dark until the player steps in, and this is
     * what the save remembers that by */
    readonly cover?: string;
    /** each area's first room has a sprite before its wall, packed this way */
    readonly packed?: number;
    /** an area's second room lies this far over the end of its first, on the game's map */
    readonly over?: number;
    /** the first room of each area has a drawing with nothing on it */
    readonly isBlank?: boolean;
    /** each room has a wall behind it, an area's first room's of one colour and its second's of another */
    readonly hasWalls?: boolean;
    /** a room's drawing is this many times wider for its height than the room */
    readonly squeeze?: number;
}

export function roomOf(area: number, side: number): string {
    const room = FAKE_ROOMS.find(r => r.area === area && r.side === side);
    guard(room, () => `no made-up room ${side} in area ${area}`);
    return room.scene;
}

const solid = (name: string, [x, y]: Point, [w, h]: Point): FakeThing => ({
    name,
    at: [x + w / 2, y + h / 2],
    layer: GROUND_LAYER,
    parts: [box(w, h)],
});

/** What lights a room: each channel's curve a straight line between its two ends. */
export const sceneManager = ({
    ambient = [1, 1, 1],
    brightness = 1,
    saturation = 0.83,
    curve = [0, 1],
}: {
    ambient?: readonly [number, number, number];
    brightness?: number;
    saturation?: number;
    curve?: Point;
} = {}): FakeThing => {
    const w = new ByteWriter()
        .zeros(7 * 4)
        .f32(saturation)
        .i32(0);
    const slope = curve[1] - curve[0];
    for (let n = 0; n < 3; n++) {
        w.i32(2);
        curve.forEach((value, at) => w.f32(at, value, slope, slope).zeros(3 * 4));
        w.zeros(3 * 4);
    }
    w.f32(...ambient, 1).f32(brightness);
    return { name: '_SceneManager', scripts: { SceneManager: w } };
};

const wayOut = (name: string, at: Point, to: string): FakeThing => ({
    name,
    at,
    parts: [box(1, 4, true)],
    scripts: { TransitionPoint: new ByteWriter().zeros(24).string(to).string('left1') },
});

const tileMap: FakeThing = {
    name: 'TileMap',
    scripts: { tk2dTileMap: new ByteWriter().string('guid').zeros(36).i32(0, WIDTH, HEIGHT) },
};

function thingsIn({ area, side }: FakeRoom, isOpen: boolean): FakeThing[] {
    const isFirst = side === 0;
    const shell = [
        solid('Floor', [0, 0], [WIDTH, FLOOR]),
        solid('Roof', [0, HEIGHT - 2], [WIDTH, 2]),
        /* over and under a door at each side */
        solid('Left', [0, DOOR_Y + 3], [2, HEIGHT]),
        solid('Right', [WIDTH - 2, DOOR_Y + 3], [2, HEIGHT]),
    ];
    if (!isFirst)
        return [
            ...(isOpen ? shell.slice(0, 1) : shell),
            wayOut('left1', [-0.5, DOOR_Y], roomOf(area, 0)),
            ...(area + 1 < AREAS.length
                ? [
                      wayOut('right1', [WIDTH + 0.5, DOOR_Y], roomOf(area + 1, 0)),
                      wayOut('right2', [WIDTH + 0.5, DOOR_Y + 1], roomOf(area + 1, 0)),
                  ]
                : []),
            /* one drawn with a triangle for its ground */
            {
                name: 'Slope',
                at: [30, FLOOR],
                layer: GROUND_LAYER,
                parts: [
                    polygon([
                        [0, 0],
                        [8, 0],
                        [8, 4],
                    ]),
                ],
            },
        ];
    return [
        ...shell,
        wayOut('right1', [WIDTH + 0.5, DOOR_Y], roomOf(area, 1)),
        ...(area > 0 ? [wayOut('door1', [30, DOOR_Y], roomOf(area - 1, 1))] : []),
        /* the left side is walled in: nothing opens there */
        solid('Left low', [0, 0], [2, HEIGHT]),
        {
            ...solid(SECRET_WALL, [WALL_X, 0], [1, HEIGHT]),
            scripts: { PersistentBoolItem: new ByteWriter().zeros(16) },
        },
        solid('Shelf', [40, 11], [16, 1]),
        solid('Shelf side', [40, 11], [1, HEIGHT]),
        solid('Gate', [55, 11], [1, HEIGHT]),
        /* a root in the shut-in place */
        {
            name: 'Dream Plant',
            at: [SECRET_AT[0], FLOOR],
            scripts: { DreamPlant: new ByteWriter() },
        },
        { name: 'RestBench', at: BENCH_AT, scripts: { RestBench: new ByteWriter() } },
        /* switched off, and on another layer: neither is ground */
        { ...solid('Off', [22, FLOOR], [10, 10]), isOff: true },
        { ...solid('Water', [22, FLOOR], [10, 10]), layer: 4 },
    ];
}

/** where the thing a step sends the player to stands, one unit up for each after the first */
export const SPOT_AT: Point = [25, FLOOR + 1];
/* what the steps look for in this room and it doesn't have already */
const spotsIn = ({ scene }: FakeRoom, things: readonly FakeThing[]): FakeThing[] =>
    [...new Set(STEP_PLACES.filter(s => s.scene === scene).map(s => s.spot))]
        .filter(spot => !things.some(t => t.name === spot))
        .map((spot, n) => {
            const at: Point = [SPOT_AT[0], SPOT_AT[1] + n];
            return /^(left|right|top|bot|door)/.test(spot)
                ? wayOut(spot, at, 'Menu_Title')
                : { name: spot, at };
        });

/** where the first thing to pick up in a room stands: each after it is a step further along */
export const PICKUP_AT: Point = [32, FLOOR + 1];
const pickupsIn = ({ scene }: FakeRoom, [x, y]: Point): FakeThing[] =>
    PICKUPS.filter(p => p.scene === scene).map(({ name, under, isLater, isRecorded }, n) => {
        const thing: FakeThing = {
            name,
            at: [x + n, y],
            isOff: isLater,
            scripts: isRecorded || under ? { PersistentBoolItem: new ByteWriter().zeros(16) } : {},
        };
        return under === undefined ? thing : { name: under, children: [thing] };
    });

/** the greys of a made-up drawing: a line all round, on its ground */
export const [GROUND_GREY, LINE_GREY] = [64, 235];
/* pixels[0] across and [1] down */
function drawingOf(
    folder: FakeFolder,
    name: string,
    [across, down]: Point,
    alpha = 255,
): number {
    const [w, h] = [across * SPRITE_PIXELS, down * SPRITE_PIXELS];
    const pixels = Array.from({ length: w * h }, (_, i) => {
        const [x, y] = [i % w, Math.floor(i / w)];
        const isEdge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
        const grey = isEdge ? LINE_GREY : GROUND_GREY;
        return [grey, grey, grey, alpha];
    }).flat();
    const { resources } = folder;
    const sheet = resources.object(CLASS.texture, texture([w, h], RGBA32, folder.stream(pixels)));
    return resources.object(
        CLASS.sprite,
        sprite(name, [across, down], [2, 2], { texture: sheet, from: [0, 0] }),
    );
}

/** Where a made-up room's middle is on the made-up map. */
export const middleOnMap = ({ area, side }: FakeRoom): Point => [
    (area * 2 + side) * WIDTH * SCALE,
    area * 3,
];

/** The made-up game: `marks` are the pictures of the pins on each area's first room, each a step
 * further along it and `rise` further up. */
export function fakeWorld(
    marks: readonly string[] = ['pin_bench'],
    rise = 0,
    {
        rooms: perArea = 2,
        isOpen = false,
        hasStory = false,
        without,
        pickupAt = PICKUP_AT,
        piece,
        cover,
        packed,
        isBlank = false,
        hasWalls = false,
        over = 0,
        squeeze = 1,
    }: WorldOptions = {},
): FakeFolder {
    const rooms = roomsOf(perArea, hasStory);
    const folder = new FakeFolder();
    folder.scene('Menu_Title');
    for (const room of rooms) {
        const file = folder.scene(room.scene);
        file.add(tileMap);
        file.add(sceneManager());
        if (room.side === 0 && cover !== undefined) file.add(coverOf(file, cover));
        if (hasWalls) file.add(wallOf(folder, file, room.side));
        if (room.side === 0 && packed !== undefined) file.add(sceneryOf(folder, file, packed));
        const things = [...thingsIn(room, isOpen), ...pickupsIn(room, pickupAt)].filter(
            t => t.name !== without,
        );
        [...things, ...spotsIn(room, things).filter(t => t.name !== without)].forEach(thing =>
            file.add(thing),
        );
    }
    const { resources } = folder;
    const size: Point = [WIDTH * SCALE, (HEIGHT * SCALE) / squeeze];
    const drawing = drawingOf(folder, 'a room', size);
    const blank = isBlank ? drawingOf(folder, 'a blank', size, 0) : drawing;
    const half = piece === undefined ? 0 : drawingOf(folder, 'a piece', [size[0] / 2, size[1]]);
    const pieceOf = (room: FakeRoom): FakeThing[] => {
        if (piece === undefined || !piece.startsWith(`${room.scene}_`)) return [];
        const [x, y] = middleOnMap(room);
        return [{ name: piece, at: [x + size[0] / 4, y], parts: [renderer(half)] }];
    };
    const pins = marks.map(name => resources.object(CLASS.sprite, sprite(name, [1, 1])));
    const roomOnMap = (room: FakeRoom): FakeThing => ({
        name: room.scene,
        at: [middleOnMap(room)[0] - room.side * over, middleOnMap(room)[1]],
        parts: [renderer(room.side === 0 ? blank : drawing)],
        children:
            room.side === 0
                ? pins.map((id, n) => ({
                      name: `Pin_${n}`,
                      at: [n, n * rise],
                      parts: [renderer(id)],
                  }))
                : [],
    });
    resources.add({
        name: 'Game_Map',
        children: AREAS.map(area => ({
            name: area.onGameMap,
            children: [
                ...rooms
                    .filter(r => r.area === area.index)
                    .flatMap(r => [roomOnMap(r), ...pieceOf(r)]),
                {
                    name: 'Grub Pins',
                    children: rooms
                        .filter(r => r.area === area.index && r.side === 1)
                        .map(room => ({ name: room.scene, at: middleOnMap(room) })),
                },
            ],
        })),
    });
    addPictures(folder);
    /* another object of the map's name, with nothing in it */
    resources.add({ name: 'Game_Map' });
    return folder;
}
