/**
 * constants.js - Shear Joint
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals, steps and text.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): a butt splice with four M20 class 8.8
 * bolts (2 across x 2 in line), a 16 mm main member and two 10 mm cover plates.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    // shared bolt blocks (size and class)
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M20', form: 'metric',
    d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '',
    // geometry
    geometry: 'butt', nw: 2, nl: 2, pw: 60, pl: 60,
    tm1: 16, tm2: 10, w: 120, dh: 22, edge: 35, sy1: 250, sy2: 250, threads: 0,
    // load and design factor
    loadMode: 'joint', load: 180, nd: 1.5,
    // sweep chart
    sweepVar: 'edge'
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 1, US: 3 }),
    forceK: Object.freeze({ SI: 1, US: 1 }),
    stress: Object.freeze({ SI: 1, US: 1 }),
    area: Object.freeze({ SI: 0, US: 3 }),
    ratio: 2
});

/** Slider of the explored load (a what-if that never changes the design results). */
export const SLIDER_F = Object.freeze({ steps: 1000, maxFactor: 1.3 });

/** Number of points of the sweep chart. */
export const SWEEP_POINTS = 41;

/** Text of the interface. */
export const LABELS = Object.freeze({
    verdict: Object.freeze({
        'ok': 'success',
        'below-nd': 'warning',
        'fail': 'danger',
        'limit': 'info'
    }),
    status: Object.freeze({
        'ok': 'Above nd',
        'below-nd': 'Below nd',
        'fail': 'Fails',
        'limit': ''
    }),
    geometry: Object.freeze({
        lap: Object.freeze({ t1: 'Member A thickness', t2: 'Member B thickness', sy1: 'Member A yield', sy2: 'Member B yield' }),
        butt: Object.freeze({ t1: 'Main member thickness', t2: 'Cover plate thickness (each)', sy1: 'Main yield', sy2: 'Cover yield' })
    }),
    sweep: Object.freeze({
        edge: 'End distance a',
        thickness: 'Thickness of the first member',
        bolts: 'Bolts in line with the load'
    })
});
