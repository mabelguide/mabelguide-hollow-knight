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
/* a texture is read in strips of this many rows, the ones a room is cut from */
const STRIP_ROWS = 128;
/* a look at a pixel looks at those beside it */
const BESIDE_ROWS = 4;
/* strips are kept from room to room: a file can be read only a few times over in one run, and a
 * smaller budget goes past that when one builder has all the rooms */
const MOST_TEXTURE_BYTES = 64 * 1024 * 1024;
/* the most the core hands over at once */
const MOST_READ_BYTES = 64 * 1024 * 1024;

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

interface Strip {
    readonly known: Known;
    readonly n: number;
}

interface Held extends Strip {
    readonly size: number;
    /** which room used it last, counted as they come */
    usedIn: number;
}

/* the strips of its texture a sprite is cut from */
function* stripsOf({ place }: OnSheet, rows: number): Iterable<number> {
    const from = Math.max(0, Math.floor(place.from[1]) - BESIDE_ROWS);
    const to = Math.min(rows, Math.ceil(place.from[1] + place.size[1]) + BESIDE_ROWS);
    for (let n = Math.floor(from / STRIP_ROWS); n * STRIP_ROWS < to; n++) yield n;
}

export class RoomPainter {
    private readonly atlases: Atlases;
    private readonly shapes = new Map<string, Shape>();
    private readonly textures = new Map<string, Known>();
    /** the strips the module holds */
    private readonly strips = new Map<string, Held>();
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
        const pixels = this.call(
            name,
            'paint',
            input.shapes,
            drawings.length,
            input.groundAt,
            grid.width,
            grid.height,
        );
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
        const missing = new Map<string, Strip>();
        for (const { sheet } of drawings) {
            const known = this.knownOf(name, sheet);
            if (known.number === null) continue;
            for (const n of stripsOf(sheet, known.found.height)) {
                const key = `${known.number}:${n}`;
                const held = this.strips.get(key);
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
            const size = this.call(name, 'strip', need(known.number, key), n, handle, offset);
            this.strips.set(key, { known, n, size, usedIn: this.rooms });
        }
    }

    private makeRoom(name: string, bytes: number): void {
        let over = this.call(name, 'held') + bytes - this.mostTextureBytes;
        if (over <= 0) return;
        const oldest = [...this.strips]
            .filter(([, held]) => held.usedIn !== this.rooms)
            .sort(([, a], [, b]) => a.usedIn - b.usedIn);
        for (const [key, { known, n, size }] of oldest) {
            if (over <= 0) break;
            this.call(name, 'drop', need(known.number, key), n);
            this.strips.delete(key);
            over -= size;
        }
        this.call(name, 'pack');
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

/* a strip's part of its texture, which is as many bytes a row all the way down */
function bytesOf({ known: { found }, n }: Strip): number {
    const rows = Math.min(STRIP_ROWS, found.height - n * STRIP_ROWS);
    return Math.ceil((found.size * rows) / found.height);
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
        ...lift.floor,
        ...lift.line,
        ...Array.from({ length: LIFTS }, (_, i) => 1 - (1 - i / (LIFTS - 1)) ** lift.power),
    ]);
}
