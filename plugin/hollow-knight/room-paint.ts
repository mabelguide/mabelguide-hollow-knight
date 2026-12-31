import { guard } from '@mabelguide/sdk';
import type { WasmModule } from '@mabelguide/sdk/plugin';
import type { FoundObject, UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { Atlases, type OnSheet, type Picture } from '../unity/cut-sprite.js';
import { readSprite, type Sprite } from '../unity/sprite.js';
import { bytesWanted, findTexture, PIXEL_BYTES } from '../unity/texture.js';
import type { AreaId } from './areas.js';
import { AREA_COLOURS } from './colours.js';
import type { Point } from '../unity/scene.js';
import { PER_UNIT } from './grid.js';
import type { Rgb, RoomLight } from './room-light.js';
import type { Piece } from './room-scenery.js';

/*
 * A room's scenery as a picture, through the plugin's WebAssembly module
 * (tools/wasm/room-paint.as): the interpreter took half a minute a room. What is to be drawn is
 * written down here, a room at a time; the module reads the textures itself.
 */

export const MODULE = 'room-paint.wasm';

/** What the module answers when it can't. */
const PAINT_FAULTS: Readonly<Record<string, string>> = {
    '-1': 'no memory for it',
    '-2': 'a size that can’t be',
    '-3': 'a texture that isn’t read',
    '-4': 'a shape that isn’t whole',
};

/* words each, as the module reads them */
const SHAPE_WORDS = 5;
const DRAWING_WORDS = 16;
const WORD_BYTES = 4;
/* a texture is read in squares of this many pixels a side, the ones a room is cut from */
const TILE = 128;
/* a look at a pixel looks at those beside it */
const BESIDE = 4;
/* tiles are kept from room to room: one builder may have every room three times, for its area's
 * map, the whole one and close up, and rooms far apart are cut from the same few files */
const MOST_TEXTURE_BYTES = 64 * 1024 * 1024;
/* the most the core hands over at once */
const MOST_READ_BYTES = 64 * 1024 * 1024;
/* how many times over it lets one builder read a file, and one such read more */
const MOST_PASSES = 3;
/* a file is as worn as another that has had the same tenth of its reads */
const WEAR_STEPS = 10;

const [OVER, SCREEN, LINEAR_LIGHT] = [0, 1, 2];
/** the materials that lay light on what is there */
export const BLENDS: ReadonlyMap<string, number> = new Map([
    ['UIBlendScreen', SCREEN],
    ['UIBlendLinearLight', LINEAR_LIGHT],
]);
/* the materials whose colours the room's light reaches */
const LIT = /^(Crossroads_Material|SwayingGrass|.*[Ll]it|.*_Material)/;

/** What a square of the ground is to the module: to be shown, cut out even where the picture runs
 * past what is shown, or open ground that another picture shows, which this one ends at. */
export const [ELSE_SQUARE, OPEN_SQUARE, HIDDEN_SQUARE, NEXT_SQUARE] = [0, 1, 2, 3];

/** Pixels of a picture to one of the game's units: about the most the closest look shows. */
export const PIXELS_A_UNIT = 16;

export interface Squares {
    readonly width: number;
    readonly height: number;
    readonly cells: Uint8Array;
}

/** How a room's picture is lifted from the dark of the game to be seen on a map. */
export interface Lift {
    readonly power: number;
    readonly floor: Rgb;
    readonly line: Rgb;
}

export interface RoomPicture extends Picture {
    /** the same at half its size */
    readonly half: Picture;
    /** sprites whose texture is packed in a way that isn't read */
    readonly missed: number;
}

/* how dark the ground's colour is where the room is darkest */
const FLOOR_SHARE = 0.25;
const LIFT_POWER = 2.4;
/* the steps of brightness the module looks a pixel's up in */
const LIFTS = 1024;

export function liftOf(area: AreaId): Lift {
    const { ground, line } = AREA_COLOURS[area];
    const share = (colour: string, k: number): Rgb => {
        const all = Number.parseInt(colour.slice(1), 16);
        return [((all >> 16) / 255) * k, (((all >> 8) & 255) / 255) * k, ((all & 255) / 255) * k];
    };
    return { power: LIFT_POWER, floor: share(ground, FLOOR_SHARE), line: share(line, 1) };
}

/* a room small on its floor: painted at the least of these that is at least this much finer than it
 * shows there, then averaged down */
const FLOOR_PIXELS_A_UNIT = [4, 8, PIXELS_A_UNIT];
const MORE_THAN_SHOWN = 1.5;

/** A part of a picture, in its pixels from the top left. */
export interface PixelBox {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** A floor's picture as it is made. Each of its pixels is one cell's only, so that a room shown
 * brings nothing of another with it. */
export interface RoomFloor {
    /** Lays a part of a room there: the cell's number, null with a sprite that isn't read. One that
     * is a place opens onto the rest of its group. */
    lay(
        room: RoomToPaint,
        to: { readonly box: PixelBox; readonly group: number; readonly isPlace: boolean },
    ): number | null;
    /** Leaves a line bare between cells that don't open onto each other. */
    part(): void;
    /** Which pixels of a box of whole numbers are a cell's, a byte each, the bottom row first. */
    maskOf(cell: number, box: PixelBox): Uint8Array;
    /** The picture; the floor is gone. */
    close(): Picture;
}

interface Canvas {
    readonly height: number;
    readonly pixelsAUnit: number;
}

interface Shape {
    readonly sprite: Sprite;
    readonly sheet: OnSheet;
}

interface Drawing extends Shape {
    readonly piece: Piece;
}

export interface RoomToPaint {
    readonly name: string;
    readonly pieces: readonly Piece[];
    readonly light: RoomLight;
    /** the part of the room to paint: `OPEN_SQUARE`s and the rest */
    readonly grid: Squares;
    /** where that part starts in the room's own world: its bottom left */
    readonly from: Point;
    readonly lift: Lift;
}

const keyOf = ({ file, id }: FoundObject): string => `${file.name}:${id}`;

/** A texture the module knows: its number there, null for one packed in a way it can't read. */
interface Known {
    readonly number: number | null;
    readonly found: ReturnType<typeof findTexture>;
}

interface Tile {
    readonly known: Known;
    readonly n: number;
}

interface Held extends Tile {
    readonly size: number;
    /** which room used it last, counted as they come */
    usedIn: number;
}

/* the tiles of its texture a sprite is cut from */
function* tilesOf({ place }: OnSheet, { width, height }: Known['found']): Iterable<number> {
    const along = (axis: 0 | 1, side: number) => {
        const from = Math.max(0, Math.floor(place.from[axis]) - BESIDE);
        const to = Math.min(side, Math.ceil(place.from[axis] + place.size[axis]) + BESIDE);
        return { first: Math.floor(from / TILE), end: Math.ceil(to / TILE) };
    };
    const [columns, rows] = [along(0, width), along(1, height)];
    const across = Math.ceil(width / TILE);
    for (let row = rows.first; row < rows.end; row++)
        for (let column = columns.first; column < columns.end; column++) yield row * across + column;
}

export class RoomPainter {
    private readonly atlases: Atlases;
    private readonly shapes = new Map<string, Shape>();
    private readonly textures = new Map<string, Known>();
    /** the tiles the module holds */
    private readonly tiles = new Map<string, Held>();
    /** the bytes read of each file of pixels */
    private readonly readOf = new Map<string, number>();
    private rooms = 0;

    constructor(
        private readonly game: UnityGame,
        private readonly module: WasmModule,
        private readonly mostTextureBytes = MOST_TEXTURE_BYTES,
    ) {
        this.atlases = new Atlases(game);
    }

    paint(room: RoomToPaint): RoomPicture {
        const { width, height, at, missed } = this.paintIn(room, PIXELS_A_UNIT);
        const small = { width: width / 2, height: height / 2 };
        const pixelsOf = (from: number, size: { width: number; height: number }) =>
            this.read(from, size.width * size.height * PIXEL_BYTES);
        return {
            width,
            height,
            pixels: pixelsOf(at, { width, height }),
            half: { ...small, pixels: pixelsOf(this.call(room.name, 'halve'), small) },
            missed,
        };
    }

    /** Starts a floor of this many pixels, on which rooms are laid small. One at a time. */
    openFloor(what: string, width: number, height: number): RoomFloor {
        this.call(what, 'floor', width, height);
        let cells = 0;
        return {
            lay: (room, { box, group, isPlace }) => {
                const most = Math.max(box.w / room.grid.width, box.h / room.grid.height) * PER_UNIT;
                const pixels = FLOOR_PIXELS_A_UNIT.find(n => n >= most * MORE_THAN_SHOWN);
                const { missed } = this.paintIn(room, pixels ?? PIXELS_A_UNIT);
                if (missed > 0) return null;
                const sides = [box.x, box.y, box.x + box.w, box.y + box.h];
                /* spread-ok: four sides */
                this.call(room.name, 'settle', ++cells, group, isPlace ? 1 : 0, ...sides);
                return cells;
            },
            part: () => void this.call(what, 'part'),
            maskOf: (cell, { x, y, w, h }) =>
                this.read(this.call(what, 'mask', cell, x, y, w, h), w * h),
            close: () => {
                const size = width * height * PIXEL_BYTES;
                const pixels = this.read(this.call(what, 'floorAt'), size);
                this.call(what, 'floor', 0, 0);
                return { width, height, pixels };
            },
        };
    }

    /* paints a room at this many pixels to one of the game's units, and says where the picture is */
    private paintIn(room: RoomToPaint, pixelsAUnit: number) {
        const { grid, name } = room;
        const all = room.pieces.map((piece): Drawing => ({ piece, ...this.shapeOf(piece) }));
        this.load(name, all);
        const drawings = all.filter(({ sheet }) => this.numberOf(sheet) !== null);
        const width = (grid.width * pixelsAUnit) / PER_UNIT;
        const height = (grid.height * pixelsAUnit) / PER_UNIT;
        const input = this.inputOf(drawings, room, { height, pixelsAUnit });
        const wanted = this.call(name, 'room', input.bytes.length, width, height);
        this.module.write(wanted, input.bytes);
        const at = this.call(
            name,
            'paint',
            input.shapes,
            drawings.length,
            input.groundAt,
            grid.width,
            grid.height,
        );
        return { width, height, at, missed: all.length - drawings.length };
    }

    private call(what: string, fn: string, ...args: number[]): number {
        /* spread-ok: a WebAssembly function's few numbers */
        const answer = need(this.module.call(fn, ...args), () => `${what}: ${fn} says nothing`);
        guard(answer >= 0, () => `${what}: ${fn} says ${PAINT_FAULTS[`${answer}`] ?? `${answer}`}`);
        return answer;
    }

    private read(at: number, length: number): Uint8Array {
        if (length <= MOST_READ_BYTES) return this.module.read(at, length);
        const out = new Uint8Array(length);
        for (let done = 0; done < length; done += MOST_READ_BYTES)
            out.set(this.module.read(at + done, Math.min(MOST_READ_BYTES, length - done)), done);
        return out;
    }

    private shapeOf({ sprite: found }: Piece): Shape {
        const key = keyOf(found);
        const held = this.shapes.get(key);
        if (held) return held;
        const sprite = readSprite(found);
        const shape = { sprite, sheet: this.atlases.find(found, sprite) };
        this.shapes.set(key, shape);
        return shape;
    }

    /* What the room's drawings are cut from, in place of what no room has used for longest. */
    private load(name: string, drawings: readonly Drawing[]): void {
        this.rooms++;
        const missing = new Map<string, Tile>();
        for (const { sheet } of drawings) {
            const known = this.knownOf(name, sheet);
            if (known.number === null) continue;
            for (const n of tilesOf(sheet, known.found)) {
                const key = `${known.number}:${n}`;
                const held = this.tiles.get(key);
                if (held) held.usedIn = this.rooms;
                else missing.set(key, { known, n });
            }
        }
        this.makeRoom(
            name,
            [...missing.values()].reduce((sum, m) => sum + bytesOf(m), 0),
        );
        for (const [key, { known, n }] of missing) {
            const { stream, offset } = known.found;
            const handle = this.game.handleOf(stream);
            const size = this.call(name, 'tile', need(known.number, key), n, handle, offset);
            this.tiles.set(key, { known, n, size, usedIn: this.rooms });
            this.readOf.set(stream, (this.readOf.get(stream) ?? 0) + size);
        }
    }

    private makeRoom(name: string, bytes: number): void {
        let over = this.call(name, 'held') + bytes - this.mostTextureBytes;
        if (over <= 0) return;
        /* what can best be read again goes first, then what no room has used for longest */
        const spare = [...this.tiles]
            .filter(([, held]) => held.usedIn !== this.rooms)
            .map(([key, held]) => ({ key, ...held, wear: this.wearOf(held) }))
            .sort((a, b) => a.wear - b.wear || a.usedIn - b.usedIn);
        for (const { key, known, n, size } of spare) {
            if (over <= 0) break;
            this.call(name, 'drop', need(known.number, key), n);
            this.tiles.delete(key);
            over -= size;
        }
        this.call(name, 'pack');
    }

    /* how much of what may be read of its file has been, in tenths */
    private wearOf({ known }: Tile): number {
        const { stream } = known.found;
        const most = MOST_PASSES * this.game.sizeOf(stream) + MOST_READ_BYTES;
        return Math.floor(((this.readOf.get(stream) ?? 0) / most) * WEAR_STEPS);
    }

    private knownOf(name: string, { texture }: OnSheet): Known {
        const key = keyOf(texture);
        const held = this.textures.get(key);
        if (held) return held;
        const found = findTexture(texture);
        const { width, height, format } = found;
        const isRead = bytesWanted(found) !== null;
        const number = isRead ? this.call(name, 'sheet', format, width, height) : null;
        const known = { number, found };
        this.textures.set(key, known);
        return known;
    }

    private numberOf({ texture }: OnSheet): number | null {
        return need(this.textures.get(keyOf(texture)), 'a texture that isn’t known').number;
    }

    /* shapes, drawings, their corners and triangles, the look, the ground: `room-paint.as` says how */
    private inputOf(drawings: readonly Drawing[], room: RoomToPaint, canvas: Canvas) {
        const shapes = [...new Set(drawings.map(d => d.sprite))];
        const numbers = new Map(shapes.map((sprite, n) => [sprite, n]));
        const sheets = new Map(drawings.map(d => [d.sprite, d.sheet]));
        const drawingsAt = shapes.length * SHAPE_WORDS;
        const partsAt = (drawingsAt + drawings.length * DRAWING_WORDS) * WORD_BYTES;
        const places: Array<readonly [corners: number, triangles: number]> = [];
        let end = partsAt;
        for (const { shape } of shapes) {
            const triangles = end + shape.corners.length;
            places.push([end, triangles]);
            end = padded(triangles + shape.triangles.length);
        }
        const look = lookOf(room);
        const groundAt = end;
        const squares = room.grid.cells;
        const bytes = new Uint8Array(groundAt + look.length * WORD_BYTES + squares.length);
        const words = new Int32Array(bytes.buffer, 0, partsAt / WORD_BYTES);
        const floats = new Float32Array(bytes.buffer, 0, partsAt / WORD_BYTES);
        shapes.forEach((sprite, n) => {
            const { corners, triangles } = sprite.shape;
            const [cornersAt, trianglesAt] = need(places[n], 'a shape with no place');
            bytes.set(corners, cornersAt);
            bytes.set(triangles, trianglesAt);
            const sheet = need(sheets.get(sprite), 'a shape with no sheet');
            const texture = need(this.numberOf(sheet), 'a shape with no texture');
            const row = [cornersAt, trianglesAt, sprite.corners.length];
            words.set([...row, sprite.triangles.length, texture], n * SHAPE_WORDS);
        });
        drawings.forEach((drawing, n) => {
            const row = drawingsAt + n * DRAWING_WORDS;
            words[row] = need(numbers.get(drawing.sprite), 'a drawing with no shape');
            words[row + 1] = BLENDS.get(drawing.piece.material) ?? OVER;
            floats.set(laid(drawing, room, canvas), row + 2);
        });
        bytes.set(new Uint8Array(look.buffer), groundAt);
        bytes.set(squares, groundAt + look.length * WORD_BYTES);
        return { bytes, shapes: shapes.length, groundAt };
    }
}

/* a tile's part of its texture, near enough: at an edge it is less than a whole one */
function bytesOf({ known: { found }, n }: Tile): number {
    const across = Math.ceil(found.width / TILE);
    const wide = Math.min(TILE, found.width - (n % across) * TILE);
    const rows = Math.min(TILE, found.height - Math.floor(n / across) * TILE);
    return Math.ceil((found.size * wide * rows) / (found.width * found.height));
}

const padded = (at: number): number => (at + 3) & ~3;

/* from the sprite's own units to the canvas, whose top row is first, and to its texture; its colour */
function laid({ piece, sprite, sheet }: Drawing, room: RoomToPaint, canvas: Canvas): number[] {
    const { at, flipped, colour, material } = piece;
    const { height, pixelsAUnit: k } = canvas;
    const [across, up] = [flipped.across ? -1 : 1, flipped.up ? -1 : 1];
    const { place, isAcross, isUp } = sheet;
    /* a pixel of the sprite, from its bottom left, to where it is packed */
    const texel = (axis: 0 | 1, own: number, isTurned: boolean): [number, number] => {
        const first = sprite.pivot[axis] * own - place.offset[axis];
        return isTurned
            ? [-sprite.perUnit, place.from[axis] + place.size[axis] - first]
            : [sprite.perUnit, place.from[axis] + first];
    };
    const [r, g, b] = LIT.test(material) ? room.light.ambient : [1, 1, 1];
    return [
        at.a * across * k,
        at.b * up * k,
        -at.c * across * k,
        -at.d * up * k,
        (at.e - room.from[0]) * k,
        height - (at.f - room.from[1]) * k,
        ...texel(0, sprite.width, isAcross),
        ...texel(1, sprite.height, isUp),
        colour[0] * r,
        colour[1] * g,
        colour[2] * b,
        colour[3],
    ];
}

function lookOf({ light, lift }: RoomToPaint): Float32Array {
    const curves = light.curves.flatMap(curve => [...curve]);
    return Float32Array.from([
        ...curves,
        light.saturation,
        ...lift.floor,
        ...lift.line,
        ...Array.from({ length: LIFTS }, (_, i) => 1 - (1 - i / (LIFTS - 1)) ** lift.power),
    ]);
}
