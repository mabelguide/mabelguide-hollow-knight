import {
    ByteWriter,
    ENGINE_SCRIPT,
    sprite,
    texture,
    type FakeFolder,
} from '../unity/game.fixtures.js';
import { CLASS } from '../unity/serialized-file.js';
import { PICTURED } from './pictures.js';

/* Made-up pictures under the names the game's go by: each two pixels square and of one colour, its
 * number on one sheet, so that one taken for another shows. */

const SIDE = 2;
const RGBA32 = 4;
const CHARMS = 40;

export const NAMED = [...new Set(PICTURED.values())];
/** The red of the picture of this name, or of the charm of this number. */
export const redOf = (drawn: string | number): number =>
    typeof drawn === 'string' ? 1 + NAMED.indexOf(drawn) : NAMED.length + 1 + drawn;

export function addPictures(folder: FakeFolder, names = NAMED): void {
    const { resources } = folder;
    const all = NAMED.length + 1 + CHARMS + 1;
    const pixels = Array.from({ length: all }, (_, i) =>
        Array.from({ length: SIDE * SIDE }, () => [i, 90, 30, 255]),
    ).flat(2);
    const sheet = resources.object(
        CLASS.texture,
        texture([SIDE, SIDE * all], RGBA32, folder.stream(pixels)),
    );
    const add = (name: string, red: number): number =>
        resources.object(
            CLASS.sprite,
            sprite(name, [0.2, 0.2], [2, 2], { texture: sheet, from: [0, SIDE * red] }),
        );
    names.forEach(name => add(name, redOf(name)));
    const list = new ByteWriter().i32(CHARMS + 1);
    /* the first is no charm's */
    for (let n = 0; n <= CHARMS; n++) list.ref(add('a charm', redOf(n)));
    /* the engine's own script, in a file no folder has: the game's list is found past it */
    resources.add({ name: 'Engine', scripts: { [ENGINE_SCRIPT]: new ByteWriter() } });
    resources.add({ name: 'Charm Icons', scripts: { CharmIconList: list } });
}
