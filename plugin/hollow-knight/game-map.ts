import { append, guard } from '@mabelguide/sdk';
import { componentsOf, fieldsOf, type FoundObject, type UnityGame } from '../unity/game-files.js';
import { need } from '../unity/need.js';
import { apply, Scene, type Affine, type Point } from '../unity/scene.js';
import { CLASS, SerializedFile } from '../unity/serialized-file.js';
import { readSpriteSize, type SpriteSize } from '../unity/sprite.js';
import { spriteOf } from '../unity/sprite-renderer.js';
import { AREAS, type Area } from './areas.js';
import { findPiece, findRoom, type PieceRow, type RoomRow } from './rooms.js';

/*
 * The game's own map, as its files hold it: an object for each area, in it one for each room drawn
 * at its place, and on those the marks the game shows.
 */

const RESOURCES = 'resources.assets';
const MAP_OBJECT = 'Game_Map';
const MOSTLY = 0.85;
const GRUB_PINS = 'Grub Pins';
/** a room drawn roughly until the player maps it: the finished drawing is another sprite */
const ROUGH_ROOM = 'RoughMapRoom';

/** One of its pictures of a room, or of a piece of one, and where it lies. */
export interface Art {
    readonly sprite: FoundObject;
    readonly at: Affine;
}
export interface MapPiece {
    readonly piece: PieceRow;
    readonly art: Art;
}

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
    readonly art: Art;
    readonly pieces: readonly MapPiece[];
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

/* by the name the game gives it: a room's own, and what is after its last underscore; these aren't */
const ODD_PIECES: ReadonlyMap<string, string> = new Map([
    ['Ruins1_31_top_2', 'Ruins1_31b'],
    ['Waterways_04_part_b', 'Waterways_04'],
]);
const roomOfPiece = (name: string): string =>
    ODD_PIECES.get(name) ?? name.slice(0, name.lastIndexOf('_'));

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
            const pieces = this.piecesOf(part);
            for (const child of this.scene.childrenOf(part)) {
                if (this.name(child) === GRUB_PINS) {
                    append(grubs, this.grubsIn(child, area));
                    continue;
                }
                const room = this.room(child, area, pieces);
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

    private room(
        child: number,
        area: Area,
        pieces: ReadonlyMap<string, MapPiece[]>,
    ): MapRoom | null {
        const name = this.name(child);
        /* a second drawing of a room that has one, or an area's name */
        if (!this.game.hasScene(name)) return null;
        /* a room the game gives a place and never draws: a cave behind a door of another */
        const art = this.finishedArt(child);
        if (!art) return null;
        const drawing = readSpriteSize(art.sprite);
        const row = findRoom(name);
        guard(
            row?.area === area.id,
            () => `${name}, in ${area.name}, isn't a room this plugin knows`,
        );
        return {
            ...row,
            box: boxOf(drawing, this.scene.place(child).at),
            fillsBox: drawing.drawn.every(share => share > MOSTLY),
            art,
            pieces: pieces.get(name) ?? [],
        };
    }

    /* a piece goes with the room it is named after */
    private piecesOf(part: number): Map<string, MapPiece[]> {
        const found = new Map<string, MapPiece[]>();
        for (const child of this.scene.childrenOf(part)) {
            const piece = findPiece(this.name(child));
            const art = piece && this.finishedArt(child);
            if (!art) continue;
            const room = roomOfPiece(piece.name);
            found.set(room, [...(found.get(room) ?? []), { piece, art }]);
        }
        return found;
    }

    private finishedArt(child: number): Art | null {
        const renderer = this.scene.component(child, CLASS.spriteRenderer);
        const drawn = renderer === null ? null : spriteOf({ file: this.file, id: renderer });
        if (!drawn) return null;
        const rough = componentsOf(this.file.reader(child)).find(
            c =>
                this.file.classOf(c.id) === CLASS.monoBehaviour &&
                this.game.scriptName(this.file, c.id) === ROUGH_ROOM,
        );
        const sprite = rough ? fieldsOf(this.file, rough.id).ref() : drawn;
        const { at } = this.scene.place(child);
        return { sprite: this.game.follow(this.file, sprite), at };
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
