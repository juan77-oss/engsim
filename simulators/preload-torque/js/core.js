/**
 * @module core
 * @description
 * Pure physics core for the Preload & Tightening Torque simulator.
 * engsimapp.com
 *
 * Preload of a bolt from its proof load, and the wrench torque that develops it (or the preload that a
 * given wrench torque develops), by two methods:
 *   - simple    : T = K Fi d, with a torque coefficient K typed by the user.
 *   - detailed  : the thread torque to raise a load with a 60-degree thread (the friction terms multiplied by
 *                 sec(alpha), alpha = 30 degrees) plus the collar friction torque:
 *                 T = Fi [ dm/2 (tan(l) + f sec a) / (1 - f tan(l) sec a) + fc dc / 2 ]
 *                 with dm = (d + dr)/2, dr from the root area, tan(l) = p / (pi dm) and dc = 1.25 d by default.
 *   Both are linear in Fi, so T = Keff Fi d with an effective coefficient Keff that does not depend on the load.
 *
 * Units: BASE units of the fasteners family (mm, N, N*mm, MPa, mm^2). No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   Proof load Fp = At Sp. Recommended preload: Fi = 0.75 Fp (reusable) or 0.90 Fp (permanent).
 *   Splitting the detailed torque: the part that stretches the bolt (T0 = Fi p / (2 pi), the torque with
 *   no friction), the extra thread torque due to friction, and the collar friction.
 *   Scatter of K: if K varies by +-x, a given wrench torque develops a preload between T/(K(1+x)d) and
 *   T/(K(1-x)d). That is why the torque is a poor measure of the preload.
 */

'use strict';

import { resolveBolt, PRELOAD, THRESHOLDS } from '../../../assets/js/shared/fasteners/joint-core.js';
import { raiseTorqueThread, collarTorque } from '../../../assets/js/shared/fasteners/power-screw-formulas.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

export const DIRECTIONS = Object.freeze({ FROM_PRELOAD: 'preload', FROM_TORQUE: 'torque' });
export { PRELOAD };

/** Defaults and thresholds (assumptions of the simulator, not a code). */
export const LIMITS = Object.freeze({
    defaultK: 0.20,          // used when the condition of the bolt is not given
    defaultFriction: 0.15,   // f and fc when blank
    collarRatio: 1.25,       // dc = 1.25 d: mean diameter of the washer face of a hex head
    alphaDeg: 30,            // half of the 60-degree thread angle
    kLow: 0.05, kHigh: 0.45, // outside this range K is flagged
    frictionHigh: 0.5,       // f or fc above this is flagged
    maxSpreadPct: 90
});

const ALPHA = (LIMITS.alphaDeg * Math.PI) / 180;
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPos = (v) => isNum(v) && v > 0;

/** Detailed torque coefficient pieces for a bolt: dm, dr, tan(lambda), Keff. Independent of the preload. */
export function detailedGeometry(d, p, Ar, f, fc, dc) {
    const dr = Math.sqrt((4 * Ar) / Math.PI);
    const dm = (d + dr) / 2;
    const lambda = Math.atan(p / (Math.PI * dm));
    const threadPerN = raiseTorqueThread(1, dm, p, f, ALPHA);
    const collarPerN = collarTorque(1, fc, dc);
    const t0PerN = p / (2 * Math.PI);
    return { dr, dm, lambda, threadPerN, collarPerN, t0PerN, Keff: (threadPerN + collarPerN) / d };
}

/** Parts of the detailed torque at a preload Fi: useful tension, thread friction and collar friction. */
export function torqueParts(Fi, g) {
    const tension = Fi * g.t0PerN;
    const thread = Fi * g.threadPerN - tension;
    const collar = Fi * g.collarPerN;
    return { tension, thread, collar, total: tension + thread + collar };
}

/**
 * @param {Object} spec  (base units; NaN = blank)
 * @param {Object} spec.bolt      shared bolt-size spec
 * @param {Object} spec.grade     shared bolt-class spec
 * @param {{mode:string, Fi:number}} spec.preload   PRELOAD mode (used when direction = FROM_PRELOAD)
 * @param {string} spec.direction DIRECTIONS
 * @param {number} spec.wrench    wrench torque T (N*mm), used when direction = FROM_TORQUE
 * @param {{K:number, f:number, fc:number, dc:number}} spec.friction   blank values take the defaults
 * @param {number} spec.spreadPct scatter of K in percent (NaN or 0 = none)
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveTorque(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    const rb = resolveBolt({ bolt: spec.bolt, grade: spec.grade });
    rb.warnings.forEach(w => warnings.push(w));
    rb.errors.forEach(e => errors.push(e));

    const fr = spec.friction || {};
    const K = isNum(fr.K) ? fr.K : LIMITS.defaultK;
    const f = isNum(fr.f) ? fr.f : LIMITS.defaultFriction;
    const fc = isNum(fr.fc) ? fr.fc : LIMITS.defaultFriction;
    if (isNum(fr.K) && fr.K <= 0) err('K', 'The torque coefficient K must be positive.');
    if (isNum(fr.f) && fr.f < 0) err('f', 'The thread friction coefficient cannot be negative.');
    if (isNum(fr.fc) && fr.fc < 0) err('fc', 'The collar friction coefficient cannot be negative.');
    if (isNum(fr.dc) && fr.dc <= 0) err('dc', 'The collar diameter must be positive.');
    const spread = isNum(spec.spreadPct) && spec.spreadPct > 0 ? spec.spreadPct / 100 : 0;
    if (isNum(spec.spreadPct) && (spec.spreadPct < 0 || spec.spreadPct >= LIMITS.maxSpreadPct)) err('spread', `The scatter of K must be between 0 and ${LIMITS.maxSpreadPct} %.`);

    const fromTorque = spec.direction === DIRECTIONS.FROM_TORQUE;
    if (fromTorque && !isPos(spec.wrench)) err('wrench', 'Enter the wrench torque.');
    if (!fromTorque && spec.preload.mode === PRELOAD.MANUAL && !isPos(spec.preload.Fi)) err('Fi', 'Enter a positive preload.');
    if (errors.length) return { ok: false, errors, warnings, r: null };

    const { d, p, At, Ar, Sp } = rb.b;
    const Fp = At * Sp;
    const dc = isPos(fr.dc) ? fr.dc : LIMITS.collarRatio * d;
    const g = detailedGeometry(d, p, Ar, f, fc, dc);
    if (!(g.dm > 0) || !(Math.PI * g.dm - (f / Math.cos(ALPHA)) * p > 0)) {
        err('f', 'The thread friction is too high for this thread geometry.');
        return { ok: false, errors, warnings, r: null };
    }

    // Preload and torques
    let Fi, Fid, Tsimple, Tdetailed, Twrench;
    if (fromTorque) {
        Twrench = spec.wrench;
        Fi = Twrench / (K * d);                       // preload by the simple method
        Fid = Twrench / (g.Keff * d);                 // preload by the detailed method
        Tsimple = Twrench; Tdetailed = Twrench;
    } else {
        Fi = spec.preload.mode === PRELOAD.MANUAL ? spec.preload.Fi
            : (spec.preload.mode === PRELOAD.PERMANENT ? THRESHOLDS.permanentRatio : THRESHOLDS.reusableRatio) * Fp;
        Fid = Fi;
        Tsimple = K * Fi * d;
        Tdetailed = g.Keff * Fi * d;
        Twrench = Tsimple;
    }
    const parts = torqueParts(Fid, g);

    // Scatter of K: preload range that the wrench torque develops
    const FiLow = spread ? Twrench / (K * (1 + spread) * d) : Fi;
    const FiHigh = spread ? Twrench / (K * (1 - spread) * d) : Fi;

    // Warnings
    const checkFi = (value, label) => {
        if (value > Fp) warn('Fi', `${label} is above the proof load: the bolt is tightened into its plastic range.`);
        else if (value < THRESHOLDS.minPreloadRatio * Fp) warn('Fi', `${label} is below ${100 * THRESHOLDS.minPreloadRatio}% of the proof load: the joint may loosen under cyclic loads or vibration.`);
        else if (value > THRESHOLDS.permanentRatio * Fp) warn('Fi', `${label} is above ${100 * THRESHOLDS.permanentRatio}% of the proof load: that is only for permanent joints, not for reusable bolts.`);
    };
    checkFi(Fi, fromTorque ? 'The preload by the simple method' : 'The preload');
    if (fromTorque && Math.abs(Fid / Fi - 1) > 0.01) checkFi(Fid, 'The preload by the detailed method');
    if (spread) {
        if (FiHigh > Fp) warn('spread', `With a scatter of K of ${spec.spreadPct}%, some bolts would be tightened above the proof load.`);
        if (FiLow < THRESHOLDS.minPreloadRatio * Fp) warn('spread', `With a scatter of K of ${spec.spreadPct}%, some bolts would be left below ${100 * THRESHOLDS.minPreloadRatio}% of the proof load.`);
    }
    if (isNum(fr.K) && (K < LIMITS.kLow || K > LIMITS.kHigh)) warn('K', `K is usually between ${LIMITS.kLow} and ${LIMITS.kHigh}. Check the value.`);
    if (f > LIMITS.frictionHigh) warn('f', 'A thread friction coefficient above 0.5 is unusually high.');
    if (fc > LIMITS.frictionHigh) warn('fc', 'A collar friction coefficient above 0.5 is unusually high.');
    if (fromTorque && Fid / Fi > 1.15 || fromTorque && Fid / Fi < 0.87) warn('K', 'K and the friction coefficients give preloads that differ by more than 15%. Check that they describe the same bolt condition.');

    return {
        ok: true, errors, warnings,
        r: {
            direction: spec.direction, bolt: rb.b, d, p, At, Ar, Sp,
            Fp, Fi, Fid, FiRatio: Fi / Fp, FidRatio: Fid / Fp,
            sigmaI: Fi / At, sigmaIRatio: Fi / At / Sp,
            K, f, fc, dc, Keff: g.Keff,
            Tsimple, Tdetailed, diffPct: 100 * (Tdetailed / Tsimple - 1), Twrench,
            dm: g.dm, dr: g.dr, lambda: g.lambda, g,
            parts, shares: { tension: parts.tension / parts.total, thread: parts.thread / parts.total, collar: parts.collar / parts.total },
            spread: spread * 100, FiLow, FiHigh, FiLowRatio: FiLow / Fp, FiHighRatio: FiHigh / Fp,
            recommended: { low: THRESHOLDS.reusableRatio * Fp, high: THRESHOLDS.permanentRatio * Fp }
        }
    };
}

/**
 * Torque against the preload, for the chart. Preloads run from 0 to `maxRatio` x Fp.
 * @returns {{Fi:number[], Tsimple:number[], Tdetailed:number[], TsimpleLow:number[], TsimpleHigh:number[]}}
 */
export function sweepTorque(r, n = 41, maxRatio = 1.05) {
    const out = { Fi: [], Tsimple: [], Tdetailed: [], TsimpleLow: [], TsimpleHigh: [] };
    const x = r.spread / 100;
    for (let i = 0; i < n; i++) {
        const Fi = (r.Fp * maxRatio * i) / (n - 1);
        out.Fi.push(Fi);
        out.Tsimple.push(r.K * Fi * r.d);
        out.Tdetailed.push(r.Keff * Fi * r.d);
        out.TsimpleLow.push(r.K * (1 - x) * Fi * r.d);
        out.TsimpleHigh.push(r.K * (1 + x) * Fi * r.d);
    }
    return out;
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite. Run it from the browser by opening the page with #selftest.
 * The reference cases use US units converted to the base units (mm, N, N*mm, MPa).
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
    const LBF_IN = LBF * IN;                                   // N*mm per lbf*in
    const unf = (id) => ({ mode: 'preset', series: 'unf', sizeId: id, At: NaN });
    const unc = (id) => ({ mode: 'preset', series: 'unc', sizeId: id, At: NaN });
    const sae5 = { mode: 'preset', gradeId: 'SAE 5' };
    const base = (o) => ({ bolt: unf('3/4-16'), grade: sae5, preload: { mode: 'manual', Fi: 25 * KIP }, direction: 'preload', wrench: NaN,
        friction: { K: 0.2, f: 0.15, fc: 0.15, dc: NaN }, spreadPct: NaN, ...o });

    // --- T1: reference case 1 (3/4-16 UNF, SAE 5, Fi = 25 kip) ----------------------------------------------------
    const r1 = solveTorque(base({})).r;
    tests.push(check('T1a: the simple method: T = 0.2 x 25000 x 0.75 = 3750 lbf*in', 3750 * LBF_IN, r1.Tsimple, 1e-9));
    tests.push(check('T1b: the detailed method with f = fc = 0.15: T = 3551 lbf*in', 3551, r1.Tdetailed / LBF_IN, 2e-4));
    tests.push(check('T1c: the detailed method is about 5.3% below the simple one', -5.3, r1.diffPct, 0, 0.1));
    tests.push(check('T1d: lead angle = 1.6066 degrees', 1.6066, (r1.lambda * 180) / Math.PI, 2e-4));
    tests.push(check('T1e: mean diameter dm = 0.7093 in', 0.7093 * IN, r1.dm, 2e-4));
    tests.push(check('T1f: root diameter dr = 0.6685 in', 0.6685 * IN, r1.dr, 6e-4));
    tests.push(check('T1g: collar diameter = 1.25 d', 1.25 * 0.75 * IN, r1.dc, 1e-12));
    tests.push(check('T1h: the effective coefficient Keff = T / (Fi d) = 0.1894', 3551 / (25000 * 0.75), r1.Keff, 2e-4));
    tests.push(check('T1i: preload stress = 25 / 0.373 = 67.02 ksi', 67.02, r1.sigmaI / KSI, 3e-4));
    tests.push(check('T1j: ... which is 21% below the proof strength (85 ksi)', 21.2, 100 * (1 - r1.sigmaIRatio), 0, 0.1));
    tests.push(check('T1k: proof load Fp = At Sp = 0.373 x 85 = 31.7 kip', 0.373 * 85, r1.Fp / KIP, 3e-4));

    // --- T2: reference cases for the recommended preload ------------------------------------------------------------
    {
        const rr = solveTorque(base({ bolt: unc('5/8-11'), preload: { mode: 'reusable', Fi: NaN } })).r;
        tests.push(check('T2a: reusable preload of a 5/8-11 SAE 5 bolt: 0.75 x 0.226 x 85 = 14.4 kip', 0.75 * 0.226 * 85, rr.Fi / KIP, 3e-4));
        tests.push(check('T2b: ... is 75% of the proof load', 0.75, rr.FiRatio, 1e-12));
        const pp = solveTorque(base({ bolt: unc('5/8-11'), preload: { mode: 'permanent', Fi: NaN } })).r;
        tests.push(check('T2c: permanent preload = 90% of the proof load', 0.90, pp.FiRatio, 1e-12));
        tests.push(check('T2d: permanent / reusable = 1.2', 1.2, pp.Fi / rr.Fi, 1e-12));
        // measured preload at a known torque: K = T / (Fi d) = 800 lbf*in / (7711 lbf x 0.5 in) = 0.208
        const kk = (800 * LBF_IN) / (34.3e3 * 0.5 * IN);
        tests.push(check('T2e: K = T / (Fi d) from a torque of 800 lbf*in and a preload of 34.3 kN is 0.208', 0.208, kk, 5e-3));
    }

    // --- T3: structure of the detailed torque ---------------------------------------------------------------------------
    {
        const sum = r1.parts.tension + r1.parts.thread + r1.parts.collar;
        tests.push(check('T3a: the three parts add up to the detailed torque', r1.Tdetailed, sum, 1e-12));
        tests.push(check('T3b: the part that stretches the bolt is Fi p / (2 pi)', 25 * KIP * (IN / 16) / (2 * Math.PI), r1.parts.tension, 1e-12));
        tests.push(check('T3c: the collar part is Fi fc dc / 2', 25 * KIP * 0.15 * r1.dc / 2, r1.parts.collar, 1e-12));
        tests.push(flag('T3d: the thread friction is positive', r1.parts.thread > 0, true, r1.parts.thread));
        tests.push(check('T3e: the shares add up to 1', 1, r1.shares.tension + r1.shares.thread + r1.shares.collar, 1e-12));
        tests.push(flag('T3f: the friction takes most of the torque (the useful part is a few percent)', r1.shares.tension < 0.15 && r1.shares.thread + r1.shares.collar > 0.85, true, r1.shares.tension));
        const nofr = solveTorque(base({ friction: { K: 0.2, f: 0, fc: 0, dc: NaN } })).r;
        tests.push(check('T3g: with no friction the torque is only Fi p / (2 pi)', nofr.parts.tension, nofr.Tdetailed, 1e-12));
        tests.push(check('T3h: ... and the thread friction part is zero', 0, nofr.parts.thread, 0, 1e-9));
        const dbl = solveTorque(base({ preload: { mode: 'manual', Fi: 50 * KIP } })).r;
        tests.push(check('T3i: the torque is linear in the preload', 2 * r1.Tdetailed, dbl.Tdetailed, 1e-12));
        tests.push(check('T3j: ... so Keff does not depend on the preload', r1.Keff, dbl.Keff, 1e-12));
        const bigdc = solveTorque(base({ friction: { K: 0.2, f: 0.15, fc: 0.15, dc: 2 * 1.25 * 0.75 * IN } })).r;
        tests.push(check('T3k: a double collar diameter doubles the collar part', 2 * r1.parts.collar, bigdc.parts.collar, 1e-12));
    }

    // --- T4: Keff is about 0.2 for f = fc = 0.15, whatever the size ------------------------------------------------------
    {
        const sizes = [['unc', '1/4-20'], ['unc', '1/2-13'], ['unf', '1/2-20'], ['unc', '1-8'], ['unc', '1 1/2-6']];
        const ok = sizes.every(([s, id]) => {
            const rr = solveTorque(base({ bolt: { mode: 'preset', series: s, sizeId: id, At: NaN }, preload: { mode: 'reusable', Fi: NaN } })).r;
            return rr && rr.Keff > 0.19 && rr.Keff < 0.215;
        });
        tests.push(flag('T4a: Keff stays between 0.19 and 0.215 for imperial sizes from 1/4 to 1 1/2 in', ok, true, ''));
        const met = ['M6', 'M12', 'M20', 'M36'].every(id => {
            const rr = solveTorque({ bolt: { mode: 'preset', series: 'metric-coarse', sizeId: id, At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' }, preload: { mode: 'reusable', Fi: NaN }, direction: 'preload', wrench: NaN, friction: {}, spreadPct: NaN });
            return rr.ok && rr.r.Keff > 0.19 && rr.r.Keff < 0.215;
        });
        tests.push(flag('T4b: ... and for the metric sizes M6 to M36 (class 8.8 where it applies)', met, true, ''));
    }

    // --- T5: from torque to preload --------------------------------------------------------------------------------------
    {
        const T = r1.Tsimple;
        const inv = solveTorque(base({ direction: 'torque', wrench: T, preload: { mode: 'reusable', Fi: NaN } })).r;
        tests.push(check('T5a: the simple method gives back the preload: Fi = T / (K d)', 25 * KIP, inv.Fi, 1e-12));
        tests.push(check('T5b: the detailed method gives Fi = T / (Keff d)', T / (inv.Keff * inv.d), inv.Fid, 1e-12));
        tests.push(check('T5c: the detailed preload is about 5.6% above (the torque is the same)', r1.Tsimple / r1.Tdetailed * 25 * KIP, inv.Fid, 1e-9));
        tests.push(check('T5d: the parts split the wrench torque', T, inv.parts.total, 1e-12));
        tests.push(check('T5e: the torque used is the wrench torque', T, inv.Twrench, 0));
        const fwd = solveTorque(base({ preload: { mode: 'manual', Fi: inv.Fid } })).r;
        tests.push(check('T5f: going forward with the detailed preload gives the same torque', inv.Tdetailed, fwd.Tdetailed, 1e-12));
    }

    // --- T6: scatter of K -----------------------------------------------------------------------------------------------------
    {
        const sc = solveTorque(base({ spreadPct: 25 })).r;
        tests.push(check('T6a: with K +-25%, the preload at the nominal torque is at least Fi / 1.25', 25 * KIP / 1.25, sc.FiLow, 1e-12));
        tests.push(check('T6b: ... and at most Fi / 0.75', 25 * KIP / 0.75, sc.FiHigh, 1e-12));
        tests.push(check('T6c: the range as a share of the proof load', sc.FiHigh / sc.Fp, sc.FiHighRatio, 1e-12));
        const none = solveTorque(base({})).r;
        tests.push(check('T6d: with no scatter the range is the preload itself', none.Fi, none.FiHigh, 0));
        const sw = sweepTorque(sc, 5, 1);
        tests.push(check('T6e: the sweep reaches the proof load', sc.Fp, sw.Fi[4], 1e-12));
        tests.push(check('T6f: the simple line passes through (Fi, K Fi d)', sc.K * sw.Fi[2] * sc.d, sw.Tsimple[2], 1e-12));
        tests.push(check('T6g: the band is K(1 -+ x) Fi d', 0.75 * sw.Tsimple[3], sw.TsimpleLow[3], 1e-12));
        tests.push(check('T6h: ... the upper line', 1.25 * sw.Tsimple[3], sw.TsimpleHigh[3], 1e-12));
        tests.push(check('T6i: the detailed line passes through (Fi, Keff Fi d)', sc.Keff * sw.Fi[2] * sc.d, sw.Tdetailed[2], 1e-12));
        const sp = solveTorque(base({ preload: { mode: 'reusable', Fi: NaN }, spreadPct: 40 }));
        tests.push(flag('T6j: a large scatter gives a warning (above the proof load)', sp.warnings.some(w => w.field === 'spread'), true, ''));
    }

    // --- T7: warnings and validation -------------------------------------------------------------------------------------------
    {
        const has = (res, f) => !res.ok && res.errors.some(e => e.field === f);
        const w = (res, f) => res.ok && res.warnings.some(x => x.field === f);
        tests.push(flag('T7a: a preload above the proof load gives a warning', w(solveTorque(base({ preload: { mode: 'manual', Fi: 40 * KIP } })), 'Fi'), true, ''));
        tests.push(flag('T7b: a preload under 60% of the proof load gives a warning', w(solveTorque(base({ preload: { mode: 'manual', Fi: 10 * KIP } })), 'Fi'), true, ''));
        tests.push(flag('T7c: a preload above 90% gives a warning', w(solveTorque(base({ preload: { mode: 'manual', Fi: 29 * KIP } })), 'Fi'), true, ''));
        tests.push(flag('T7d: a good preload (75%) gives no warning on Fi', !solveTorque(base({ preload: { mode: 'reusable', Fi: NaN } })).warnings.some(x => x.field === 'Fi'), true, ''));
        tests.push(flag('T7e: a blank manual preload is an error', has(solveTorque(base({ preload: { mode: 'manual', Fi: NaN } })), 'Fi'), true, ''));
        tests.push(flag('T7f: no wrench torque is an error in the inverse direction', has(solveTorque(base({ direction: 'torque', wrench: NaN })), 'wrench'), true, ''));
        tests.push(flag('T7g: a negative K is an error', has(solveTorque(base({ friction: { K: -1, f: 0.15, fc: 0.15, dc: NaN } })), 'K'), true, ''));
        tests.push(flag('T7h: a negative friction is an error', has(solveTorque(base({ friction: { K: 0.2, f: -0.1, fc: 0.15, dc: NaN } })), 'f'), true, ''));
        tests.push(flag('T7i: a scatter of 100% is an error', has(solveTorque(base({ spreadPct: 100 })), 'spread'), true, ''));
        tests.push(flag('T7j: a very high K gives a warning', w(solveTorque(base({ friction: { K: 0.8, f: 0.15, fc: 0.15, dc: NaN } })), 'K'), true, ''));
        const dflt = solveTorque(base({ friction: {} })).r;
        tests.push(check('T7k: blank K, f and fc use the defaults (0.20, 0.15, 0.15)', 3750 * LBF_IN, dflt.Tsimple, 1e-9));
        tests.push(check('T7l: ... and the detailed torque is the same as with typed values', r1.Tdetailed, dflt.Tdetailed, 1e-12));
        const man = solveTorque({ ...base({}), bolt: { mode: 'manual', form: 'unified', d: 0.75 * IN, p: IN / 16, At: NaN }, grade: { mode: 'manual', Sp: 85 * KSI, Sut: NaN } });
        tests.push(check('T7m: manual size and class give the same detailed torque', r1.Tdetailed, man.r.Tdetailed, 1e-9));
        const met = solveTorque({ bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' }, preload: { mode: 'reusable', Fi: NaN }, direction: 'preload', wrench: NaN, friction: { K: 0.2 }, spreadPct: NaN }).r;
        tests.push(check('T7n: M12 class 8.8: Fp = At Sp = 84.3 x 600 = 50.6 kN', 84.3 * 600, met.Fp, 1e-3));
        tests.push(check('T7o: ... simple torque for 75% of it: 0.2 x 37.9 kN x 12 mm = 91 N*m', 0.2 * 0.75 * 84.3 * 600 * 12, met.Tsimple, 1e-3));
    }

    // --- T8: units ------------------------------------------------------------------------------------------------------------------
    ['SI', 'US'].forEach(sys => tests.push(check(`T8: ${sys}/torque round trip`, 123.456, fromBase(sys, 'torque', toBase(sys, 'torque', 123.456)), 1e-12)));
    tests.push(check('T8: 1 lbf*in = 112.985 N*mm', 112.9848, toBase('US', 'torque', 1), 1e-6));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { DIRECTIONS, PRELOAD, LIMITS, detailedGeometry, torqueParts, solveTorque, sweepTorque, runValidationSuite };
