/**
 * constants.js - Bolted Joint Fatigue
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, slider ranges and
 * text. NO physics here (physics -> core.js and assets/js/shared/fasteners/).
 *
 * DEFAULT_STATE is the "Load example" case (US customary units): a cap screw
 * in a two-material joint loaded from 0 to 5 kip.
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
    sp: '', sut: '',
    preload: 'reusable',
    fi: '',
    stiffMode: 'geometry',
    c: '', kb: '', km: '',
    jointType: 'cap',
    L: 1.75, ltAuto: false, lt: 1.75,       // fully threaded screw
    eb: 30,
    tw: 0.0625, t1: 0.625, e1: 30, t2: 0.625, e2: 16,
    dw: '',
    method: 'frustum',
    a: '', b: '',
    se: 18.6,
    loadMode: 'repeated',
    pmax: 5,
    pmin: '',
    n: 1
});

/** Load-multiplier slider (the what-if scales Pmax and Pmin together). */
export const SLIDER_M = Object.freeze({ steps: 1000, minMax: 2, maxMax: 10, headroom: 1.3 });

/** Zoom window of the stress diagram. */
export const VIEW = Object.freeze({ padLow: 0.2, padHigh: 0.02, yHeadroom: 1.2 });

/** Verdict banner text, keyed by core VERDICTS. */
export const LABELS = Object.freeze({
    verdict: Object.freeze({
        'safe': Object.freeze({
            tone: 'success',
            title: 'Fatigue and proof checks pass',
            message: 'The Goodman criterion and the proof strength both leave a margin above 1.'
        }),
        'low-margin': Object.freeze({
            tone: 'warning',
            title: 'Low margin on fatigue',
            message: 'The bolt survives the Goodman criterion with little to spare. Check the load, the preload and Se.'
        }),
        'fatigue-fail': Object.freeze({
            tone: 'danger',
            title: 'Fatigue failure predicted',
            message: 'The conservative Goodman criterion gives a factor below 1. Gerber and ASME-elliptic are less conservative: compare them.'
        }),
        'proof-fail': Object.freeze({
            tone: 'danger',
            title: 'Bolt exceeds its proof strength',
            message: 'The maximum bolt stress is above the proof strength, so the bolt may yield.'
        }),
        'both-fail': Object.freeze({
            tone: 'danger',
            title: 'Fatigue failure and proof strength exceeded',
            message: 'The Goodman factor is below 1 and the maximum bolt stress is above the proof strength.'
        }),
        'separates': Object.freeze({
            tone: 'danger',
            title: 'Joint separates at the maximum load',
            message: 'The members lose their clamping force, so the bolt carries the whole load and sees a larger stress swing. Add preload or bolts.'
        }),
        'infinite': Object.freeze({
            tone: 'success',
            title: 'No alternating stress',
            message: 'The load does not fluctuate, so there is no fatigue loading on the bolt. Check the proof strength.'
        })
    }),
    status: Object.freeze({
        'safe': 'Passes',
        'low-margin': 'Low margin',
        'fatigue-fail': 'Fatigue failure',
        'proof-fail': 'Above proof strength',
        'both-fail': 'Fails both',
        'separates': 'Separated',
        'infinite': 'No alternation'
    }),
    criteria: Object.freeze({
        goodman: 'Goodman',
        gerber: 'Gerber',
        asme: 'ASME-elliptic',
        langer: 'Langer line'
    })
});
