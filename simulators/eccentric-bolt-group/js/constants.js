/**
 * constants.js - Eccentric Bolt Group
 * engsimapp.com
 *
 * Single source of truth for UI-only constants: defaults, decimals and text.
 * NO physics here (physics -> core.js).
 *
 * DEFAULT_STATE is the "Load example" case (SI units): four M16 bolts on a 150 x 120 mm
 * rectangle, a 16 kN downward load applied 425 mm from the group.
 */

'use strict';

/** Example / default state, in the display units of `system`. '' means blank. */
export const DEFAULT_STATE = Object.freeze({
    system: 'SI',
    pattern: 'grid',
    nx: 2, ny: 2, sx: 150, sy: 120,
    circleN: 6, radius: 100, startDeg: 90,
    // shared bolt blocks (size and class)
    boltMode: 'preset', series: 'metric-coarse', sizeId: 'M16', form: 'metric',
    d: '', p: '', at: '',
    gradeMode: 'preset', gradeId: 'M8.8', sp: '',
    // load
    F: 16, angle: -90, loadX: 425, loadY: 0, M0: '',
    // check of the critical bolt
    threadsInPlane: false, t: 10, sy_member: ''
});

/** Result decimals by kind and system. */
export const DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 1, US: 3 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    momentK: Object.freeze({ SI: 2, US: 1 }),
    stress: Object.freeze({ SI: 1, US: 2 }),
    area: Object.freeze({ SI: 0, US: 3 }),
    lengthSq: Object.freeze({ SI: 0, US: 2 }),
    ratio: 2
});

/** Steps of the unit-bearing inputs. */
export const STEPS = Object.freeze({
    SI: Object.freeze({ length: 5, forceK: 1, momentK: 0.1, stress: 10 }),
    US: Object.freeze({ length: 0.1, forceK: 0.5, momentK: 1, stress: 1 })
});

/** Default position of a bolt added to a custom pattern, in base units (mm). */
export const NEW_BOLT = Object.freeze({ x: 0, y: 0 });

/** Verdict banner tones for the check of the critical bolt. */
export const LABELS = Object.freeze({
    verdict: Object.freeze({
        'ok': 'success',
        'low-margin': 'warning',
        'fail': 'danger'
    }),
    mode: Object.freeze({ shear: 'bolt shear', boltBearing: 'bolt bearing', memberBearing: 'member bearing' })
});
