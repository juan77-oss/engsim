/**
 * thread-data.js - Thread sizes and areas for the fasteners family
 * engsimapp.com
 *
 * The tensile-stress area At and the root area Ar are COMPUTED from the major
 * diameter d and the pitch p (no area tables are stored). Only the standard
 * size list (d and pitch) is stored, so the student can also type any size.
 *
 *   Metric   : dp = d - 0.649519 p ; dr = d - 1.226869 p
 *   Unified  : dp = d - 0.649519 p ; dr = d - 1.299038 p        (p = 1/N)
 *   At = (pi/4) * ((dp + dr)/2)^2        Ar = (pi/4) * dr^2
 *
 * All lengths in mm (the family base unit).
 */

'use strict';

import { MM_PER_IN } from './units.js';

export const FORMS = Object.freeze({ METRIC: 'metric', UNIFIED: 'unified' });

/** Tensile-stress area and root area of a thread. Lengths in any consistent unit. */
export function threadAreas(form, d, p) {
    const dp = d - 0.649519 * p;
    const dr = d - (form === FORMS.METRIC ? 1.226869 : 1.299038) * p;
    const dmean = (dp + dr) / 2;
    return {
        dp, dr,
        At: (Math.PI / 4) * dmean * dmean,
        Ar: (Math.PI / 4) * dr * dr
    };
}

/**
 * Thread length LT of a standard bolt (the part of the shank that is threaded),
 * by the usual standard rules. L = bolt length. Base units (mm).
 *   Unified: 2d + 1/4 in  (L <= 6 in)   |  2d + 1/2 in  (L > 6 in)
 *   Metric : 2d + 6 (L <= 125) | 2d + 12 (125 < L <= 200) | 2d + 25 (L > 200)
 */
export function standardThreadLength(form, d, L) {
    if (form === FORMS.UNIFIED) {
        return 2 * d + (L <= 6 * MM_PER_IN ? 0.25 : 0.5) * MM_PER_IN;
    }
    if (L <= 125) return 2 * d + 6;
    if (L <= 200) return 2 * d + 12;
    return 2 * d + 25;
}

/* -- Standard size lists (designation, diameter, pitch) ------------------- */

const X = '\u00D7';   // multiplication sign

const METRIC_COARSE = [[5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [14, 2], [16, 2], [20, 2.5], [24, 3], [30, 3.5], [36, 4]];
const METRIC_FINE = [[8, 1], [10, 1.25], [12, 1.25], [14, 1.5], [16, 1.5], [20, 1.5], [24, 2], [30, 2], [36, 2]];

// [label, diameter in inches, threads per inch]
const UNC = [['1/4', 0.25, 20], ['5/16', 0.3125, 18], ['3/8', 0.375, 16], ['7/16', 0.4375, 14], ['1/2', 0.5, 13],
             ['9/16', 0.5625, 12], ['5/8', 0.625, 11], ['3/4', 0.75, 10], ['7/8', 0.875, 9], ['1', 1, 8],
             ['1 1/4', 1.25, 7], ['1 1/2', 1.5, 6]];
const UNF = [['1/4', 0.25, 28], ['5/16', 0.3125, 24], ['3/8', 0.375, 24], ['7/16', 0.4375, 20], ['1/2', 0.5, 20],
             ['9/16', 0.5625, 18], ['5/8', 0.625, 18], ['3/4', 0.75, 16], ['7/8', 0.875, 14], ['1', 1, 12],
             ['1 1/4', 1.25, 12], ['1 1/2', 1.5, 12]];

export const SERIES = Object.freeze([
    { id: 'metric-coarse', label: 'Metric coarse', form: FORMS.METRIC },
    { id: 'metric-fine', label: 'Metric fine', form: FORMS.METRIC },
    { id: 'unc', label: 'Unified coarse (UNC)', form: FORMS.UNIFIED },
    { id: 'unf', label: 'Unified fine (UNF)', form: FORMS.UNIFIED }
]);

/** Sizes of a series as [{id, label, form, d, p}] with d and p in mm. */
export function sizesOf(seriesId) {
    switch (seriesId) {
        case 'metric-coarse':
            return METRIC_COARSE.map(([d, p]) => ({ id: `M${d}`, label: `M${d} ${X} ${p}`, form: FORMS.METRIC, d, p }));
        case 'metric-fine':
            return METRIC_FINE.map(([d, p]) => ({ id: `M${d}f`, label: `M${d} ${X} ${p}`, form: FORMS.METRIC, d, p }));
        case 'unc':
            return UNC.map(([n, din, N]) => ({ id: `${n}-${N}`, label: `${n}-${N} UNC`, form: FORMS.UNIFIED, d: din * MM_PER_IN, p: MM_PER_IN / N }));
        case 'unf':
            return UNF.map(([n, din, N]) => ({ id: `${n}-${N}`, label: `${n}-${N} UNF`, form: FORMS.UNIFIED, d: din * MM_PER_IN, p: MM_PER_IN / N }));
        default:
            return [];
    }
}

export default { FORMS, SERIES, threadAreas, standardThreadLength, sizesOf };
