/**
 * constants.js - Self-locking & Efficiency Map
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals, text and colors.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): a double-start square thread, with a thrust collar.
 * The bolt keys belong to the shared form, whose (hidden) bolt controls the page still needs.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    // hidden controls of the shared form
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M16', form: 'metric', d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '',
    // the screw
    profile: 'square', alpha: '', dScrew: 32, pScrew: 4, starts: 2, fThread: 0.08,
    collar: true, fCollar: 0.08, dCollar: 40, load: 6.4
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 2, US: 4 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    torque: Object.freeze({ SI: 2, US: 1 }),
    angle: 2, ratio: 3, percent: 1
});

/** Grid of the efficiency map. */
export const MAP = Object.freeze({ nx: 90, ny: 56, lambdaMaxDeg: 45, fMax: 0.4 });

/** Friction coefficients drawn as curves besides the one typed. */
export const CURVE_FRICTIONS = Object.freeze([0.05, 0.10, 0.15, 0.20]);

export const COLORS = Object.freeze({
    now: '#ffffff',
    border: '#f8fafc',
    ridge: '#fde68a',
    lock: '#0b1220',
    curves: Object.freeze(['#60a5fa', '#34d399', '#fbbf24', '#fb923c']),
    user: '#c084fc'
});
