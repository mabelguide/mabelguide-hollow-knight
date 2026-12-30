import {
    createEvaluationContext,
    evaluate,
    findNextStep,
    getMissionReach,
    getMissionStatus,
    getStepStatus,
    isMissionAvailable,
    isMissionSectionWithheld,
    namesMatcher,
    reachedAreas,
    spoilerView,
    unseenNames,
    walkthroughReach,
    type Condition,
    type ConditionResult,
    type GameState,
    type LocationMeta,
    type SpoilerLevel,
} from '@mabelguide/sdk';
import { need } from '../unity/need.js';
import { AREAS } from './areas.js';
import { isReached } from './bits.js';
import { pack } from './pack.js';

/* What Missions draws at a spoiler level, a line each, by the core's own rules: the next step, the
 * chapters with their steps ("?" for one kept back), how many chapters are kept back, and the errands
 * under their headings. */

const { catalogue } = pack;

const PLACES: Record<string, Pick<LocationMeta, 'name' | 'reachedWhen'>> = Object.fromEntries(
    AREAS.map(area => [area.id, { name: area.name, reachedWhen: isReached(area) }]),
);

/** Whether the app offers a Side Quests tab: only for a side mission its `when` doesn't take away. */
export function hasSideQuests(state: GameState): boolean {
    const ctx = createEvaluationContext(catalogue, state);
    return catalogue.missions.some(
        m => m.group === 'side' && !(m.when && evaluate(m.when, state, ctx) === 'unmet'),
    );
}

export function missionsShown(state: GameState, level: SpoilerLevel): string[] {
    const ctx = createEvaluationContext(catalogue, state);
    const reached = reachedAreas(PLACES, state, ctx);
    const namesUnseen = namesMatcher(
        unseenNames({
            catalogue,
            state,
            ctx,
            level,
            isRevealed: () => false,
            unvisitedAreas: AREAS.filter(a => !reached.includes(a.id)).map(a => a.name),
        }),
    );
    const view = (
        thing: { title: string; revealWhen?: Condition | undefined },
        found: ConditionResult,
        kind: 'find' | 'title',
    ) =>
        spoilerView(level, {
            found,
            kind,
            namesUnseen: namesUnseen(thing.title),
            ...(thing.revealWhen ? { safe: evaluate(thing.revealWhen, state, ctx) } : {}),
        });
    const walkthrough = need(catalogue.walkthrough, 'no walkthrough');
    const next = findNextStep(walkthrough, state, ctx);
    const reach = walkthroughReach(walkthrough, state, ctx);
    const chapters = walkthrough.chapters.map(chapter => ({
        chapter,
        isShown: view(chapter, reach.chapter(chapter.id), 'find') === 'shown',
    }));
    const kept = chapters.filter(c => !c.isShown).length;
    const sections = [...new Set(catalogue.missions.map(m => m.section))].filter(
        section =>
            !isMissionSectionWithheld(
                level,
                { section, sections: catalogue.missionSections },
                state,
                ctx,
            ),
    );
    return [
        ...(next ? [`Next: ${next.step.title}`] : []),
        ...chapters
            .filter(c => c.isShown)
            .flatMap(({ chapter }) => [
                `# ${chapter.title}`,
                ...chapter.steps.map(step => {
                    if (view(step, reach.step(step.id), 'find') !== 'shown') return '- ?';
                    const isDone = getStepStatus(step, state, ctx) === 'done';
                    return `- ${step.title}${isDone ? ' (done)' : ''}`;
                }),
            ]),
        ...(kept > 0 ? [`Still ahead: ${kept} more chapters`] : []),
        ...sections.flatMap(section => {
            const rows = catalogue.missions
                .filter(m => m.section === section && isMissionAvailable(m, state, ctx))
                .flatMap(m => {
                    const signs = getMissionReach(m, state, ctx);
                    const found =
                        signs === 'reached' ? 'met' : signs === 'ahead' ? 'unmet' : 'unknown';
                    const shown = view(m, found, 'title');
                    if (shown === 'withheld') return [];
                    if (shown === 'masked') return ['- ?'];
                    const isDone = getMissionStatus(m, state, ctx) === 'done';
                    return [`- ${m.title}${isDone ? ' (done)' : ''}`];
                });
            return rows.length > 0 ? [`[${section}]`, ...rows] : [];
        }),
    ];
}
