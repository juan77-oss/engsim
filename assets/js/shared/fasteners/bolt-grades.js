/**
 * bolt-grades.js - Bolt strength classes (SAE grades and metric property classes)
 * engsimapp.com
 *
 * Minimum strengths defined by the SAE and ISO bolt standards:
 *   Sp  = proof strength     Sut = minimum tensile strength     Sy = minimum yield strength
 * Some SAE grades change strength with the bolt size, so each grade carries
 * one or more size ranges. Strengths are stored in their native units (SAE in
 * ksi, metric in MPa) and returned in MPa (the family base stress unit).
 *
 * This list is a convenience preset: the UI always lets the student type Sp
 * by hand instead.
 */

'use strict';

import { MM_PER_IN, MPA_PER_KSI } from './units.js';

// SAE ranges: diameters in inches. [dMinIn, dMaxIn, Sp, Sut, Sy] in ksi.
const SAE = [
    { id: 'SAE 1',   ranges: [[0.25, 1.5, 33, 60, 36]] },
    { id: 'SAE 2',   ranges: [[0.25, 0.75, 55, 74, 57], [0.875, 1.5, 33, 60, 36]] },
    { id: 'SAE 4',   ranges: [[0.25, 1.5, 65, 115, 100]] },
    { id: 'SAE 5',   ranges: [[0.25, 1, 85, 120, 92], [1.125, 1.5, 74, 105, 81]] },
    { id: 'SAE 5.2', ranges: [[0.25, 1, 85, 120, 92]] },
    { id: 'SAE 7',   ranges: [[0.25, 1.5, 105, 133, 115]] },
    { id: 'SAE 8',   ranges: [[0.25, 1.5, 120, 150, 130]] },
    { id: 'SAE 8.2', ranges: [[0.25, 1, 120, 150, 130]] }
];

// Metric classes: diameters in mm. [dMin, dMax, Sp, Sut, Sy] in MPa.
const METRIC = [
    { id: '4.6',  ranges: [[5, 36, 225, 400, 240]] },
    { id: '4.8',  ranges: [[1.6, 16, 310, 420, 340]] },
    { id: '5.8',  ranges: [[5, 24, 380, 520, 420]] },
    { id: '8.8',  ranges: [[16, 36, 600, 830, 660]] },
    { id: '9.8',  ranges: [[1.6, 16, 650, 900, 720]] },
    { id: '10.9', ranges: [[5, 36, 830, 1040, 940]] },
    { id: '12.9', ranges: [[1.6, 36, 970, 1220, 1100]] }
];

export const GRADES = Object.freeze([
    ...SAE.map(g => ({ id: g.id, label: g.id, family: 'SAE', ranges: g.ranges })),
    ...METRIC.map(g => ({ id: `M${g.id}`, label: `Class ${g.id}`, family: 'metric', ranges: g.ranges }))
]);

export function gradeById(id) {
    return GRADES.find(g => g.id === id) || null;
}

/**
 * Strengths of a grade for a bolt of diameter d (mm).
 * Returns { Sp, Sut, Sy (MPa), inRange, rangeText }. When d falls outside every
 * range the nearest range is used and inRange is false.
 */
export function gradeStrengths(id, d_mm) {
    const g = gradeById(id);
    if (!g) return null;
    const isSAE = g.family === 'SAE';
    const dd = isSAE ? d_mm / MM_PER_IN : d_mm;           // native length unit of the ranges
    const eps = 1e-6;
    let hit = g.ranges.find(r => dd >= r[0] - eps && dd <= r[1] + eps);
    const inRange = !!hit;
    if (!hit) {
        // nearest range by distance to its interval
        hit = g.ranges.slice().sort((a, b) => dist(dd, a) - dist(dd, b))[0];
    }
    const k = isSAE ? MPA_PER_KSI : 1;
    return {
        Sp: hit[2] * k, Sut: hit[3] * k, Sy: hit[4] * k,
        inRange,
        rangeText: isSAE ? `${fracIn(hit[0])} to ${fracIn(hit[1])} in` : `M${hit[0]} to M${hit[1]}`
    };
}

function dist(x, r) { return x < r[0] ? r[0] - x : x > r[1] ? x - r[1] : 0; }

function fracIn(v) {
    const table = { 0.25: '1/4', 0.75: '3/4', 0.875: '7/8', 1: '1', 1.125: '1 1/8', 1.5: '1 1/2' };
    return table[v] || String(v);
}

export default { GRADES, gradeById, gradeStrengths };
