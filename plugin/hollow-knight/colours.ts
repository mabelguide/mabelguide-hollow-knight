import { luminance, mixColours } from '@mabelguide/sdk';
import { need } from '../unity/need.js';
import type { AreaId } from './areas.js';

/* Our own colours for the areas, each near what the place itself looks like: open ground, and the
 * line around it. */
export interface AreaColours {
    readonly ground: string;
    readonly line: string;
}

export const AREA_COLOURS: Readonly<Record<AreaId, AreaColours>> = {
    dirtmouth: { ground: '#34465c', line: '#a9c1d9' },
    crossroads: { ground: '#33496a', line: '#9dbbe4' },
    greenpath: { ground: '#2f5a3c', line: '#9ddc9c' },
    'fog-canyon': { ground: '#5c4a6e', line: '#d9b8ec' },
    'fungal-wastes': { ground: '#56562f', line: '#dcd58a' },
    'city-of-tears': { ground: '#2c4f78', line: '#8fc3f2' },
    'royal-waterways': { ground: '#2c5a5c', line: '#8fd9d3' },
    'crystal-peak': { ground: '#63436a', line: '#f0a9e6' },
    'resting-grounds': { ground: '#49506a', line: '#c2c9e8' },
    'howling-cliffs': { ground: '#46505a', line: '#bccbd6' },
    'queens-gardens': { ground: '#2c6052', line: '#a4ead0' },
    deepnest: { ground: '#3c4150', line: '#aab4cc' },
    'kingdoms-edge': { ground: '#5a5148', line: '#dccdb9' },
    'ancient-basin': { ground: '#404048', line: '#c4c4d0' },
};

/* one and a half times as light as the grey the app lays over a room not visited, so that a room the
 * player has been in is the stronger one on any screen; that grey is about 0.18 (the app's pages) */
export const EXPLORED_LIGHT = 0.27;
const LINE_LIFT = 0.6;
const STEPS = 100;

/** The two tones of the game's own drawings in an area's colours. Our own ground is dark, for the
 * outlines: here it goes as far towards the line's colour as makes it light enough. */
export function drawingColours(area: AreaId): AreaColours {
    const { ground, line } = AREA_COLOURS[area];
    const lifts = Array.from({ length: STEPS + 1 }, (_, n) => mixColours(ground, line, n / STEPS));
    return {
        ground: need(
            lifts.find(colour => luminance(colour) >= EXPLORED_LIGHT),
            () => `${area} has no light colour`,
        ),
        line: mixColours(line, '#ffffff', LINE_LIFT),
    };
}

/** a door, a way through a wall: the one warm colour on the map */
export const DOOR = '#f0a44b';
/** the way between two rooms the map draws apart */
export const LINK = '#8a94a6';
