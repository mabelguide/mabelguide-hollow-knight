import { guard, mixColours, type FloorplanDrawingOutput } from '@mabelguide/sdk';
import { cutSprite, type Picture, type Textures } from '../unity/cut-sprite.js';
import type { Point } from '../unity/scene.js';
import { need } from '../unity/need.js';
import { readSprite } from '../unity/sprite.js';
import { PIXEL_BYTES } from '../unity/texture.js';
import type { AreaId } from './areas.js';
import { drawingColours, type AreaColours } from './colours.js';
import { put, takeBack, type Fit } from './frame.js';
import type { Art, Box } from './game-map.js';
import { Grid, PER_UNIT } from './grid.js';
import { hashOf, roomKey } from './hash.js';
import { outlinesOf, TRUE } from './outline.js';
import { pathPoint, type RoomPlan } from './room-drawing.js';

/*
 * The game's own drawing of its rooms, laid where its map has them: the picture of a map, in the
 * frame of its outline. The app shows only the rooms the player has been in, each cut out by the
 * shape of its own drawing.
 */

export type AreaShapes = FloorplanDrawingOutput['layers'][number];

type Lines = ReadonlyArray<readonly Point[]>;

export interface Laid {
    readonly cell: string;
    readonly area: AreaId;
    readonly art: Art;
    /** a part of a room that waits to be found by itself */
    readonly isPiece: boolean;
    /** a room the game may draw only in pieces: its own drawing is then blank */
    readonly hasPieces: boolean;
}

/** The app's name for a piece of a room: it says nothing of what is there. */
export const pieceKey = (name: string): string => `p${hashOf(name).toString(36)}`;

/** The rooms and their pieces, in the order they are drawn. */
export const laidIn = (plans: readonly Pick<RoomPlan, 'room'>[]): Laid[] =>
    plans.flatMap(({ room }) => {
        const { area, art, pieces } = room;
        const hasPieces = pieces.length > 0;
        return [
            { cell: roomKey(room.scene), area, art, isPiece: false, hasPieces },
            ...pieces.map(({ piece, art: own }) => ({
                cell: pieceKey(piece.name),
                area,
                art: own,
                isPiece: true,
                hasPieces: false,
            })),
        ];
    });

/** Whether a point of the game's map is on a room's own drawing, or on a part of it. */
export interface RoomInk {
    readonly isOwn: (at: Point) => boolean;
    readonly pieces: ReadonlyArray<{
        readonly cell: string;
        readonly isIn: (at: Point) => boolean;
    }>;
}

/* any fainter is nothing: the drawings fade out where a place goes on */
const FAINTEST = 6;
/* the shape is this much wider than the drawing all round, so that a line at its edge stays whole */
const RIM = 1;

export class Drawings {
    /* cut out once for all the maps they are on */
    private readonly cuts = new Map<string, Picture>();
    private readonly outlines = new Map<string, Lines>();

    constructor(private readonly textures: Textures) {}

    cut({ sprite }: Art): Picture {
        const key = keyOf(sprite);
        const cut = this.cuts.get(key) ?? cutSprite(sprite, this.textures);
        this.cuts.set(key, cut);
        return cut;
    }

    /** The lines around what a cell shows, in its drawing's own pixels from the bottom left. */
    private outline(laid: readonly Laid[], boxes: readonly Box[], n: number): Lines {
        const own = need(laid[n], `no drawing ${n}`);
        /* the Whole map lays more of them than an area's */
        const key = `${own.cell}|${laid.length}`;
        const held = this.outlines.get(key);
        if (held) return held;
        const box = need(boxes[n], `no box ${n}`);
        const later = laid.filter((l, i) => i > n && l.isPiece && isOver(boxes[i] ?? box, box));
        const lines = shapeOf(this.cut(own.art), this.piecesOver(own, later));
        guard(
            lines.length > 0 || own.hasPieces,
            () => `${readSprite(own.art.sprite).name} is an empty drawing`,
        );
        this.outlines.set(key, lines);
        return lines;
    }

    /*
     * What waits to be found and is drawn over this one: where it lies, this one shows nothing, for
     * what is painted there is the other's. One that only draws this one again, and more, gives
     * nothing away there. Each says whether it has ink at a point of this drawing.
     */
    private piecesOver(own: Laid, later: readonly Laid[]): Array<(at: Point) => boolean> {
        const place = this.fit(own.art, ON_THE_MAP);
        const picture = this.cut(own.art);
        return later.flatMap(({ art }) => {
            const theirs = this.cut(art);
            const its = this.fit(art, ON_THE_MAP);
            const there = (at: Point): Point => takeBack(its, put(place, at));
            const isInked = (at: Point) => inkAt(theirs, there(at)).alpha >= FAINTEST;
            let [both, other] = [0, 0];
            for (let y = 0; y < picture.height; y++)
                for (let x = 0; x < picture.width; x++) {
                    const at: Point = [x + 0.5, y + 0.5];
                    const mine = inkAt(picture, at);
                    if (mine.alpha < FAINTEST) continue;
                    const over = inkAt(theirs, there(at));
                    if (over.alpha < FAINTEST) continue;
                    both++;
                    if (Math.abs(mine.grey - over.grey) > NO_ONE_SEES) other++;
                }
            return other > both * DRAWN_AGAIN ? [isInked] : [];
        });
    }

    /** Which points of the game's map a room's own drawing is at, and each part that waits to be found. */
    inkOf(room: RoomPlan['room']): RoomInk {
        const [own, ...pieces] = laidIn([{ room }]);
        guard(own, 'a room with no drawing');
        const isOwn = this.isInked(own.art);
        return {
            isOwn,
            pieces: pieces.map(piece => {
                const isIts = this.isInked(piece.art);
                /* one that draws its room again has only what it adds */
                const isAgain = this.piecesOver(own, [piece]).length === 0;
                return { cell: piece.cell, isIn: at => isIts(at) && !(isAgain && isOwn(at)) };
            }),
        };
    }

    private isInked(art: Art): (at: Point) => boolean {
        const cut = this.cut(art);
        const fit = this.fit(art, ON_THE_MAP);
        return at => inkAt(cut, takeBack(fit, put(ON_THE_MAP, at))).alpha >= FAINTEST;
    }

    /** From a drawing's own pixels, up being up, to the paper. */
    fit({ sprite, at }: Art, paper: Fit): Fit {
        const { width, height, perUnit, pivot, name } = readSprite(sprite);
        guard(at.b === 0 && at.c === 0 && at.a > 0 && at.d > 0, () => `${name} is drawn turned`);
        const [sx, sy] = [at.a / perUnit, at.d / perUnit];
        const [dx, dy] = put(paper, [at.e - pivot[0] * width * sx, at.f - pivot[1] * height * sy]);
        return { sx: sx * paper.sx, sy: sy * paper.sy, dx, dy };
    }

    /** What each cell shows of the picture: the app cuts it to these. */
    shapes(laid: readonly Laid[], paper: Fit): AreaShapes {
        const boxes = boxesOf(laid);
        const rows = laid.map(({ cell, art }, n) => {
            const fit = this.fit(art, paper);
            const path = this.outline(laid, boxes, n)
                .map(line => `M${line.map(p => pathPoint(put(fit, p))).join('L')}Z`)
                .join('');
            return { cell, path: path || NOTHING };
        });
        return { cellAreas: true, paths: rows.map(r => r.path), cells: rows.map(r => r.cell) };
    }

    /** The picture of a paper this size, `scale` of its pixels to one of the paper's units. */
    paint(
        laid: readonly Laid[],
        { fit, width, height }: { fit: Fit; width: number; height: number },
        scale: number,
    ): Picture {
        const canvas = {
            width: Math.round(width * scale),
            height: Math.round(height * scale),
        };
        const pixels = new Uint8Array(canvas.width * canvas.height * PIXEL_BYTES);
        const across = canvas.width / width;
        const down = canvas.height / height;
        for (const { art, area } of laid) {
            const own = this.fit(art, fit);
            const cut = this.cut(art);
            const box = {
                left: Math.round(own.dx * across),
                right: Math.round((own.dx + cut.width * own.sx) * across),
                top: Math.round((own.dy - cut.height * own.sy) * down),
                bottom: Math.round(own.dy * down),
            };
            stretch(cut, drawingColours(area), { ...canvas, pixels }, box);
        }
        return { ...canvas, pixels };
    }
}

const ON_THE_MAP: Fit = { sx: 1, sy: 1, dx: 0, dy: 0 };
const keyOf = ({ file, id }: Art['sprite']): string => `${file.name}:${id}`;

/* a path of no ground: the cell has a drawing, and it is blank */
const NOTHING = 'M0 0Z';
/* two greys this near are one to the eye, and a drawing this much the same is the same one */
const NO_ONE_SEES = 40;
const DRAWN_AGAIN = 0.02;

const isOver = (a: Box, b: Box): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The ink at a point of a picture, from its bottom left; none past its edge. */
export function inkAt({ width, height, pixels }: Picture, [x, y]: Point) {
    const [px, py] = [Math.floor(x), Math.floor(y)];
    if (px < 0 || py < 0 || px >= width || py >= height) return { grey: 0, alpha: 0 };
    const at = ((height - 1 - py) * width + px) * PIXEL_BYTES;
    return { grey: pixels[at + 1] ?? 0, alpha: pixels[at + 3] ?? 0 };
}

function shapeOf(picture: Picture, over: ReadonlyArray<(at: Point) => boolean>): Point[][] {
    const { width, height, pixels } = picture;
    const grid = new Grid((width + 2 * RIM) / PER_UNIT, (height + 2 * RIM) / PER_UNIT);
    const isInk = (x: number, y: number) =>
        x < width && (pixels[((height - 1 - y) * width + x) * PIXEL_BYTES + 3] ?? 0) >= FAINTEST;
    /* a stretch of ink at a time: the plugin's sandbox is slow at single steps */
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const start = x;
            while (isInk(x, y)) x++;
            if (x === start) continue;
            for (let up = 0; up <= 2 * RIM; up++) {
                const row = (y + up) * grid.width;
                grid.cells.fill(1, row + start, row + x + 2 * RIM);
            }
        }
    /* the rim too: it may reach over what is hidden */
    if (over.length > 0)
        for (let y = 0; y < grid.height; y++)
            for (let x = 0; x < grid.width; x++) {
                const at: Point = [x - RIM + 0.5, y - RIM + 0.5];
                if (over.some(isInked => isInked(at))) grid.cells[y * grid.width + x] = 0;
            }
    return outlinesOf(grid, cell => cell === 1, TRUE).map(line =>
        line.map(([x, y]): Point => [x * PER_UNIT - RIM, y * PER_UNIT - RIM]),
    );
}

interface Edges {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

const TAPS = 4;
const NO_COLOUR: Rgb = [0, 0, 0];

/* Catmull and Rom's curve: which four pixels each new one is made of, and how much of each. Past the
 * drawing's edge its last pixel goes on: the next room's drawing starts there. */
function tapsOf(from: number, to: number): { at: Int32Array; share: Float64Array } {
    const at = new Int32Array(to * TAPS);
    const share = new Float64Array(to * TAPS);
    for (let i = 0; i < to; i++) {
        const middle = ((i + 0.5) * from) / to - 0.5;
        const first = Math.floor(middle);
        const t = middle - first;
        const shares = [
            ((2 - t) * t - 1) * t * 0.5,
            (t * t * (3 * t - 5) + 2) * 0.5,
            ((4 - 3 * t) * t + 1) * t * 0.5,
            (t - 1) * t * t * 0.5,
        ];
        shares.forEach((s, k) => {
            at[i * TAPS + k] = Math.min(from - 1, Math.max(0, first - 1 + k));
            share[i * TAPS + k] = s;
        });
    }
    return { at, share };
}

type Rgb = readonly [red: number, green: number, blue: number];
/* the drawings are in greys: how light their ground is, and their lines */
const [GROUND_GREY, LINE_GREY] = [0.25, 0.92];

/* what each grey of a drawing is painted, by its lightness */
function paletteOf({ ground, line }: AreaColours): Rgb[] {
    return Array.from({ length: 256 }, (_, grey) => {
        const share = (grey / 255 - GROUND_GREY) / (LINE_GREY - GROUND_GREY);
        const mixed = mixColours(ground, line, Math.min(1, Math.max(0, share)));
        const all = Number.parseInt(mixed.slice(1), 16);
        return [all >> 16, (all >> 8) & 255, all & 255];
    });
}

/* Draws a picture into a box of the canvas, in these colours, over what is there. Colours are worked out as
 * they are on screen, each times its own alpha, or a clear pixel's colour would show at the edges. */
function stretch(from: Picture, colours: AreaColours, to: Picture, box: Edges): void {
    const [w, h] = [box.right - box.left, box.bottom - box.top];
    if (w <= 0 || h <= 0) return;
    const wide = acrossOf(from, paletteOf(colours), w);
    const { at, share } = tapsOf(from.height, h);
    const row = w * PIXEL_BYTES;
    const line = new Float64Array(row);
    for (let y = 0; y < h; y++) {
        line.fill(0);
        for (let k = 0; k < TAPS; k++) {
            const part = share[y * TAPS + k] ?? 0;
            const start = (at[y * TAPS + k] ?? 0) * row;
            if (part === 0) continue;
            for (let i = 0; i < row; i++) line[i] = (line[i] ?? 0) + part * (wide[start + i] ?? 0);
        }
        lay(line, to, box.left, box.top + y);
    }
}

function acrossOf({ width, height, pixels }: Picture, palette: Rgb[], w: number): Float32Array {
    const { at, share } = tapsOf(width, w);
    const out = new Float32Array(w * height * PIXEL_BYTES);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < w; x++) {
            let [r, g, b, a] = [0, 0, 0, 0];
            for (let k = x * TAPS; k < x * TAPS + TAPS; k++) {
                const i = (y * width + (at[k] ?? 0)) * PIXEL_BYTES;
                const part = ((share[k] ?? 0) * (pixels[i + 3] ?? 0)) / 255;
                if (part === 0) continue;
                const [red, green, blue] = palette[pixels[i + 1] ?? 0] ?? NO_COLOUR;
                r += part * red;
                g += part * green;
                b += part * blue;
                a += part;
            }
            if (a <= 0) continue;
            const o = (y * w + x) * PIXEL_BYTES;
            out[o] = r;
            out[o + 1] = g;
            out[o + 2] = b;
            out[o + 3] = a;
        }
    return out;
}

function lay(line: Float64Array, { width, height, pixels }: Picture, left: number, y: number) {
    if (y < 0 || y >= height) return;
    for (let i = 0, x = left; i < line.length; i += PIXEL_BYTES, x++) {
        const over = Math.min(1, line[i + 3] ?? 0);
        if (over <= 0 || x < 0 || x >= width) continue;
        const o = (y * width + x) * PIXEL_BYTES;
        const under = ((pixels[o + 3] ?? 0) / 255) * (1 - over);
        const alpha = over + under;
        for (let k = 0; k < 3; k++) {
            const mixed = ((line[i + k] ?? 0) + (pixels[o + k] ?? 0) * under) / alpha;
            pixels[o + k] = Math.min(255, Math.max(0, Math.round(mixed)));
        }
        pixels[o + 3] = Math.round(alpha * 255);
    }
}

/** Where the drawings lie on the game's map: its paper must hold them too. */
export function boxesOf(laid: readonly Pick<Laid, 'art'>[]): Box[] {
    return laid.map(({ art }) => {
        const { width, height, perUnit, pivot } = readSprite(art.sprite);
        const { a, d, e, f } = art.at;
        const [w, h] = [(width * a) / perUnit, (height * d) / perUnit];
        return { x: e - pivot[0] * w, y: f - pivot[1] * h, w, h };
    });
}
