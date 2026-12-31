import {
    createEvaluationContext,
    evaluate,
    findRowPin,
    getMissionStatus,
    type CatalogueMission,
    type GameState,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { need } from '../unity/need.js';
import { markId, namedId } from './marks.js';
import { missionsShown } from './missions.fixtures.js';
import { pack } from './pack.js';
import { findRoom, ROOMS } from './rooms.js';
import { FakeGame, NEW_SAVE, type FakeState } from './running.fixtures.js';
import { QUERY } from './running.js';
import { source } from './source.js';
import { STATIONS, TOLL_STATIONS, TOWN_STATION } from './stations.js';

const errand = (title: string): CatalogueMission =>
    need(
        pack.catalogue.missions.find(m => m.title === title),
        title,
    );

function save(over: Partial<FakeState> = {}): GameState {
    const held = { ...NEW_SAVE, ...over.held };
    const { memory } = new FakeGame({ scene: 'Town', ...over, held });
    const session = need(source.createSession(memory), 'no session');
    session.poll();
    return need(session.poll(), 'no state');
}
const statusIn = (m: CatalogueMission, now: GameState) =>
    getMissionStatus(m, now, createEvaluationContext(pack.catalogue, now));
const isThere = (m: CatalogueMission, now: GameState) =>
    evaluate(need(m.availableWhen, 'always there'), now) === 'met';

describe('stag stations (HK-41)', () => {
    it.each(TOLL_STATIONS.map(s => [s.name, s] as const))(
        'HK-41: %s is there once its room is seen, and open by its own field alone',
        (name, { field, scene, area }) => {
            const m = errand(`Stags to ${name}`);
            expect(findRoom(scene)?.area).toBe(area);
            const others = STATIONS.filter(s => s.field !== field);
            expect(isThere(m, save({ visited: others.map(s => s.scene) }))).toBe(false);
            expect(isThere(m, save({ visited: [scene] }))).toBe(true);
            const opened = Object.fromEntries(others.map(s => [s.field, true]));
            expect(statusIn(m, save({ visited: [scene], held: opened }))).toBe('active');
            expect(statusIn(m, save({ visited: [scene], held: { [field]: true } }))).toBe('done');
        },
    );

    it('HK-41: the town’s waits for another to be open, for a stag has to ride there', () => {
        const m = errand(`Stags to ${TOWN_STATION.name}`);
        expect(isThere(m, save({ visited: ['Town'] }))).toBe(false);
        const now = save({ held: { openedDeepnest: true } });
        expect(isThere(m, now)).toBe(true);
        expect(statusIn(m, now)).toBe('active');
        expect(statusIn(m, save({ held: { openedTownBuilding: true } }))).toBe('done');
    });

    it('HK-41: the town’s own field is not the one that every new save has set', () => {
        /* `openedTown` puts the town on the stag's list from the start; its doors are still shut */
        expect(QUERY.story?.fields).not.toContain('openedTown');
    });
});

describe('grubs and the nail (HK-41)', () => {
    const grubs = errand('Free the grubs');
    const nail = errand('Have the nail reforged');

    it('HK-41: the grubs are one count, there from the first freed or their father met', () => {
        expect(isThere(grubs, save())).toBe(false);
        expect(isThere(grubs, save({ visited: ['Crossroads_38'] }))).toBe(true);
        /* the count itself waits for the first one (HK-33): none is free, which is known all the same */
        expect(statusIn(grubs, save({ visited: ['Crossroads_38'] }))).toBe('active');
        for (const scene of ['Crossroads_05', 'Waterways_13']) {
            const one = save({ grubs: [scene] });
            expect(isThere(grubs, one)).toBe(true);
            expect(one.counters?.[need(grubs.progress, 'no count').counter]).toBe(1);
            expect(statusIn(grubs, one)).toBe('active');
        }
        /* three share one room, and the game's list has that room once */
        const TOWER = 'Ruins2_11';
        const { target } = need(grubs.progress, 'no count');
        const alone = ROOMS.map(r => r.scene).filter(scene => scene !== TOWER);
        const every = [TOWER, TOWER, TOWER, ...alone].slice(0, target);
        expect(statusIn(grubs, save({ grubs: every }))).toBe('done');
        expect(statusIn(grubs, save({ grubs: every.slice(1) }))).toBe('active');
    });

    it('HK-41: the first grub counts too where its room is on no map of the game’s', () => {
        const one = save({ grubs: ['Ruins_House_01'] });
        expect(findRoom('Ruins_House_01')).toBeUndefined();
        expect(isThere(grubs, one)).toBe(true);
        expect(missionsShown(one, 'found')).toContain('- Free the grubs');
    });

    it('HK-44: the smith’s pin is the one of the two that the Map shows', () => {
        const pinIn = (now: GameState) =>
            findRowPin(nail.pins, now, createEvaluationContext(pack.catalogue, now))?.pinId;
        const smith = markId('pin_shop_nailsmith', 'Ruins1_04');
        const visited = ['Ruins1_04'];
        expect(pinIn(save({ visited }))).toBe(smith);
        expect(pinIn(save({ visited, held: { metNailsmith: true } }))).toBe(namedId(smith));
    });

    it('HK-41: his home is on the Map only once it is seen', () => {
        const pinIn = (now: GameState) =>
            findRowPin(grubs.pins, now, createEvaluationContext(pack.catalogue, now));
        expect(pinIn(save({ grubs: ['Crossroads_05'] }))).toBeNull();
        expect(pinIn(save({ visited: ['Crossroads_38'] }))?.locationId).toBe('crossroads');
    });

    it.each([0, 1, 2, 3, 4])('HK-41: %i times reforged ticks as many steps', times => {
        const now = save({ visited: ['Ruins1_04'], held: { nailSmithUpgrades: times } });
        const ticked = (nail.steps ?? []).filter(s => evaluate(s.done, now) === 'met');
        expect(ticked.map(s => s.id)).toEqual((nail.steps ?? []).slice(0, times).map(s => s.id));
        expect(statusIn(nail, now)).toBe(times === 4 ? 'done' : 'active');
        expect(isThere(nail, now)).toBe(true);
        expect(isThere(nail, save({ held: { nailSmithUpgrades: times } }))).toBe(false);
    });

    it('HK-41: no errand, heading or count is there before its place is seen, at any level', () => {
        for (const level of ['found', 'left', 'all'] as const)
            expect(missionsShown(save(), level).filter(l => l.startsWith('['))).toEqual([]);
    });
});
