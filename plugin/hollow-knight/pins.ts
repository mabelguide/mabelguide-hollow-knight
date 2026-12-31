import { guard, type Condition, type MapLandmark } from '@mabelguide/sdk';
import type { Point } from '../unity/scene.js';
import { need } from '../unity/need.js';
import { AREAS, type Area, type AreaId } from './areas.js';
import { isGrubHome, isReached, isVisited } from './bits.js';
import type { Box, GameMap, MapMark, MapRoom } from './game-map.js';
import { put, takeBack, type Fit } from './frame.js';
import { roomKey, hashOf } from './hash.js';
import { MARK_OF, markId, markKind, namedId } from './marks.js';
import { PIN_CATEGORIES } from './pin-categories.js';
import { isTaken, isUncovered, isUnknown, type Pickup } from './pickups.js';
import { fitOf, isPocketOpen, pocketKey, type RoomPlan } from './room-drawing.js';
import { GRUB_JAR } from './room-file.js';
import { findRoom, type RoomRow } from './rooms.js';
import { isNotKnownSo } from './story.js';
import { STEP_PLACES, type StepMark } from './walkthrough.js';

/* The pins of an area: what the game's own map marks there, and the ways to other areas. */

/** A pin, and where it is on the area's paper: each room's map gives it in the room's own world. */
export interface PaperPin {
    readonly at: Point;
    readonly pin: Omit<MapLandmark, 'world'>;
}

/** As the app takes a place: east, height (unused) and up the screen. */
export const toWorld = ([x, y]: Point): MapLandmark['world'] => [x, 0, y];

/* a thousandth of a tile: every room's map lists its area's pins again, each in the room's own
 * world, and the digits past what anyone sees were a third of what a phone loads */
const PIN_STEPS = 1000;
const nearest = (n: number): number => Math.round(n * PIN_STEPS) / PIN_STEPS;

export const pinIn = ({ at, pin }: PaperPin, fit: Fit): MapLandmark => {
    const [x, y] = takeBack(fit, at);
    return { ...pin, world: toWorld([nearest(x), nearest(y)]) };
};

const areaOf = (id: AreaId): Area =>
    need(
        AREAS.find(a => a.id === id),
        `no area ${id}`,
    );

interface Spot {
    readonly room: RoomRow;
    readonly seen: Seen;
    /** on the paper */
    readonly at: Point;
}

/** What of the drawing a pin goes with, and when that shows. */
type Seen = Required<Pick<MapLandmark, 'cell' | 'revealWhen'>>;

const inRoom = (room: RoomRow): Seen => ({
    cell: roomKey(room.scene),
    revealWhen: isVisited(room),
});

/** A thing in a hidden place shows with that place: its pin would give it away. */
function seenIn(plan: RoomPlan, at: Point): Seen {
    const n = plan.pocketAt(at);
    return n === null
        ? inRoom(plan.room)
        : { cell: pocketKey(plan.room, n), revealWhen: isPocketOpen(plan, n) };
}

const apart = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Which of the area's things each mark is of: the nearest pairs first, a thing for one mark only. */
function thingsMarked(plans: readonly RoomPlan[], marks: readonly MapMark[], paper: Fit) {
    const things = plans.flatMap(plan =>
        [...plan.things, ...plan.ways].map(({ name, at }) => ({
            name,
            spot: { room: plan.room, seen: seenIn(plan, at), at: put(fitOf(plan, paper), at) },
        })),
    );
    const pairs = marks
        .flatMap(mark =>
            things
                .filter(({ name }) => name === MARK_OF[mark.kind])
                .map(({ spot }) => ({ mark, spot, far: apart(spot.at, put(paper, mark.at)) })),
        )
        .sort((a, b) => a.far - b.far);
    const found = new Map<MapMark, Spot>();
    const taken = new Set<Spot>();
    for (const { mark, spot } of pairs) {
        if (found.has(mark) || taken.has(spot)) continue;
        found.set(mark, spot);
        taken.add(spot);
    }
    return found;
}

/* on the game's map: a room is about one across, and a mark is on its room or a little beside it */
const BESIDE = 0.6;

const sizeOf = ({ w, h }: Box): number => w * h;
const inBox = ({ x, y, w, h }: Box, [px, py]: Point): Point => [
    Math.min(Math.max(px, x), x + w),
    Math.min(Math.max(py, y), y + h),
];

/** A mark whose thing isn't in a room of the map (it is behind a door): on the room it is beside. */
export function spotBeside(
    plans: ReadonlyArray<{ readonly room: RoomRow & Pick<MapRoom, 'box'>; readonly shown: Box }>,
    { kind, at }: Pick<MapMark, 'kind' | 'at'>,
    paper: Fit,
): Spot {
    const spots = plans.map(({ room, shown }) => ({ room, shown, on: inBox(room.box, at) }));
    /* rooms lie over each other on the game's map: a mark on two is the smaller one's, which would be
     * lost under the other's name */
    const [nearest] = spots.sort(
        (a, b) => apart(a.on, at) - apart(b.on, at) || sizeOf(a.room.box) - sizeOf(b.room.box),
    );
    guard(nearest && apart(nearest.on, at) < BESIDE, () => `${kind} is on none of the map's rooms`);
    return {
        room: nearest.room,
        seen: inRoom(nearest.room),
        at: put(paper, inBox(nearest.shown, at)),
    };
}

/* a grave and a spring are out in their room: nothing else marked is */
const IN_THE_OPEN = new Set(['pin_backer_ghost', 'pin_spa']);

/** Where a mark that has nothing under it goes: the door of its room to somewhere the map doesn't draw,
 * for what it marks is behind that, else the nearest open ground. The game's map is drawn by hand,
 * and a mark on it can be far from anything of the room itself. */
export function onGround(
    plan: Parameters<typeof fitOf>[0] & Pick<RoomPlan, 'ways' | 'openAt' | 'pocketAt'>,
    { kind, at }: { readonly kind: string; readonly at: Point },
    paper: Fit,
): Point {
    const fit = fitOf(plan, paper);
    const own = takeBack(fit, at);
    const open = plan.openAt(own);
    if (apart(open, own) <= ON_GROUND_WITHIN) return at;
    /* one in a hidden place would say where that is */
    const doors = IN_THE_OPEN.has(kind)
        ? []
        : plan.ways.filter(w => !findRoom(w.to) && plan.pocketAt(w.at) === null);
    const [door] = doors.map(w => put(fit, w.at)).sort((a, b) => apart(a, at) - apart(b, at));
    return door ?? put(fit, open);
}
/* in the game's units: a mark at the very edge of the ground stays there */
const ON_GROUND_WITHIN = 1;

const idOf = (kind: string, room: { readonly scene: string }, n: number) =>
    `${kind}-${hashOf(`${room.scene}|${n}`).toString(36)}`;

function besideIn(plans: readonly RoomPlan[], mark: MapMark, paper: Fit): Spot {
    const spot = spotBeside(plans, mark, paper);
    const plan = need(
        plans.find(p => p.room.scene === spot.room.scene),
        () => `${spot.room.scene} isn't on this map`,
    );
    return { ...spot, at: onGround(plan, { kind: mark.kind, at: spot.at }, paper) };
}

export function pinsOf(
    plans: readonly RoomPlan[],
    { marks, grubs }: Pick<GameMap, 'marks' | 'grubs'>,
    paper: Fit,
): PaperPin[] {
    const things = thingsMarked(plans, marks, paper);
    const met = new Map<string, number>();
    const marked = marks.flatMap((onMap): PaperPin[] => {
        const { named, ...mark } = markKind(onMap.kind);
        const { room, seen, at } = things.get(onMap) ?? besideIn(plans, onMap, paper);
        const same = `${onMap.kind}|${room.scene}`;
        const before = met.get(same) ?? 0;
        met.set(same, before + 1);
        const pin: PaperPin['pin'] = {
            id: markId(onMap.kind, room.scene, before),
            ...mark,
            kind: mark.category === PIN_CATEGORIES.people ? 'npc' : 'poi',
            ...seen,
        };
        if (!named) return [{ at, pin }];
        /* a pin has one label: two take turns */
        const isStranger = isNotKnownSo(named.once);
        return [
            { at, pin: { ...pin, hiddenWhen: { not: isStranger } } },
            {
                at,
                pin: {
                    ...pin,
                    id: namedId(pin.id),
                    label: named.label,
                    hiddenWhen: isStranger,
                },
            },
        ];
    });
    const caught = grubs.map(({ room, at: mark }, n): PaperPin => {
        const { at, cell } = grubAt(plans, room.scene, paper) ?? {
            at: put(paper, mark),
            cell: roomKey(room.scene),
        };
        return {
            at,
            pin: {
                id: idOf('grub', room, n),
                label: 'Grub',
                kind: 'poi',
                category: PIN_CATEGORIES.grubs,
                cell,
                collectedBy: isGrubHome(room),
            },
        };
    });
    return [
        ...marked,
        ...caught,
        ...pickupsOf(plans, paper),
        ...exitsOf(plans, paper),
        ...stepPins(plans, paper),
    ];
}

/*
 * The things to pick up: a "?" while one is there, named once it is taken. One in a hidden place goes
 * with a cell of its own that draws nothing, so its pin is held back as the place is.
 */
function pickupsOf(plans: readonly RoomPlan[], paper: Fit): PaperPin[] {
    return plans.flatMap(plan =>
        plan.pickups.map(({ pickup, at }): PaperPin => {
            const id = pickupId(pickup);
            return {
                at: put(fitOf(plan, paper), at),
                pin: {
                    id,
                    label: pickup.label,
                    kind: 'poi',
                    category: PIN_CATEGORIES.pickups,
                    cell: hiddenIn(plan, { pickup, at }) ? id : roomKey(plan.room.scene),
                    revealWhen: isTaken(pickup),
                    collectedBy: isTaken(pickup),
                    hiddenWhen: isUnknown(pickup),
                },
            };
        }),
    );
}

const pickupId = ({ scene, n }: Pickup): string => idOf('pickup', { scene }, n);

/** When the hidden place a thing is in is open, or the thing taken from it; null for one in the open. */
function hiddenIn(
    plan: RoomPlan,
    { pickup, at }: { readonly pickup: Pickup; readonly at: Point },
): Condition | null {
    const pocket = plan.pocketAt(at);
    const opened = [
        ...(pocket === null ? [] : [isPocketOpen(plan, pocket)]),
        ...(pickup.covers.length > 0 ? [isVisited(plan.room), isUncovered(pickup)] : []),
    ];
    return opened.length === 0 ? null : { any: [isTaken(pickup), { all: opened }] };
}

/** The cells of the things in hidden places, and when each is found. */
export const hiddenPickups = (plans: readonly RoomPlan[]): Array<readonly [string, Condition]> =>
    plans.flatMap(plan =>
        plan.pickups.flatMap(p => {
            const found = hiddenIn(plan, p);
            return found ? [[pickupId(p.pickup), found] as const] : [];
        }),
    );

/** Where the story's steps in these rooms send the player: each is drawn only while it is Next, in a
 * room not visited too, so nothing of it is held back but by Next itself. */
export function stepPins(plans: readonly RoomPlan[], paper: Fit): PaperPin[] {
    return STEP_PLACES.flatMap((step): PaperPin[] => {
        const plan = plans.find(p => p.room.scene === step.scene);
        /* a step of another area */
        if (!plan) return [];
        return [{ at: put(fitOf(plan, paper), spotIn(plan, step)), pin: goalPin(step) }];
    });
}

const goalPin = ({ pinId, title, area }: StepMark): PaperPin['pin'] => ({
    id: pinId,
    label: title,
    kind: 'poi',
    goal: { locationId: area, pinId },
});

function spotIn({ ways, spots, room }: RoomPlan, { spot }: StepMark): Point {
    const found = ways.find(w => w.name === spot) ?? spots.find(s => s.name === spot);
    return need(found, () => `there is no ${spot} in ${room.scene}`).at;
}

/* a grub whose jar the room's file doesn't hold (another file brings it) stays where it is marked */
function grubAt(plans: readonly RoomPlan[], scene: string, paper: Fit) {
    const plan = plans.find(p => p.room.scene === scene);
    const jar = plan?.things.find(t => t.name === GRUB_JAR);
    if (!plan || !jar) return undefined;
    return { at: put(fitOf(plan, paper), jar.at), cell: seenIn(plan, jar.at).cell };
}

/* two doors at the top of one well are one way: in the paper's units */
const SAME_WAY = 80;

/* one pin for each way into another area; the game has a door on both sides of a wall */
function exitsOf(plans: readonly RoomPlan[], paper: Fit): PaperPin[] {
    return plans.flatMap(plan =>
        plan.ways.flatMap((way, n): PaperPin[] => {
            const to = findRoom(way.to);
            if (!to || to.area === plan.room.area) return [];
            const at = put(fitOf(plan, paper), way.at);
            const isSame = (w: RoomPlan['ways'][number]) =>
                w.to === way.to && apart(put(fitOf(plan, paper), w.at), at) < SAME_WAY;
            if (plan.ways.slice(0, n).some(isSame)) return [];
            const area = areaOf(to.area);
            return [
                {
                    at,
                    pin: {
                        id: idOf('exit', plan.room, n),
                        label: `Way to ${area.name}`,
                        kind: 'exit',
                        category: PIN_CATEGORIES.exits,
                        cell: roomKey(plan.room.scene),
                        area: area.id,
                        opensPlace: area.id,
                        revealWhen: isReached(area),
                    },
                },
            ];
        }),
    );
}
