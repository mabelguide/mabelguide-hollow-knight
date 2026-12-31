import { getMonoStatic, type Bytes, type MonoFound, type MonoQuery } from '@mabelguide/sdk';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { LIST, LIST_CLASS, NO_OBJECT, Objects, Unread } from '../unity/objects.js';
import type { Point } from '../unity/scene.js';
import { finished, MOST_UNFINISHED, unfinished, type Look } from '../unity/steady.js';
import { isHider, wallBit } from './bits.js';
import {
    BAG_COUNTS,
    BAG_YESES,
    bagHeld,
    CHARM_COUNTS,
    CHARM_YESES,
    charmsHeld,
    WORN_FIELDS,
    type CharmsNow,
    type HeldNow,
    type Read,
} from './items.js';
import { isPickupName, PICKUP_FIELDS, pickupKey, type PickupField } from './pickups.js';
import { findRoom } from './rooms.js';
import { STORY_COUNTS, STORY_YESES, storyHeld, type StoryFact } from './story.js';

/*
 * The running game's own objects: the room, the player and what the save says of them. Class and
 * field names are from the game's own code; nothing here is an address. The game changes them while
 * they are read: anything that can't be so ends the look.
 */

const own = (name: string) => ({ assembly: 'Assembly-CSharp', name });

/* the fields read together, and their bytes */
const VITAL_PARTS = {
    health: 4,
    maxHealth: 4,
    healthBlue: 4,
    MPCharge: 4,
    maxMP: 4,
    MPReserve: 4,
    MPReserveMax: 4,
    geo: 4,
    /* each one freed: the game's list of them has rooms, and one room has three */
    grubsCollected: 4,
    /* the map that marks them, had before the first is freed */
    hasPinGrub: 1,
} as const;
/* the save's word that lifeblood was met */
const COCOONS_MET = 'scenesEncounteredCocoon';
const HERO = '<hero_ctrl>k__BackingField';
const THING_PARTS = { id: 8, sceneName: 8, activated: 1 };

const YES_BYTES = 1;
const COUNT_BYTES = 4;
/* the save's own fields again, by what they are asked for: a query's class takes 64 */
const SAVE_CLASS = own('PlayerData');
const BAG = { cls: 'bag', yeses: BAG_YESES, counts: BAG_COUNTS } as const;
const CHARMS = { cls: 'charms', yeses: CHARM_YESES, counts: CHARM_COUNTS } as const;
const STORY = { cls: 'story', yeses: STORY_YESES, counts: STORY_COUNTS } as const;
const FINDS = { cls: 'finds', yeses: PICKUP_FIELDS, counts: [] } as const;
const WORN = { cls: 'worn', yeses: WORN_FIELDS, counts: [] } as const;
const fieldsOf = ({ yeses, counts }: { yeses: readonly string[]; counts: readonly string[] }) => ({
    ...SAVE_CLASS,
    fields: [...yeses, ...counts],
});

export const QUERY: MonoQuery = {
    game: {
        ...own('GameManager'),
        fields: ['gameState', 'sceneName', HERO, 'playerData'],
        statics: ['_instance'],
    },
    hero: { ...own('HeroController'), fields: ['positionHistory', 'cState', 'm_CachedPtr'] },
    heroState: { ...own('HeroControllerStates'), fields: ['facingRight'] },
    save: {
        ...SAVE_CLASS,
        fields: [...Object.keys(VITAL_PARTS), COCOONS_MET, 'scenesVisited', 'scenesGrubRescued'],
    },
    [BAG.cls]: fieldsOf(BAG),
    [CHARMS.cls]: fieldsOf(CHARMS),
    [WORN.cls]: fieldsOf(WORN),
    [FINDS.cls]: fieldsOf(FINDS),
    [STORY.cls]: fieldsOf(STORY),
    rooms: { ...own('SceneData'), fields: ['persistentBoolItems'], statics: ['_instance'] },
    thing: { ...own('PersistentBoolData'), fields: Object.keys(THING_PARTS) },
    [LIST]: LIST_CLASS,
};

/* `GlobalEnums.GameState` */
const [INACTIVE, MAIN_MENU, PLAYING, PRIMER] = [0, 1, 4, 8];
export const PAUSED = 5;
export const CUTSCENE = 7;
/* every state there is */
const STATES = PRIMER;
/* the player stands in the room the game names; between two rooms, one of them changes first */
const IN_A_ROOM: readonly number[] = [PLAYING, PAUSED, CUTSCENE];
const NO_SAVE: readonly number[] = [INACTIVE, MAIN_MENU, PRIMER];
const MENU_SCENE = 'Menu_Title';

/* well past the game's own, and far short of a misread number */
const MOST_UNITS = 100_000;
const MOST_SCENES = 2000;
const MOST_COUNT = 10_000_000;
const NAME_CHARS = 120;
/* what one poll reads of a long list's names: the sandbox gives a poll 250 ms */
const NAMES_A_POLL = 100;
/* and of the things in the rooms, of which a save has more the further it is */
const THINGS_A_POLL = 200;
/* about twice the game's own; all of them read before a part is given up on */
const MOST_THINGS = THINGS_A_POLL * MOST_UNFINISHED;

export interface Player {
    /** in the room's own world */
    readonly at: Point;
    readonly facesRight: boolean;
}

export interface Place {
    readonly scene: string;
    /** null while the game has nobody to play */
    readonly player: Player | null;
}

/** The catalogue's counters (pack.ts); what the player hasn't met yet is left out. */
export interface VitalsNow {
    readonly masks: number;
    readonly masksMax: number;
    readonly soul: number;
    readonly soulMax: number;
    readonly geo: number;
    readonly lifeblood?: number;
    readonly soulReserve?: number;
    readonly grubs?: number;
}

/** Nothing but the menu, or a save being played. */
export interface Session {
    readonly state: number;
    readonly scene: string;
    readonly game: bigint;
    readonly save: bigint;
}

/** What the save has written down of the things in the rooms. */
export interface RoomRecords {
    /** the walls broken and the covers lifted, as bits */
    readonly walls: readonly number[];
    /** by `pickupKey`: whether each thing to pick up is taken, and what covers it gone */
    readonly pickups: ReadonlyMap<string, boolean>;
}
interface RoomRecord {
    readonly isDone: boolean;
    /** null for one of nothing that hides a place, or not done yet */
    readonly bit: number | null;
    /** undefined for one of no thing to pick up, nor of what covers one */
    readonly key: string | undefined;
}

function keepOnly(kept: Map<bigint, unknown>, places: readonly bigint[]): void {
    const now = new Set(places);
    for (const at of kept.keys()) if (!now.has(at)) kept.delete(at);
}

export class RunningGame {
    private readonly objects: Objects;
    private readonly game: bigint;
    private readonly rooms: bigint;
    /* names already read, by where they are, for as long as they are on their list: the game may put
     * something else there after */
    private readonly names = {
        scenesVisited: new Map<bigint, string>(),
        scenesGrubRescued: new Map<bigint, string>(),
    };
    /* read some at a time, round and round: the game puts a new record in the place of the old one, so
     * what a place on the list held last time says nothing of it now */
    private readonly things = {
        list: NO_OBJECT,
        /** the place to read from next */
        next: 0,
        /** whether every place was read since the list was new */
        isWhole: false,
        /** what each place's record says, but for those nothing asks for */
        found: new Map<number, RoomRecord>(),
    };

    constructor(memory: GameMemory, classes: MonoFound) {
        this.objects = new Objects(memory, classes);
        this.game = getMonoStatic(classes, 'game', '_instance');
        this.rooms = getMonoStatic(classes, 'rooms', '_instance');
    }

    /** What is played; null in the menu, and before the game has started. */
    session(): Look<Session> {
        const game = this.objects.objectAt(this.game);
        const save =
            game === NO_OBJECT ? NO_OBJECT : this.objects.followOne(game, 'game', 'playerData');
        if (save === NO_OBJECT) return finished<Session>(null);
        const [read] = this.objects.each([game], 'game', 'gameState', 4);
        const state = read?.readInt32LE() ?? -1;
        if (state < 0 || state > STATES) throw new Unread(`a game in state ${state}`);
        const [scene] = this.objects.texts(
            [this.objects.followOne(game, 'game', 'sceneName')],
            NAME_CHARS,
        );
        if (NO_SAVE.includes(state) || !scene || scene === MENU_SCENE)
            return finished<Session>(null);
        return finished({ state, scene, game, save });
    }

    /** The next save is another player's, and its names may take the places of this one's. */
    forget(): void {
        for (const kept of Object.values(this.names)) kept.clear();
        this.startOver(NO_OBJECT);
    }

    private startOver(list: bigint): void {
        Object.assign(this.things, { list, next: 0, isWhole: false });
        this.things.found.clear();
    }

    /** Null on the way from one room to the next. */
    place({ state, scene, game }: Session): Place | null {
        if (!IN_A_ROOM.includes(state)) return null;
        return { scene, player: this.player(this.objects.followOne(game, 'game', HERO)) };
    }

    private player(hero: bigint): Player | null {
        if (hero === NO_OBJECT) return null;
        /* a destroyed Unity object stays in memory with its last values, its engine half gone */
        if (this.objects.followOne(hero, 'hero', 'm_CachedPtr') === NO_OBJECT) return null;
        const history = this.objects.followOne(hero, 'hero', 'positionHistory');
        const states = this.objects.followOne(hero, 'hero', 'cState');
        if (history === NO_OBJECT || states === NO_OBJECT) return null;
        const at = this.objects.firstPoint(history);
        if (!at.every(n => Math.abs(n) <= MOST_UNITS)) throw new Unread(`a player at ${at.join()}`);
        const [facing] = this.objects.each([states], 'heroState', 'facingRight', 1);
        return { at, facesRight: facing?.readUInt8() === 1 };
    }

    vitals({ save }: Session): VitalsNow {
        const { at, read } = this.objects.parts([save], 'save', VITAL_PARTS);
        const count = (field: Exclude<keyof typeof VITAL_PARTS, 'hasPinGrub'>) =>
            countIn(read[0], at(field), field);
        const now = {
            masks: count('health'),
            masksMax: count('maxHealth'),
            soul: count('MPCharge'),
            soulMax: count('maxMP'),
            geo: count('geo'),
        };
        /* a save half filled in */
        if (now.masksMax === 0) throw new Unread('a player of no masks');
        const lifeblood = count('healthBlue');
        const grubs = count('grubsCollected');
        const marksGrubs = yesIn(read[0], at('hasPinGrub'), 'hasPinGrub');
        return {
            ...now,
            ...(lifeblood > 0 || this.hasMetCocoon(save) ? { lifeblood } : {}),
            ...(count('MPReserveMax') > 0 ? { soulReserve: count('MPReserve') } : {}),
            ...(grubs > 0 || marksGrubs ? { grubs } : {}),
        };
    }

    private hasMetCocoon(save: bigint): boolean {
        const met = this.objects.followOne(save, 'save', COCOONS_MET);
        if (met === NO_OBJECT) throw new Unread(`no ${COCOONS_MET}`);
        return this.objects.held(met, MOST_SCENES).count > 0;
    }

    /** Everything carried but the charms. */
    bag({ save }: Session): HeldNow {
        return bagHeld(this.asked(save, BAG));
    }

    charms({ save }: Session): CharmsNow {
        return charmsHeld(this.asked(save, CHARMS), this.asked(save, WORN).is);
    }

    /** What the story has come to, for the steps to ask. */
    story({ save }: Session): readonly StoryFact[] {
        return storyHeld(this.asked(save, STORY));
    }

    /* a class's fields in one read, of one moment */
    private asked<Yes extends string, Count extends string>(
        save: bigint,
        { cls, yeses, counts }: { cls: string; yeses: readonly Yes[]; counts: readonly Count[] },
    ): Read<Yes, Count> {
        const sizes: Record<string, number> = {};
        for (const field of yeses) sizes[field] = YES_BYTES;
        for (const field of counts) sizes[field] = COUNT_BYTES;
        const { at, read } = this.objects.parts([save], cls, sizes);
        return {
            is: field => yesIn(read[0], at(field), field),
            count: (field, most = MOST_COUNT) => countIn(read[0], at(field), field, most),
        };
    }

    /** The rooms in one of the save's own lists. */
    scenes(
        { save }: Session,
        field: 'scenesVisited' | 'scenesGrubRescued',
    ): Look<readonly string[]> {
        const list = this.objects.followOne(save, 'save', field);
        if (list === NO_OBJECT) throw new Unread(`no ${field}`);
        const { items, count } = this.objects.held(list, MOST_SCENES);
        const places = this.objects.array(items, count).filter(at => at !== NO_OBJECT);
        const names = this.names[field];
        keepOnly(names, places);
        const fresh = places.filter(at => !names.has(at));
        const now = fresh.slice(0, NAMES_A_POLL);
        const read = this.objects.texts(now, NAME_CHARS);
        now.forEach((at, i) => {
            const name = read[i];
            if (name === null || name === undefined)
                throw new Unread(`a room of no name in ${field}`);
            names.set(at, name);
        });
        if (fresh.length > now.length) return unfinished<readonly string[]>(null);
        return finished(places.flatMap(at => names.get(at) ?? []));
    }

    /** The save's own word for the things to pick up that a record alone can't settle. */
    finds({ save }: Session): (field: PickupField) => boolean {
        return this.asked(save, FINDS).is;
    }

    /** The walls broken and the things taken. The game writes them down when the player leaves the
     * room. */
    records(): Look<RoomRecords> {
        const rooms = this.objects.objectAt(this.rooms);
        if (rooms === NO_OBJECT) throw new Unread('no record of the rooms');
        const list = this.objects.followOne(rooms, 'rooms', 'persistentBoolItems');
        if (list === NO_OBJECT) throw new Unread('no list of things in rooms');
        /* a list of its own for each save */
        if (list !== this.things.list) this.startOver(list);
        const { items, count } = this.objects.held(list, MOST_THINGS);
        const { found, next } = this.things;
        for (const place of found.keys()) if (place >= count) found.delete(place);
        const from = next < count ? next : 0;
        const places = this.objects.array(items, Math.min(count - from, THINGS_A_POLL), from);
        const read = this.recordsIn(places);
        places.forEach((_, i) => {
            const record = read.get(i);
            if (record === undefined) found.delete(from + i);
            else found.set(from + i, record);
        });
        this.things.next = from + places.length;
        this.things.isWhole ||= this.things.next >= count;
        if (!this.things.isWhole) return unfinished<RoomRecords>(null);
        const all = [...found.values()];
        return finished({
            walls: all.flatMap(r => r.bit ?? []),
            pickups: new Map(
                all.flatMap(r => (r.key === undefined ? [] : [[r.key, r.isDone] as const])),
            ),
        });
    }

    /* what these records say, by which of them each is */
    private recordsIn(places: readonly bigint[]): ReadonlyMap<number, RoomRecord> {
        const things = places.flatMap((thing, n) => (thing === NO_OBJECT ? [] : [{ thing, n }]));
        const { at, read } = this.objects.parts(
            things.map(t => t.thing),
            'thing',
            THING_PARTS,
        );
        const all = things.flatMap(({ n }, i) => {
            const bytes = read[i];
            if (!bytes) return [];
            const isDone = yesIn(bytes, at('activated'), 'a thing done');
            const id = bytes.readBigUInt64LE(at('id'));
            return [{ n, isDone, id, scene: bytes.readBigUInt64LE(at('sceneName')) }];
        });
        const names = this.textsOf(all.map(d => d.id));
        const asked = all.flatMap((d, i) => {
            const name = names[i];
            const isAsked = name && ((d.isDone && isHider(name)) || isPickupName(name));
            return isAsked ? [{ ...d, name }] : [];
        });
        const scenes = this.textsOf(asked.map(b => b.scene));
        return new Map(
            asked.flatMap(({ n, name, isDone }, i): Array<[number, RoomRecord]> => {
                const scene = scenes[i];
                if (!scene) return [];
                const key = pickupKey(scene, name);
                const isOnMap = findRoom(scene) !== undefined;
                const bit = isDone && isOnMap && isHider(name) ? wallBit(scene, name) : null;
                return key === undefined && bit === null ? [] : [[n, { isDone, bit, key }]];
            }),
        );
    }

    private textsOf(places: readonly bigint[]): ReadonlyArray<string | null> {
        return this.objects.texts(places, NAME_CHARS);
    }
}

function yesIn(read: Bytes | undefined, at: number, what: string): boolean {
    const yes = read?.readUInt8(at) ?? -1;
    if (yes !== 0 && yes !== 1) throw new Unread(`${what} of ${yes}`);
    return yes === 1;
}

function countIn(read: Bytes | undefined, at: number, what: string, most = MOST_COUNT): number {
    const count = read?.readInt32LE(at) ?? -1;
    if (count < 0 || count > most) throw new Unread(`${what} of ${count}`);
    return count;
}
