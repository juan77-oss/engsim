/**
 * constants.js - Joint Stiffness
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals and text.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): a through bolt M12 with a washer and two steel plates.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    // shared bolt-size block
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M12', form: 'metric',
    d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '',
    // joint
    jointType: 'through', L: 60, ltAuto: true, lt: '', eb: 207, dw: '',
    // layers, head side first: thickness (mm) and modulus (GPa)
    layers: Object.freeze([
        Object.freeze({ t: 3, E: 207 }),
        Object.freeze({ t: 20, E: 207 }),
        Object.freeze({ t: 25, E: 207 })
    ]),
    // exponential fit (steel)
    fitA: 0.787, fitB: 0.629
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 1, US: 3 }),
    stiffness: Object.freeze({ SI: 0, US: 2 }),
    area: Object.freeze({ SI: 1, US: 4 }),
    modulus: Object.freeze({ SI: 0, US: 1 }),
    ratio: 3,
    percent: 1
});

/** Sweep chart: thickness factors applied to every layer together. */
export const SWEEP = Object.freeze({ min: 0.4, max: 3, points: 41 });

/** Colors of the layers, head side first. */
export const LAYER_COLORS = Object.freeze(['#fbbf24', '#a78bfa', '#34d399', '#fb923c', '#f472b6', '#22d3ee']);

export const LIMITS_UI = Object.freeze({ maxLayers: 6 });

/** Text of the interface. */
export const LABELS = Object.freeze({
    side: Object.freeze({
        through: Object.freeze({ head: 'head side', nut: 'nut side' }),
        cap: Object.freeze({ head: 'head side', nut: 'far side' })
    })
});
