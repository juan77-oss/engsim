/**
 * @module core
 * @description
 * Pure physics core for the Eccentric Bolt Group simulator.
 * engsimapp.com
 *
 * Implements:
 *  - Bolt patterns (rectangular grid, circle, custom list) and their centroid
 *  - Primary (direct) and secondary (moment) shear force on every bolt
 *  - The resultant on each bolt and the critical bolt
 *  - Shear and bearing stress of the critical bolt (size and class from the shared bolt data)
 *  - Input validation and an automated validation suite (runValidationSuite)
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, N*mm).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   The bolts are assumed rigidly clamped to rigid members, so the members rotate
 *   about the CENTROID of the bolt group (weighted by bolt area when the sizes differ).
 *   A load F applied at the point (xF, yF) is equivalent to the same force V = (Fx, Fy)
 *   through the centroid plus a moment about the centroid
 *       M = (xF - xc) Fy - (yF - yc) Fx + M0          (counterclockwise positive, M0 = a pure couple)
 *   Primary shear (equal share by area):     F'i  = V * wi / W
 *   Secondary shear (perpendicular to ri):   F''i = (M * wi / sum(wj rj^2)) * (-ryi, rxi)
 *   with wi = relative bolt area and W = sum(wi). The resultant is Ri = F'i + F''i; the
 *   bolt with the largest |Ri| is the critical bolt. For equal bolts the secondary shear is
 *   F''i = M ri / sum(rj^2), larger for the bolt farthest from the centroid.
 *   Shear strength of the bolt material is taken as 0.577 Sp.
 */

'use strict';

import { resolveBolt } from '../../../assets/js/shared/fasteners/joint-core.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

// -----------------------------------------------------------------------------
// ENUMS AND THRESHOLDS
// -----------------------------------------------------------------------------

export const PATTERNS = Object.freeze({ GRID: 'grid', CIRCLE: 'circle', CUSTOM: 'custom' });
export const LIMITS = Object.freeze({ maxBolts: 60, shearRatio: 0.577, lowMarginN: 1.1 });

const isNum = (v) => typeof v === 'number' && isFinite(v);
export const toRadians = (deg) => (deg * Math.PI) / 180;

/** Bolt labels: A, B, C ... for up to 26 bolts, numbers beyond that. */
export function boltLabel(i, n) {
    return n <= 26 ? String.fromCharCode(65 + i) : String(i + 1);
}

// -----------------------------------------------------------------------------
// PATTERNS
// -----------------------------------------------------------------------------

/**
 * Bolt positions of a pattern, as [{x, y, w}] (w = relative area, 1 for equal bolts).
 * grid: {nx, ny, sx, sy} centered on the origin. circle: {n, radius, startDeg}.
 * custom: {bolts:[{x, y, d}], d} where d is the common bolt diameter (blank d -> same size).
 */
export function buildPattern(p) {
    if (p.kind === PATTERNS.GRID) {
        const out = [];
        const sx = p.nx > 1 ? p.sx : 0, sy = p.ny > 1 ? p.sy : 0;   // spacing is irrelevant with one column or row
        for (let j = 0; j < p.ny; j++) {
            for (let i = 0; i < p.nx; i++) {
                out.push({ x: (i - (p.nx - 1) / 2) * sx, y: (j - (p.ny - 1) / 2) * sy, w: 1 });
            }
        }
        return out;
    }
    if (p.kind === PATTERNS.CIRCLE) {
        const out = [];
        for (let k = 0; k < p.n; k++) {
            const a = toRadians(p.startDeg) + (2 * Math.PI * k) / p.n;
            out.push({ x: p.radius * Math.cos(a), y: p.radius * Math.sin(a), w: 1 });
        }
        return out;
    }
    return p.bolts.map(b => ({
        x: b.x, y: b.y,
        w: isNum(b.d) && b.d > 0 && isNum(p.d) && p.d > 0 ? (b.d / p.d) ** 2 : 1
    }));
}

// -----------------------------------------------------------------------------
// FORCES ON THE GROUP
// -----------------------------------------------------------------------------

/**
 * @param {Array<{x:number,y:number,w:number}>} bolts
 * @param {{F:number, angleDeg:number, x:number, y:number, M0:number}} load
 *        F = force magnitude, angleDeg = direction (counterclockwise from +x), (x, y) = point of application,
 *        M0 = extra pure couple (counterclockwise positive)
 */
export function computeGroup(bolts, load) {
    const n = bolts.length;
    const W = bolts.reduce((s, b) => s + b.w, 0);
    const xc = bolts.reduce((s, b) => s + b.w * b.x, 0) / W;
    const yc = bolts.reduce((s, b) => s + b.w * b.y, 0) / W;

    const a = toRadians(load.angleDeg);
    const Fx = load.F * Math.cos(a);
    const Fy = load.F * Math.sin(a);
    const M = (load.x - xc) * Fy - (load.y - yc) * Fx + load.M0;

    const Sr2 = bolts.reduce((s, b) => s + b.w * ((b.x - xc) ** 2 + (b.y - yc) ** 2), 0);
    const scaleM = Math.max(Math.abs(Fx), Math.abs(Fy), 1) * Math.max(...bolts.map(b => Math.hypot(b.x - xc, b.y - yc)), 1);
    const degenerate = Sr2 <= 1e-9 * (1 + scaleM);

    const out = bolts.map((b, i) => {
        const rx = b.x - xc, ry = b.y - yc;
        const px = (Fx * b.w) / W, py = (Fy * b.w) / W;                   // primary
        const k = degenerate ? 0 : (M * b.w) / Sr2;
        const sx = k * -ry, sy = k * rx;                                  // secondary, perpendicular to r
        const Rx = px + sx, Ry = py + sy;
        return {
            index: i, label: boltLabel(i, n), x: b.x, y: b.y, w: b.w, rx, ry, r: Math.hypot(rx, ry),
            primary: { x: px, y: py, mag: Math.hypot(px, py) },
            secondary: { x: sx, y: sy, mag: Math.hypot(sx, sy) },
            R: { x: Rx, y: Ry, mag: Math.hypot(Rx, Ry), angleDeg: (Math.atan2(Ry, Rx) * 180) / Math.PI }
        };
    });

    const Rmax = Math.max(...out.map(b => b.R.mag));
    const Rmin = Math.min(...out.map(b => b.R.mag));
    const criticalSet = out.filter(b => b.R.mag >= Rmax * (1 - 1e-9)).map(b => b.index);
    const sum = (f) => out.reduce((s, b) => s + f(b), 0);
    return {
        n, W, xc, yc, Fx, Fy, F: load.F, M, Sr2, degenerate,
        bolts: out, Rmax, Rmin, critical: criticalSet[0], criticalSet,
        equilibrium: {
            resFx: sum(b => b.R.x) - Fx,
            resFy: sum(b => b.R.y) - Fy,
            resM: sum(b => b.rx * b.R.y - b.ry * b.R.x) - M
        }
    };
}

// -----------------------------------------------------------------------------
// CHECK OF THE CRITICAL BOLT
// -----------------------------------------------------------------------------

/**
 * Shear and bearing stress of the critical bolt.
 * @param {number} R   resultant force on the critical bolt
 * @param {{d:number, Ar:number, Sp:number}} bolt
 * @param {{threadsInPlane:boolean, t:number, SyMember:number}} opts  t, SyMember may be NaN
 */
export function checkBolt(R, bolt, { threadsInPlane, t, SyMember }) {
    const Ad = (Math.PI * bolt.d * bolt.d) / 4;
    const As = threadsInPlane ? bolt.Ar : Ad;
    const tau = R / As;
    const Ssy = LIMITS.shearRatio * bolt.Sp;
    const hasT = isNum(t) && t > 0;
    const sigma_b = hasT ? R / (t * bolt.d) : NaN;
    return {
        As, Ad, tau, Ssy, nShear: Ssy / tau,
        sigma_b,
        nBearingBolt: hasT ? bolt.Sp / sigma_b : NaN,
        nBearingMember: hasT && isNum(SyMember) && SyMember > 0 ? SyMember / sigma_b : NaN
    };
}

// -----------------------------------------------------------------------------
// VALIDATION AND MAIN SOLVER
// -----------------------------------------------------------------------------

/**
 * @param {Object} spec
 * @param {Object} spec.pattern   see buildPattern (grid / circle / custom)
 * @param {Object} spec.load      see computeGroup (base units: mm, N, N*mm)
 * @param {Object} spec.bolt      shared bolt spec (size and class)
 * @param {{threadsInPlane:boolean, t:number, SyMember:number}} spec.check
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveGroup(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    // Bolt size and class first: its diameter sets the relative areas of a custom pattern
    const rb = resolveBolt({ bolt: spec.bolt, grade: spec.grade });
    rb.warnings.forEach(w => warnings.push(w));
    rb.errors.forEach(e => errors.push(e));

    // Pattern
    const P = spec.pattern;
    if (P.kind === PATTERNS.GRID) {
        if (!Number.isInteger(P.nx) || P.nx < 1) err('nx', 'The number of columns must be a whole number of at least 1.');
        if (!Number.isInteger(P.ny) || P.ny < 1) err('ny', 'The number of rows must be a whole number of at least 1.');
        if (P.nx > 1 && !(isNum(P.sx) && P.sx > 0)) err('sx', 'Enter a positive column spacing.');
        if (P.ny > 1 && !(isNum(P.sy) && P.sy > 0)) err('sy', 'Enter a positive row spacing.');
        if (Number.isInteger(P.nx) && Number.isInteger(P.ny) && P.nx * P.ny > LIMITS.maxBolts) err('nx', `Use at most ${LIMITS.maxBolts} bolts.`);
    } else if (P.kind === PATTERNS.CIRCLE) {
        if (!Number.isInteger(P.n) || P.n < 2) err('n', 'A bolt circle needs a whole number of at least 2 bolts.');
        else if (P.n > LIMITS.maxBolts) err('n', `Use at most ${LIMITS.maxBolts} bolts.`);
        if (!(isNum(P.radius) && P.radius > 0)) err('radius', 'Enter a positive circle radius.');
        if (!isNum(P.startDeg)) err('startDeg', 'Enter the angle of the first bolt.');
    } else {
        if (!P.bolts || P.bolts.length < 1) err('bolts', 'Add at least one bolt.');
        else if (P.bolts.length > LIMITS.maxBolts) err('bolts', `Use at most ${LIMITS.maxBolts} bolts.`);
        else P.bolts.forEach((b, i) => {
            if (!isNum(b.x) || !isNum(b.y)) err(`bolt${i}`, `Bolt ${boltLabel(i, P.bolts.length)}: enter its x and y position.`);
            else if (b.d !== undefined && isNum(b.d) && b.d <= 0) err(`bolt${i}`, `Bolt ${boltLabel(i, P.bolts.length)}: the diameter must be positive.`);
        });
    }

    // Load
    const L = spec.load;
    if (!isNum(L.F) || L.F < 0) err('F', 'Enter a load of zero or more.');
    if (!isNum(L.angleDeg)) err('angle', 'Enter the direction of the load.');
    if (!isNum(L.x) || !isNum(L.y)) err('loadx', 'Enter the point where the load is applied.');
    if (!isNum(L.M0)) err('M0', 'Enter the applied moment (zero if none).');
    if (!errors.length && L.F === 0 && L.M0 === 0) err('F', 'Enter a load or an applied moment.');
    if (errors.length) return { ok: false, errors, warnings, r: null };

    const bolts = buildPattern({ ...P, d: rb.b.d });
    const g = computeGroup(bolts, L);
    if (g.degenerate && Math.abs(g.M) > 1e-9) {
        err('F', 'A single bolt, or bolts all at the centroid, cannot resist a moment. Add bolts away from the load line.');
        return { ok: false, errors, warnings, r: null };
    }
    if (g.n === 1 && g.W > 0) warn('F', 'With one bolt the whole load goes to it: there is no secondary shear.');

    const chk = checkBolt(g.Rmax, rb.b, spec.check);
    const factors = [chk.nShear, chk.nBearingBolt, chk.nBearingMember].filter(isNum);
    const nMin = Math.min(...factors);
    let verdict = 'ok';
    if (nMin < 1) verdict = 'fail';
    else if (nMin < LIMITS.lowMarginN) verdict = 'low-margin';
    if (spec.check.threadsInPlane) warn('threads', 'Threads in the shear plane reduce the shear area to the root area. Where possible keep the unthreaded shank in the shear plane.');

    return { ok: true, errors, warnings, r: { ...g, boltData: rb.b, check: chk, nMin, verdict, ratio: g.Rmin > 0 ? g.Rmax / g.Rmin : Infinity } };
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite: a reference case plus physical invariants.
 * Run it from the browser by opening the page with #selftest.
 */
export function runValidationSuite() {
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-9) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const flag = (name, pass, expected, actual) => ({ name, pass, expected, actual, delta: 0 });
    const tests = [];
    const kN = 1000, Nm = 1000;

    // Reference case 9: four M16 bolts on a 150 x 120 mm rectangle, 16 kN downward, 425 mm from the group
    const grid = { kind: PATTERNS.GRID, nx: 2, ny: 2, sx: 150, sy: 120 };
    const refLoad = { F: 16 * kN, angleDeg: -90, x: 425, y: 0, M0: 0 };
    const g = computeGroup(buildPattern(grid), refLoad);
    const at = (x, y) => g.bolts.find(b => Math.abs(b.x - x) < 1e-9 && Math.abs(b.y - y) < 1e-9);

    tests.push(check('T1a: centroid x = 0', 0, g.xc, 0, 1e-9));
    tests.push(check('T1b: moment = -6800 N*m (clockwise)', -6800 * Nm, g.M, 1e-12));
    tests.push(check('T1c: distance to each bolt = 96.0 mm', 96.0, at(75, 60).r, 1e-3));
    tests.push(check('T1d: primary shear = 4.0 kN', 4.0 * kN, at(75, 60).primary.mag, 1e-9));
    tests.push(check('T1e: secondary shear = 17.7 kN', 17.7 * kN, at(75, 60).secondary.mag, 2e-3));
    tests.push(check('T1f: resultant on the bolts nearest the load = 21.0 kN', 21.0 * kN, at(75, 60).R.mag, 2e-3));
    tests.push(check('T1g: same on the other bolt of that side', 21.0 * kN, at(75, -60).R.mag, 2e-3));
    tests.push(check('T1h: resultant on the far bolts = 14.8 kN', 14.8 * kN, at(-75, 60).R.mag, 2e-3));
    tests.push(check('T1i: far bolts equal', at(-75, 60).R.mag, at(-75, -60).R.mag, 1e-12));
    tests.push(flag('T1j: two critical bolts (tie)', g.criticalSet.length === 2, 2, g.criticalSet.length));

    // Stress check of the critical bolt (M16 x 2, class 8.8, 10 mm member)
    {
        const rb = resolveBolt({ bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M16', At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' } }).b;
        const shank = checkBolt(g.Rmax, rb, { threadsInPlane: false, t: 10, SyMember: NaN });
        const thr = checkBolt(g.Rmax, rb, { threadsInPlane: true, t: 10, SyMember: 250 });
        tests.push(check('T2a: shank shear area = 201.1 mm^2', 201.1, shank.As, 1e-3));
        tests.push(check('T2b: shank shear stress = 104.4 MPa', 104.4, shank.tau, 2e-3));
        tests.push(check('T2c: root shear area = 144 mm^2', 144, thr.As, 2e-3));
        tests.push(check('T2d: shear stress with threads in the plane = 146 MPa', 146, thr.tau, 5e-3));
        tests.push(check('T2e: bearing stress = 131 MPa', 131, shank.sigma_b, 2e-3));
        tests.push(flag('T2f: member bearing factor is blank without Sy', !isNum(shank.nBearingMember), true, shank.nBearingMember));
        tests.push(check('T2g: member bearing factor = Sy / bearing stress', 250 / thr.sigma_b, thr.nBearingMember, 1e-12));
    }

    // A deterministic pseudo-random configuration: equilibrium and invariances
    {
        let s = 12345;
        const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
        const bolts = Array.from({ length: 7 }, () => ({ x: 200 * rnd() - 50, y: 150 * rnd() - 30, w: 0.5 + rnd() }));
        const load = { F: 9000, angleDeg: 37, x: 310, y: -80, M0: 1.2e6 };
        const r = computeGroup(bolts, load);
        tests.push(check('T3a: sum of resultants = Fx', 0, r.equilibrium.resFx, 0, 1e-6));
        tests.push(check('T3b: sum of resultants = Fy', 0, r.equilibrium.resFy, 0, 1e-6));
        tests.push(check('T3c: moment of the resultants = M', 0, r.equilibrium.resM, 0, 1e-3));
        tests.push(check('T3d: secondary shears add up to zero', 0, r.bolts.reduce((a, b) => a + b.secondary.x, 0) + r.bolts.reduce((a, b) => a + b.secondary.y, 0), 0, 1e-6));
        // translation
        const sh = computeGroup(bolts.map(b => ({ ...b, x: b.x + 70, y: b.y - 33 })), { ...load, x: load.x + 70, y: load.y - 33 });
        tests.push(check('T3e: translating everything keeps the forces', r.Rmax, sh.Rmax, 1e-9));
        // rotation by 37 degrees
        const c = Math.cos(toRadians(37)), sn = Math.sin(toRadians(37));
        const rot = (p) => ({ x: p.x * c - p.y * sn, y: p.x * sn + p.y * c });
        const rr = computeGroup(bolts.map(b => ({ ...b, ...rot(b) })), { ...load, ...rot(load), angleDeg: load.angleDeg + 37 });
        tests.push(check('T3f: rotating everything keeps the resultants', r.Rmax, rr.Rmax, 1e-9));
        // scaling the load
        const dbl = computeGroup(bolts, { ...load, F: 2 * load.F, M0: 2 * load.M0 });
        tests.push(check('T3g: doubling the load doubles the forces', 2 * r.Rmax, dbl.Rmax, 1e-9));
        // primary shear is proportional to the bolt area
        const b0 = r.bolts[0], b1 = r.bolts[1];
        tests.push(check('T3h: primary shear is proportional to bolt area', b0.primary.mag / b0.w, b1.primary.mag / b1.w, 1e-9));
    }

    // Special cases
    {
        const thru = computeGroup(buildPattern(grid), { F: 8000, angleDeg: 90, x: 0, y: 0, M0: 0 });
        tests.push(check('T4a: load through the centroid: all bolts equal', 2000, thru.bolts[0].R.mag, 1e-12));
        tests.push(check('T4b: no secondary shear without a moment', 0, thru.bolts[0].secondary.mag, 0, 1e-9));
        const circ = computeGroup(buildPattern({ kind: PATTERNS.CIRCLE, n: 6, radius: 100, startDeg: 90 }), { F: 0, angleDeg: 0, x: 0, y: 0, M0: 3e6 });
        tests.push(check('T4c: pure torque on a bolt circle: every bolt carries M / (n R)', 3e6 / (6 * 100), circ.bolts[2].R.mag, 1e-9));
        tests.push(check('T4d: bolt circle centroid at the center', 0, Math.hypot(circ.xc, circ.yc), 0, 1e-9));
        const one = solveGroup({
            pattern: { kind: PATTERNS.GRID, nx: 1, ny: 1, sx: NaN, sy: NaN },
            load: { F: 1000, angleDeg: -90, x: 100, y: 0, M0: 0 },
            bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, grade: { mode: 'preset', gradeId: 'M10.9' },
            check: { threadsInPlane: false, t: 10, SyMember: NaN }
        });
        tests.push(flag('T4e: one bolt cannot resist a moment (error)', !one.ok, true, one.ok));
        const g3 = buildPattern({ kind: PATTERNS.GRID, nx: 3, ny: 2, sx: 50, sy: 40 });
        tests.push(check('T4f: a 3 x 2 grid has 6 bolts', 6, g3.length));
        const cust = buildPattern({ kind: PATTERNS.CUSTOM, d: 16, bolts: [{ x: 0, y: 0 }, { x: 100, y: 0, d: 32 }] });
        tests.push(check('T4g: a bolt of double diameter has 4 times the area weight', 4, cust[1].w, 1e-12));
        tests.push(flag('T4h: labels A, B, C...', boltLabel(0, 4) === 'A' && boltLabel(3, 4) === 'D' && boltLabel(2, 30) === '3', true, [boltLabel(0, 4), boltLabel(2, 30)]));
    }

    // Validation of the solver
    {
        const base = {
            pattern: grid, load: refLoad,
            bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M16', At: NaN }, grade: { mode: 'preset', gradeId: 'M8.8' },
            check: { threadsInPlane: false, t: 10, SyMember: NaN }
        };
        const ok = solveGroup(base);
        tests.push(flag('T5a: reference case is valid', ok.ok, true, ok.ok));
        const noLoad = solveGroup({ ...base, load: { F: 0, angleDeg: 0, x: 0, y: 0, M0: 0 } });
        tests.push(flag('T5b: no load is an error', !noLoad.ok, true, noLoad.ok));
        const bad = solveGroup({ ...base, pattern: { kind: PATTERNS.GRID, nx: 0, ny: 2, sx: 10, sy: 10 } });
        tests.push(flag('T5c: zero columns is an error', !bad.ok && bad.errors[0].field === 'nx', 'nx', bad.errors[0] && bad.errors[0].field));
        const thr = solveGroup({ ...base, check: { threadsInPlane: true, t: 10, SyMember: NaN } });
        tests.push(flag('T5d: threads in the shear plane give a warning', thr.ok && thr.warnings.some(w => w.field === 'threads'), true, thr.warnings.length));
    }

    // Unit round trip for the moment
    ['SI', 'US'].forEach(sys => tests.push(check(`T6: ${sys}/momentK round trip`, 12.345, fromBase(sys, 'momentK', toBase(sys, 'momentK', 12.345)), 1e-12)));
    tests.push(check('T6: 1 kip*in = 112.98 N*m', 112.98, toBase('US', 'momentK', 1) / 1000, 1e-4));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { PATTERNS, LIMITS, boltLabel, buildPattern, computeGroup, checkBolt, solveGroup, runValidationSuite };
