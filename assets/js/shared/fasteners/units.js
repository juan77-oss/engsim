/**
 * units.js - Unit conversion for the fasteners simulator family
 * engsimapp.com
 *
 * BASE UNITS used by every fasteners core.js (physics is unit-agnostic, but
 * the family standardizes on one consistent set):
 *     length    -> mm
 *     force     -> N
 *     torque    -> N*mm   (consistent with mm and N)
 *     stress    -> MPa    (= N/mm^2)
 *     area      -> mm^2
 *     stiffness -> N/mm
 * Display kinds: length, force, torque, forceK (kN / kip), momentK (kN*m / kip*in),
 * stress, modulus (GPa / Mpsi), area, stiffness (MN/m / Mlbf/in).
 *
 * The UI shows either SI (mm, N, N*m) or US customary (in, lbf, lbf*in).
 * Conversion happens ONLY at the UI boundary (simulator.js).
 */

'use strict';

export const MM_PER_IN = 25.4;
export const N_PER_LBF = 4.4482216152605;

/** Base units per ONE display unit, per system. */
export const MPA_PER_KSI = 6.894757293168;

const FACTORS = Object.freeze({
    SI: Object.freeze({
        length: 1,                 // mm
        force: 1,                  // N
        torque: 1000,              // N*m  -> N*mm
        forceK: 1000,              // kN   -> N
        stress: 1,                 // MPa  -> MPa
        modulus: 1000,             // GPa  -> MPa
        area: 1,                   // mm^2 -> mm^2
        stiffness: 1000,           // MN/m -> N/mm
        momentK: 1e6               // kN*m -> N*mm
    }),
    US: Object.freeze({
        length: MM_PER_IN,                                   // in
        force: N_PER_LBF,                                    // lbf
        torque: N_PER_LBF * MM_PER_IN,                       // lbf*in
        forceK: N_PER_LBF * 1000,                            // kip
        stress: MPA_PER_KSI,                                 // ksi
        modulus: MPA_PER_KSI * 1000,                         // Mpsi
        area: MM_PER_IN * MM_PER_IN,                         // in^2
        stiffness: (1e6 * N_PER_LBF) / MM_PER_IN,            // Mlbf/in
        momentK: N_PER_LBF * 1000 * MM_PER_IN                // kip*in -> N*mm
    })
});

/** Labels shown next to inputs and results (\u00B7 = middle dot). */
export const UNIT_LABELS = Object.freeze({
    SI: Object.freeze({ length: 'mm', force: 'N', torque: 'N\u00B7m', forceK: 'kN', stress: 'MPa',
                        modulus: 'GPa', area: 'mm\u00B2', stiffness: 'MN/m', momentK: 'kN\u00B7m' }),
    US: Object.freeze({ length: 'in', force: 'lbf', torque: 'lbf\u00B7in', forceK: 'kip', stress: 'ksi',
                        modulus: 'Mpsi', area: 'in\u00B2', stiffness: 'Mlbf/in', momentK: 'kip\u00B7in' })
});

export const SYSTEMS = Object.freeze(['SI', 'US']);

function factor(system, kind) {
    const f = FACTORS[system] && FACTORS[system][kind];
    if (f === undefined) throw new RangeError(`[units] Unknown system/kind: ${system}/${kind}`);
    return f;
}

/** Display value -> base value. */
export function toBase(system, kind, value) {
    return value * factor(system, kind);
}

/** Base value -> display value. */
export function fromBase(system, kind, value) {
    return value / factor(system, kind);
}

/** Convert a displayed value from one system to another. */
export function convert(fromSystem, toSystem, kind, value) {
    return fromBase(toSystem, kind, toBase(fromSystem, kind, value));
}

export function unitLabel(system, kind) {
    return UNIT_LABELS[system][kind];
}

export default { toBase, fromBase, convert, unitLabel, UNIT_LABELS, SYSTEMS, MM_PER_IN, N_PER_LBF };
