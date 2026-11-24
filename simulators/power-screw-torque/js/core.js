/**
 * @module core
 * @description
 * Pure physics core for the Power Screw Torque & Efficiency simulator.
 * engsimapp.com
 *
 * Implements:
 *  - Thread geometry (mean diameter, root diameter, lead, lead angle)
 *  - Torque to raise and to lower the load (square and Acme threads)
 *  - Thrust-collar torque
 *  - Efficiency (screw only and overall) and self-locking verdict
 *  - Input validation (errors and warnings)
 *  - Automated validation suite (runValidationSuite)
 *
 * Units: the core is unit-agnostic but this simulator always feeds it the
 * family BASE units (mm, N) so torques come out in N*mm. The UI converts at
 * the boundary (see shared/fasteners/units.js).
 *
 * THEORY NOTES:
 *   The mechanics live in shared/fasteners/power-screw-formulas.js (they are
 *   reused by the other power-screw simulators). Acme threads use the wedge
 *   approximation: friction terms multiplied by sec(alpha), alpha = 14.5 deg.
 *   A thread is self-locking when f*sec(alpha) >= tan(lambda); the collar
 *   friction is a separate torque that can hold the load even when the
 *   thread alone cannot.
 *
 * No DOM, no UI, no side effects.
 */

'use strict';

import * as ps from '../../../assets/js/shared/fasteners/power-screw-formulas.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

// -----------------------------------------------------------------------------
// ENUMS AND TYPICAL RANGES
// -----------------------------------------------------------------------------

export const PROFILES = Object.freeze({ SQUARE: 'square', ACME: 'acme' });

export const VERDICTS = Object.freeze({
    SELF_LOCKING: 'self-locking',   // thread alone holds the load
    COLLAR_HELD: 'collar-held',     // thread alone cannot, collar friction does
    OVERHAULING: 'overhauling'      // load lowers by itself
});

/** Typical values used for hints and warnings (engineering knowledge, not UI). */
export const TYPICAL = Object.freeze({
    f: Object.freeze([0.04, 0.25]),
    fc: Object.freeze([0.05, 0.20]),
    nMax: 4,
    acmeLambdaWarnDeg: 10,
    pitchWarnRatio: 0.5
});

function alphaOf(profile) {
    return profile === PROFILES.ACME ? (ps.ACME_HALF_ANGLE_DEG * Math.PI) / 180 : 0;
}

export function toDegrees(rad) { return rad * (180 / Math.PI); }
export function toRadians(deg) { return deg * (Math.PI / 180); }

// -----------------------------------------------------------------------------
// VALIDATION
// -----------------------------------------------------------------------------

/**
 * Validate the inputs (base units). Returns field-tagged errors and warnings.
 * errors block the calculation; warnings do not.
 *
 * @param {{profile:string,d:number,p:number,n:number,f:number,F:number,
 *          collarEnabled:boolean,fc:number,dc:number}} i
 * @returns {{ok:boolean, errors:Array<{field:string,message:string}>,
 *            warnings:Array<{field:string,message:string}>}}
 */
export function validateInputs(i) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });
    const num = (v) => typeof v === 'number' && isFinite(v);

    // Required numbers
    const required = ['d', 'p', 'n', 'f', 'F'];
    if (i.collarEnabled) required.push('fc', 'dc');
    required.forEach(k => { if (!num(i[k])) err(k, 'Enter a number.'); });
    if (errors.length) return { ok: false, errors, warnings };

    if (i.d <= 0) err('d', 'Major diameter must be greater than zero.');
    if (i.p <= 0) err('p', 'Pitch must be greater than zero.');
    if (i.p >= i.d) err('p', 'Pitch must be smaller than the major diameter.');
    if (!Number.isInteger(i.n) || i.n < 1 || i.n > TYPICAL.nMax) {
        err('n', `Number of starts must be a whole number from 1 to ${TYPICAL.nMax}.`);
    }
    if (i.f < 0) err('f', 'Friction coefficient cannot be negative.');
    if (i.F <= 0) err('F', 'Axial load must be greater than zero.');
    if (i.collarEnabled) {
        if (i.fc < 0) err('fc', 'Collar friction coefficient cannot be negative.');
        if (i.dc <= 0) err('dc', 'Collar friction diameter must be greater than zero.');
    }
    if (errors.length) return { ok: false, errors, warnings };

    // Geometry-dependent checks
    const g = ps.threadGeometry(i.d, i.p, i.n);
    const alpha = alphaOf(i.profile);
    const fe = ps.effectiveFriction(i.f, alpha);
    if (Math.PI * g.dm - fe * g.l <= 0) {
        err('f', 'Friction is too high for this geometry: the raising torque is undefined (the thread wedges).');
        return { ok: false, errors, warnings };
    }

    // Warnings
    if (i.f < TYPICAL.f[0] || i.f > TYPICAL.f[1]) {
        warn('f', `Thread friction f = ${i.f} is outside the typical range ${TYPICAL.f[0]}\u2013${TYPICAL.f[1]}. Check the value.`);
    }
    if (i.p > i.d * TYPICAL.pitchWarnRatio) {
        warn('p', 'Pitch is larger than half the major diameter: unusually coarse thread.');
    }
    if (i.collarEnabled) {
        if (i.fc < TYPICAL.fc[0] || i.fc > TYPICAL.fc[1]) {
            warn('fc', `Collar friction fc = ${i.fc} is outside the typical range ${TYPICAL.fc[0]}\u2013${TYPICAL.fc[1]}. Check the value.`);
        }
        if (i.dc < g.dr) {
            warn('dc', 'Collar friction diameter is smaller than the root diameter of the screw.');
        }
    }
    if (i.profile === PROFILES.ACME && toDegrees(g.lambda) > TYPICAL.acmeLambdaWarnDeg) {
        warn('p', `Acme equations neglect the lead-angle effect; accuracy drops above about ${TYPICAL.acmeLambdaWarnDeg}\u00B0 of lead angle.`);
    }
    return { ok: true, errors, warnings };
}

// -----------------------------------------------------------------------------
// MAIN CALCULATION
// -----------------------------------------------------------------------------

/**
 * Full power-screw solution. Inputs and outputs in BASE units (mm, N, N*mm).
 * Call validateInputs() first; this function assumes valid inputs.
 *
 * @returns {Object} result (see fields below)
 */
export function computePowerScrew(i) {
    const alpha = alphaOf(i.profile);
    const g = ps.threadGeometry(i.d, i.p, i.n);
    const fe = ps.effectiveFriction(i.f, alpha);
    const phi = ps.frictionAngle(i.f, alpha);

    const Tc = i.collarEnabled ? ps.collarTorque(i.F, i.fc, i.dc) : 0;

    const raiseThread = ps.raiseTorqueThread(i.F, g.dm, g.l, i.f, alpha);
    const lowerThread = ps.lowerTorqueThread(i.F, g.dm, g.l, i.f, alpha);
    const raiseTotal = raiseThread + Tc;
    const lowerTotal = lowerThread + Tc;

    const threadSelfLocking = ps.isSelfLocking(i.f, g.lambda, alpha);
    let verdict;
    if (threadSelfLocking) verdict = VERDICTS.SELF_LOCKING;
    else if (i.collarEnabled && lowerTotal > 0) verdict = VERDICTS.COLLAR_HELD;
    else verdict = VERDICTS.OVERHAULING;

    return {
        profile: i.profile,
        alpha_deg: toDegrees(alpha),
        geometry: { dm: g.dm, dr: g.dr, l: g.l, lambda: g.lambda, lambda_deg: toDegrees(g.lambda) },
        fEffective: fe,
        phi,
        phi_deg: toDegrees(phi),
        fMinSelfLocking: ps.minFrictionForSelfLocking(g.lambda, alpha),
        raise: {
            thread: raiseThread,
            collar: Tc,
            total: raiseTotal,
            force: ps.tangentialForce(raiseThread, g.dm),
            normal: ps.normalForce(i.F, g.lambda, fe, 'raise'),
            efficiencyScrew: ps.efficiency(i.F, g.l, raiseThread),
            efficiencyOverall: ps.efficiency(i.F, g.l, raiseTotal)
        },
        lower: {
            thread: lowerThread,
            collar: Tc,
            total: lowerTotal,
            force: ps.tangentialForce(lowerThread, g.dm),
            normal: ps.normalForce(i.F, g.lambda, fe, 'lower')
        },
        threadSelfLocking,
        verdict
    };
}

/** Pitch (base length) that gives a lead angle in DEGREES for d and n starts. */
export function pitchFromLeadAngleDeg(d, n, deg) {
    return ps.pitchFromLeadAngle(d, n, toRadians(deg));
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite: a reference case plus physical invariants.
 * Run it from the browser by opening the page with #selftest.
 *
 * @returns {{allPass:boolean, tests:Array, summary:string}}
 */
export function runValidationSuite() {
    /** TestResult with absolute and relative tolerance. */
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-9) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const tests = [];

    // Reference case 1: square thread, SI, collar on, double start.
    const ref = { profile: PROFILES.SQUARE, d: 32, p: 4, n: 2, f: 0.08, F: 6400,
                  collarEnabled: true, fc: 0.08, dc: 40 };
    const r = computePowerScrew(ref);
    const Nm = (v) => v / 1000;

    tests.push(check('T1a: dm = 30 mm', 30, r.geometry.dm));
    tests.push(check('T1b: dr = 28 mm', 28, r.geometry.dr));
    tests.push(check('T1c: lead = 8 mm', 8, r.geometry.l));
    tests.push(check('T1d: lead angle = 4.852 deg', 4.8518, r.geometry.lambda_deg, 1e-4));
    tests.push(check('T1e: raise, thread = 15.94 N*m', 15.94, Nm(r.raise.thread), 2e-3));
    tests.push(check('T1f: collar = 10.24 N*m', 10.24, Nm(r.raise.collar)));
    tests.push(check('T1g: raise, total = 26.18 N*m', 26.18, Nm(r.raise.total), 2e-3));
    tests.push(check('T1h: lower, thread = -0.466 N*m', -0.466, Nm(r.lower.thread), 2e-3));
    tests.push(check('T1i: lower, total = 9.77 N*m', 9.77, Nm(r.lower.total), 2e-3));
    tests.push(check('T1j: overall efficiency = 0.311', 0.311, r.raise.efficiencyOverall, 2e-3));
    tests.push(check('T1k: screw-only efficiency = 0.511', 0.5113, r.raise.efficiencyScrew, 1e-3));
    tests.push(check('T1l: minimum f for self-locking = 0.0849', 0.0849, r.fMinSelfLocking, 0, 5e-4));
    tests.push({ name: 'T1m: verdict = collar-held', pass: r.verdict === VERDICTS.COLLAR_HELD,
                 expected: VERDICTS.COLLAR_HELD, actual: r.verdict, delta: 0 });

    // T2: frictionless screw
    {
        const z = computePowerScrew({ ...ref, f: 0, collarEnabled: false });
        const ideal = (ref.F * z.geometry.l) / (2 * Math.PI);
        tests.push(check('T2a: f = 0, raise = F*l/(2*pi)', ideal, z.raise.thread, 1e-12));
        tests.push(check('T2b: f = 0, lower = -F*l/(2*pi)', -ideal, z.lower.thread, 1e-12));
        tests.push(check('T2c: f = 0, screw efficiency = 1', 1, z.raise.efficiencyScrew, 1e-12));
    }

    // T3: self-locking boundary, f = tan(lambda)*cos(alpha) -> lower torque = 0
    [PROFILES.SQUARE, PROFILES.ACME].forEach(profile => {
        const base = { ...ref, profile, collarEnabled: false };
        const probe = computePowerScrew({ ...base, f: 0.1 });
        const edge = computePowerScrew({ ...base, f: probe.fMinSelfLocking });
        tests.push(check(`T3: ${profile}, lower thread torque = 0 at f_min`, 0, edge.lower.thread, 0, 1e-6));
        tests.push({ name: `T3: ${profile}, self-locking at f_min`, pass: edge.threadSelfLocking === true,
                     expected: true, actual: edge.threadSelfLocking, delta: 0 });
    });

    // T4: Acme equals square with f' = f*sec(alpha)
    {
        const a = computePowerScrew({ ...ref, profile: PROFILES.ACME, collarEnabled: false });
        const fe = ps.effectiveFriction(ref.f, toRadians(ps.ACME_HALF_ANGLE_DEG));
        const s = computePowerScrew({ ...ref, profile: PROFILES.SQUARE, f: fe, collarEnabled: false });
        tests.push(check('T4a: Acme raise = square at f*sec(alpha)', s.raise.thread, a.raise.thread, 1e-12));
        tests.push(check('T4b: Acme lower = square at f*sec(alpha)', s.lower.thread, a.lower.thread, 1e-12));
    }

    // T5: monotonic in f, and efficiency ordering
    {
        const lo = computePowerScrew({ ...ref, f: 0.05 });
        const hi = computePowerScrew({ ...ref, f: 0.10 });
        tests.push({ name: 'T5a: raise torque grows with f', pass: hi.raise.total > lo.raise.total,
                     expected: '>', actual: hi.raise.total - lo.raise.total, delta: 0 });
        tests.push({ name: 'T5b: overall <= screw-only <= 1', pass: r.raise.efficiencyOverall <= r.raise.efficiencyScrew && r.raise.efficiencyScrew <= 1,
                     expected: true, actual: r.raise.efficiencyScrew, delta: 0 });
    }

    // T6: pitch <-> lead angle round trip
    {
        const lam = toRadians(7.5);
        const p = ps.pitchFromLeadAngle(32, 2, lam);
        const back = ps.threadGeometry(32, p, 2).lambda;
        tests.push(check('T6: pitch from lead angle round trip', lam, back, 1e-12));
    }

    // T7: unit conversion round trips
    ['length', 'force', 'torque'].forEach(kind => ['SI', 'US'].forEach(sys => {
        tests.push(check(`T7: ${sys}/${kind} round trip`, 123.456, fromBase(sys, kind, toBase(sys, kind, 123.456)), 1e-12));
    }));
    tests.push(check('T7: 1 in = 25.4 mm', 25.4, toBase('US', 'length', 1), 1e-12));

    // T8: validation rules
    {
        const bad = validateInputs({ ...ref, p: 40 });
        tests.push({ name: 'T8a: pitch >= diameter is an error', pass: !bad.ok && bad.errors[0].field === 'p',
                     expected: 'p', actual: bad.errors[0] && bad.errors[0].field, delta: 0 });
        const good = validateInputs(ref);
        tests.push({ name: 'T8b: reference case is valid, no warnings', pass: good.ok && good.warnings.length === 0,
                     expected: 0, actual: good.warnings.length, delta: 0 });
    }

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default {
    PROFILES, VERDICTS, TYPICAL, validateInputs, computePowerScrew,
    pitchFromLeadAngleDeg, runValidationSuite, toDegrees, toRadians
};
