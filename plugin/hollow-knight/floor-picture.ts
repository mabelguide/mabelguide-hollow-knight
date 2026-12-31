import type { AssetOutput, FloorplanDrawingOutput } from '@mabelguide/sdk';
import type { Picture } from '../unity/cut-sprite.js';
import type { UnityGame } from '../unity/game-files.js';
import type { Scene } from '../unity/scene.js';
import { boxOn, partsOf, type Part } from './close-ups.js';
import type { FirstLook } from './first-look.js';
import type { Fit } from './frame.js';
import type { Box } from './game-map.js';
import { Grid, PER_UNIT } from './grid.js';
import type { Drawings } from './map-pictures.js';
import { outlinesOf, TRUE } from './outline.js';
import { cellsOf, fitOf, pathPoint, type CoveredPlan } from './room-drawing.js';
import { readRoomLight, type RoomLight } from './room-light.js';
import type { Piece } from './room-scenery.js';
import { liftOf, type PixelBox, type RoomFloor, type RoomPainter } from './room-paint.js';
import { paintedMap } from './room-pictures.js';
import { sceneryOf } from './room-scenery.js';

/*
 * A whole map's picture: the same pictures of the rooms as close up, small, each where its room lies.
 * The app cuts it to the shapes of the cells the player may see, and each pixel of it is one cell's
 * only: what is held back close up is held back here.
 */

export interface Paper {
    readonly fit: Fit;
    readonly width: number;
    readonly height: number;
}

type AreaShapes = FloorplanDrawingOutput['layers'][number];

/** What of a room is read once, while its scene is open. */
export interface OpenRoom {
    readonly scene: Scene;
    readonly first: FirstLook;
}

export interface FloorTools {
    readonly game: UnityGame;
    readonly drawings: Drawings;
    readonly painter: RoomPainter;
}

/* a hidden place's number is far under this (`open-ground.ts`) */
const GROUPS_A_ROOM = 256;

/** A room read, and not laid yet. */
export interface ReadRoom {
    readonly plan: CoveredPlan;
    readonly parts: readonly Part[];
    readonly pieces: readonly Piece[];
    readonly light: RoomLight;
}

/* an area with nothing in it: the app cuts a cell that has none to its outline, and what is drawn
 * there can be another cell's */
const NOTHING = 'M0 0Z';

interface LaidCell {
    readonly number: number;
    readonly box: PixelBox;
}

export class FloorPicture {
    private readonly floor: RoomFloor;
    private readonly size: { readonly width: number; readonly height: number };
    /** every cell of its rooms, null for one that shows nothing */
    private readonly cells = new Map<string, LaidCell | null>();
    private rooms = 0;

    constructor(
        private readonly tools: FloorTools,
        private readonly id: string,
        private readonly paper: Paper,
        scale: number,
    ) {
        this.size = {
            width: Math.round(paper.width * scale),
            height: Math.round(paper.height * scale),
        };
        this.floor = tools.painter.openFloor(id, this.size.width, this.size.height);
    }

    /** What there is of a room to lay, null where what is hidden in it can't be told: its picture could
     * show it. */
    read(plan: CoveredPlan, { scene, first }: OpenRoom): ReadRoom | null {
        const { covered } = plan;
        if (covered === null) return null;
        const { game, drawings } = this.tools;
        return {
            plan,
            parts: partsOf({ ...plan, covered }, drawings),
            pieces: sceneryOf(game, scene, first).pieces,
            light: readRoomLight(game, scene.file),
        };
    }

    /** Says a room is on this map: until it is laid, it shows nothing. */
    expect(plan: CoveredPlan): void {
        for (const cell of cellsOf(plan)) this.cells.set(cell, null);
    }

    lay({ plan, parts, pieces, light }: ReadRoom): void {
        const { scene: name, area } = plan.room;
        const lift = liftOf(area);
        const group = this.rooms++ * GROUPS_A_ROOM;
        const fit = fitOf(plan, this.paper.fit);
        for (const part of parts) {
            const { cell, from, squares: grid, pocket, isPlace } = part;
            const box = this.inPixels(boxOn(part, fit));
            const number = this.floor.lay(
                { name, pieces, light, lift, from, grid },
                { box, group: group + (pocket ?? -1) + 1, isPlace },
            );
            /* null for one with a picture that isn't read: the room's own part of the build has the
             * same pictures, and fails with why */
            if (number !== null) this.cells.set(cell, { number, box: this.whole(box) });
        }
    }

    /** The picture, and what of it is each cell's. */
    finish(): { readonly image: AssetOutput; readonly shapes: AreaShapes } {
        this.floor.part();
        const paths = [...this.cells.values()].map(laid => (laid && this.shapeOf(laid)) || NOTHING);
        const picture: Picture = this.floor.close();
        return {
            image: paintedMap(this.id, picture),
            shapes: { cellAreas: true, paths, cells: [...this.cells.keys()] },
        };
    }

    private inPixels({ x, y, w, h }: Box): PixelBox {
        const across = this.size.width / this.paper.width;
        const down = this.size.height / this.paper.height;
        return { x: x * across, y: y * down, w: w * across, h: h * down };
    }

    /* the pixels a box touches */
    private whole({ x, y, w, h }: PixelBox): PixelBox {
        const [left, top] = [Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y))];
        const right = Math.min(this.size.width, Math.ceil(x + w));
        const bottom = Math.min(this.size.height, Math.ceil(y + h));
        return { x: left, y: top, w: right - left, h: bottom - top };
    }

    private shapeOf({ number, box }: LaidCell): string {
        if (box.w < 1 || box.h < 1) return '';
        const grid = new Grid(box.w / PER_UNIT, box.h / PER_UNIT);
        grid.cells.set(this.floor.maskOf(number, box));
        const across = this.paper.width / this.size.width;
        const down = this.paper.height / this.size.height;
        return outlinesOf(grid, cell => cell === 1, TRUE)
            .map(line => {
                const points = line.map(([x, y]) =>
                    pathPoint([
                        (box.x + x * PER_UNIT) * across,
                        (box.y + box.h - y * PER_UNIT) * down,
                    ]),
                );
                return `M${points.join('L')}Z`;
            })
            .join('');
    }
}
