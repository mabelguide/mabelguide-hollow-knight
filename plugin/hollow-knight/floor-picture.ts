import type { AssetOutput, FloorplanDrawingOutput } from '@mabelguide/sdk';
import type { Picture } from '../unity/cut-sprite.js';
import type { UnityGame } from '../unity/game-files.js';
import type { Scene } from '../unity/scene.js';
import { boxOn, partsOf } from './close-ups.js';
import type { FirstLook } from './first-look.js';
import type { Fit } from './frame.js';
import type { Box } from './game-map.js';
import { Grid, PER_UNIT } from './grid.js';
import type { Drawings } from './map-pictures.js';
import { outlinesOf, TRUE } from './outline.js';
import { fitOf, pathPoint, type CoveredPlan } from './room-drawing.js';
import { readRoomLight } from './room-light.js';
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

interface LaidCell {
    readonly cell: string;
    readonly number: number;
    readonly box: PixelBox;
}

export class FloorPicture {
    private readonly floor: RoomFloor;
    private readonly size: { readonly width: number; readonly height: number };
    private readonly cells: LaidCell[] = [];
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

    add(plan: CoveredPlan, { scene, first }: OpenRoom): void {
        const { covered, room } = plan;
        /* what is hidden there can't be told: its picture could show it */
        if (covered === null) return;
        const { game, drawings } = this.tools;
        const { pieces } = sceneryOf(game, scene, first);
        const light = readRoomLight(game, scene.file);
        const lift = liftOf(room.area);
        const group = this.rooms++ * GROUPS_A_ROOM;
        const fit = fitOf(plan, this.paper.fit);
        for (const part of partsOf({ ...plan, covered }, drawings)) {
            const { cell, from, squares: grid, pocket, isPlace } = part;
            const box = this.inPixels(boxOn(part, fit));
            const number = this.floor.lay(
                { name: room.scene, pieces, light, lift, from, grid },
                { box, group: group + (pocket ?? -1) + 1, isPlace },
            );
            if (number !== null) this.cells.push({ cell, number, box: this.whole(box) });
        }
    }

    /** The picture, and what of it is each cell's. */
    finish(): { readonly image: AssetOutput; readonly shapes: AreaShapes } {
        this.floor.part();
        const rows = this.cells.flatMap(laid => {
            const path = this.shapeOf(laid);
            return path === '' ? [] : [{ cell: laid.cell, path }];
        });
        const picture: Picture = this.floor.close();
        return {
            image: paintedMap(this.id, picture),
            shapes: { cellAreas: true, paths: rows.map(r => r.path), cells: rows.map(r => r.cell) },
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
