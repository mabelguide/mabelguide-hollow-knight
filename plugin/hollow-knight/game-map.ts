import { append, guard } from '@mabelguide/sdk';
import { componentsOf, fieldsOf, type UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { apply, Scene, type Affine, type Point } from '../unity/scene.js';
import { CLASS, SerializedFile } from '../unity/serialized-file.js';
import { readSpriteSize, spriteOf, type SpriteSize } from '../unity/sprite.js';
import { AREAS, type Area } from './areas.js';
import { findRoom, type RoomRow } from './rooms.js';

/*
 * The game's own map, as its files hold it: an object for each area, in it one for each room drawn
 * at its place, and on those the marks the game shows. Its pictures aren't used, only their sizes.
 */

const RESOURCES = 'resources.assets';
const MAP_OBJECT = 'Game_Map';
const MOSTLY = 0.85;
const GRUB_PINS = 'Grub Pins';
/** a room drawn roughly until the player maps it: the finished drawing is another sprite */
const ROUGH_ROOM = 'RoughMapRoom';

/** On the game's map; up is up. */
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface MapRoom extends RoomRow {
    readonly box: Box;
    /** whether the game's drawing of it fills its box: one that doesn't is a part of a bigger
     * place, whose rooms share the box */
    readonly fillsBox: boolean;
}

export interface MapMark {
    /** what the game calls its picture: `pin_bench` */
    readonly kind: string;
    readonly at: Point;
    readonly area: Area;
}

export interface GameMap {
    readonly rooms: readonly MapRoom[];
    readonly marks: readonly MapMark[];
    /** where the game would mark a grub, and the room it is in */
    readonly grubs: ReadonlyArray<{
        readonly room: RoomRow;
        readonly at: Point;
        readonly area: Area;
    }>;
}

export function boxOf({ width, height, pivot }: SpriteSize, at: Affine): Box {
    const corner = apply(at, [-pivot[0] * width, -pivot[1] * height]);
    const far = apply(at, [(1 - pivot[0]) * width, (1 - pivot[1]) * height]);
    return {
        x: Math.min(corner[0], far[0]),
        y: Math.min(corner[1], far[1]),
        w: Math.abs(far[0] - corner[0]),
        h: Math.abs(far[1] - corner[1]),
    };
}

class MapReader {
    private readonly scene: Scene;

    constructor(
        private readonly game: UnityGame,
        private readonly file: SerializedFile,
    ) {
        this.scene = new Scene(file);
    }

    read(): GameMap {
        const rooms: MapRoom[] = [];
        const marks: MapMark[] = [];
        const grubs: Array<GameMap['grubs'][number]> = [];
        for (const part of this.scene.childrenOf(this.root())) {
            const area = AREAS.find(a => a.onGameMap === this.name(part));
            if (!area) continue;
            for (const child of this.scene.childrenOf(part)) {
                if (this.name(child) === GRUB_PINS) {
                    append(grubs, this.grubsIn(child, area));
                    continue;
                }
                const room = this.room(child, area);
                if (room) rooms.push(room);
                append(marks, this.marksOn(child, area));
            }
        }
        return { rooms, marks, grubs };
    }

    /* the game ships more than one object of the name: the map is the one with the areas */
    private root(): number {
        const named = this.file
            .idsOf(CLASS.gameObject)
            .filter(id => this.name(id) === MAP_OBJECT)
            .map(id => ({ id, parts: this.scene.childrenOf(id).length }))
            .sort((a, b) => b.parts - a.parts);
        return need(named[0], `${RESOURCES} has no ${MAP_OBJECT}`).id;
    }

    private name(gameObject: number): string {
        return this.scene.gameObject(gameObject).name;
    }

    private point(gameObject: number): Point {
        const { at } = this.scene.place(gameObject);
        return [at.e, at.f];
    }

    private room(child: number, area: Area): MapRoom | null {
        const name = this.name(child);
        /* a second drawing of a room that has one, or an area's name */
        if (!this.game.hasScene(name)) return null;
        /* a room the game gives a place and never draws: a cave behind a door of another */
        const drawing = this.finishedDrawing(child);
        if (!drawing) return null;
        const row = findRoom(name);
        guard(
            row?.area === area.id,
            () => `${name}, in ${area.name}, isn't a room this plugin knows`,
        );
        return {
            ...row,
            box: boxOf(drawing, this.scene.place(child).at),
            fillsBox: drawing.drawn.every(share => share > MOSTLY),
        };
    }

    private finishedDrawing(child: number): SpriteSize | null {
        const parts = componentsOf(this.file.reader(child));
        const rough = parts.find(
            c =>
                this.file.classOf(c.id) === CLASS.monoBehaviour &&
                this.game.scriptName(this.file, c.id) === ROUGH_ROOM,
        );
        if (rough) return this.sprite(fieldsOf(this.file, rough.id).ref());
        const renderer = this.scene.component(child, CLASS.spriteRenderer);
        return renderer === null ? null : this.sprite(spriteOf({ file: this.file, id: renderer }));
    }

    private sprite(ref: { file: number; id: number } | null): SpriteSize {
        return readSpriteSize(this.game.follow(this.file, need(ref, 'a room drawn with nothing')));
    }

    private marksOn(child: number, area: Area): MapMark[] {
        return this.scene.childrenOf(child).flatMap(id => {
            if (!this.name(id).toLowerCase().startsWith('pin_')) return [];
            const renderer = this.scene.component(id, CLASS.spriteRenderer);
            guard(renderer !== null, () => `${this.name(id)} is a mark with no picture`);
            const { name } = this.sprite(spriteOf({ file: this.file, id: renderer }));
            return [{ kind: name.toLowerCase(), at: this.point(id), area }];
        });
    }

    private grubsIn(pins: number, area: Area): Array<GameMap['grubs'][number]> {
        return this.scene.childrenOf(pins).flatMap(id => {
            const room = findRoom(this.name(id));
            return room ? [{ room, at: this.point(id), area }] : [];
        });
    }
}

export function readGameMap(game: UnityGame): GameMap {
    return new MapReader(game, new SerializedFile(game, RESOURCES, true)).read();
}
