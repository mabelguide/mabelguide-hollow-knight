import { guard } from '@mabelguide/sdk';
import {
    box,
    ByteWriter,
    FakeFolder,
    polygon,
    renderer,
    sprite,
    type FakeThing,
} from '../unity/game.fixtures.js';
import { CLASS } from '../unity/serialized-file.js';
import type { Point } from '../unity/scene.js';
import { AREAS } from './areas.js';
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

const isInStory = (scene: string): boolean => STEP_PLACES.some(s => s.scene === scene);
const roomsOf = (perArea: number, hasStory = false): readonly FakeRoom[] =>
    AREAS.flatMap(area =>
        ROOMS.filter(r => r.area === area.id)
            .filter((r, n) => n < perArea || (hasStory && isInStory(r.scene)))
            .map(({ scene }, side) => ({ scene, area: area.index, side })),
    );
export const FAKE_ROOMS = roomsOf(2);

export interface WorldOptions {
    /** to an area: any past the second is like the second */
    readonly rooms?: number;
    /** an area's second room has no roof and no walls */
    readonly isOpen?: boolean;
    /** every room a step of the story sends the player to is there too */
    readonly hasStory?: boolean;
    /** a thing a step looks for that isn't there */
    readonly without?: string;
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
    { rooms: perArea = 2, isOpen = false, hasStory = false, without }: WorldOptions = {},
): FakeFolder {
    const rooms = roomsOf(perArea, hasStory);
    const folder = new FakeFolder();
    folder.scene('Menu_Title');
    for (const room of rooms) {
        const file = folder.scene(room.scene);
        file.add(tileMap);
        const things = thingsIn(room, isOpen);
        [...things, ...spotsIn(room, things).filter(t => t.name !== without)].forEach(thing =>
            file.add(thing),
        );
    }
    const { resources } = folder;
    const drawing = resources.object(
        CLASS.sprite,
        sprite('a room', [WIDTH * SCALE, HEIGHT * SCALE]),
    );
    const pins = marks.map(name => resources.object(CLASS.sprite, sprite(name, [1, 1])));
    const roomOnMap = (room: FakeRoom): FakeThing => ({
        name: room.scene,
        at: middleOnMap(room),
        parts: [renderer(drawing)],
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
                ...rooms.filter(r => r.area === area.index).map(roomOnMap),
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
