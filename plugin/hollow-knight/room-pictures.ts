import { guard, type AssetDescriptor, type AssetOutput } from '@mabelguide/sdk';
import type { Picture } from '../unity/cut-sprite.js';
import type { UnityGame } from '../unity/game-files.js';
import { Scene } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { partsOf, pictureIds } from './close-ups.js';
import { partShown } from './frame.js';
import type { MapRoom } from './game-map.js';
import { roomKey } from './hash.js';
import type { Drawings } from './map-pictures.js';
import { openGroundOf } from './open-ground.js';
import { readRoomFile } from './room-file.js';
import { readRoomLight } from './room-light.js';
import { liftOf, type RoomPainter } from './room-paint.js';
import { sceneryOf } from './room-scenery.js';
import { ROOMS, type RoomRow } from './rooms.js';

/* The rooms as the game draws them, a few to each part of a build: a part that fails takes no more
 * than those with it, and the player's own room comes soon. */

const ROOMS_A_PART = 6;

interface RoomsPart extends AssetDescriptor {
    readonly rooms: readonly RoomRow[];
}

export const ROOM_PARTS: readonly RoomsPart[] = AREAS.flatMap(area => {
    const rooms = ROOMS.filter(r => r.area === area.id);
    const count = Math.ceil(rooms.length / ROOMS_A_PART);
    return Array.from({ length: count }, (_, n): RoomsPart => {
        const own = rooms.slice(n * ROOMS_A_PART, (n + 1) * ROOMS_A_PART);
        return {
            id: `rooms-${area.id}-${n + 1}`,
            label: `Rooms of ${area.name}, ${n + 1} of ${count}`,
            locations: own.map(r => roomKey(r.scene)),
            rooms: own,
        };
    });
});

/* they are looked at closely, and are soft and full of colour: any smaller shows */
const QUALITY = 82;

const painted = (id: string, { width, height, pixels }: Picture): AssetOutput => ({
    kind: 'image',
    id,
    purpose: 'map',
    encoding: { format: 'webp', quality: QUALITY },
    width,
    height,
    pixels,
});

export function buildRoomPictures(
    game: UnityGame,
    rooms: readonly MapRoom[],
    drawings: Drawings,
    painter: RoomPainter,
): AssetOutput[] {
    return rooms.flatMap(room => {
        /* read once for all that is asked of it: a file can be read only a few times over */
        const scene = new Scene(game.scene(room.scene));
        const file = readRoomFile(game, room.scene, [], scene);
        const { grid, pockets } = openGroundOf(file);
        const parts = partsOf({ room, part: partShown(file, grid, room), grid, pockets }, drawings);
        if (parts.length === 0) return [];
        const { pieces } = sceneryOf(game, scene);
        const light = readRoomLight(game, scene.file);
        const lift = liftOf(room.area);
        return parts.flatMap(({ cell, from, squares }) => {
            const picture = painter.paint({
                name: room.scene,
                pieces,
                light,
                lift,
                from,
                grid: squares,
            });
            guard(
                picture.missed === 0,
                () =>
                    `${room.scene}: ${picture.missed} pictures are packed in a way that isn't read`,
            );
            const { half, full } = pictureIds(cell);
            return [painted(half, picture.half), painted(full, picture)];
        });
    });
}
