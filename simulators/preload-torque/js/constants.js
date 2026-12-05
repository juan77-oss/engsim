/**
 * constants.js - Preload & Tightening Torque
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals and text.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): an M16 class 8.8 bolt tightened to the reusable preload.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    // shared bolt blocks
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M16', form: 'metric',
    d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '',
    preload: 'reusable', fi: '',
    // tightening
    direction: 'preload', wrench: '',
    // friction
    k: 0.2, spread: 25, fThread: 0.15, fCollar: 0.15, dCollar: ''
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 2, US: 4 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    stress: Object.freeze({ SI: 0, US: 1 }),
    torque: Object.freeze({ SI: 1, US: 0 }),
    ratio: 3,
    percent: 1
});

/** Colors of the three parts of the torque and of the two methods. */
export const COLORS = Object.freeze({
    tension: '#34d399',
    thread: '#fbbf24',
    collar: '#fb923c',
    simple: '#60a5fa',
    detailed: '#fb923c',
    scatter: '#c084fc'
});

export const LABELS = Object.freeze({
    verdict: Object.freeze({ ok: 'success', low: 'warning', high: 'warning', over: 'danger', info: 'info' })
});
