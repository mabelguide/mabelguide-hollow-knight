import type { GamePhase, GameState, Position3D } from '@gameslate/sdk';
import type { GameMemory, GamePlugin } from '@gameslate/sdk/plugin';
import { finished, Steady } from '../unity/steady.js';
import {
    areaBits,
    BROKEN_SET,
    GRUBS_SET,
    HERE_SET,
    REACHED_SET,
    reachedBits,
    roomBits,
    VISITED_KNOWN,
    VISITED_SET,
    wallBits,
} from './bits.js';
import { BUILD_ID, GAME_ID } from './game-id.js';
import { roomKey } from './hash.js';
import { ITEMS_KNOWN, WORN_SET, wornBits } from './items.js';
import { toWorld } from './pins.js';
import { findRoom, type RoomRow } from './rooms.js';
import { STORY_SET, storyBits } from './story.js';
import {
    CUTSCENE,
    PAUSED,
    QUERY,
    RunningGame,
    type Place,
    type Player,
    type Session,
} from './running.js';

/*
 * Follows the running game (running.ts). While it can't be read, whether it is still starting or
 * its Mono is one GameSlate doesn't know, the maps still open and nothing is claimed.
 */

/* a place no map has: nothing opens by itself */
const NOWHERE = 'unknown';
/* the rest are play: a way between two rooms is no loading screen to the player */
const PHASES: ReadonlyMap<number, GamePhase> = new Map([
    [PAUSED, 'paused'],
    [CUTSCENE, 'cutscene'],
]);
const EAST = 90;
const WEST = 270;

const NOTHING_READ = {
    phase: 'title',
    locationId: NOWHERE,
    position: null,
    objectives: {},
    flags: { [VISITED_KNOWN]: false, [ITEMS_KNOWN]: false },
} satisfies Omit<GameState, 'provenance'>;

/** The room the map shows, and where in it the player stands or left it from. */
interface OnMap {
    readonly room: RoomRow;
    readonly position: Position3D | null;
}

/* A player who stands still trembles in the sixth decimal, and each change is sent to every page. */
const STEPS_A_UNIT = 100;
const steady = (n: number): number => Math.round(n * STEPS_A_UNIT) / STEPS_A_UNIT;

const positionIn = ({ index }: RoomRow, { at, facesRight }: Player): Position3D => {
    const [x, y, z] = toWorld([steady(at[0]), steady(at[1])]);
    return { x, y, z, roomId: index, headingDeg: facesRight ? EAST : WEST };
};

function reader(memory: GameMemory): () => Omit<GameState, 'provenance'> {
    let parts: ReturnType<typeof partsOf> | null = null;
    let seen: OnMap | null = null;

    /* A shop, a dream or a palace is no room of the game's map: the player is shown where they went
     * in, until they are back on it. */
    const follow = (place: Place | null): OnMap | null => {
        const room = place && findRoom(place.scene);
        if (room) {
            const held = seen?.room === room ? seen.position : null;
            const position = place.player ? positionIn(room, place.player) : held;
            seen = { room, position };
        }
        return seen;
    };

    return () => {
        if (!parts) {
            const classes = memory.mono?.find(QUERY);
            if (classes?.kind !== 'found') return NOTHING_READ;
            parts = partsOf(memory, new RunningGame(memory, classes));
            /* the lookup was this poll's work */
            return NOTHING_READ;
        }
        const session = parts.open();
        if (!session) {
            seen = null;
            return NOTHING_READ;
        }
        const here = follow(parts.place.read());
        const vitals = parts.vitals.read();
        const visited = parts.visited.read();
        const grubs = parts.grubs.read();
        const marksGrubs = parts.marksGrubs.read() ?? false;
        const walls = parts.walls.read();
        const bag = parts.bag.read();
        const charms = parts.charms.read();
        const story = parts.story.read();
        /* a list without its charms would say there are none */
        const held = bag && charms && [...bag.inventory, ...charms.inventory];
        /* the game writes a room down once the player is in it */
        const been = visited && [...visited, session.scene];
        return {
            ...NOTHING_READ,
            phase: PHASES.get(session.state) ?? 'in_stage',
            locationId: here ? roomKey(here.room.scene) : NOWHERE,
            position: here?.position ?? null,
            ...(held ? { inventory: held } : {}),
            flags: {
                [VISITED_KNOWN]: Boolean(been),
                [ITEMS_KNOWN]: Boolean(held),
            },
            flagSets: {
                ...(here ? { [HERE_SET]: areaBits([here.room.scene]) } : {}),
                ...(been
                    ? { [VISITED_SET]: roomBits(been), [REACHED_SET]: reachedBits(been) }
                    : {}),
                ...(grubs ? { [GRUBS_SET]: roomBits(grubs) } : {}),
                ...(story && been ? { [STORY_SET]: storyBits(story, been) } : {}),
                ...(walls ? { [BROKEN_SET]: wallBits(walls) } : {}),
                ...(charms ? { [WORN_SET]: wornBits(charms.worn) } : {}),
            },
            counters: {
                ...vitals,
                ...bag?.counters,
                ...charms?.counters,
                ...(grubs && (grubs.length > 0 || marksGrubs) ? { grubs: grubs.length } : {}),
            },
        };
    };
}

/* Each part apart, so that one that can't be read leaves the others; all of them anew for each save. */
function partsOf(memory: GameMemory, game: RunningGame) {
    let now: Session | null = null;
    const session = new Steady('the game', memory, () => game.session());
    const inSave = <T>(what: string, look: (open: Session) => ReturnType<Steady<T>['look']>) =>
        new Steady<T>(what, memory, () => (now ? look(now) : finished<T>(null)));
    return {
        open: () => (now = session.read()),
        place: inSave("the player's place", s => finished(game.place(s))),
        vitals: inSave("the player's masks and soul", s => finished(game.vitals(s))),
        visited: inSave('the rooms visited', s => game.scenes(s, 'scenesVisited')),
        grubs: inSave('the grubs freed', s => game.scenes(s, 'scenesGrubRescued')),
        bag: inSave('the things carried', s => finished(game.bag(s))),
        charms: inSave('the charms', s => finished(game.charms(s))),
        story: inSave('how far the story is', s => finished(game.story(s))),
        marksGrubs: inSave('whether grubs are marked', s => finished(game.marksGrubs(s))),
        walls: inSave('the walls broken', () => game.walls()),
    };
}

export const source: GamePlugin = {
    gameId: GAME_ID,
    stateSchemaVersion: 2,
    capabilities: ['map_2d', 'location', 'stats', 'inventory', 'objectives'],
    supportedBuildIds: new Map([[BUILD_ID, { region: 'Steam, Windows (1.5.12620)' }]]),
    executableHints: ['hollow_knight.exe'],
    createSession: memory => {
        const read = reader(memory);
        return {
            poll: () => ({ ...read(), provenance: { source: 'ram', asOf: Date.now() } }),
            close: () => {},
        };
    },
};
