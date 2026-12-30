import { guard } from '@mabelguide/sdk';
import type { WasmModule } from '@mabelguide/sdk/plugin';
import type { FoundObject, UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { Atlases, type OnSheet, type Picture } from '../unity/cut-sprite.js';
import { readSprite, type Sprite } from '../unity/sprite.js';
import { BC7, DXT5, findTexture, PIXEL_BYTES, RGBA32 } from '../unity/texture.js';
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

/* the packings the module reads */
const READ = new Set([RGBA32, DXT5, BC7]);

/* words each, as the module reads them */
const SHAPE_WORDS = 5;
const DRAWING_WORDS = 16;
const WORD_BYTES = 4;
/* textures are kept from room to room: a file can be read only a few times over in one run */
const MOST_TEXTURE_BYTES = 256 * 1024 * 1024;
/* the most the core hands over at once */
const MOST_READ_BYTES = 64 * 1024 * 1024;

const [OVER, SCREEN, LINEAR_LIGHT] = [0, 1, 2];
const BLENDS: ReadonlyMap<string, number> = new Map([
    ['UIBlendScreen', SCREEN],
    ['UIBlendLinearLight', LINEAR_LIGHT],
]);
/* the materials whose colours the room's light reaches */
const LIT = /^(Crossroads_Material|SwayingGrass|.*[Ll]it|.*_Material)/;

/** What a square of the ground is to the module: to be shown, or cut out even where the picture
 * runs past what is shown. */
export const [ELSE_SQUARE, OPEN_SQUARE, HIDDEN_SQUARE] = [0, 1, 2];

/** Pixels of a picture to one of the game's units: about the most the closest look shows. */
export const PIXELS_A_UNIT = 16;
const EACH_SQUARE = PIXELS_A_UNIT / PER_UNIT;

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

export function liftOf(area: AreaId): Lift {
    const { ground, line } = AREA_COLOURS[area];
    const share = (colour: string, k: number): Rgb => {
        const all = Number.parseInt(colour.slice(1), 16);
        return [((all >> 16) / 255) * k, (((all >> 8) & 255) / 255) * k, ((all & 255) / 255) * k];
    };
    return { power: LIFT_POWER, floor: share(ground, FLOOR_SHARE), line: share(line, 1) };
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

interface Held {
    /** the module's; null for one packed in a way it can't read */
    readonly number: number | null;
    readonly size: number;
    /** which room used it last, counted as they come */
    usedIn: number;
}

export class RoomPainter {
    private readonly atlases: Atlases;
    private readonly shapes = new Map<string, Shape>();
    /** the textures the module holds, and those it can't read */
    private readonly textures = new Map<string, Held>();
    private rooms = 0;

    constructor(
        private readonly game: UnityGame,
        private readonly module: WasmModule,
        private readonly mostTextureBytes = MOST_TEXTURE_BYTES,
    ) {
        this.atlases = new Atlases(game);
    }

    paint(room: RoomToPaint): RoomPicture {
        const { grid, name } = room;
        const all = room.pieces.map((piece): Drawing => ({ piece, ...this.shapeOf(piece) }));
        this.load(name, all);
        const drawings = all.filter(({ sheet }) => this.numberOf(sheet) !== null);
        const width = grid.width * EACH_SQUARE;
        const height = grid.height * EACH_SQUARE;
        const input = this.inputOf(drawings, room, height);
        const at = this.call(name, 'room', input.bytes.length, width, height);
        this.module.write(at, input.bytes);
        this.call(name, 'paint', input.shapes, drawings.length);
        const pixels = this.call(name, 'finish', input.groundAt, grid.width, grid.height);
        const small = { width: width / 2, height: height / 2 };
        const pixelsOf = (at: number, size: { width: number; height: number }) =>
            this.read(at, size.width * size.height * PIXEL_BYTES);
        return {
            width,
            height,
            pixels: pixelsOf(pixels, { width, height }),
            half: { ...small, pixels: pixelsOf(this.call(name, 'halve'), small) },
            missed: all.length - drawings.length,
        };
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
        const wanted = new Map(drawings.map(({ sheet }) => [keyOf(sheet.texture), sheet.texture]));
        const missing: Array<readonly [key: string, found: ReturnType<typeof findTexture>]> = [];
        let bytes = this.call(name, 'held');
        for (const [key, texture] of wanted) {
            const held = this.textures.get(key);
            if (held) held.usedIn = this.rooms;
            else {
                const found = findTexture(texture);
                missing.push([key, found]);
                bytes += found.size;
            }
        }
        const oldest = [...this.textures]
            .filter(([, held]) => held.number !== null && held.usedIn !== this.rooms)
            .sort(([, a], [, b]) => a.usedIn - b.usedIn);
        for (const [key, { number, size }] of oldest) {
            if (bytes <= this.mostTextureBytes || number === null) break;
            this.call(name, 'drop', number);
            this.textures.delete(key);
            bytes -= size;
        }
        for (const [key, found] of missing) {
            const { width, height, format, stream, offset, size } = found;
            const number = READ.has(format)
                ? this.call(
                      name,
                      'texture',
                      this.game.handleOf(stream),
                      offset,
                      format,
                      width,
                      height,
                  )
                : null;
            this.textures.set(key, { number, size, usedIn: this.rooms });
        }
    }

    private numberOf({ texture }: OnSheet): number | null {
        return need(this.textures.get(keyOf(texture)), 'a texture that isn’t loaded').number;
    }

    /* shapes, drawings, their corners and triangles, the look, the ground: `room-paint.as` says how */
    private inputOf(drawings: readonly Drawing[], room: RoomToPaint, height: number) {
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
            floats.set(laid(drawing, room, height), row + 2);
        });
        bytes.set(new Uint8Array(look.buffer), groundAt);
        bytes.set(squares, groundAt + look.length * WORD_BYTES);
        return { bytes, shapes: shapes.length, groundAt };
    }
}

const padded = (at: number): number => (at + 3) & ~3;

/* from the sprite's own units to the canvas, whose top row is first, and to its texture; its colour */
function laid({ piece, sprite, sheet }: Drawing, room: RoomToPaint, height: number): number[] {
    const { at, flipped, colour, material } = piece;
    const k = PIXELS_A_UNIT;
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
        lift.power,
        ...lift.floor,
        ...lift.line,
    ]);
}
