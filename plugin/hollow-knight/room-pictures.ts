import { guard, type AssetDescriptor, type AssetOutput } from '@mabelguide/sdk';
import type { Picture } from '../unity/cut-sprite.js';
import type { UnityGame } from '../unity/game-files.js';
import { Scene } from '../unity/scene.js';
import { AREAS } from './areas.js';
import { isSqueezed, partsOf, pictureIds } from './close-ups.js';
import { coveredGround } from './covered-ground.js';
import { coversOf } from './covers.js';
import { firstLook } from './first-look.js';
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

/* The rooms as the game draws them, each a part of the build: no more than one room's pictures are
 * held at once, a part that fails takes no other with it, and the player's own room comes first. */

interface RoomPart extends AssetDescriptor {
    readonly room: RoomRow;
}

export const ROOM_PARTS: readonly RoomPart[] = AREAS.flatMap(area =>
    ROOMS.filter(r => r.area === area.id).map((room, n, rooms) => ({
        id: `rooms-${area.id}-${n + 1}`,
        label: `Rooms of ${area.name}, ${n + 1} of ${rooms.length}`,
        locations: [roomKey(room.scene)],
        room,
    })),
);

/* they are looked at closely, and are soft and full of colour: any smaller shows */
const QUALITY = 82;

export const paintedMap = (id: string, { width, height, pixels }: Picture): AssetOutput => ({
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
        const open = openGroundOf(file);
        const first = firstLook(game, scene);
        const covered = coveredGround(open, coversOf(game, scene, first));
        const plan = { room, part: partShown(file, open.grid, room), ...open, covered };
        const parts = partsOf(plan, drawings);
        if (parts.length === 0) return [];
        const { pieces } = sceneryOf(game, scene, first);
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
            /* painted all the same: its small picture is on the maps, and only this part says why that
             * can't be */
            if (isSqueezed(plan)) return [];
            const { half, full } = pictureIds(cell);
            return [paintedMap(half, picture.half), paintedMap(full, picture)];
        });
    });
}
