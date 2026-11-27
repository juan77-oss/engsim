/**
 * @module core
 * @description
 * Pure physics core for the Bolted Joint Fatigue simulator.
 * engsimapp.com
 *
 * Implements:
 *  - Alternating and mean bolt stress of a preloaded joint under a fluctuating load
 *  - The four failure criteria (Goodman, Gerber, ASME-elliptic, Langer proof line)
 *    intersected with the load line that starts at the preload stress
 *  - Proof factor, preload benefit and a preload sweep
 *  - Input validation and an automated validation suite (runValidationSuite)
 *
 * The common joint inputs (bolt, class, preload, stiffness) are resolved by the
 * shared assets/js/shared/fasteners/joint-core.js.
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2, N/mm).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   The bolt load fluctuates between Fbmin = C*Pmin + Fi and Fbmax = C*Pmax + Fi
 *   (while the joint stays clamped), so
 *       sigma_a = C (Pmax - Pmin) / (2 At)
 *       sigma_m = C (Pmax + Pmin) / (2 At) + Fi / At      sigma_i = Fi / At
 *   If the joint separates at Pmax the bolt carries the whole load (Fb = P); the
 *   stresses below use the real bolt load range in that case.
 *   The LOAD LINE starts at (sigma_i, 0) and passes through the operating point
 *   (sigma_m, sigma_a): Sa = k (Sm - sigma_i), with slope k = sigma_a / (sigma_m - sigma_i).
 *   For a load between 0 and P the slope is 1. The fatigue factor of a criterion is
 *   nf = Sa* / sigma_a, where Sa* is the alternating strength where the load line
 *   meets the failure line:
 *       Goodman   Sa/Se + Sm/Sut = 1
 *       Gerber    Sa/Se + (Sm/Sut)^2 = 1
 *       ASME      (Sa/Se)^2 + (Sm/Sp)^2 = 1
 *       Langer    Sa + Sm = Sp          (proof-strength line)
 *   Se must already include the fatigue stress-concentration factor (it is the
 *   fully corrected endurance strength of the threaded bolt).
 *   Preload helps fatigue as long as Fi <= (1 - C) Sut At (Goodman, any load ratio).
 */

'use strict';

import { PRELOAD, STIFFNESS, THRESHOLDS, resolveJoint, loadSharing } from '../../../assets/js/shared/fasteners/joint-core.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

export { PRELOAD, STIFFNESS, THRESHOLDS };

// -----------------------------------------------------------------------------
// ENUMS AND THRESHOLDS
// -----------------------------------------------------------------------------

export const VERDICTS = Object.freeze({
    SAFE: 'safe',
    LOW_MARGIN: 'low-margin',
    FATIGUE_FAIL: 'fatigue-fail',
    PROOF_FAIL: 'proof-fail',
    BOTH_FAIL: 'both-fail',
    SEPARATES: 'separates',
    INFINITE: 'infinite'
});

export const LOADING = Object.freeze({ REPEATED: 'repeated', FLUCTUATING: 'fluctuating' });
export const CRITERIA = Object.freeze(['goodman', 'gerber', 'asme', 'langer']);

/** Thresholds for warnings (engineering knowledge, not UI). */
export const FATIGUE_THRESHOLDS = Object.freeze({
    lowMarginNf: 1.1,        // nf below this (but >= 1) is flagged as low margin
    seOverSut: Object.freeze([0.12, 0.25])   // typical Se/Sut of rolled-thread bolts
});

const isNum = (v) => typeof v === 'number' && isFinite(v);

// -----------------------------------------------------------------------------
// FAILURE LINES
// -----------------------------------------------------------------------------

/**
 * Where the load line (Sa = k (Sm - sigma_i)) meets a failure line.
 * @param {'goodman'|'gerber'|'asme'|'langer'} kind
 * @param {{Se:number, Sut:number, Sp:number, sigma_i:number, k:number}} p
 * @returns {{Sa:number, Sm:number}}  Sa = 0 when the preload stress alone is past the line
 */
export function failureIntersection(kind, { Se, Sut, Sp, sigma_i: si, k }) {
    let Sa;
    if (kind === 'goodman') {
        Sa = (1 - si / Sut) / (1 / Se + 1 / (k * Sut));
    } else if (kind === 'langer') {
        Sa = (k * (Sp - si)) / (1 + k);
    } else {
        // quadratic  a Sa^2 + b Sa + c = 0  (Gerber with Sut, ASME-elliptic with Sp)
        const S = kind === 'gerber' ? Sut : Sp;
        let a, b, c;
        if (kind === 'gerber') {
            a = 1 / (k * S) ** 2;
            b = 1 / Se + (2 * si) / (k * S * S);
            c = (si / S) ** 2 - 1;
        } else {
            a = 1 / (Se * Se) + 1 / (k * S) ** 2;
            b = (2 * si) / (k * S * S);
            c = (si / S) ** 2 - 1;
        }
        Sa = c >= 0 ? 0 : (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
    }
    Sa = Math.max(0, Sa);
    return { Sa, Sm: si + Sa / k };
}

/** Strength curve Sa(Sm) of a criterion, for drawing. Returns NaN outside its range. */
export function failureCurve(kind, Sm, { Se, Sut, Sp }) {
    if (kind === 'goodman') return Math.max(0, Se * (1 - Sm / Sut));
    if (kind === 'gerber') return Math.max(0, Se * (1 - (Sm / Sut) ** 2));
    if (kind === 'asme') return Sm > Sp ? NaN : Se * Math.sqrt(Math.max(0, 1 - (Sm / Sp) ** 2));
    return Math.max(0, Sp - Sm);   // langer
}

// -----------------------------------------------------------------------------
// ONE EVALUATION
// -----------------------------------------------------------------------------

/**
 * Stresses and factors for a given joint and load range per bolt (base units).
 * @param {{At:number, Sp:number, Sut:number, Se:number, C:number, Fi:number}} j
 * @param {number} Pmax  maximum external load per bolt
 * @param {number} Pmin  minimum external load per bolt
 */
export function evaluateFatigue(j, Pmax, Pmin) {
    const { At, Sp, Sut, Se, C, Fi } = j;
    const hi = loadSharing(C, Fi, Pmax);
    const lo = loadSharing(C, Fi, Pmin);
    const sigma_i = Fi / At;
    const sigma_a = (hi.Fb - lo.Fb) / (2 * At);
    const sigma_m = (hi.Fb + lo.Fb) / (2 * At);
    const np = Sp * At / hi.Fb;                       // proof factor: Sp / (sigma_m + sigma_a)
    const noAlternating = sigma_a <= 1e-12;
    const out = {
        Pmax, Pmin, sigma_i, sigma_a, sigma_m, Fbmax: hi.Fb, Fbmin: lo.Fb, Fcmin: hi.Fc,
        separated: hi.separated, np, noAlternating, k: NaN, nf: {}, points: {}
    };
    if (noAlternating) {
        CRITERIA.forEach(c => { out.nf[c] = Infinity; });
        return out;
    }
    const k = sigma_a / (sigma_m - sigma_i);
    out.k = k;
    CRITERIA.forEach(c => {
        const pt = failureIntersection(c, { Se, Sut, Sp, sigma_i, k });
        out.points[c] = pt;
        out.nf[c] = pt.Sa / sigma_a;
    });
    return out;
}

/** Verdict of an evaluateFatigue() result. */
export function verdictOf(e) {
    const fatigueFail = !e.noAlternating && e.nf.goodman < 1;
    const proofFail = e.np < 1;
    if (fatigueFail && proofFail) return VERDICTS.BOTH_FAIL;
    if (fatigueFail) return VERDICTS.FATIGUE_FAIL;
    if (proofFail) return VERDICTS.PROOF_FAIL;
    if (e.separated) return VERDICTS.SEPARATES;
    if (e.noAlternating) return VERDICTS.INFINITE;
    if (e.nf.goodman < FATIGUE_THRESHOLDS.lowMarginNf) return VERDICTS.LOW_MARGIN;
    return VERDICTS.SAFE;
}

/** Goodman factor of the same load with NO preload and a bolt carrying the whole load (C = 1, Fi = 0). */
export function noPreloadFactor(j, Pmax, Pmin) {
    const a = (Pmax - Pmin) / (2 * j.At);
    if (a <= 1e-12) return Infinity;
    const m = (Pmax + Pmin) / (2 * j.At);
    const k0 = a / m;
    const Sm0 = 1 / (1 / j.Sut + k0 / j.Se);
    return (k0 * Sm0) / a;
}

/**
 * nf and np against the preload (the joint constant C and the load stay fixed).
 * @returns {Array<{Fi:number, goodman:number, gerber:number, np:number, separated:boolean}>}
 */
export function preloadSweep(j, Pmax, Pmin, n = 80) {
    const pts = [];
    for (let i = 1; i <= n; i++) {
        const Fi = (j.Fp * i) / n;
        const e = evaluateFatigue({ ...j, Fi }, Pmax, Pmin);
        pts.push({ Fi, goodman: e.nf.goodman, gerber: e.nf.gerber, np: e.np, separated: e.separated });
    }
    return pts;
}

// -----------------------------------------------------------------------------
// MAIN SOLVER
// -----------------------------------------------------------------------------

/**
 * @param {Object} spec  the joint spec of resolveJoint() plus:
 * @param {number} spec.Se    fully corrected endurance strength (MPa)
 * @param {{mode:'repeated'|'fluctuating', Pmax:number, Pmin?:number, N:number}} spec.load
 *        Pmax, Pmin = TOTAL external loads (all bolts)
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveFatigue(spec) {
    const base = resolveJoint(spec);
    if (!base.ok) return { ok: false, errors: base.errors, warnings: base.warnings, r: null };
    const errors = [];
    const warnings = base.warnings.slice();
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });
    const j = base.j;

    // Strengths
    if (!isNum(j.Sut) || j.Sut <= 0) err('Sut', 'Enter the tensile strength Sut: the fatigue criteria need it.');
    const Se = spec.Se;
    if (!isNum(Se) || Se <= 0) err('Se', 'Enter a positive endurance strength Se.');
    else if (isNum(j.Sut) && Se >= j.Sut) err('Se', 'The endurance strength must be below the tensile strength.');
    else if (isNum(j.Sut)) {
        const ratio = Se / j.Sut;
        if (ratio < FATIGUE_THRESHOLDS.seOverSut[0] || ratio > FATIGUE_THRESHOLDS.seOverSut[1]) {
            warn('Se', `Se is ${(100 * ratio).toFixed(0)}% of Sut; for rolled-thread bolts it is typically ${100 * FATIGUE_THRESHOLDS.seOverSut[0]}\u2013${100 * FATIGUE_THRESHOLDS.seOverSut[1]}%. Check the value.`);
        }
    }

    // Loading
    const L = spec.load;
    const N = L.N;
    if (!isNum(N) || !Number.isInteger(N) || N < 1) err('N', 'The number of bolts must be a whole number of at least 1.');
    if (!isNum(L.Pmax) || L.Pmax <= 0) err('Pmax', 'Enter a positive maximum load.');
    const repeated = L.mode === LOADING.REPEATED;
    const PminTotal = repeated ? 0 : L.Pmin;
    if (!repeated) {
        if (!isNum(PminTotal) || PminTotal < 0) err('Pmin', 'Enter a minimum load of zero or more.');
        else if (isNum(L.Pmax) && PminTotal > L.Pmax) err('Pmin', 'The minimum load cannot exceed the maximum load.');
    }
    if (errors.length) return { ok: false, errors, warnings, r: null };

    const Pmax = L.Pmax / N, Pmin = PminTotal / N;
    const jj = { ...j, Se };
    const e = evaluateFatigue(jj, Pmax, Pmin);

    // No-preload comparison and the preload limit
    const nf0 = noPreloadFactor(jj, Pmax, Pmin);
    const FiLimit = (1 - j.C) * j.Sut * j.At;
    const beneficial = j.Fi <= FiLimit;

    const verdict = verdictOf(e);

    if (e.separated) {
        warn('Pmax', 'The joint separates at the maximum load: the bolt carries the whole load and sees a larger stress swing. Add preload or bolts.');
    }
    if (!beneficial && !e.separated) {
        warn('Fi', 'The preload is above (1 \u2212 C)\u00B7Sut\u00B7At: at this level the preload no longer helps the Goodman fatigue factor.');
    }
    if (!e.noAlternating && e.nf.goodman < 1 && (e.nf.gerber >= 1 || e.nf.asme >= 1)) {
        warn('Se', 'The criteria disagree: Goodman is the most conservative. Gerber or ASME-elliptic may still predict survival.');
    }

    return {
        ok: true, errors, warnings,
        r: {
            ...jj, N, Pmax, Pmin, PmaxTotal: L.Pmax, PminTotal,
            ...e, nf0, FiLimit, beneficial,
            nfRatio: isFinite(nf0) && !e.noAlternating ? e.nf.goodman / nf0 : NaN,
            verdict
        }
    };
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite: reference cases plus physical invariants.
 * Run it from the browser by opening the page with #selftest.
 */
export function runValidationSuite() {
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-9) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const flag = (name, pass, expected, actual) => ({ name, pass, expected, actual, delta: 0 });
    const US = (kind, v) => toBase('US', kind, v);
    const inUS = (kind, v) => fromBase('US', kind, v);
    const tests = [];

    const mk = (over = {}, load = {}) => ({
        bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN },
        grade: { mode: 'preset', gradeId: 'SAE 5' },
        preload: { mode: PRELOAD.MANUAL, Fi: US('forceK', 14.4) },
        stiffness: { mode: STIFFNESS.C, C: 0.280 },
        Se: US('stress', 18.6),
        load: { mode: LOADING.REPEATED, Pmax: US('forceK', 5), N: 1, ...load },
        ...over
    });

    // Reference case 8: repeated load 0 to 5 kip, preloaded 5/8-11 bolt
    {
        const s = solveFatigue(mk());
        const r = s.r;
        tests.push(flag('T1: reference case 8 is valid', s.ok, true, s.ok));
        tests.push(check('T1a: preload stress = 63.72 ksi', 63.72, inUS('stress', r.sigma_i), 1e-3));
        tests.push(check('T1b: alternating stress = 3.10 ksi', 3.10, inUS('stress', r.sigma_a), 2e-3));
        tests.push(check('T1c: mean stress = 66.82 ksi', 66.82, inUS('stress', r.sigma_m), 1e-3));
        tests.push(check('T1d: Goodman nf = 2.44', 2.44, r.nf.goodman, 3e-3));
        tests.push(check('T1e: Gerber nf = 3.65', 3.65, r.nf.gerber, 3e-3));
        tests.push(check('T1f: ASME-elliptic nf = 3.05', 3.05, r.nf.asme, 3e-3));
        tests.push(check('T1g: Langer-line factor = 3.43', 3.43, r.nf.langer, 3e-3));
        tests.push(check('T1h: proof factor np = 1.22', 1.22, r.np, 5e-3));
        tests.push(check('T1i: Goodman point Sa = 7.55 ksi', 7.55, inUS('stress', r.points.goodman.Sa), 5e-3));
        tests.push(check('T1j: Goodman point Sm = 71.29 ksi', 71.29, inUS('stress', r.points.goodman.Sm), 1e-3));
        tests.push(check('T1k: Langer point Sa = 10.64 ksi', 10.64, inUS('stress', r.points.langer.Sa), 3e-3));
        tests.push(check('T1l: Gerber point Sa = 11.32 ksi', 11.32, inUS('stress', r.points.gerber.Sa), 5e-3));
        tests.push(check('T1m: Gerber point Sm = 75.04 ksi', 75.04, inUS('stress', r.points.gerber.Sm), 1e-3));
        // identity: nf(Goodman) = 2 Se (Sut At - Fi) / (C P (Sut + Se))
        const ident = (2 * r.Se * (r.Sut * r.At - r.Fi)) / (r.C * r.Pmax * (r.Sut + r.Se));
        tests.push(check('T2a: Goodman closed form 2 Se (Sut At - Fi) / (C P (Sut + Se))', ident, r.nf.goodman, 1e-12));
        // Langer-line factor equals the load factor (Sp At - Fi) / (C P)
        tests.push(check('T2b: Langer-line factor = (Sp At - Fi) / (C P)', (r.Sp * r.At - r.Fi) / (r.C * r.Pmax), r.nf.langer, 1e-12));
        tests.push(check('T2c: preload limit (1 - C) Sut At = 19.5 kip', 19.5, inUS('forceK', r.FiLimit), 2e-3));
        tests.push(check('T2d: no-preload Goodman factor = 1.456', 1.456, r.nf0, 1e-3));
        tests.push(flag('T2e: the preload helps (Fi below the limit)', r.beneficial && r.nfRatio > 1, true, r.nfRatio));
    }

    // Every intersection lies on its failure line and on the load line, for a fluctuating load
    {
        const r = solveFatigue(mk({}, { mode: LOADING.FLUCTUATING, Pmax: US('forceK', 5), Pmin: US('forceK', 2) })).r;
        const sx = { Se: r.Se, Sut: r.Sut, Sp: r.Sp };
        tests.push(check('T3a: load-line slope k = (Pmax - Pmin)/(Pmax + Pmin)', 3 / 7, r.k, 1e-9));
        CRITERIA.forEach(c => {
            const { Sa, Sm } = r.points[c];
            tests.push(check(`T3b: ${c} point is on its failure line`, failureCurve(c, Sm, sx), Sa, 1e-9, 1e-9));
            tests.push(check(`T3c: ${c} point is on the load line`, r.k * (Sm - r.sigma_i), Sa, 1e-9, 1e-9));
        });
        tests.push(flag('T3d: Goodman is more conservative than Gerber', r.nf.goodman <= r.nf.gerber, true, [r.nf.goodman, r.nf.gerber]));
    }

    // No alternating load: infinite life
    {
        const s = solveFatigue(mk({}, { mode: LOADING.FLUCTUATING, Pmax: US('forceK', 5), Pmin: US('forceK', 5) }));
        tests.push(flag('T4a: Pmin = Pmax gives no alternating stress', s.ok && s.r.noAlternating && s.r.nf.goodman === Infinity, true, s.r && s.r.nf.goodman));
        tests.push(flag('T4b: verdict is infinite life', s.r.verdict === VERDICTS.INFINITE, VERDICTS.INFINITE, s.r.verdict));
    }

    // Separation: tiny preload, large load -> the bolt carries all of it
    {
        const s = solveFatigue(mk({ preload: { mode: PRELOAD.MANUAL, Fi: US('forceK', 2) } }));
        const r = s.r;
        tests.push(flag('T5a: joint separates at Pmax', r.separated === true, true, r.separated));
        tests.push(check('T5b: bolt load at Pmax equals P', r.Pmax, r.Fbmax, 1e-12));
        tests.push(check('T5c: bolt load at P = 0 equals the preload', r.Fi, r.Fbmin, 1e-12));
        tests.push(check('T5d: alternating stress = (P - Fi)/(2 At)', (r.Pmax - r.Fi) / (2 * r.At), r.sigma_a, 1e-12));
    }

    // Preload sweep: np falls with preload, and the fatigue factor peaks where the separation stops
    {
        const r = solveFatigue(mk()).r;
        const sweep = preloadSweep(r, r.Pmax, r.Pmin, 100);
        tests.push(flag('T6a: proof factor falls as the preload grows', sweep.every((p, i) => i === 0 || p.np <= sweep[i - 1].np + 1e-12), true, '-'));
        const sepLimit = (1 - r.C) * r.Pmax;
        const after = sweep.filter(p => p.Fi >= sepLimit);
        tests.push(flag('T6b: Goodman factor falls as the preload grows past the separation limit', after.every((p, i) => i === 0 || p.goodman <= after[i - 1].goodman + 1e-12), true, '-'));
        const before = sweep.filter(p => p.Fi < sepLimit);
        tests.push(flag('T6c: the joint is separated below the separation limit', before.every(p => p.separated), true, before.length));
    }

    // Validation
    {
        const a = solveFatigue(mk({ Se: US('stress', 130) }));
        tests.push(flag('T7a: Se >= Sut is an error', !a.ok && a.errors[0].field === 'Se', 'Se', a.errors[0] && a.errors[0].field));
        const b = solveFatigue(mk({}, { mode: LOADING.FLUCTUATING, Pmax: US('forceK', 5), Pmin: US('forceK', 8) }));
        tests.push(flag('T7b: Pmin > Pmax is an error', !b.ok && b.errors[0].field === 'Pmin', 'Pmin', b.errors[0] && b.errors[0].field));
        const c = solveFatigue(mk({ grade: { mode: 'manual', Sp: US('stress', 85), Sut: NaN } }));
        tests.push(flag('T7c: a manual class without Sut is an error', !c.ok && c.errors[0].field === 'Sut', 'Sut', c.errors[0] && c.errors[0].field));
        const d = solveFatigue(mk({ Se: US('stress', 60) }));
        tests.push(flag('T7d: an unusual Se/Sut gives a warning', d.ok && d.warnings.some(w => w.field === 'Se'), true, d.warnings.length));
    }

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { VERDICTS, LOADING, CRITERIA, failureIntersection, failureCurve, evaluateFatigue, verdictOf, noPreloadFactor, preloadSweep, solveFatigue, runValidationSuite };
