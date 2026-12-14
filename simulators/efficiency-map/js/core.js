/**
 * @module core
 * @description
 * Pure physics core for the Self-locking & Efficiency Map simulator.
 * engsimapp.com
 *
 * When does a power screw hold its load by itself, and how much efficiency does it cost? The thread is unwrapped
 * into an inclined plane of lead angle lambda, with tan(lambda) = l / (pi dm) and a friction coefficient f:
 *   - effective friction            fe = f sec(alpha)       (alpha = 0 for a square thread, 14.5 degrees for Acme)
 *   - self-locking (thread alone)   fe >= tan(lambda)       i.e. f >= tan(lambda) cos(alpha)
 *   - efficiency of the thread      e = tan(l) (1 - fe tan(l)) / (tan(l) + fe)
 *   - the best lead angle           tan(lambda_opt) = sqrt(1 + fe^2) - fe,   e_max = tan^2(lambda_opt) = (sqrt(1 + fe^2) - fe)^2
 *   A self-locking thread always has an efficiency below 50 %.
 * With a thrust collar of friction fc and diameter dc the overall efficiency is e = F l / (2 pi (T_thread + T_collar)).
 * The thread torques and the geometry come from the shared module assets/js/shared/fasteners/power-screw-formulas.js.
 *
 * Units: BASE units of the fasteners family (mm, N, N*mm). No DOM, no UI, no side effects.
 */

'use strict';

import {
    ACME_HALF_ANGLE_DEG, secAlpha, effectiveFriction, threadGeometry, raiseTorqueThread, lowerTorqueThread,
    collarTorque, efficiency, minFrictionForSelfLocking, isSelfLocking
} from '../../../assets/js/shared/fasteners/power-screw-formulas.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

export const PROFILES = Object.freeze({ SQUARE: 'square', ACME: 'acme', CUSTOM: 'custom' });

export const LIMITS = Object.freeze({
    mapLambdaMaxDeg: 45,
    mapFMax: 0.4,
    maxHalfAngleDeg: 45,
    frictionHigh: 0.5
});

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPos = (v) => isNum(v) && v > 0;
const DEG = Math.PI / 180;

/** Half angle of the thread (rad) for a profile. */
export function halfAngle(profile, customDeg) {
    if (profile === PROFILES.ACME) return ACME_HALF_ANGLE_DEG * DEG;
    if (profile === PROFILES.CUSTOM) return customDeg * DEG;
    return 0;
}

/** Efficiency of the thread alone for a lead angle (rad) and a friction coefficient f, thread half angle alpha (rad). */
export function threadEfficiency(lambda, f, alpha) {
    const t = Math.tan(lambda);
    const fe = effectiveFriction(f, alpha);
    const e = (t * (1 - fe * t)) / (t + fe);
    return Math.max(0, e);
}

/** Lead angle (rad) and efficiency that give the best efficiency for a friction coefficient. */
export function optimum(f, alpha) {
    const fe = effectiveFriction(f, alpha);
    const t = Math.sqrt(1 + fe * fe) - fe;
    return { lambda: Math.atan(t), e: t * t, tan: t };
}

/**
 * @param {Object} spec  (base units; NaN = blank)
 * @param {{type:string, halfAngleDeg:number}} spec.profile
 * @param {number} spec.d, spec.p   major diameter and pitch
 * @param {number} spec.n           number of starts
 * @param {number} spec.f           thread friction coefficient
 * @param {{on:boolean, fc:number, dc:number}} spec.collar
 * @param {number} spec.F           axial load (optional, for the torques)
 */
export function solveEfficiency(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    const pr = spec.profile || {};
    if (pr.type === PROFILES.CUSTOM && !(isNum(pr.halfAngleDeg) && pr.halfAngleDeg >= 0 && pr.halfAngleDeg < LIMITS.maxHalfAngleDeg)) {
        err('alpha', `Enter the half angle of the thread, from 0 to ${LIMITS.maxHalfAngleDeg} degrees.`);
    }
    if (!isPos(spec.d)) err('d', 'Enter the major diameter.');
    if (!isPos(spec.p)) err('p', 'Enter the pitch.');
    if (!(isNum(spec.n) && Number.isInteger(spec.n) && spec.n >= 1)) err('n', 'The number of starts must be a whole number of at least 1.');
    if (!(isNum(spec.f) && spec.f >= 0)) err('f', 'Enter the thread friction coefficient (zero or more).');
    if (isPos(spec.d) && isPos(spec.p) && spec.p >= spec.d) err('p', 'The pitch must be smaller than the diameter.');
    const col = spec.collar || {};
    if (col.on) {
        if (!(isNum(col.fc) && col.fc >= 0)) err('fc', 'Enter the collar friction coefficient (zero or more).');
        if (!isPos(col.dc)) err('dc', 'Enter the collar friction diameter.');
    }
    if (isNum(spec.F) && spec.F <= 0) err('F', 'Enter a positive load, or leave it empty.');
    if (errors.length) return { ok: false, errors, warnings, r: null };

    const alpha = halfAngle(pr.type, pr.halfAngleDeg);
    const g = threadGeometry(spec.d, spec.p, spec.n);
    const { dm, dr, l, tanLambda, lambda } = g;
    const fe = effectiveFriction(spec.f, alpha);
    const selfLocking = isSelfLocking(spec.f, lambda, alpha);
    const fMin = minFrictionForSelfLocking(lambda, alpha);
    const eThread = threadEfficiency(lambda, spec.f, alpha);
    const opt = optimum(spec.f, alpha);

    // Per unit of load (the torques are proportional to F); the overall efficiency does not depend on F
    const raiseThreadPerN = raiseTorqueThread(1, dm, l, spec.f, alpha);
    const lowerThreadPerN = lowerTorqueThread(1, dm, l, spec.f, alpha);
    const collarPerN = col.on ? collarTorque(1, col.fc, col.dc) : 0;
    const eGlobal = col.on ? efficiency(1, l, raiseThreadPerN + collarPerN) : eThread;
    const holdsWithCollar = lowerThreadPerN + collarPerN > 0;

    let torques = null;
    if (isPos(spec.F)) {
        const F = spec.F;
        torques = {
            raiseThread: F * raiseThreadPerN, lowerThread: F * lowerThreadPerN, collar: F * collarPerN,
            raise: F * (raiseThreadPerN + collarPerN), lower: F * (lowerThreadPerN + collarPerN)
        };
    }

    if (spec.f > LIMITS.frictionHigh) warn('f', 'A thread friction coefficient above 0.5 is unusually high.');
    if (col.on && col.fc > LIMITS.frictionHigh) warn('fc', 'A collar friction coefficient above 0.5 is unusually high.');
    if (lambda > 45 * DEG) warn('p', 'A lead angle above 45 degrees is outside the usual range of power screws.');
    if (!isFinite(eThread) || eThread < 0) warn('f', 'The friction is too high for this thread: the efficiency is zero.');

    return {
        ok: true, errors, warnings,
        r: {
            profile: pr.type, alpha, alphaDeg: alpha / DEG, secAlpha: secAlpha(alpha),
            d: spec.d, p: spec.p, n: spec.n, f: spec.f, dm, dr, l, tanLambda, lambda, lambdaDeg: lambda / DEG,
            fe, fMin, selfLocking, marginSL: spec.f - fMin,
            eThread, eGlobal, collarOn: !!col.on, holdsWithCollar,
            lambdaOpt: opt.lambda, lambdaOptDeg: opt.lambda / DEG, eMax: opt.e, eRatio: opt.e > 0 ? eThread / opt.e : NaN,
            torques, F: isPos(spec.F) ? spec.F : NaN, fc: col.on ? col.fc : NaN, dc: col.on ? col.dc : NaN
        }
    };
}

/**
 * Efficiency of the thread over a grid of lead angle (x) and friction coefficient (y), for the map.
 * @returns {{nx:number, ny:number, lambdaMax:number, fMax:number, values:Float64Array}}   row 0 = f = 0, values in 0..1
 */
export function efficiencyMap(alpha, nx, ny, lambdaMaxDeg, fMax) {
    const values = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) {
        const f = ((j + 0.5) / ny) * fMax;
        for (let i = 0; i < nx; i++) {
            const lam = (((i + 0.5) / nx) * lambdaMaxDeg) * DEG;
            values[j * nx + i] = threadEfficiency(lam, f, alpha);
        }
    }
    return { nx, ny, lambdaMax: lambdaMaxDeg, fMax, values };
}

/** The curve fe = tan(lambda), i.e. f = tan(lambda) cos(alpha): the border of the self-locking region. */
export function lockBorder(alpha, lambdaMaxDeg, fMax, points = 60) {
    const out = [];
    for (let i = 0; i <= points; i++) {
        const lamDeg = (lambdaMaxDeg * i) / points;
        const f = Math.tan(lamDeg * DEG) * Math.cos(alpha);
        out.push({ lambdaDeg: lamDeg, f });
        if (f > fMax) break;
    }
    return out;
}

/** Efficiency against the lead angle for several friction coefficients. */
export function efficiencyCurves(alpha, fList, lambdaMaxDeg, points = 91) {
    const lambdaDeg = Array.from({ length: points }, (_, i) => (lambdaMaxDeg * i) / (points - 1));
    return { lambdaDeg, curves: fList.map(f => ({ f, e: lambdaDeg.map(l => threadEfficiency(l * DEG, f, alpha)), opt: optimum(f, alpha) })) };
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/** Self-contained test suite. Run it from the browser by opening the page with #selftest. */
export function runValidationSuite() {
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-12) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const flag = (name, pass, expected, actual) => ({ name, pass, expected, actual, delta: 0 });
    const tests = [];
    const base = (o = {}) => ({
        profile: { type: PROFILES.SQUARE, halfAngleDeg: NaN }, d: 32, p: 4, n: 2, f: 0.08,
        collar: { on: true, fc: 0.08, dc: 40 }, F: 6400, ...o
    });

    // --- T1: reference case 1 (square thread, d = 32, p = 4, double thread, f = fc = 0.08, dc = 40, F = 6.4 kN) ---------------
    const r1 = solveEfficiency(base()).r;
    tests.push(check('T1a: mean diameter dm = 30 mm', 30, r1.dm, 1e-12));
    tests.push(check('T1b: root diameter dr = 28 mm', 28, r1.dr, 1e-12));
    tests.push(check('T1c: lead l = 2 x 4 = 8 mm', 8, r1.l, 1e-12));
    tests.push(check('T1d: tan(lambda) = 8 / (pi 30) = 0.0849', 8 / (Math.PI * 30), r1.tanLambda, 1e-12));
    tests.push(check('T1e: torque to raise, thread: 15.94 N*m', 15.94, r1.torques.raiseThread / 1000, 1e-3));
    tests.push(check('T1f: torque to raise, collar: 10.24 N*m', 10.24, r1.torques.collar / 1000, 1e-3));
    tests.push(check('T1g: torque to raise, total: 26.18 N*m', 26.18, r1.torques.raise / 1000, 1e-3));
    tests.push(check('T1h: torque to lower, thread alone: -0.466 N*m', -0.466, r1.torques.lowerThread / 1000, 3e-3));
    tests.push(check('T1i: torque to lower, total: 9.77 N*m', 9.77, r1.torques.lower / 1000, 1e-3));
    tests.push(check('T1j: overall efficiency = 0.311', 0.311, r1.eGlobal, 2e-3));
    tests.push(flag('T1k: the thread alone is not self-locking (f = 0.08 < tan(lambda) = 0.0849)', !r1.selfLocking, true, r1.selfLocking));
    tests.push(flag('T1l: ... but the collar friction holds the load', r1.holdsWithCollar, true, r1.holdsWithCollar));
    tests.push(check('T1m: the smallest f that locks is tan(lambda)', Math.tan(r1.lambda), r1.fMin, 1e-12));
    tests.push(check('T1n: efficiency of the thread alone = F l / (2 pi T_thread)', 6400 * 8 / (2 * Math.PI * r1.torques.raiseThread), r1.eThread, 1e-9));

    // --- T2: the thread efficiency and the optimum -------------------------------------------------------------------------------
    {
        const a = 0;
        const fe = 0.1;
        const opt = optimum(fe, a);
        tests.push(check('T2a: the best tan(lambda) = sqrt(1 + fe^2) - fe', Math.sqrt(1.01) - 0.1, opt.tan, 1e-12));
        tests.push(check('T2b: the best efficiency = tan^2 = (sqrt(1 + fe^2) - fe)^2', Math.pow(Math.sqrt(1.01) - 0.1, 2), opt.e, 1e-12));
        let best = 0, bestL = 0;
        for (let i = 1; i < 90000; i++) { const lam = (i / 90000) * Math.PI / 2; const e = threadEfficiency(lam, fe, a); if (e > best) { best = e; bestL = lam; } }
        tests.push(check('T2c: a numerical search finds the same best efficiency', best, opt.e, 1e-8));
        tests.push(check('T2d: ... at the same lead angle', bestL, opt.lambda, 1e-4));
        const acme = optimum(0.1, 14.5 * DEG);
        const feAcme = 0.1 / Math.cos(14.5 * DEG);
        tests.push(check('T2e: Acme: the optimum uses fe = f sec(alpha)', Math.sqrt(1 + feAcme * feAcme) - feAcme, acme.tan, 1e-12));
        tests.push(flag('T2f: Acme is less efficient than square for the same f', acme.e < opt.e, true, acme.e));
        tests.push(check('T2g: with no friction the efficiency is 1', 1, threadEfficiency(0.3, 0, 0), 1e-12));
        tests.push(check('T2h: at lambda = 0 the efficiency is 0', 0, threadEfficiency(0, 0.1, 0), 0, 1e-12));
        tests.push(check('T2i: the formula agrees with F l / (2 pi T)', 7000 * 5 / (2 * Math.PI * raiseTorqueThread(7000, 24, 5, 0.12, 0)), threadEfficiency(Math.atan(5 / (Math.PI * 24)), 0.12, 0), 1e-12));
        tests.push(flag('T2j: a lead angle above the best one loses efficiency', threadEfficiency(opt.lambda * 1.5, fe, a) < opt.e && threadEfficiency(opt.lambda * 0.6, fe, a) < opt.e, true, ''));
        tests.push(check('T2k: the efficiency of a thread with f = 0.1 never exceeds the optimum', 1, Math.max(...Array.from({ length: 200 }, (_, i) => threadEfficiency((i + 1) / 201 * Math.PI / 2, 0.1, 0) / opt.e)), 1e-6, 1e-6));
    }

    // --- T3: self-locking ------------------------------------------------------------------------------------------------------------
    {
        // pick f exactly at the border: fe = tan(lambda)
        const g = { d: 30, p: 6, n: 1 };
        const lam = Math.atan(6 / (Math.PI * 27));
        const edge = solveEfficiency({ ...base({ collar: { on: false }, F: 1000, ...g }), f: Math.tan(lam) }).r;
        tests.push(flag('T3a: at fe = tan(lambda) the thread is self-locking (the border counts)', edge.selfLocking, true, edge.selfLocking));
        tests.push(check('T3b: ... and the torque to lower it is zero', 0, edge.torques.lowerThread, 0, 1e-6));
        tests.push(flag('T3c: ... with an efficiency below 50%', edge.eThread < 0.5, true, edge.eThread));
        const below = solveEfficiency({ ...base({ collar: { on: false }, F: 1000, ...g }), f: Math.tan(lam) * 0.99 }).r;
        tests.push(flag('T3d: just below the border it is not self-locking', !below.selfLocking, true, below.selfLocking));
        tests.push(flag('T3e: ... and the torque to lower is negative', below.torques.lowerThread < 0, true, below.torques.lowerThread));
        // every self-locking combination has e < 0.5
        let allBelow = true;
        for (let i = 1; i <= 40; i++) for (let j = 0; j <= 40; j++) {
            const lm = (i / 40) * 40 * DEG, ff = (j / 40) * 0.5;
            if (isSelfLocking(ff, lm, 0) && threadEfficiency(lm, ff, 0) >= 0.5) allBelow = false;
        }
        tests.push(flag('T3f: a self-locking thread always has an efficiency below 50%', allBelow, true, ''));
        const sq = solveEfficiency({ ...base({ collar: { on: false } }), profile: { type: PROFILES.SQUARE } }).r;
        const ac = solveEfficiency({ ...base({ collar: { on: false } }), profile: { type: PROFILES.ACME } }).r;
        tests.push(check('T3g: Acme needs f >= tan(lambda) cos(14.5 deg)', sq.fMin * Math.cos(14.5 * DEG), ac.fMin, 1e-12));
        tests.push(flag('T3h: the same f locks Acme before square', ac.fMin < sq.fMin, true, ''));
        tests.push(check('T3i: effective friction of Acme = f / cos(14.5 deg)', 0.08 / Math.cos(14.5 * DEG), ac.fe, 1e-12));
        const cu0 = solveEfficiency({ ...base({ collar: { on: false } }), profile: { type: PROFILES.CUSTOM, halfAngleDeg: 0 } }).r;
        tests.push(check('T3j: a custom thread of 0 degrees is a square thread', sq.eThread, cu0.eThread, 1e-12));
        const cu = solveEfficiency({ ...base({ collar: { on: false } }), profile: { type: PROFILES.CUSTOM, halfAngleDeg: 14.5 } }).r;
        tests.push(check('T3k: a custom thread of 14.5 degrees is Acme', ac.eThread, cu.eThread, 1e-12));
        tests.push(check('T3l: the margin is f - fMin', 0.08 - sq.fMin, sq.marginSL, 1e-12));
    }

    // --- T4: collar and loads --------------------------------------------------------------------------------------------------------
    {
        const nc = solveEfficiency(base({ collar: { on: false } })).r;
        tests.push(check('T4a: without the collar the overall efficiency is the thread one', nc.eThread, nc.eGlobal, 1e-12));
        tests.push(check('T4b: without the collar there is no collar torque', 0, nc.torques.collar, 0));
        tests.push(flag('T4c: the collar lowers the overall efficiency', r1.eGlobal < r1.eThread, true, ''));
        const dbl = solveEfficiency(base({ F: 12800 })).r;
        tests.push(check('T4d: the torques are proportional to the load', 2 * r1.torques.raise, dbl.torques.raise, 1e-12));
        tests.push(check('T4e: the efficiency does not depend on the load', r1.eGlobal, dbl.eGlobal, 1e-12));
        const noF = solveEfficiency(base({ F: NaN })).r;
        tests.push(flag('T4f: without a load there are no torques but there is an efficiency', noF.torques === null && isFinite(noF.eGlobal), true, ''));
        tests.push(check('T4g: ... the same efficiency', r1.eGlobal, noF.eGlobal, 1e-12));
        const multi = solveEfficiency(base({ n: 3 })).r;
        tests.push(check('T4h: three starts: lead = 12 mm', 12, multi.l, 1e-12));
        tests.push(flag('T4i: ... and a larger lead angle', multi.lambda > r1.lambda, true, ''));
        tests.push(check('T4j: the efficiency against the best one: eRatio = e / e_max', r1.eThread / r1.eMax, r1.eRatio, 1e-12));
    }

    // --- T5: map and curves ------------------------------------------------------------------------------------------------------------
    {
        const m = efficiencyMap(0, 90, 40, 45, 0.4);
        const i = 17, j = 9;
        tests.push(check('T5a: a cell of the map is the efficiency at its center', threadEfficiency(((i + 0.5) / 90) * 45 * DEG, ((j + 0.5) / 40) * 0.4, 0), m.values[j * 90 + i], 1e-12));
        tests.push(flag('T5b: the map goes from 0 to 1', Math.min(...m.values) >= 0 && Math.max(...m.values) <= 1, true, ''));
        tests.push(flag('T5c: the first row (friction almost zero) is the most efficient', m.values[0 * 90 + 30] > m.values[39 * 90 + 30], true, ''));
        const border = lockBorder(0, 45, 0.4);
        tests.push(check('T5d: the border is f = tan(lambda) for a square thread', Math.tan(border[10].lambdaDeg * DEG), border[10].f, 1e-12));
        const bAcme = lockBorder(14.5 * DEG, 45, 0.4);
        tests.push(check('T5e: ... and f = tan(lambda) cos(alpha) for Acme', Math.tan(bAcme[10].lambdaDeg * DEG) * Math.cos(14.5 * DEG), bAcme[10].f, 1e-12));
        tests.push(flag('T5f: the border stops at the top of the map', border[border.length - 1].f > 0.4 || border.length === 61, true, ''));
        const cv = efficiencyCurves(0, [0.05, 0.1, 0.2], 45);
        tests.push(flag('T5g: one curve for every friction', cv.curves.length === 3 && cv.curves[0].e.length === 91, true, ''));
        tests.push(check('T5h: the curve at the best angle reaches e_max', optimum(0.1, 0).e, threadEfficiency(optimum(0.1, 0).lambda, 0.1, 0), 1e-12));
        tests.push(flag('T5i: a lower friction gives a higher curve at 10 degrees', cv.curves[0].e[20] > cv.curves[1].e[20] && cv.curves[1].e[20] > cv.curves[2].e[20], true, ''));
    }

    // --- T6: validation and units --------------------------------------------------------------------------------------------------------
    {
        const has = (res, f) => !res.ok && res.errors.some(e => e.field === f);
        tests.push(flag('T6a: a blank diameter is an error', has(solveEfficiency(base({ d: NaN })), 'd'), true, ''));
        tests.push(flag('T6b: a pitch not smaller than the diameter is an error', has(solveEfficiency(base({ p: 40 })), 'p'), true, ''));
        tests.push(flag('T6c: a fractional number of starts is an error', has(solveEfficiency(base({ n: 1.5 })), 'n'), true, ''));
        tests.push(flag('T6d: a negative friction is an error', has(solveEfficiency(base({ f: -0.1 })), 'f'), true, ''));
        tests.push(flag('T6e: a blank collar diameter is an error when the collar is on', has(solveEfficiency(base({ collar: { on: true, fc: 0.08, dc: NaN } })), 'dc'), true, ''));
        tests.push(flag('T6f: a blank collar is fine when the collar is off', solveEfficiency(base({ collar: { on: false, fc: NaN, dc: NaN } })).ok, true, ''));
        tests.push(flag('T6g: a negative load is an error', has(solveEfficiency(base({ F: -5 })), 'F'), true, ''));
        tests.push(flag('T6h: a custom thread with no half angle is an error', has(solveEfficiency({ ...base(), profile: { type: PROFILES.CUSTOM, halfAngleDeg: NaN } }), 'alpha'), true, ''));
        tests.push(flag('T6i: a high friction gives a warning', solveEfficiency(base({ f: 0.7 })).warnings.some(w => w.field === 'f'), true, ''));
        tests.push(flag('T6j: zero friction is allowed', solveEfficiency(base({ f: 0, collar: { on: false } })).ok, true, ''));
    }
    ['SI', 'US'].forEach(sys => tests.push(check(`T7: ${sys}/torque round trip`, 123.456, fromBase(sys, 'torque', toBase(sys, 'torque', 123.456)), 1e-12)));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { PROFILES, LIMITS, halfAngle, threadEfficiency, optimum, solveEfficiency, efficiencyMap, lockBorder, efficiencyCurves, runValidationSuite };
