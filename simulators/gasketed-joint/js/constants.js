/**
 * constants.js - Gasketed Joint
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals and text.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): a cover held by M16 class 8.8 bolts on a soft gasket,
 * loaded by an internal pressure.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    // shared bolt, class, preload and stiffness blocks
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M16', form: 'metric',
    d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '', sut: '',
    preload: 'reusable', fi: '',
    stiffMode: 'kbkm',
    c: '', kb: 600, km: 1200,
    jointType: 'through', L: '', ltAuto: true, lt: '', eb: '', tw: '', t1: '', e1: '', t2: '', e2: '', dw: '',
    method: 'frustum', a: '', b: '',
    // load
    loadInput: 'pressure', ptotal: '', pint: 1.5, dseal: 320,
    // gasket
    governs: false, eg: '', tg: '', dout: 400, din: 320, agm: '', pmin: 10, pmax: 70,
    // bolts
    nmode: 'set-n', n: 16, nl: 2, db: 370
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 1, US: 3 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    stress: Object.freeze({ SI: 1, US: 2 }),
    area: Object.freeze({ SI: 0, US: 2 }),
    ratio: 2
});

export const COLORS = Object.freeze({
    ok: '#34d399',
    bad: '#f87171',
    warn: '#fbbf24',
    nL: '#60a5fa',
    np: '#34d399',
    n0: '#fb923c',
    pressure: '#c084fc',
    gasket: '#94a3b8'
});

export const LABELS = Object.freeze({
    verdict: Object.freeze({ ok: 'success', low: 'warning', seal: 'danger', separates: 'danger', spacing: 'warning' })
});
