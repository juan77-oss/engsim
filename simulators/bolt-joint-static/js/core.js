/**
 * @module core
 * @description
 * Pure physics core for the Bolted Joint Static Tension simulator.
 * engsimapp.com
 *
 * Implements:
 *  - Bolt selection (preset size or manual) and tensile-stress area At
 *  - Proof strength Sp (preset class or manual), proof load Fp and preload Fi
 *  - Joint stiffness constant C (typed C, typed kb and km, or from geometry)
 *  - Load sharing between bolt and members, separation, and the factors
 *    np (proof), nL (load factor) and n0 (separation)
 *  - Number of bolts for a target load factor
 *  - Input validation (field-tagged errors and warnings) and a validation suite
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2, N/mm).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   Preload Fi tensions the bolt and compresses the members. An external
 *   tensile load P per bolt is shared: the bolt takes C*P and the members
 *   release (1-C)*P of their clamping force:
 *       Fb = C*P + Fi          Fm = (1-C)*P - Fi          C = kb / (kb + km)
 *   Fm is the signed load on the members (negative = compression). The UI shows
 *   the clamp force Fc = -Fm (>= 0). The joint separates when Fm reaches zero: P0 = Fi / (1-C). Past that load
 *   the bolt carries the whole external load (Fb = P).
 *       np = Sp*At / Fb                   (proof factor)
 *       nL = (Sp*At - Fi) / (C*P)         (load factor, overload on P alone)
 *       n0 = Fi / (P*(1-C))               (separation factor)
 *   Preload (non-permanent / reusable joints Fi = 0.75 Fp; permanent 0.90 Fp),
 *   with Fp = At*Sp.
 */

'use strict';

import { FORMS, threadAreas, standardThreadLength, sizesOf } from '../../../assets/js/shared/fasteners/thread-data.js';
import { gradeStrengths } from '../../../assets/js/shared/fasteners/bolt-grades.js';
import * as js from '../../../assets/js/shared/fasteners/joint-stiffness.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

// -----------------------------------------------------------------------------
// ENUMS AND THRESHOLDS
// -----------------------------------------------------------------------------

export const VERDICTS = Object.freeze({
    SAFE: 'safe',
    LOW_MARGIN: 'low-margin',
    SEPARATES: 'separates',
    EXCEEDS_PROOF: 'exceeds-proof',
    BOTH: 'both'
});

export const PRELOAD = Object.freeze({ REUSABLE: 'reusable', PERMANENT: 'permanent', MANUAL: 'manual' });
export const STIFFNESS = Object.freeze({ GEOMETRY: 'geometry', C: 'c', KBKM: 'kbkm' });
export const LOAD = Object.freeze({ SET_N: 'set-n', SIZE_N: 'size-n' });

/** Engineering thresholds used for warnings (not UI). */
export const THRESHOLDS = Object.freeze({
    lowMarginNp: 1.1,        // np below this (but >= 1) is flagged as low margin
    minPreloadRatio: 0.6,    // Fi / Fp below this: the joint may loosen
    reusableRatio: 0.75,
    permanentRatio: 0.90,
    washerFaceRatio: 1.5,    // dw = 1.5 d for a standard hex head or nut
    nutRatio: 0.8,           // rough nut thickness / d used to check the bolt length
    capEngagementRatio: 1.5  // a cap screw needs L > h + 1.5 d
});

const isNum = (v) => typeof v === 'number' && isFinite(v);

// -----------------------------------------------------------------------------
// MAIN SOLVER
// -----------------------------------------------------------------------------

/**
 * Solve a statically loaded, preloaded tension joint.
 *
 * @param {Object} spec  (all numbers in BASE units; use NaN for "missing")
 * @param {{mode:'preset'|'manual', series?:string, sizeId?:string, form?:string,
 *          d?:number, p?:number, At?:number}} spec.bolt   At = optional override
 * @param {{mode:'preset'|'manual', gradeId?:string, Sp?:number}} spec.grade
 * @param {{mode:string, Fi?:number}} spec.preload
 * @param {{mode:string, C?:number, kb?:number, km?:number, geometry?:Object}} spec.stiffness
 * @param {{mode:string, Ptotal:number, N?:number, nLTarget?:number}} spec.load
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveJoint(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    // ---- 1. Bolt size and At ------------------------------------------------
    let d = NaN, p = NaN, form = FORMS.UNIFIED;
    if (spec.bolt.mode === 'preset') {
        const size = sizesOf(spec.bolt.series).find(s => s.id === spec.bolt.sizeId);
        if (!size) err('size', 'Choose a bolt size.');
        else { d = size.d; p = size.p; form = size.form; }
    } else {
        d = spec.bolt.d; p = spec.bolt.p; form = spec.bolt.form;
        if (!isNum(d) || d <= 0) err('d', 'Enter a positive major diameter.');
        if (!isNum(p) || p <= 0) err('p', 'Enter a positive pitch.');
        else if (isNum(d) && p >= d) err('p', 'Pitch must be smaller than the major diameter.');
    }
    let At = NaN;
    if (!errors.length) {
        const areas = threadAreas(form, d, p);
        At = areas.At;
        if (isNum(spec.bolt.At)) {
            if (spec.bolt.At <= 0) err('At', 'Tensile-stress area must be positive.');
            else {
                if (Math.abs(spec.bolt.At / areas.At - 1) > 0.10) {
                    warn('At', 'The typed At differs by more than 10% from the value computed from d and the pitch.');
                }
                At = spec.bolt.At;
            }
        }
    }

    // ---- 2. Strength --------------------------------------------------------
    let Sp = NaN, strengths = null;
    if (spec.grade.mode === 'preset') {
        if (isNum(d)) {
            strengths = gradeStrengths(spec.grade.gradeId, d);
            if (!strengths) err('grade', 'Choose a bolt class.');
            else {
                Sp = strengths.Sp;
                if (!strengths.inRange) {
                    warn('grade', `This class is specified for sizes ${strengths.rangeText}; the bolt is outside that range. Check the proof strength.`);
                }
            }
        }
    } else {
        Sp = spec.grade.Sp;
        if (!isNum(Sp) || Sp <= 0) err('Sp', 'Enter a positive proof strength.');
    }
    if (errors.length) return { ok: false, errors, warnings, r: null };

    // ---- 3. Proof load and preload -------------------------------------------
    const Fp = At * Sp;
    let Fi;
    if (spec.preload.mode === PRELOAD.MANUAL) {
        Fi = spec.preload.Fi;
        if (!isNum(Fi) || Fi <= 0) { err('Fi', 'Enter a positive preload.'); return { ok: false, errors, warnings, r: null }; }
    } else {
        Fi = (spec.preload.mode === PRELOAD.PERMANENT ? THRESHOLDS.permanentRatio : THRESHOLDS.reusableRatio) * Fp;
    }

    // ---- 4. Stiffness constant C ---------------------------------------------
    const st = spec.stiffness;
    let kb = NaN, km = NaN, C = NaN, stiff = null;
    if (st.mode === STIFFNESS.C) {
        C = st.C;
        if (!isNum(C) || C <= 0 || C >= 1) err('C', 'The stiffness constant C must be between 0 and 1.');
    } else if (st.mode === STIFFNESS.KBKM) {
        kb = st.kb; km = st.km;
        if (!isNum(kb) || kb <= 0) err('kb', 'Enter a positive bolt stiffness.');
        if (!isNum(km) || km <= 0) err('km', 'Enter a positive member stiffness.');
        if (!errors.length) C = js.jointConstant(kb, km);
    } else {
        stiff = geometryStiffness(st.geometry, { d, At, form }, err, warn);
        if (stiff) { kb = stiff.kb; km = stiff.km; C = stiff.C; }
    }
    if (errors.length) return { ok: false, errors, warnings, r: null };

    // ---- 5. Loading ------------------------------------------------------------
    const Ptotal = spec.load.Ptotal;
    if (!isNum(Ptotal) || Ptotal <= 0) err('Ptotal', 'Enter a positive external load.');
    let N = NaN, Nrequired = NaN;
    if (spec.load.mode === LOAD.SIZE_N) {
        const target = spec.load.nLTarget;
        if (!isNum(target) || target <= 0) err('nL', 'Enter a positive target load factor.');
        if (Fp <= Fi) err('Fi', 'The preload must be below the proof load to size the number of bolts.');
        if (!errors.length) {
            Nrequired = (C * target * Ptotal) / (Fp - Fi);
            N = Math.max(1, Math.ceil(Nrequired - 1e-9));
        }
    } else {
        N = spec.load.N;
        if (!isNum(N) || !Number.isInteger(N) || N < 1) err('N', 'The number of bolts must be a whole number of at least 1.');
        else if (Fp > Fi) Nrequired = undefined;
    }
    if (errors.length) return { ok: false, errors, warnings, r: null };
    if (spec.load.mode !== LOAD.SIZE_N && Fp > Fi) Nrequired = NaN;

    // ---- 6. Results ------------------------------------------------------------
    const P = Ptotal / N;
    const P0 = Fi / (1 - C);                         // separation load per bolt
    const PproofLin = (Fp - Fi) / C;                 // proof load per bolt while clamped
    const Pproof = PproofLin <= P0 ? PproofLin : Fp; // after separation the bolt carries all of P
    const e = evaluateLoad({ C, Fi, Fp, P0, Pproof }, P);
    const { separated, Fb, Fm, Fc, np, nL, n0, verdict } = e;

    if (Fi > Fp) warn('Fi', 'The preload is above the proof load: the bolt is tightened into its plastic range.');
    else if (Fi < THRESHOLDS.minPreloadRatio * Fp) {
        warn('Fi', 'The preload is below 60% of the proof load: the joint may loosen under cyclic loads or vibration.');
    }

    return {
        ok: true, errors, warnings,
        r: {
            d, p, form, At, Sp, Sut: strengths ? strengths.Sut : NaN, Sy: strengths ? strengths.Sy : NaN,
            gradeNote: strengths ? (strengths.inRange ? strengths.rangeText : null) : null,
            Fp, Fi, sigma_i: Fi / At,
            stiffness: stiff, kb, km, C,
            Ptotal, N, Nrequired, P, P0, Pproof,
            separated, Fb, Fm, Fc, sigma_b: Fb / At,
            np, nL, n0, verdict
        }
    };
}

/**
 * Load sharing at a given external load per bolt P (base units).
 * Needs the joint constants of a solved joint: C, Fi, Fp, P0, Pproof.
 */
export function evaluateLoad(j, P) {
    const separated = P > j.P0;
    const Fb = separated ? P : j.C * P + j.Fi;
    const Fm = separated ? 0 : (1 - j.C) * P - j.Fi;   // signed member load (negative = compression)
    const Fc = Math.max(0, -Fm);                       // clamp force that remains (>= 0)
    const np = j.Fp / Fb;
    const nL = P > 0 ? j.Pproof / P : Infinity;
    const n0 = P > 0 ? j.P0 / P : Infinity;
    const separates = n0 < 1;
    const exceeds = np < 1;
    let verdict = VERDICTS.SAFE;
    if (separates && exceeds) verdict = VERDICTS.BOTH;
    else if (separates) verdict = VERDICTS.SEPARATES;
    else if (exceeds) verdict = VERDICTS.EXCEEDS_PROOF;
    else if (np < THRESHOLDS.lowMarginNp) verdict = VERDICTS.LOW_MARGIN;
    return { P, separated, Fb, Fm, Fc, np, nL, n0, verdict };
}

/**
 * Stiffness from geometry (bolt + members). Returns null (with errors pushed)
 * when the inputs are incomplete.
 */
function geometryStiffness(g, bolt, err, warn) {
    const { d, At, form } = bolt;
    const must = (key, label, positive = true) => {
        const v = g[key];
        if (!isNum(v) || (positive && v <= 0)) { err(key, `Enter a positive ${label}.`); return false; }
        return true;
    };
    let ok = true;
    ok = must('L', 'bolt length') && ok;
    ok = must('Eb', 'bolt modulus') && ok;
    ok = must('t1', 'thickness of member 1') && ok;
    ok = must('E1', 'modulus of member 1') && ok;
    const tw = isNum(g.tw) ? g.tw : 0;
    const t2 = isNum(g.t2) ? g.t2 : 0;
    if (tw < 0) { err('tw', 'The washer thickness cannot be negative.'); ok = false; }
    if (t2 < 0) { err('t2', 'The thickness of member 2 cannot be negative.'); ok = false; }
    if (g.type === 'cap' && t2 <= 0) { err('t2', 'A cap screw needs the thickness of the member it is threaded into.'); ok = false; }
    if (t2 > 0) ok = must('E2', 'modulus of member 2') && ok;
    if (!ok) return null;

    const LT = g.LTAuto ? standardThreadLength(form, d, g.L) : g.LT;
    if (!g.LTAuto && (!isNum(LT) || LT <= 0)) { err('LT', 'Enter a positive thread length.'); return null; }

    const h = tw + g.t1;
    let grip, layers;
    if (g.type === 'cap') {
        grip = h + (t2 < d ? t2 / 2 : d / 2);
        layers = [{ t: h, E: g.E1 }, { t: t2, E: g.E2 }];
    } else {
        grip = h + t2;
        layers = t2 > 0 ? [{ t: h, E: g.E1 }, { t: t2, E: g.E2 }] : [{ t: h, E: g.E1 }];
    }
    const dw = isNum(g.dw) && g.dw > 0 ? g.dw : THRESHOLDS.washerFaceRatio * d;
    if (dw <= d) { err('dw', 'The washer-face diameter must be larger than the bolt diameter.'); return null; }

    // Bolt length checks (warnings)
    if (g.type === 'cap') {
        if (g.L <= h + THRESHOLDS.capEngagementRatio * d) {
            warn('L', 'The cap screw is short: its length should exceed the clamped plates plus 1.5 d of engagement.');
        }
    } else if (g.L < grip + THRESHOLDS.nutRatio * d) {
        warn('L', 'The bolt may be too short: its length should cover the grip plus the nut.');
    }

    const bolt_ = js.boltStiffness({ d, At, E: g.Eb, L: g.L, LT, grip });
    const frustum = js.memberStiffness(layers, d, dw, grip);
    let kmExp = NaN;
    const hasAB = isNum(g.A) && g.A > 0 && isNum(g.B) && g.B > 0;
    if (hasAB) kmExp = js.memberStiffnessExp(g.E1, d, grip, g.A, g.B);

    let km = frustum.km;
    if (g.method === 'exp') {
        if (!hasAB) { err('A', 'Enter the exponential-fit constants A and B, or use the frustum method.'); return null; }
        km = kmExp;
        if (t2 > 0 && g.E2 !== g.E1) {
            warn('E2', 'The exponential fit assumes one material: it uses the modulus of member 1.');
        }
    }
    return {
        grip, LT, ld: bolt_.ld, lt: bolt_.lt, dw, method: g.method === 'exp' ? 'exp' : 'frustum',
        kb: bolt_.kb, km, kmFrustum: frustum.km, kmExp, frusta: frustum.frusta,
        C: js.jointConstant(bolt_.kb, km)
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
    const US = (kind, v) => toBase('US', kind, v);       // US value -> base
    const inUS = (kind, v) => fromBase('US', kind, v);   // base -> US value
    const tests = [];

    const geo = (over = {}) => ({
        type: 'through', L: US('length', 2.25), LTAuto: true, LT: NaN, Eb: US('modulus', 30),
        tw: 0, t1: US('length', 1.5), E1: US('modulus', 14), t2: 0, E2: NaN, dw: NaN, method: 'frustum', A: NaN, B: NaN, ...over
    });
    const base = (over = {}) => ({
        bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN },
        grade: { mode: 'preset', gradeId: 'SAE 5' },
        preload: { mode: PRELOAD.REUSABLE },
        stiffness: { mode: STIFFNESS.GEOMETRY, geometry: geo() },
        load: { mode: LOAD.SIZE_N, Ptotal: US('forceK', 36), nLTarget: 2 },
        ...over
    });

    // Reference case 2: 5/8-11 bolts in a cast-iron joint, number of bolts sized for nL = 2
    {
        const s = solveJoint(base());
        const r = s.r;
        tests.push(flag('T2: reference case 2 is valid', s.ok, true, s.ok));
        tests.push(check('T2a: At = 0.2260 in^2', 0.2260, inUS('area', r.At), 1e-3));
        tests.push(check('T2b: kb = 5.21 Mlbf/in', 5.21, inUS('stiffness', r.kb), 2e-3));
        tests.push(check('T2c: km = 8.95 Mlbf/in (frustum)', 8.95, inUS('stiffness', r.km), 1e-3));
        tests.push(check('T2d: C = 0.368', 0.368, r.C, 0, 1e-3));
        tests.push(check('T2e: Fi = 14.4 kip', 14.4, inUS('forceK', r.Fi), 1e-3));
        tests.push(check('T2f: bolts required = 5.52', 5.52, r.Nrequired, 2e-3));
        tests.push(check('T2g: bolts used = 6', 6, r.N));
        tests.push(check('T2h: nL = 2.18', 2.18, r.nL, 3e-3));
        tests.push(check('T2i: np = 1.16', 1.16, r.np, 5e-3));
        tests.push(check('T2j: n0 = 3.80', 3.80, r.n0, 3e-3));
        const e = solveJoint(base({ stiffness: { mode: STIFFNESS.GEOMETRY, geometry: geo({ method: 'exp', A: 0.77871, B: 0.61616 }) } })).r;
        tests.push(check('T2k: km = 8.81 Mlbf/in (exponential fit)', 8.81, inUS('stiffness', e.km), 2e-3));
        tests.push(check('T2l: C = 0.372 (exponential fit)', 0.372, e.C, 0, 1e-3));
    }

    // Reference case 3: typed kb and km, typed preload
    {
        const s = solveJoint({
            bolt: { mode: 'preset', series: 'unf', sizeId: '3/4-16', At: NaN },
            grade: { mode: 'preset', gradeId: 'SAE 5' },
            preload: { mode: PRELOAD.MANUAL, Fi: US('forceK', 25) },
            stiffness: { mode: STIFFNESS.KBKM, kb: US('stiffness', 6.5), km: US('stiffness', 13.8) },
            load: { mode: LOAD.SET_N, Ptotal: US('forceK', 6), N: 1 }
        });
        const r = s.r;
        tests.push(check('T3a: At = 0.373 in^2', 0.373, inUS('area', r.At), 1e-3));
        tests.push(check('T3b: C = 0.320', 0.320, r.C, 0, 1e-3));
        tests.push(check('T3c: preload stress = 67.02 ksi', 67.02, inUS('stress', r.sigma_i), 1e-3));
        tests.push(check('T3d: bolt stress = 72.17 ksi', 72.17, inUS('stress', r.sigma_b), 1e-3));
        tests.push(check('T3e: proof strength = 85 ksi', 85, inUS('stress', r.Sp), 1e-9));
    }

    // Reference case 4: typed C
    {
        const r = solveJoint({
            bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN },
            grade: { mode: 'preset', gradeId: 'SAE 5' },
            preload: { mode: PRELOAD.MANUAL, Fi: US('forceK', 14.4) },
            stiffness: { mode: STIFFNESS.C, C: 0.280 },
            load: { mode: LOAD.SET_N, Ptotal: US('forceK', 5), N: 1 }
        }).r;
        tests.push(check('T4a: np = 1.22', 1.22, r.np, 5e-3));
        tests.push(check('T4b: nL = 3.44', 3.44, r.nL, 3e-3));
        tests.push(check('T4c: n0 = 4.00', 4.00, r.n0, 1e-3));
    }

    // Reference case 5: two member materials plus a washer, through bolt
    {
        const r = solveJoint({
            bolt: { mode: 'preset', series: 'unf', sizeId: '1/2-20', At: NaN },
            grade: { mode: 'preset', gradeId: 'SAE 5' },
            preload: { mode: PRELOAD.REUSABLE },
            stiffness: { mode: STIFFNESS.GEOMETRY, geometry: geo({
                L: US('length', 1.5), tw: US('length', 0.095), t1: US('length', 0.5), E1: US('modulus', 30),
                t2: US('length', 0.75), E2: US('modulus', 14.5) }) },
            load: { mode: LOAD.SET_N, Ptotal: US('forceK', 1), N: 1 }
        }).r;
        tests.push(check('T5a: km = 9.38 Mlbf/in (steel + cast iron)', 9.378, inUS('stiffness', r.km), 1e-3));
        tests.push(check('T5b: kb = 3.69 Mlbf/in', 3.69, inUS('stiffness', r.kb), 3e-3));
    }

    // Reference case 6: cap screw threaded into the second member
    {
        const r = solveJoint({
            bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN },
            grade: { mode: 'preset', gradeId: 'SAE 5' },
            preload: { mode: PRELOAD.REUSABLE },
            stiffness: { mode: STIFFNESS.GEOMETRY, geometry: geo({
                type: 'cap', L: US('length', 1.5), tw: US('length', 0.0625), t1: US('length', 0.625), E1: US('modulus', 30),
                t2: US('length', 0.625), E2: US('modulus', 16) }) },
            load: { mode: LOAD.SET_N, Ptotal: US('forceK', 5), N: 1 }
        }).r;
        tests.push(check('T6a: km = 17.40 Mlbf/in (cap screw, three frusta)', 17.40, inUS('stiffness', r.km), 1e-3));
        tests.push(check('T6b: kb = 6.78 Mlbf/in (fully threaded)', 6.78, inUS('stiffness', r.kb), 1e-3));
        tests.push(check('T6c: C = 0.280', 0.280, r.C, 0, 1e-3));
    }

    // Thread areas from the formulas
    {
        const m12 = solveJoint({
            bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN },
            grade: { mode: 'preset', gradeId: 'M8.8' }, preload: { mode: PRELOAD.REUSABLE },
            stiffness: { mode: STIFFNESS.C, C: 0.25 }, load: { mode: LOAD.SET_N, Ptotal: 1000, N: 1 }
        });
        tests.push(check('T7a: M12 x 1.75, At = 84.3 mm^2', 84.3, m12.r.At, 1e-3));
        tests.push(flag('T7b: class 8.8 outside M16-M36 gives a warning', m12.warnings.some(w => w.field === 'grade'), true, m12.warnings.length));
        const m16 = solveJoint({
            bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M16', At: NaN },
            grade: { mode: 'preset', gradeId: 'M8.8' }, preload: { mode: PRELOAD.REUSABLE },
            stiffness: { mode: STIFFNESS.C, C: 0.25 }, load: { mode: LOAD.SET_N, Ptotal: 1000, N: 1 }
        });
        tests.push(check('T7c: M16 x 2, At = 157 mm^2 (3 significant figures)', 157, m16.r.At, 3e-3));
        tests.push(check('T7d: M16 class 8.8 proof strength = 600 MPa', 600, m16.r.Sp));
    }

    // Invariants
    {
        const mk = (Ptotal) => solveJoint({
            bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN },
            grade: { mode: 'preset', gradeId: 'SAE 5' }, preload: { mode: PRELOAD.REUSABLE },
            stiffness: { mode: STIFFNESS.C, C: 0.3 }, load: { mode: LOAD.SET_N, Ptotal, N: 1 }
        }).r;
        const ref = mk(1);
        const atSep = mk(ref.P0);                                  // exactly at the separation load
        tests.push(check('T8a: at P = P0 the clamp force is zero', 0, atSep.Fc, 0, 1e-6));
        tests.push(check('T8b: at P = P0, n0 = 1', 1, atSep.n0, 1e-9));
        const mid = mk(ref.P0 * 0.5);
        tests.push(check('T8j: clamp force Fc = Fi - (1-C)*P while clamped', mid.Fi - (1 - mid.C) * mid.P, mid.Fc, 1e-12));
        tests.push(flag('T8k: Fm is negative (compression) while clamped', mid.Fm < 0, true, mid.Fm));
        tests.push(check('T8c: Fb + Fm = P while clamped', mid.P, mid.Fb + mid.Fm, 1e-12));
        tests.push(flag('T8d: nL >= np when the bolt is below proof', mid.nL >= mid.np, true, [mid.nL, mid.np]));
        const over = mk(ref.P0 * 1.5);
        tests.push(flag('T8e: past separation the bolt carries all of P', over.separated && Math.abs(over.Fb - over.P) < 1e-9 && over.Fm === 0, true, over.Fb));
        tests.push(flag('T8f: past separation the verdict flags it', over.verdict === VERDICTS.SEPARATES || over.verdict === VERDICTS.BOTH, true, over.verdict));
        tests.push(check('T8g: proof load of the bolt = At*Sp', ref.At * ref.Sp, ref.Fp, 1e-12));
        const ev = evaluateLoad(ref, ref.P * 3);
        const direct = mk(3);
        tests.push(check('T8h: evaluateLoad matches solveJoint (Fb)', direct.Fb, ev.Fb, 1e-12));
        tests.push(check('T8i: evaluateLoad matches solveJoint (np)', direct.np, ev.np, 1e-12));
    }

    // Unit round trips for the joint kinds
    ['length', 'force', 'forceK', 'torque', 'stress', 'modulus', 'area', 'stiffness'].forEach(kind => ['SI', 'US'].forEach(sys => {
        tests.push(check(`T9: ${sys}/${kind} round trip`, 12.345, fromBase(sys, kind, toBase(sys, kind, 12.345)), 1e-12));
    }));

    // Validation
    {
        const bad = solveJoint({ ...base(), bolt: { mode: 'manual', form: FORMS.UNIFIED, d: 10, p: 12, At: NaN } });
        tests.push(flag('T10a: pitch >= diameter is an error', !bad.ok && bad.errors[0].field === 'p', 'p', bad.errors[0] && bad.errors[0].field));
        const badC = solveJoint({ ...base(), stiffness: { mode: STIFFNESS.C, C: 1.2 } });
        tests.push(flag('T10b: C outside 0..1 is an error', !badC.ok && badC.errors[0].field === 'C', 'C', badC.errors[0] && badC.errors[0].field));
    }

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { VERDICTS, PRELOAD, STIFFNESS, LOAD, THRESHOLDS, solveJoint, evaluateLoad, runValidationSuite };
