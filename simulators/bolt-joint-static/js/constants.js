/**
 * constants.js - Bolted Joint Static Tension
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals, steps and
 * text. NO physics here (physics -> core.js and assets/js/shared/fasteners/).
 *
 * DEFAULT_STATE is the "Load example" case (US customary units); the HTML
 * inputs are filled from it on load.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'US',
    boltMode: 'preset',
    series: 'unc',
    sizeId: '5/8-11',
    form: 'unified',
    d: '', p: '', at: '',
    gradeMode: 'preset',
    gradeId: 'SAE 5',
    sp: '',
    preload: 'reusable',
    fi: '',
    stiffMode: 'geometry',
    c: '', kb: '', km: '',
    jointType: 'through',
    L: 2.25, ltAuto: true, lt: '',
    eb: 30,
    tw: '', t1: 1.5, e1: 14, t2: '', e2: '',
    dw: '',
    method: 'frustum',
    a: '', b: '',
    loadMode: 'size-n',
    ptotal: 36,
    n: '',
    nl: 2
});

/** Input steps per unit system and kind. */
export const STEPS = Object.freeze({
    SI: Object.freeze({ length: 0.5, forceK: 1, stress: 10, modulus: 5, area: 1, stiffness: 10 }),
    US: Object.freeze({ length: 0.01, forceK: 0.1, stress: 1, modulus: 0.5, area: 0.001, stiffness: 0.1 })
});

/** Significant figures kept when converting a typed value between systems. */
export const CONVERT_SIG_FIGS = 5;

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 2, US: 4 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    stress: Object.freeze({ SI: 1, US: 2 }),
    area: Object.freeze({ SI: 1, US: 4 }),
    stiffness: Object.freeze({ SI: 1, US: 2 }),
    modulus: Object.freeze({ SI: 1, US: 2 }),
    ratio: 2,
    constant: 3
});

/** Slider resolution for the "explore the load" slider. */
export const SLIDER_P = Object.freeze({ steps: 1000, maxFactor: 1.3 });

/** Verdict banner text, keyed by core VERDICTS. */
export const LABELS = Object.freeze({
    verdict: Object.freeze({
        'safe': Object.freeze({
            tone: 'success',
            title: 'Joint is safe',
            message: 'The members stay clamped and the bolt stays below its proof strength.'
        }),
        'low-margin': Object.freeze({
            tone: 'warning',
            title: 'Low margin on the proof strength',
            message: 'The bolt stays below its proof strength with little to spare. Check the load and the preload.'
        }),
        'separates': Object.freeze({
            tone: 'danger',
            title: 'Joint separates',
            message: 'The external load is above the separation load: the members lose their clamping force and the bolt carries the whole load.'
        }),
        'exceeds-proof': Object.freeze({
            tone: 'danger',
            title: 'Bolt exceeds its proof strength',
            message: 'The bolt load is above the proof load, so the bolt may yield. Add bolts, use a stronger class or a larger size.'
        }),
        'both': Object.freeze({
            tone: 'danger',
            title: 'Joint separates and the bolt exceeds its proof strength',
            message: 'The members lose their clamping force and the bolt carries the whole load, above its proof load.'
        })
    }),
    status: Object.freeze({
        'safe': 'Clamped',
        'low-margin': 'Clamped, low margin',
        'separates': 'Separated',
        'exceeds-proof': 'Above proof load',
        'both': 'Separated and above proof load'
    }),
    hints: Object.freeze({
        modulusTypical: 'Typical: steel about 200\u2013210 GPa (29\u201330 Mpsi), aluminum about 70 GPa, cast iron about 100 GPa.'
    })
});
