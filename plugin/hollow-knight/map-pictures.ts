import { guard } from '@mabelguide/sdk';
import { cutSprite, type Picture, type Textures } from '../unity/cut-sprite.js';
import { readSprite } from '../unity/sprite.js';
import { PIXEL_BYTES } from '../unity/texture.js';
import { put, type Fit } from './frame.js';
import type { Art, Box, MapRoom } from './game-map.js';
import { hashOf, roomKey } from './hash.js';

/*
 * The game's own drawing of its rooms, laid where its map has them. None of it is shown: it says how
 * big a map is, and which part of a room waits to be found by itself.
 */

export interface Laid {
    readonly cell: string;
    readonly art: Art;
}

/** The app's name for a piece of a room: it says nothing of what is there. */
export const pieceKey = (name: string): string => `p${hashOf(name).toString(36)}`;

/** The rooms, each with the parts of it that wait to be found by themselves. */
export const laidIn = (rooms: readonly MapRoom[]): Laid[] =>
    rooms.flatMap(({ scene, art, pieces }) => [
        { cell: roomKey(scene), art },
        ...pieces.map(({ piece, art: own }) => ({ cell: pieceKey(piece.name), art: own })),
    ]);

/** Which of a room's squares its own drawing is at, and each part that waits to be found: by their
 * column and row. */
export interface RoomInk {
    readonly isOwn: IsInked;
    readonly pieces: ReadonlyArray<{ readonly cell: string; readonly isIn: IsInked }>;
}
type IsInked = (column: number, row: number) => boolean;

/** Where columns are on the game's map, and rows. */
export interface Places {
    readonly across: Float64Array;
    readonly up: Float64Array;
}

/* any fainter is nothing: the drawings fade out where a place goes on */
const FAINTEST = 6;

export class Drawings {
    /* cut out once for all the maps they are on */
    private readonly cuts = new Map<string, Picture>();

    constructor(private readonly textures: Textures) {}

    cut({ sprite }: Art): Picture {
        const key = keyOf(sprite);
        const cut = this.cuts.get(key) ?? cutSprite(sprite, this.textures);
        this.cuts.set(key, cut);
        return cut;
    }

    inkOf(room: MapRoom, places: Places): RoomInk {
        const [own, ...pieces] = laidIn([room]);
        guard(own, 'a room with no drawing');
        const isOwn = this.isInked(own.art, places);
        return {
            isOwn,
            pieces: pieces.map(({ art, cell }) => {
                const isIts = this.isInked(art, places);
                /* one that draws its room again has only what it adds */
                const isAgain = this.isAgain(own.art, art);
                return { cell, isIn: (x, y) => isIts(x, y) && !(isAgain && isOwn(x, y)) };
            }),
        };
    }

    private isInked(art: Art, places: Places): IsInked {
        const { pixels, at } = this.over(art, places);
        return (x, y) => {
            const pixel = at(x, y);
            return pixel >= 0 && (pixels[pixel + 3] ?? 0) >= FAINTEST;
        };
    }

    /* Whether a drawing laid over a room's own only draws that again, where the two lie over each other. */
    private isAgain(own: Art, over: Art): boolean {
        const { width, height, pixels } = this.cut(own);
        const { sx, sy, dx, dy } = this.fit(own, ON_THE_MAP);
        const theirs = this.over(over, {
            across: Float64Array.from({ length: width }, (_, x) => dx + (x + 0.5) * sx),
            up: Float64Array.from({ length: height }, (_, y) => (y + 0.5) * sy - dy),
        });
        let [both, other] = [0, 0];
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
                const mine = ((height - 1 - y) * width + x) * PIXEL_BYTES;
                if ((pixels[mine + 3] ?? 0) < FAINTEST) continue;
                const its = theirs.at(x, y);
                if (its < 0 || (theirs.pixels[its + 3] ?? 0) < FAINTEST) continue;
                both++;
                const greys = (pixels[mine + 1] ?? 0) - (theirs.pixels[its + 1] ?? 0);
                if (Math.abs(greys) > NO_ONE_SEES) other++;
            }
        return other <= both * DRAWN_AGAIN;
    }

    /* A drawing's pixel at each place of the game's map, -1 past its edge. Where a column falls is
     * worked out once: the plugin's sandbox is slow at single steps. */
    private over(art: Art, { across, up }: Places) {
        const { width, height, pixels } = this.cut(art);
        const { sx, sy, dx, dy } = this.fit(art, ON_THE_MAP);
        const inside = (n: number, length: number) => (n >= 0 && n < length ? n : -1);
        const columns = Int32Array.from(across, x => inside(Math.floor((x - dx) / sx), width));
        const rows = Int32Array.from(up, y => inside(Math.floor((dy + y) / sy), height));
        const at = (x: number, y: number): number => {
            const [column, row] = [columns[x] ?? -1, rows[y] ?? -1];
            return column < 0 || row < 0 ? -1 : ((height - 1 - row) * width + column) * PIXEL_BYTES;
        };
        return { pixels, at };
    }

    /** From a drawing's own pixels, up being up, to the paper. */
    fit({ sprite, at }: Art, paper: Fit): Fit {
        const { width, height, perUnit, pivot, name } = readSprite(sprite);
        guard(at.b === 0 && at.c === 0 && at.a > 0 && at.d > 0, () => `${name} is drawn turned`);
        const [sx, sy] = [at.a / perUnit, at.d / perUnit];
        const [dx, dy] = put(paper, [at.e - pivot[0] * width * sx, at.f - pivot[1] * height * sy]);
        return { sx: sx * paper.sx, sy: sy * paper.sy, dx, dy };
    }
}

const ON_THE_MAP: Fit = { sx: 1, sy: 1, dx: 0, dy: 0 };
const keyOf = ({ file, id }: Art['sprite']): string => `${file.name}:${id}`;

/* two greys this near are one to the eye, and a drawing this much the same is the same one */
const NO_ONE_SEES = 40;
const DRAWN_AGAIN = 0.02;

/** Where the drawings lie on the game's map: its paper must hold them too. */
export function boxesOf(laid: readonly Pick<Laid, 'art'>[]): Box[] {
    return laid.map(({ art }) => {
        const { width, height, perUnit, pivot } = readSprite(art.sprite);
        const { a, d, e, f } = art.at;
        const [w, h] = [(width * a) / perUnit, (height * d) / perUnit];
        return { x: e - pivot[0] * w, y: f - pivot[1] * h, w, h };
    });
}
