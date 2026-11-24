/**
 * constants.js - Power Screw Torque & Efficiency
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, slider ranges,
 * decimals and text. NO physics here (physics -> core.js and
 * assets/js/shared/fasteners/power-screw-formulas.js).
 *
 * The default state is the "Load example" case (SI units) and must match
 * what the HTML inputs default to.
 */

'use strict';

/** Example / default state. Values in the units of `system`. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    profile: 'square',
    d: 32,        // mm
    p: 4,         // mm
    n: 2,
    f: 0.08,
    F: 6400,      // N
    collarEnabled: true,
    fc: 0.08,
    dc: 40,       // mm
    mode: 'raise'
});

/** Slider ranges (unit-free: friction coefficient and degrees). */
export const SLIDERS = Object.freeze({
    f: Object.freeze({ min: 0, max: 0.4, step: 0.005 }),
    lambda: Object.freeze({ min: 0.5, max: 20, step: 0.1 })
});

/** Input steps per unit system. */
export const STEPS = Object.freeze({
    SI: Object.freeze({ length: 0.5, force: 100 }),
    US: Object.freeze({ length: 0.01, force: 10 })
});

/** Significant figures kept when converting a typed value between systems. */
export const CONVERT_SIG_FIGS = 5;

/** Result decimals. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 2, US: 4 }),
    force: Object.freeze({ SI: 0, US: 1 }),
    torque: Object.freeze({ SI: 2, US: 1 }),
    angle: 2,
    coefficient: 3,
    percent: 1
});

/** Diagram animation: block slides down while the thread alone overhauls. */
export const ANIMATION = Object.freeze({
    speed: 0.35,       // fraction of the incline per second
    staticPosition: 0.5
});

/** Verdict banner text, keyed by core VERDICTS. */
export const LABELS = Object.freeze({
    verdict: Object.freeze({
        'self-locking': Object.freeze({
            tone: 'success',
            title: 'Self-locking',
            message: 'Thread friction alone holds the load: lowering needs a positive torque.'
        }),
        'collar-held': Object.freeze({
            tone: 'warning',
            title: 'Not self-locking: held only by collar friction',
            message: 'The thread alone would let the load run down. Collar friction holds it, which is not reliable under vibration or if the collar is lubricated.'
        }),
        'overhauling': Object.freeze({
            tone: 'danger',
            title: 'Overhauling: the load lowers by itself',
            message: 'Neither the thread nor the collar can hold the load. A brake or a lower-lead thread is needed.'
        })
    }),
    angleCaption: Object.freeze({
        holds: '\u03C6 \u2265 \u03BB: friction alone holds the load',
        slips: '\u03C6 < \u03BB: the thread alone cannot hold the load'
    }),
    modeLabel: Object.freeze({ raise: 'Raising', lower: 'Lowering' })
});
