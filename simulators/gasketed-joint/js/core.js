/**
 * @module core
 * @description
 * Pure physics core for the Gasketed Joint simulator.
 * engsimapp.com
 *
 * A preloaded tension joint with a full gasket (a flange or a cover under pressure) and N bolts. It finds the
 * pressure left on the gasket, the load factors of the bolts and the number of bolts, and it checks the bolt spacing.
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2, N/mm). No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   The external load Ptotal is shared by the N bolts: P = Ptotal / N. With the joint constant C = kb / (kb + km):
 *       bolt load                    Fb = C P + Fi
 *       clamping force on the gasket Fc = Fi - (1 - C) P                (zero once the joint separates)
 *       proof factor                 np = Fp / Fb
 *       load factor to the proof     nL = (Fp - Fi) / (C P)
 *       load factor to separation    n0 = Fi / (P (1 - C))
 *   Gasket pressure with a load factor n applied to the load:
 *       p = [Fi - n P (1 - C)] N / Ag                                    (Ag = area of the gasket)
 *   The pressure is Fi N / Ag at assembly (n = 0), falls as the load grows and reaches zero at n = n0.
 *   Bolt spacing around the bolt circle Db: 3 <= pi Db / (N d) <= 6. Closer than 3 d there is no room for the
 *   wrench; farther than 6 d the gasket pressure is uneven between the bolts.
 *   When the gasket governs the stiffness of the members, each bolt compresses its share of the gasket:
 *       km = Eg (Ag / N) / t        (the bolt stiffness kb comes from the stiffness inputs)
 *   and then C depends on N.
 *   Not included: flange rotation, creep or relaxation of the gasket, and the rules of a flange code.
 */

'use strict';

import { resolveJoint, loadSharing, PRELOAD, STIFFNESS, THRESHOLDS } from '../../../assets/js/shared/fasteners/joint-core.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

export const LOAD_INPUT = Object.freeze({ FORCE: 'force', PRESSURE: 'pressure' });
export const N_MODE = Object.freeze({ SET: 'set-n', SIZE: 'size-n' });
export { PRELOAD, STIFFNESS };

/** Limits and thresholds (the spacing limits are the usual rule; the rest are assumptions of the simulator). */
export const LIMITS = Object.freeze({
    spacingMin: 3,
    spacingMax: 6,
    maxN: 500,
    maxSweepN: 60
});

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPos = (v) => isNum(v) && v > 0;

/** Area of an annular gasket. */
export const annulusArea = (dOut, dIn) => (Math.PI / 4) * (dOut * dOut - dIn * dIn);

/**
 * Everything that depends on the number of bolts, for a joint already resolved.
 * @param {Object} c  constants of the joint: Fi, Fp, kb, C (fixed C when the gasket does not govern), Ptotal, Ag, d, Db, gasket
 */
export function evalBolts(c, N) {
    const gov = c.gasket && c.gasket.governs;
    const km = gov ? c.gasket.Eg * (c.Ag / N) / c.gasket.t : c.km;
    const C = gov ? c.kb / (c.kb + km) : c.C;
    const P = c.Ptotal / N;
    const P0 = c.Fi / (1 - C);                         // separation load per bolt
    const PproofLin = (c.Fp - c.Fi) / C;               // proof load per bolt while clamped
    const Pproof = PproofLin <= P0 ? PproofLin : c.Fp; // after separation the bolt carries all of P
    const { separated, Fb, Fc } = loadSharing(C, c.Fi, P);
    const np = c.Fp / Fb;
    const nL = Pproof / P;
    const n0 = P0 / P;
    const pAssembly = (c.Fi * N) / c.Ag;
    const pService = (Fc * N) / c.Ag;
    const ratio = (Math.PI * c.Db) / (N * c.d);
    const nSeal = isPos(c.pMin) ? (c.Fi - (c.pMin * c.Ag) / N) / (P * (1 - C)) : NaN;
    return { N, km, C, P, P0, Pproof, separated, Fb, Fc, np, nL, n0, pAssembly, pService, ratio, nSeal };
}

/**
 * @param {Object} spec  (base units; NaN = blank)
 * @param {Object} spec.bolt, spec.grade, spec.preload, spec.stiffness   shared specs (see joint-core.js)
 * @param {{governs:boolean, Eg:number, t:number}} spec.gasket     the gasket as the member stiffness
 * @param {{dOut:number, dIn:number, Ag:number, pMin:number, pMax:number}} spec.area   gasket area and its pressure limits
 * @param {{mode:string, Ptotal:number, p:number, dSeal:number}} spec.load
 * @param {{mode:string, N:number, nLTarget:number, Db:number}} spec.bolts   mode 'size-n' finds the fewest bolts with nL >= target and no separation
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveGasketed(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    const gov = !!(spec.gasket && spec.gasket.governs);
    // When the gasket sets the stiffness of the members, the shared resolver only has to give kb: any positive km does.
    const stiff = { ...spec.stiffness };
    if (gov && stiff.mode === STIFFNESS.KBKM) stiff.km = isPos(stiff.km) ? stiff.km : 1;
    const rj = resolveJoint({ bolt: spec.bolt, grade: spec.grade, preload: spec.preload, stiffness: stiff });
    rj.warnings.forEach(w => warnings.push(w));
    rj.errors.forEach(e => errors.push(e));

    // Gasket area and limits
    const a = spec.area || {};
    let Ag = NaN;
    if (isPos(a.Ag)) Ag = a.Ag;
    else if (isPos(a.dOut) && isPos(a.dIn) && a.dOut > a.dIn) Ag = annulusArea(a.dOut, a.dIn);
    else if (isPos(a.dOut) && isPos(a.dIn)) err('dOut', 'The outer diameter of the gasket must be larger than the inner one.');
    else err('dOut', 'Enter the outer and inner diameters of the gasket, or its area.');
    if (isNum(a.pMin) && a.pMin < 0) err('pMin', 'The minimum sealing pressure cannot be negative.');
    if (isNum(a.pMax) && a.pMax <= 0) err('pMax', 'The maximum gasket pressure must be positive.');
    if (isPos(a.pMin) && isPos(a.pMax) && a.pMin >= a.pMax) err('pMax', 'The maximum pressure must be above the minimum sealing pressure.');
    if (gov) {
        if (!isPos(spec.gasket.Eg)) err('Eg', 'Enter the modulus of the gasket.');
        if (!isPos(spec.gasket.t)) err('tg', 'Enter the thickness of the gasket.');
    }

    // Load
    let Ptotal = NaN;
    const ld = spec.load || {};
    if (ld.mode === LOAD_INPUT.PRESSURE) {
        if (!isPos(ld.p)) err('pInt', 'Enter the internal pressure.');
        if (!isPos(ld.dSeal)) err('dSeal', 'Enter the sealing diameter.');
        if (isPos(ld.p) && isPos(ld.dSeal)) Ptotal = ld.p * Math.PI * ld.dSeal * ld.dSeal / 4;
    } else {
        if (!isPos(ld.Ptotal)) err('Ptotal', 'Enter a positive separating load.');
        else Ptotal = ld.Ptotal;
    }

    // Bolts
    const bo = spec.bolts || {};
    if (!isPos(bo.Db)) err('Db', 'Enter the diameter of the bolt circle.');
    if (bo.mode === N_MODE.SIZE) {
        if (!isPos(bo.nLTarget)) err('nL', 'Enter a positive target load factor.');
    } else if (!isNum(bo.N) || !Number.isInteger(bo.N) || bo.N < 1) err('N', 'The number of bolts must be a whole number of at least 1.');
    if (errors.length || !rj.ok) return { ok: false, errors, warnings, r: null };

    const j = rj.j;
    if (gov && !isPos(j.kb)) {
        err('kb', 'To use the gasket stiffness the bolt stiffness kb is needed: compute it from the geometry or type kb and km (km is then ignored).');
        return { ok: false, errors, warnings, r: null };
    }
    const c = {
        Fi: j.Fi, Fp: j.Fp, kb: j.kb, km: j.km, C: j.C, Ptotal, Ag, d: j.d, Db: bo.Db,
        pMin: a.pMin, pMax: a.pMax, gasket: gov ? { governs: true, Eg: spec.gasket.Eg, t: spec.gasket.t } : null
    };

    // Number of bolts
    let N, Nrequired = NaN;
    if (bo.mode === N_MODE.SIZE) {
        if (!(j.Fp > j.Fi)) { err('Fi', 'The preload must be below the proof load to size the number of bolts.'); return { ok: false, errors, warnings, r: null }; }
        if (!gov) Nrequired = (j.C * bo.nLTarget * Ptotal) / (j.Fp - j.Fi);
        N = 0;
        // the fewest bolts that reach the target load factor and keep the joint from separating
        for (let n = 1; n <= LIMITS.maxN; n++) {
            const e = evalBolts(c, n);
            if (e.nL >= bo.nLTarget - 1e-9 && !e.separated) { N = n; break; }
        }
        if (!N) { err('nL', `A load factor of ${bo.nLTarget} without separating the joint cannot be reached with up to ${LIMITS.maxN} bolts.`); return { ok: false, errors, warnings, r: null }; }
    } else {
        N = bo.N;
    }

    const e = evalBolts(c, N);
    const NspMin = Math.ceil((Math.PI * bo.Db) / (LIMITS.spacingMax * j.d) - 1e-9);
    const NspMax = Math.floor((Math.PI * bo.Db) / (LIMITS.spacingMin * j.d) + 1e-9);
    const spacingOk = e.ratio >= LIMITS.spacingMin && e.ratio <= LIMITS.spacingMax;

    // Warnings
    if (e.separated) warn('Ptotal', 'The joint separates: the clamping force is gone and the gasket carries no pressure.');
    if (e.np < 1) warn('Fi', 'The bolts go beyond their proof load under this load.');
    else if (e.np < THRESHOLDS.lowMarginNp) warn('Fi', `The proof factor is below ${THRESHOLDS.lowMarginNp}: little margin left.`);
    if (isPos(a.pMin) && !e.separated && e.pService < a.pMin) warn('pMin', 'The gasket pressure in service is below the minimum needed to seal.');
    if (isPos(a.pMax) && e.pAssembly > a.pMax) warn('pMax', 'The gasket pressure at assembly is above the maximum it can take: it may be crushed.');
    if (e.ratio < LIMITS.spacingMin) warn('Db', `The bolts are closer than ${LIMITS.spacingMin} diameters: there may be no room for the wrench.`);
    if (e.ratio > LIMITS.spacingMax) warn('Db', `The bolts are farther apart than ${LIMITS.spacingMax} diameters: the gasket pressure will be uneven between the bolts.`);

    return {
        ok: true, errors, warnings,
        r: {
            ...e, ...pick(j, ['d', 'p', 'form', 'At', 'Sp', 'Sut', 'Sy', 'gradeNote', 'Fp', 'Fi', 'stiffness']), kb: c.kb, kmFixed: j.km, CFixed: j.C, governs: gov,
            Ptotal, Ag, Db: bo.Db, mode: bo.mode, nLTarget: bo.nLTarget, Nrequired,
            pMin: a.pMin, pMax: a.pMax, sigma_i: j.Fi / j.At,
            dOut: isPos(a.dOut) ? a.dOut : NaN, dIn: isPos(a.dIn) ? a.dIn : NaN,
            spacing: (Math.PI * bo.Db) / N, NspMin, NspMax, spacingOk, c
        }
    };
}

function pick(o, keys) { const out = {}; keys.forEach(k => { out[k] = o[k]; }); return out; }

/** Gasket pressure for a load factor n applied to the load (zero once the joint has separated). */
export function pressureAt(r, n) {
    const Fc = r.Fi - n * r.P * (1 - r.C);
    return Math.max(0, (Fc * r.N) / r.Ag);
}

/** Pressure against the load factor, from 0 to a little past the separation. */
export function pressureCurve(r, points = 41) {
    const nEnd = Math.max(isFinite(r.n0) ? r.n0 * 1.15 : 5, 2);
    const n = Array.from({ length: points }, (_, i) => (nEnd * i) / (points - 1));
    return { n, p: n.map(v => pressureAt(r, v)) };
}

/** Factors for a range of numbers of bolts, with the same joint. */
export function sweepBolts(r, Nmax) {
    const top = Math.min(LIMITS.maxSweepN, Math.max(Nmax, 4));
    const out = { N: [], nL: [], np: [], n0: [], pService: [], ratio: [] };
    for (let n = 1; n <= top; n++) {
        const e = evalBolts(r.c, n);
        out.N.push(n); out.nL.push(e.nL); out.np.push(e.np); out.n0.push(e.n0); out.pService.push(e.pService); out.ratio.push(e.ratio);
    }
    return out;
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite. Run it from the browser by opening the page with #selftest.
 * Reference case 1 uses US units converted to the base units (mm, N, MPa).
 */
export function runValidationSuite() {
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-12) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const flag = (name, pass, expected, actual) => ({ name, pass, expected, actual, delta: 0 });
    const tests = [];

    const IN = 25.4, KSI = 6.894757293168, LBF = 4.4482216152605, KIP = 1000 * LBF;
    const MLBF_IN = 1e6 * LBF / IN;
    const kN = 1000;

    // --- T1: reference case 1 (a cast-iron cover, 5/8-11 UNC SAE 5 bolts, load 36 kip) -----------------------------------
    const ref = (o = {}) => solveGasketed({
        bolt: { mode: 'preset', series: 'unc', sizeId: '5/8-11', At: NaN }, grade: { mode: 'preset', gradeId: 'SAE 5' },
        preload: { mode: PRELOAD.REUSABLE, Fi: NaN },
        stiffness: { mode: STIFFNESS.KBKM, kb: 5.21 * MLBF_IN, km: 8.95 * MLBF_IN },
        gasket: { governs: false },
        area: { dOut: 8 * IN, dIn: 5 * IN, Ag: NaN, pMin: NaN, pMax: NaN },
        load: { mode: LOAD_INPUT.FORCE, Ptotal: 36 * KIP },
        bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 6.5 * IN },
        ...o
    });
    const r1 = ref().r;
    tests.push(check('T1a: preload = 0.75 At Sp = 0.75 x 0.226 x 85 = 14.4 kip', 14.4, r1.Fi / KIP, 3e-3));
    tests.push(check('T1b: C = 5.21 / (5.21 + 8.95) = 0.368', 0.368, r1.C, 1e-3));
    tests.push(check('T1c: bolts needed for a load factor of 2 = 5.52', 5.52, r1.Nrequired, 5e-3));
    tests.push(check('T1d: rounded up to 6 bolts', 6, r1.N, 0));
    tests.push(check('T1e: with 6 bolts the load factor is 2.18', 2.18, r1.nL, 5e-3));
    tests.push(check('T1f: the proof factor is 1.16', 1.16, r1.np, 5e-3));
    tests.push(check('T1g: the separation factor is 3.80', 3.80, r1.n0, 5e-3));
    tests.push(check('T1h: the load per bolt is 36 / 6 = 6 kip', 6, r1.P / KIP, 1e-9));

    // --- T2: gasket pressure (hand case) -------------------------------------------------------------------------------------
    // M16 class 8.8, Fi = 10 kN typed, C = 0.25, 8 bolts, total load 8 kN (P = 1 kN), gasket area 1000 mm^2
    const handSpec = (o = {}) => ({
        bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M16', At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' },
        preload: { mode: PRELOAD.MANUAL, Fi: 10 * kN },
        stiffness: { mode: STIFFNESS.C, C: 0.25 },
        gasket: { governs: false },
        area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: NaN, pMax: NaN },
        load: { mode: LOAD_INPUT.FORCE, Ptotal: 8 * kN },
        bolts: { mode: N_MODE.SET, N: 8, nLTarget: NaN, Db: 200 },
        ...o
    });
    const hand = (o = {}) => solveGasketed(handSpec(o));
    const h = hand().r;
    tests.push(check('T2a: pressure at assembly = Fi N / Ag = 10000 x 8 / 1000 = 80 MPa', 80, h.pAssembly, 1e-12));
    tests.push(check('T2b: pressure in service = [Fi - P (1 - C)] N / Ag = (10000 - 750) x 8 / 1000 = 74 MPa', 74, h.pService, 1e-12));
    tests.push(check('T2c: clamping force = Fi - (1 - C) P = 9250 N', 9250, h.Fc, 1e-12));
    tests.push(check('T2d: separation factor = Fi / (P (1 - C)) = 13.33', 10000 / 750, h.n0, 1e-12));
    tests.push(check('T2e: the pressure formula at n = 1 matches', h.pService, pressureAt(h, 1), 1e-12));
    tests.push(check('T2f: at n = 0 the pressure is the assembly pressure', h.pAssembly, pressureAt(h, 0), 1e-12));
    tests.push(check('T2g: at the separation factor the pressure is zero', 0, pressureAt(h, h.n0), 0, 1e-9));
    tests.push(check('T2h: beyond the separation the pressure stays at zero', 0, pressureAt(h, 2 * h.n0), 0));
    tests.push(check('T2i: the pressure falls linearly with n: half way', (h.pAssembly + pressureAt(h, h.n0)) / 2, pressureAt(h, h.n0 / 2), 1e-12));
    tests.push(check('T2j: bolt load Fb = C P + Fi = 10250 N', 10250, h.Fb, 1e-12));
    const Fp = h.Fp;
    tests.push(check('T2k: proof factor = Fp / Fb', Fp / 10250, h.np, 1e-12));
    tests.push(check('T2l: this joint would separate (n0 = 13.3) before the bolt reaches its proof load, so nL = Fp / P', Fp / 1000, h.nL, 1e-12));
    const clamped = hand({ preload: { mode: PRELOAD.MANUAL, Fi: 85 * kN }, stiffness: { mode: STIFFNESS.C, C: 0.5 } }).r;
    tests.push(check('T2l2: with a high preload the bolt reaches the proof load while clamped: nL = (Fp - Fi) / (C P)', (Fp - 85 * kN) / (0.5 * 1000), clamped.nL, 1e-12));
    const curve = pressureCurve(h, 5);
    tests.push(check('T2m: the curve starts at the assembly pressure', h.pAssembly, curve.p[0], 1e-12));
    tests.push(flag('T2n: the curve ends at zero, past the separation', curve.p[4] === 0 && curve.n[4] > h.n0, true, curve.n[4]));
    const sealed = hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: 50, pMax: 90 } }).r;
    tests.push(check('T2o: load factor that drops the pressure to the minimum: (Fi - pMin Ag / N) / (P (1 - C)) = 5', 5, sealed.nSeal, 1e-12));
    tests.push(check('T2p: with a minimum of 80 MPa that is already lost at assembly: nSeal = 0', 0, hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: 80, pMax: NaN } }).r.nSeal, 0, 1e-12));

    // --- T3: gasket area and load ------------------------------------------------------------------------------------------------
    {
        const ann = hand({ area: { dOut: 400, dIn: 320, Ag: NaN, pMin: NaN, pMax: NaN } }).r;
        tests.push(check('T3a: annular gasket area = pi/4 (400^2 - 320^2)', Math.PI / 4 * (400 * 400 - 320 * 320), ann.Ag, 1e-12));
        const both = hand({ area: { dOut: 400, dIn: 320, Ag: 1234, pMin: NaN, pMax: NaN } }).r;
        tests.push(check('T3b: a typed area wins over the diameters', 1234, both.Ag, 0));
        const pr = hand({ load: { mode: LOAD_INPUT.PRESSURE, p: 1.5, dSeal: 320 } }).r;
        tests.push(check('T3c: load from a pressure: p pi D^2 / 4 = 1.5 x 80425 = 120.6 kN', 1.5 * Math.PI * 320 * 320 / 4, pr.Ptotal, 1e-12));
        tests.push(check('T3d: ... shared by 8 bolts', pr.Ptotal / 8, pr.P, 1e-12));
    }

    // --- T4: spacing -------------------------------------------------------------------------------------------------------------------
    {
        tests.push(check('T4a: spacing ratio = pi Db / (N d) = pi x 200 / (8 x 16)', Math.PI * 200 / (8 * 16), h.ratio, 1e-12));
        tests.push(check('T4b: the spacing between bolts = pi Db / N', Math.PI * 200 / 8, h.spacing, 1e-12));
        tests.push(check('T4c: fewest bolts for the uniform pressure: ceil(pi Db / (6 d)) = 7', 7, h.NspMin, 0));
        tests.push(check('T4d: most bolts with room for the wrench: floor(pi Db / (3 d)) = 13', 13, h.NspMax, 0));
        tests.push(flag('T4e: 8 bolts are inside the limits', h.spacingOk && !hand().warnings.some(w => w.field === 'Db'), true, h.ratio));
        const wide = hand({ bolts: { mode: N_MODE.SET, N: 4, nLTarget: NaN, Db: 200 } });
        tests.push(flag('T4f: 4 bolts are too far apart: warning', !wide.r.spacingOk && wide.warnings.some(w => w.field === 'Db'), true, wide.r.ratio));
        const tight = hand({ bolts: { mode: N_MODE.SET, N: 20, nLTarget: NaN, Db: 200 } });
        tests.push(flag('T4g: 20 bolts are too close: warning', !tight.r.spacingOk && tight.warnings.some(w => w.field === 'Db'), true, tight.r.ratio));
        tests.push(check('T4h: the limit of 3 d is allowed (floor)', 3, LIMITS.spacingMin, 0));
        tests.push(check('T4i: the limit of 6 d is allowed (ceil)', 6, LIMITS.spacingMax, 0));
    }

    // --- T5: sizing the number of bolts --------------------------------------------------------------------------------------------------
    {
        const sz = hand({ preload: { mode: PRELOAD.MANUAL, Fi: 60 * kN }, load: { mode: LOAD_INPUT.FORCE, Ptotal: 120 * kN }, bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 200 } }).r;
        const closed = (0.25 * 2 * 120 * kN) / (sz.Fp - 60 * kN);
        tests.push(check('T5a: the closed form for the bolts needed = C nL Ptotal / (Fp - Fi)', closed, sz.Nrequired, 1e-12));
        tests.push(flag('T5b: the sized number is a whole number that is at least the closed form', Number.isInteger(sz.N) && sz.N >= closed, true, sz.N));
        tests.push(flag('T5c: the load factor reached is at least the target and the joint does not separate', sz.nL >= 2 && !sz.separated, true, sz.nL));
        tests.push(flag('T5d: one bolt fewer would not do', sz.N === 1 || (evalBolts(sz.c, sz.N - 1).nL < 2 || evalBolts(sz.c, sz.N - 1).separated), true, ''));
        // a weak preload: the closed form says 1 bolt, but the joint would separate, so more are needed
        const weak = hand({ load: { mode: LOAD_INPUT.FORCE, Ptotal: 120 * kN }, bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 200 } }).r;
        tests.push(flag('T5e: with a weak preload the sizing also keeps the joint from separating (more bolts than the closed form)', weak.N > Math.ceil(weak.Nrequired) && !weak.separated, true, weak.N));
        const noMargin = solveGasketed(handSpec({ preload: { mode: PRELOAD.MANUAL, Fi: 200 * kN }, bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 200 } }));
        tests.push(flag('T5f: sizing with a preload above the proof load is an error', !noMargin.ok && noMargin.errors.some(e => e.field === 'Fi'), true, ''));
    }

    // --- T6: the gasket as the member stiffness ------------------------------------------------------------------------------------------------
    {
        const gv = (o = {}) => solveGasketed({
            bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M16', At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' },
            preload: { mode: PRELOAD.MANUAL, Fi: 10 * kN },
            stiffness: { mode: STIFFNESS.KBKM, kb: 500000, km: 1 },
            gasket: { governs: true, Eg: 100, t: 2 },
            area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: NaN, pMax: NaN },
            load: { mode: LOAD_INPUT.FORCE, Ptotal: 8 * kN },
            bolts: { mode: N_MODE.SET, N: 8, nLTarget: NaN, Db: 200 },
            ...o
        });
        const g = gv().r;
        tests.push(check('T6a: gasket stiffness per bolt = Eg (Ag / N) / t = 100 x 125 / 2 = 6250 N/mm', 6250, g.km, 1e-12));
        tests.push(check('T6b: C = kb / (kb + km) = 500000 / 506250', 500000 / 506250, g.C, 1e-12));
        const g16 = gv({ bolts: { mode: N_MODE.SET, N: 16, nLTarget: NaN, Db: 200 } }).r;
        tests.push(check('T6c: with twice the bolts each one compresses half the gasket: km halves', 3125, g16.km, 1e-12));
        tests.push(flag('T6d: ... so C rises with the number of bolts', g16.C > g.C, true, ''));
        const sz = gv({ bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 200 } }).r;
        tests.push(flag('T6e: sizing with the gasket as the stiffness reaches the target', sz.nL >= 2 && (sz.N === 1 || evalBolts(sz.c, sz.N - 1).nL < 2), true, sz.N));
        tests.push(flag('T6f: ... and Nrequired is not defined in closed form', !isFinite(sz.Nrequired), true, sz.Nrequired));
        const bad = gv({ stiffness: { mode: STIFFNESS.C, C: 0.3 } });
        tests.push(flag('T6g: the gasket stiffness needs kb: with only C it is an error', !bad.ok && bad.errors.some(e => e.field === 'kb'), true, ''));
        tests.push(flag('T6h: a blank gasket modulus is an error', !gv({ gasket: { governs: true, Eg: NaN, t: 2 } }).ok, true, ''));
        tests.push(flag('T6i: a blank gasket thickness is an error', !gv({ gasket: { governs: true, Eg: 100, t: NaN } }).ok, true, ''));
    }

    // --- T7: separation, warnings and validation -----------------------------------------------------------------------------------------------------
    {
        const sep = hand({ load: { mode: LOAD_INPUT.FORCE, Ptotal: 120 * kN } });
        tests.push(flag('T7a: a large load separates the joint', sep.r.separated && sep.r.pService === 0, true, sep.r.pService));
        tests.push(flag('T7b: ... with a warning', sep.warnings.some(w => w.field === 'Ptotal'), true, ''));
        tests.push(check('T7c: after the separation the bolt carries all the load: Fb = P', 15 * kN, sep.r.Fb, 1e-12));
        const crush = hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: NaN, pMax: 60 } });
        tests.push(flag('T7d: an assembly pressure above the maximum gives a warning', crush.warnings.some(w => w.field === 'pMax'), true, ''));
        const leak = hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: 76, pMax: NaN } });
        tests.push(flag('T7e: a service pressure below the minimum gives a warning', leak.warnings.some(w => w.field === 'pMin'), true, ''));
        tests.push(flag('T7f: a good case gives no pressure warning', !hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: 50, pMax: 90 } }).warnings.some(w => w.field === 'pMin' || w.field === 'pMax'), true, ''));
        const has = (res, f) => !res.ok && res.errors.some(e => e.field === f);
        tests.push(flag('T7g: no gasket size is an error', has(hand({ area: { dOut: NaN, dIn: NaN, Ag: NaN } }), 'dOut'), true, ''));
        tests.push(flag('T7h: an inner diameter above the outer one is an error', has(hand({ area: { dOut: 100, dIn: 200, Ag: NaN } }), 'dOut'), true, ''));
        tests.push(flag('T7i: a minimum pressure above the maximum is an error', has(hand({ area: { dOut: NaN, dIn: NaN, Ag: 1000, pMin: 90, pMax: 50 } }), 'pMax'), true, ''));
        tests.push(flag('T7j: a blank load is an error', has(hand({ load: { mode: LOAD_INPUT.FORCE, Ptotal: NaN } }), 'Ptotal'), true, ''));
        tests.push(flag('T7k: a blank pressure or sealing diameter is an error', has(hand({ load: { mode: LOAD_INPUT.PRESSURE, p: NaN, dSeal: 300 } }), 'pInt') && has(hand({ load: { mode: LOAD_INPUT.PRESSURE, p: 1, dSeal: NaN } }), 'dSeal'), true, ''));
        tests.push(flag('T7l: a fractional number of bolts is an error', has(hand({ bolts: { mode: N_MODE.SET, N: 2.5, nLTarget: NaN, Db: 200 } }), 'N'), true, ''));
        tests.push(flag('T7m: no bolt circle is an error', has(hand({ bolts: { mode: N_MODE.SET, N: 8, nLTarget: NaN, Db: NaN } }), 'Db'), true, ''));
        tests.push(flag('T7n: a blank target factor is an error when sizing', has(hand({ bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: NaN, Db: 200 } }), 'nL'), true, ''));
        tests.push(flag('T7o: a target that cannot be reached is an error', has(hand({ load: { mode: LOAD_INPUT.FORCE, Ptotal: 1e9 }, bolts: { mode: N_MODE.SIZE, N: NaN, nLTarget: 2, Db: 200 } }), 'nL'), true, ''));
    }

    // --- T8: sweep and units ------------------------------------------------------------------------------------------------------------------------------
    {
        const sw = sweepBolts(h, 12);
        tests.push(flag('T8a: the sweep runs from 1 bolt', sw.N[0] === 1 && sw.N.length === 12, true, sw.N.length));
        tests.push(check('T8b: the sweep at the current number of bolts gives the same nL', h.nL, sw.nL[7], 1e-12));
        tests.push(check('T8c: ... the same service pressure', h.pService, sw.pService[7], 1e-12));
        tests.push(check('T8d: ... and the same spacing ratio', h.ratio, sw.ratio[7], 1e-12));
        tests.push(flag('T8e: more bolts, more load factor', sw.nL.every((v, i, a) => i === 0 || v > a[i - 1]), true, ''));
        tests.push(flag('T8f: more bolts, a lower spacing ratio', sw.ratio.every((v, i, a) => i === 0 || v < a[i - 1]), true, ''));
    }
    ['SI', 'US'].forEach(sys => {
        tests.push(check(`T9: ${sys}/stress (pressure) round trip`, 12.345, fromBase(sys, 'stress', toBase(sys, 'stress', 12.345)), 1e-12));
        tests.push(check(`T9: ${sys}/area round trip`, 12.345, fromBase(sys, 'area', toBase(sys, 'area', 12.345)), 1e-12));
    });
    tests.push(check('T9: 1 ksi = 6.8948 MPa', 6.894757293168, toBase('US', 'stress', 1), 1e-9));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { LOAD_INPUT, N_MODE, LIMITS, annulusArea, evalBolts, solveGasketed, pressureAt, pressureCurve, sweepBolts, runValidationSuite };
