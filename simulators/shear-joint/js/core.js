/**
 * @module core
 * @description
 * Pure physics core for the Shear Joint simulator.
 * engsimapp.com
 *
 * A bolted joint loaded in shear, where the bolts have lost their preload and carry the
 * load by bearing (the conservative design case). It finds the capacity of every failure
 * mode and which one limits the joint:
 *   - bolt shear                (strength 0.577 Sp over the shear area of the bolt)
 *   - bolt bearing              (projected area d * t of the thinnest member group, strength Sp)
 *   - member bearing            (projected area d * t of each member group, strength Sy)
 *   - net tension of a member   (area (w - nw * dh) * t, strength Sy)
 *   - tear-out at the end       (two shear planes of length a - dh/2, strength 0.577 Sy)
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   Geometry "lap" : two members overlapped, ONE shear plane per bolt.
 *   Geometry "butt": a main member and two cover plates, TWO shear planes per bolt.
 *   Every member group g has a total thickness T_g: a single member (lap, main member) or the
 *   two cover plates together (T = 2 t).
 *   The load is shared equally by the n = nw * nl bolts (rigid members, equal bolts), so a
 *   bolt carries Fb = F / n. For every per-bolt mode the strength of ONE bolt is
 *       bolt shear      Fult = 0.577 Sp * As,  As = (planes - k) Ad + k Ar  (k planes through threads)
 *       bolt bearing    Fult = Sp * d * Tmin
 *       member bearing  Fult = Sy_g * d * T_g
 *       tear-out        Fult = 2 * (a - dh/2) * T_g * 0.577 Sy_g
 *   and the capacity of the joint is n times that. Net tension acts on the whole load:
 *       net tension     Fult = Sy_g * (w - nw dh) * T_g
 *   The maximum load of a mode is Fult / nd. The mode with the smallest maximum limits the
 *   joint. With a load F the factor of a mode is n = Fult / F.
 *   In the "bolt" load mode the entered load is the force on ONE bolt (for example the critical
 *   bolt of an eccentric group) and the net-tension check does not apply.
 *   Not included: block shear, bending of a lap joint, prying, slip-critical behavior and the
 *   uneven sharing of load in long rows.
 */

'use strict';

import { resolveBolt } from '../../../assets/js/shared/fasteners/joint-core.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

// -----------------------------------------------------------------------------
// ENUMS AND THRESHOLDS
// -----------------------------------------------------------------------------

export const GEOMETRIES = Object.freeze({ LAP: 'lap', BUTT: 'butt' });
export const LOAD_MODES = Object.freeze({ JOINT: 'joint', BOLT: 'bolt' });
export const MODE_IDS = Object.freeze(['boltShear', 'boltBearing', 'memberBearing', 'netTension', 'tearOut']);
export const SWEEP_VARS = Object.freeze({ EDGE: 'edge', THICKNESS: 'thickness', BOLTS: 'bolts' });

/** Engineering thresholds used for warnings (assumptions of the simulator, not a code). */
export const LIMITS = Object.freeze({
    shearRatio: 0.577,     // shear strength = 0.577 x (Sp for the bolt, Sy for the members)
    maxBolts: 60,
    minEndRatio: 1.5,      // end distance a < 1.5 d: warning
    minPitchRatio: 3,      // pitch < 3 d: warning
    minSideRatio: 1.5,     // side distance < 1.5 d: warning
    longRow: 5             // more than this many bolts in line: equal sharing is optimistic
});

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPos = (v) => isNum(v) && v > 0;

export function planesOf(type) { return type === GEOMETRIES.BUTT ? 2 : 1; }

// -----------------------------------------------------------------------------
// MEMBER GROUPS
// -----------------------------------------------------------------------------

/**
 * The member groups of a geometry.
 * lap : two members, each with its own thickness and yield strength.
 * butt: the main member and the two cover plates together (T = 2 t2).
 * @returns {Array<{id:string, label:string, short:string, t:number, T:number, Sy:number}>}
 */
export function buildGroups(g) {
    if (g.type === GEOMETRIES.BUTT) {
        return [
            { id: 'g1', label: 'main member', short: 'main', t: g.t1, T: g.t1, Sy: g.Sy1 },
            { id: 'g2', label: 'cover plates', short: 'covers', t: g.t2, T: 2 * g.t2, Sy: g.Sy2 }
        ];
    }
    return [
        { id: 'g1', label: 'member A', short: 'A', t: g.t1, T: g.t1, Sy: g.Sy1 },
        { id: 'g2', label: 'member B', short: 'B', t: g.t2, T: g.t2, Sy: g.Sy2 }
    ];
}

/** Shear area of one bolt: k of the shear planes cross the threads (root area), the rest the shank. */
export function boltShearArea(bolt, planes, k) {
    const Ad = (Math.PI * bolt.d * bolt.d) / 4;
    return { Ad, Ar: bolt.Ar, As: (planes - k) * Ad + k * bolt.Ar };
}

// -----------------------------------------------------------------------------
// FAILURE MODES
// -----------------------------------------------------------------------------

const MODE_NAMES = Object.freeze({
    boltShear: 'Bolt shear',
    boltBearing: 'Bolt bearing',
    memberBearing: 'Member bearing',
    netTension: 'Net tension',
    tearOut: 'Edge tear-out'
});
export const modeName = (id) => MODE_NAMES[id];

/**
 * All the failure modes with their strength and ultimate load.
 * Fult is in the units of the entered load: the load on the joint (joint mode) or on one bolt (bolt mode).
 */
export function buildModes({ bolt, geom, groups, planes, k, n, loadMode, aEf }) {
    const joint = loadMode === LOAD_MODES.JOINT;
    const share = joint ? n : 1;                       // per-bolt capacity -> capacity of the load entered
    const { As } = boltShearArea(bolt, planes, k);
    const Ssb = LIMITS.shearRatio * bolt.Sp;
    const Tmin = Math.min(...groups.map(x => x.T));
    const gMin = groups.find(x => x.T === Tmin);
    const modes = [];
    const add = (id, group, strength, Fult, extra = {}) => modes.push({
        id, name: MODE_NAMES[id], group: group ? group.id : null, groupLabel: group ? group.label : null,
        groupShort: group ? group.short : null, strength, Fult, ...extra
    });

    add('boltShear', null, Ssb, share * Ssb * As, { area: As });
    add('boltBearing', gMin, bolt.Sp, share * bolt.Sp * bolt.d * Tmin, { area: bolt.d * Tmin });
    groups.forEach(x => add('memberBearing', x, x.Sy, share * x.Sy * bolt.d * x.T, { area: bolt.d * x.T }));
    if (joint) {
        groups.forEach(x => {
            const An = (geom.w - geom.nw * geom.dh) * x.T;
            add('netTension', x, x.Sy, x.Sy * An, { area: An });
        });
    }
    groups.forEach(x => {
        const At = 2 * aEf * x.T;
        add('tearOut', x, LIMITS.shearRatio * x.Sy, share * LIMITS.shearRatio * x.Sy * At, { area: At });
    });
    return modes;
}

/** Stress, factor and verdict of every mode at a load F (NaN = no load). dnd = design factor. */
export function evaluateLoad(r, F) {
    const has = isPos(F);
    const modes = r.modes.map(m => {
        const stress = has ? m.strength * F / m.Fult : NaN;
        const n = has ? m.Fult / F : NaN;
        return { ...m, stress, n, over: has ? F > m.Fmax : false };
    });
    const nMin = has ? Math.min(...modes.map(m => m.n)) : NaN;
    return { F, has, modes, nMin, verdict: verdictOf(nMin, r.nd, has) };
}

export function verdictOf(nMin, nd, has) {
    if (!has) return 'limit';
    if (nMin < 1) return 'fail';
    if (nMin < nd) return 'below-nd';
    return 'ok';
}

// -----------------------------------------------------------------------------
// VALIDATION AND MAIN SOLVER
// -----------------------------------------------------------------------------

/**
 * @param {Object} spec  (base units; NaN = blank)
 * @param {Object} spec.geometry  {type, t1, t2, Sy1, Sy2, w, dh, a, nw, nl, pw, pl, k}
 * @param {{mode:string, F:number}} spec.load   F may be NaN (no load: only the capacities)
 * @param {number} spec.nd        design factor
 * @param {Object} spec.bolt      shared bolt spec (size)
 * @param {Object} spec.grade     shared bolt spec (class)
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveShear(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    const rb = resolveBolt({ bolt: spec.bolt, grade: spec.grade });
    rb.warnings.forEach(w => warnings.push(w));
    rb.errors.forEach(e => errors.push(e));

    const g = spec.geometry;
    const loadMode = spec.load.mode;
    const joint = loadMode === LOAD_MODES.JOINT;
    const planes = planesOf(g.type);
    const lap = g.type === GEOMETRIES.LAP;
    const nameA = lap ? 'member A' : 'main member';
    const nameB = lap ? 'member B' : 'cover plate';

    // Bolts in the pattern
    const nw = joint ? g.nw : 1;
    const nl = joint ? g.nl : 1;
    if (joint) {
        if (!Number.isInteger(g.nw) || g.nw < 1) err('nw', 'The number of bolts across the width must be a whole number of at least 1.');
        if (!Number.isInteger(g.nl) || g.nl < 1) err('nl', 'The number of bolts in line with the load must be a whole number of at least 1.');
        if (Number.isInteger(g.nw) && Number.isInteger(g.nl) && g.nw * g.nl > LIMITS.maxBolts) err('nw', `Use at most ${LIMITS.maxBolts} bolts.`);
    }

    // Members
    if (!isPos(g.t1)) err('tm1', `Enter the thickness of the ${nameA}.`);
    if (!isPos(g.t2)) err('tm2', `Enter the thickness of the ${nameB}.`);
    if (!isPos(g.Sy1)) err('sy1', `Enter the yield strength of the ${nameA}.`);
    if (!isPos(g.Sy2)) err('sy2', `Enter the yield strength of the ${lap ? 'member B' : 'cover plates'}.`);
    if (!isPos(g.w)) err('w', 'Enter the width of the members.');
    if (!isPos(g.dh)) err('dh', 'Enter the hole diameter.');
    if (!isPos(g.a)) err('edge', 'Enter the end distance (bolt center to the end of the member).');
    if (!(isNum(g.k) && Number.isInteger(g.k) && g.k >= 0 && g.k <= planes)) err('threads', `The number of shear planes through the threads must be 0 to ${planes}.`);

    // Spacing
    const dBolt = rb.ok ? rb.b.d : NaN;
    if (nl > 1 && !isPos(g.pl)) err('pl', 'Enter the pitch (spacing of the bolts in line with the load).');
    if (nw > 1 && !isPos(g.pw)) err('pw', 'Enter the spacing of the bolts across the width.');

    // Design factor and load
    if (!isPos(spec.nd)) err('nd', 'Enter a positive design factor.');
    const F = spec.load.F;
    if (isNum(F) && F <= 0) err('F', 'Enter a positive load, or leave it empty to see only the capacity.');

    // Geometry against the bolt (only when the numbers exist)
    if (isNum(dBolt) && isPos(g.dh) && g.dh < dBolt) err('dh', 'The hole cannot be smaller than the bolt.');
    if (isPos(g.dh) && isPos(g.a) && g.a <= g.dh / 2) err('edge', 'The end distance must be larger than half the hole diameter.');
    if (nl > 1 && isPos(g.pl) && isPos(g.dh) && g.pl <= g.dh) err('pl', 'The pitch must be larger than the hole diameter.');
    if (nw > 1 && isPos(g.pw) && isPos(g.dh) && g.pw <= g.dh) err('pw', 'The spacing across the width must be larger than the hole diameter.');
    const span = (nw - 1) * (nw > 1 && isPos(g.pw) ? g.pw : 0);
    if (isPos(g.w) && isPos(g.dh) && g.w <= span + g.dh) err('w', 'The width must be larger than the bolt spacing plus one hole diameter.');

    if (errors.length) return { ok: false, errors, warnings, r: null };

    const d = rb.b.d;
    if (spec.nd < 1) warn('nd', 'A design factor below 1 leaves no margin: the maximum load is above the load that causes failure.');
    if (g.k > 0) warn('threads', 'Threads in the shear plane reduce the shear area to the root area. Where possible keep the unthreaded shank in the shear planes.');
    if (g.a < LIMITS.minEndRatio * d) warn('edge', `The end distance is under ${LIMITS.minEndRatio} d. Short end distances usually fail by tear-out.`);
    if (nl > 1 && g.pl < LIMITS.minPitchRatio * d) warn('pl', `The pitch is under ${LIMITS.minPitchRatio} d, which is tight for installation and for the load path.`);
    if (nw > 1 && g.pw < LIMITS.minPitchRatio * d) warn('pw', `The spacing across the width is under ${LIMITS.minPitchRatio} d.`);
    const side = (g.w - span) / 2;
    if (side < LIMITS.minSideRatio * d) warn('w', `The distance from the outer bolts to the side edges is under ${LIMITS.minSideRatio} d.`);
    if (nl > LIMITS.longRow) warn('nl', `With more than ${LIMITS.longRow} bolts in line the end bolts carry more than the average, so the equal-share assumption is optimistic.`);

    const groups = buildGroups(g);
    const n = nw * nl;
    const aEf = g.a - g.dh / 2;
    const modes = buildModes({ bolt: rb.b, geom: { ...g, nw }, groups, planes, k: g.k, n, loadMode, aEf });
    modes.forEach(m => { m.Fmax = m.Fult / spec.nd; });
    const limiting = modes.reduce((a, b) => (b.Fmax < a.Fmax ? b : a));
    const Fmax = limiting.Fmax;
    const sa = boltShearArea(rb.b, planes, g.k);

    const base = {
        type: g.type, loadMode, planes, n, nw, nl, k: g.k, nd: spec.nd,
        bolt: rb.b, groups, aEf, side, As: sa.As, Ad: sa.Ad, Ar: sa.Ar,
        modes, limiting, Fmax, FmaxBolt: joint ? Fmax / n : Fmax,
        geometry: { ...g, nw, nl }
    };
    const ev = evaluateLoad(base, F);
    const Fb = ev.has ? (joint ? F / n : F) : NaN;
    const netAreas = modes.filter(m => m.id === 'netTension').map(m => m.area);
    return {
        ok: true, errors, warnings,
        r: { ...base, F, Fb, modes: ev.modes, nMin: ev.nMin, verdict: ev.verdict, hasLoad: ev.has, netAreaMin: netAreas.length ? Math.min(...netAreas) : NaN }
    };
}

// -----------------------------------------------------------------------------
// SWEEP: capacity of every mode against one design variable
// -----------------------------------------------------------------------------

/**
 * Maximum load of every mode (the smallest over the member groups) for a range of one variable.
 * @param {Object} spec     the same spec as solveShear
 * @param {string} variable SWEEP_VARS: 'edge' (a), 'thickness' (t1, the first member) or 'bolts' (nl, in joint mode)
 * @param {number[]} xs     values of the variable, in base units (bolts: whole numbers)
 * @returns {{xs:number[], series:Object<string,number[]>, envelope:number[]}}
 */
export function sweepCapacity(spec, variable, xs) {
    const series = Object.fromEntries(MODE_IDS.map(id => [id, []]));
    const envelope = [];
    xs.forEach(x => {
        const geometry = { ...spec.geometry };
        if (variable === SWEEP_VARS.EDGE) geometry.a = x;
        else if (variable === SWEEP_VARS.THICKNESS) geometry.t1 = x;
        else if (variable === SWEEP_VARS.BOLTS) { geometry.nl = x; if (!isPos(geometry.pl)) geometry.pl = 3 * 25; }
        const res = solveShear({ ...spec, geometry, load: { ...spec.load, F: NaN } });
        MODE_IDS.forEach(id => {
            if (!res.ok) { series[id].push(NaN); return; }
            const v = res.r.modes.filter(m => m.id === id).map(m => m.Fmax);
            series[id].push(v.length ? Math.min(...v) : NaN);
        });
        envelope.push(res.ok ? res.r.Fmax : NaN);
    });
    return { xs, series, envelope };
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite: a hand-checked reference joint plus physical invariants.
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
    const kN = 1000;

    // Reference case 1 (by hand): butt splice, 4 x M20 class 8.8 (2 across x 2 in line), main member 16 mm,
    // two 10 mm covers, 120 mm wide, 22 mm holes, end distance 35 mm, Sy = 250 MPa, nd = 1.5, F = 180 kN.
    const spec = {
        geometry: { type: 'butt', t1: 16, t2: 10, Sy1: 250, Sy2: 250, w: 120, dh: 22, a: 35, nw: 2, nl: 2, pw: 60, pl: 60, k: 0 },
        load: { mode: 'joint', F: 180 * kN },
        nd: 1.5,
        bolt: { mode: 'preset', series: 'metric-coarse', sizeId: 'M20', At: NaN },
        grade: { mode: 'preset', gradeId: 'M8.8' }
    };
    const res = solveShear(spec);
    const r = res.r;
    const mode = (id, grp) => r.modes.find(m => m.id === id && (grp === undefined || m.group === grp));
    const Ad = Math.PI * 20 * 20 / 4;
    const aEf = 35 - 11;

    tests.push(flag('T1a: reference joint is valid', res.ok, true, res.ok));
    tests.push(check('T1b: butt joint has 2 shear planes', 2, r.planes, 0));
    tests.push(check('T1c: 4 bolts', 4, r.n, 0));
    tests.push(check('T1d: shank shear area = 2 x 314.16 mm^2', 2 * Ad, r.As, 1e-12));
    tests.push(check('T1e: effective tear-out length = a - dh/2 = 24 mm', 24, r.aEf, 1e-12));
    tests.push(check('T1f: bolt shear strength = 0.577 x 600 MPa', 346.2, mode('boltShear').strength, 1e-12));
    tests.push(check('T1g: bolt shear, 4 bolts = 4 x 0.577 x 600 x 628.32 = 870.1 kN', 4 * 0.577 * 600 * 2 * Ad, mode('boltShear').Fult, 1e-12));
    tests.push(check('T1h: bolt bearing, 4 bolts on the 16 mm member = 4 x 600 x 20 x 16 = 768 kN', 768 * kN, mode('boltBearing').Fult, 1e-12));
    tests.push(flag('T1i: bolt bearing uses the thinnest group (main, 16 mm)', mode('boltBearing').group === 'g1', 'g1', mode('boltBearing').group));
    tests.push(check('T1j: main member bearing = 4 x 250 x 20 x 16 = 320 kN', 320 * kN, mode('memberBearing', 'g1').Fult, 1e-12));
    tests.push(check('T1k: cover bearing = 4 x 250 x 20 x 20 = 400 kN', 400 * kN, mode('memberBearing', 'g2').Fult, 1e-12));
    tests.push(check('T1l: main net area = (120 - 2 x 22) x 16 = 1216 mm^2', 1216, mode('netTension', 'g1').area, 1e-12));
    tests.push(check('T1m: main net tension = 250 x 1216 = 304 kN', 304 * kN, mode('netTension', 'g1').Fult, 1e-12));
    tests.push(check('T1n: cover net tension = 250 x 76 x 20 = 380 kN', 380 * kN, mode('netTension', 'g2').Fult, 1e-12));
    tests.push(check('T1o: main tear-out, 4 bolts = 4 x 2 x 24 x 16 x 144.25 = 443.2 kN', 4 * 2 * aEf * 16 * 0.577 * 250, mode('tearOut', 'g1').Fult, 1e-12));
    tests.push(check('T1p: cover tear-out, 4 bolts = 4 x 2 x 24 x 20 x 144.25 = 554.0 kN', 4 * 2 * aEf * 20 * 0.577 * 250, mode('tearOut', 'g2').Fult, 1e-12));
    tests.push(flag('T1q: the limiting mode is the net tension of the main member', r.limiting.id === 'netTension' && r.limiting.group === 'g1', 'netTension/g1', `${r.limiting.id}/${r.limiting.group}`));
    tests.push(check('T1r: maximum load = 304 / 1.5 = 202.67 kN', 304 * kN / 1.5, r.Fmax, 1e-12));
    tests.push(check('T1s: maximum load per bolt = 50.67 kN', 304 * kN / 1.5 / 4, r.FmaxBolt, 1e-12));
    tests.push(check('T1t: bolt load at F = 180 kN is 45 kN', 45 * kN, r.Fb, 1e-12));
    tests.push(check('T1u: bolt shear stress = 45000 / 628.32 = 71.62 MPa', 45000 / (2 * Ad), mode('boltShear').stress, 1e-9));
    tests.push(check('T1v: main net stress = 180000 / 1216 = 148.03 MPa', 180000 / 1216, mode('netTension', 'g1').stress, 1e-9));
    tests.push(check('T1w: main bearing stress = 45000 / (20 x 16) = 140.63 MPa', 45000 / (20 * 16), mode('memberBearing', 'g1').stress, 1e-9));
    tests.push(check('T1x: main tear-out stress = 45000 / (2 x 24 x 16) = 58.59 MPa', 45000 / (2 * 24 * 16), mode('tearOut', 'g1').stress, 1e-9));
    tests.push(check('T1y: lowest factor = 304 / 180 = 1.689', 304 / 180, r.nMin, 1e-12));
    tests.push(flag('T1z: 1.689 is above nd = 1.5: verdict ok', r.verdict === 'ok', 'ok', r.verdict));

    // Reference case 2 (US units): butt splice, two 3/4-16 UNF bolts (Sp = 85 ksi) side by side, 1 x 4 in main bars,
    // two 1/2 x 4 in cover plates, Sy = 54 ksi, hole = bolt diameter, end distance 1.5 in, nd = 1.5, bolts without preload.
    {
        const KSI = 6.894757293168, KIP = 4448.2216152605, IN = 25.4;
        const d = 0.75 * IN, p = IN / 16;
        const Ar = (Math.PI / 4) * Math.pow(d - 1.299038 * p, 2);
        const spec2 = {
            geometry: { type: 'butt', t1: IN, t2: 0.5 * IN, Sy1: 54 * KSI, Sy2: 54 * KSI, w: 4 * IN, dh: d, a: 1.5 * IN, nw: 2, nl: 1, pw: 2 * IN, pl: NaN, k: 0 },
            load: { mode: 'joint', F: NaN },
            nd: 1.5,
            bolt: { mode: 'manual', form: 'unified', d, p, At: NaN },
            grade: { mode: 'manual', Sp: 85 * KSI, Sut: NaN }
        };
        const rr = solveShear(spec2).r;
        const kip = (id, grp) => rr.modes.find(m => m.id === id && (grp === undefined || m.group === grp)).Fmax / KIP;
        tests.push(check('T11a: bolt bearing, all bolts = 2 x 0.75 x 1 x 85 / 1.5 = 85 kip', 85, kip('boltBearing'), 1e-6));
        tests.push(check('T11b: member bearing, all holes = 2 x 0.75 x 1 x 54 / 1.5 = 54 kip', 54, kip('memberBearing', 'g1'), 1e-6));
        tests.push(check('T11c: the cover plates carry the same bearing (2 x 1/2 = 1 in)', 54, kip('memberBearing', 'g2'), 1e-6));
        tests.push(check('T11d: bolt shear with the shank in the planes = 0.577 pi (0.75)^2 85 / 1.5 = 57.8 kip', 0.577 * Math.PI * 0.75 * 0.75 * 85 / 1.5, kip('boltShear'), 1e-6));
        tests.push(check('T11e: net tension = (4 - 2 x 0.75) x 1 x 54 / 1.5 = 90 kip', 90, kip('netTension', 'g1'), 1e-6));
        tests.push(check('T11f: edge tear-out = 4 x 1.125 x 1 x 0.577 x 54 / 1.5 = 93.5 kip', 4 * 1.125 * 0.577 * 54 / 1.5, kip('tearOut', 'g1'), 1e-6));
        tests.push(flag('T11g: the limiting mode is the bearing of the members', rr.limiting.id === 'memberBearing', 'memberBearing', rr.limiting.id));
        tests.push(check('T11h: the joint can carry 54 kip', 54, rr.Fmax / KIP, 1e-6));
        const th = solveShear({ ...spec2, geometry: { ...spec2.geometry, k: 2 } }).r;
        tests.push(check('T11i: threads in the shear planes: 0.577 x 4 Ar Sp / 1.5 = 45.9 kip', 0.577 * 4 * (Ar / (IN * IN)) * 85 / 1.5, th.modes.find(m => m.id === 'boltShear').Fmax / KIP, 1e-6));
        tests.push(flag('T11j: with threads in the planes the bolts become the limit (45.9 kip)', th.limiting.id === 'boltShear', 'boltShear', th.limiting.id));
    }

    // Verdicts
    {
        const at = (F) => solveShear({ ...spec, load: { mode: 'joint', F } }).r;
        tests.push(flag('T2a: factor between 1 and nd gives "below-nd"', at(250 * kN).verdict === 'below-nd', 'below-nd', at(250 * kN).verdict));
        tests.push(flag('T2b: factor below 1 gives "fail"', at(320 * kN).verdict === 'fail', 'fail', at(320 * kN).verdict));
        tests.push(flag('T2c: no load gives "limit" and no factors', at(NaN).verdict === 'limit' && !isNum(at(NaN).nMin), 'limit', at(NaN).verdict));
        tests.push(check('T2d: at F = Fmax the factor equals nd', 1.5, at(r.Fmax).nMin, 1e-12));
        tests.push(check('T2e: capacity does not depend on the load entered', r.Fmax, at(NaN).Fmax, 1e-12));
        const evm = evaluateLoad(r, 1.2 * r.Fmax);
        tests.push(flag('T2f: above the maximum load the limiting mode is flagged over', evm.modes.some(m => m.over && m.id === 'netTension'), true, evm.modes.filter(m => m.over).length));
    }

    // Threads in the shear planes
    {
        const thr = solveShear({ ...spec, geometry: { ...spec.geometry, k: 1 } });
        const root = (Math.PI / 4) * Math.pow(20 - 1.226869 * 2.5, 2);
        tests.push(check('T3a: one plane through the threads: As = Ad + Ar', Ad + root, thr.r.As, 1e-9));
        const thr2 = solveShear({ ...spec, geometry: { ...spec.geometry, k: 2 } });
        tests.push(check('T3b: both planes through the threads: As = 2 Ar', 2 * root, thr2.r.As, 1e-9));
        tests.push(flag('T3c: threads give a warning', thr.warnings.some(w => w.field === 'threads'), true, thr.warnings.length));
        tests.push(flag('T3d: threads reduce the bolt-shear capacity', thr.r.modes.find(m => m.id === 'boltShear').Fult < r.modes.find(m => m.id === 'boltShear').Fult, true, ''));
    }

    // Scaling and invariants
    {
        const dbl = solveShear({ ...spec, nd: 3 }).r;
        tests.push(check('T4a: doubling nd halves the maximum load', r.Fmax / 2, dbl.Fmax, 1e-12));
        const strong = solveShear({ ...spec, geometry: { ...spec.geometry, Sy1: 500, Sy2: 500 } }).r;
        tests.push(check('T4b: doubling the member yield doubles the net-tension capacity', 2 * 304 * kN, strong.modes.find(m => m.id === 'netTension' && m.group === 'g1').Fult, 1e-12));
        tests.push(check('T4c: doubling the member yield does not change the bolt-shear capacity', mode('boltShear').Fult, strong.modes.find(m => m.id === 'boltShear').Fult, 1e-12));
        const more = solveShear({ ...spec, geometry: { ...spec.geometry, nl: 4 } }).r;
        tests.push(check('T4d: doubling the bolts in line doubles the per-bolt modes', 2 * mode('memberBearing', 'g1').Fult, more.modes.find(m => m.id === 'memberBearing' && m.group === 'g1').Fult, 1e-12));
        tests.push(check('T4e: more bolts in line do not change the net tension', 304 * kN, more.modes.find(m => m.id === 'netTension' && m.group === 'g1').Fult, 1e-12));
        const thick = solveShear({ ...spec, geometry: { ...spec.geometry, t1: 32 } }).r;
        tests.push(check('T4f: doubling the main thickness doubles its bearing', 2 * 320 * kN, thick.modes.find(m => m.id === 'memberBearing' && m.group === 'g1').Fult, 1e-12));
        tests.push(check('T4g: the bolt bearing then uses the 20 mm covers', 4 * 600 * 20 * 20, thick.modes.find(m => m.id === 'boltBearing').Fult, 1e-12));
        tests.push(flag('T4h: the maximum load is the smallest of the modes', r.modes.every(m => m.Fmax >= r.Fmax - 1e-9), true, r.Fmax));
        const sy = solveShear({ ...spec, bolt: { mode: 'manual', form: 'metric', d: 20, p: 2.5, At: NaN }, grade: { mode: 'manual', Sp: 600, Sut: NaN } }).r;
        tests.push(check('T4i: manual size and class give the same maximum load', r.Fmax, sy.Fmax, 1e-9));
    }

    // Edge distance: tear-out takes over when the end is short
    {
        const short = solveShear({ ...spec, geometry: { ...spec.geometry, a: 15 } });
        tests.push(flag('T5a: a short end distance makes tear-out the limiting mode', short.r.limiting.id === 'tearOut', 'tearOut', short.r.limiting.id));
        tests.push(check('T5b: tear-out capacity = 4 x 2 x (15 - 11) x 16 x 144.25', 4 * 2 * 4 * 16 * 144.25, short.r.modes.find(m => m.id === 'tearOut' && m.group === 'g1').Fult, 1e-12));
        tests.push(flag('T5c: a short end distance gives a warning', short.warnings.some(w => w.field === 'edge'), true, short.warnings.length));
    }

    // Lap joint (one plane, two members)
    {
        const lap = solveShear({
            ...spec,
            geometry: { type: 'lap', t1: 12, t2: 8, Sy1: 250, Sy2: 350, w: 120, dh: 22, a: 35, nw: 1, nl: 2, pw: NaN, pl: 60, k: 0 },
            load: { mode: 'joint', F: 100 * kN }
        });
        tests.push(flag('T6a: lap joint is valid', lap.ok, true, lap.ok));
        tests.push(check('T6b: lap joint has one shear plane', 1, lap.r.planes, 0));
        tests.push(check('T6c: shear area = one shank', Ad, lap.r.As, 1e-12));
        tests.push(check('T6d: lap member B bearing = 2 x 350 x 20 x 8', 2 * 350 * 20 * 8, lap.r.modes.find(m => m.id === 'memberBearing' && m.group === 'g2').Fult, 1e-12));
        tests.push(check('T6e: lap groups use their own thickness (no doubling)', 8, lap.r.groups[1].T, 0));
        tests.push(flag('T6f: bolt bearing uses the thinner member (B, 8 mm)', lap.r.modes.find(m => m.id === 'boltBearing').group === 'g2', 'g2', ''));
        tests.push(check('T6g: member B net tension = 350 x (120 - 22) x 8', 350 * 98 * 8, lap.r.modes.find(m => m.id === 'netTension' && m.group === 'g2').Fult, 1e-12));
        tests.push(check('T6h: bolt load = 50 kN', 50 * kN, lap.r.Fb, 1e-12));
    }

    // Load on one bolt (for example the critical bolt of an eccentric group)
    {
        const one = solveShear({ ...spec, load: { mode: 'bolt', F: 40 * kN } });
        tests.push(flag('T7a: bolt mode is valid', one.ok, true, one.ok));
        tests.push(flag('T7b: bolt mode has no net-tension check', !one.r.modes.some(m => m.id === 'netTension'), true, one.r.modes.length));
        tests.push(check('T7c: bolt mode: member bearing of one bolt = 250 x 20 x 16 = 80 kN', 80 * kN, one.r.modes.find(m => m.id === 'memberBearing' && m.group === 'g1').Fult, 1e-12));
        tests.push(check('T7d: bolt mode: the load is the bolt load', 40 * kN, one.r.Fb, 0));
        tests.push(check('T7e: bolt mode: maximum bolt load = 80 / 1.5 = 53.3 kN (bearing of the main member)', 80 * kN / 1.5, one.r.Fmax, 1e-12));
        tests.push(check('T7f: bolt mode: factor = 80 / 40 = 2', 2, one.r.nMin, 1e-12));
        tests.push(check('T7g: the number of bolts does not matter in bolt mode', 1, one.r.n, 0));
    }

    // Validation
    {
        const bad = (g, extra = {}) => solveShear({ ...spec, ...extra, geometry: { ...spec.geometry, ...g } });
        const hasErr = (s, f) => !s.ok && s.errors.some(e => e.field === f);
        tests.push(flag('T8a: a hole smaller than the bolt is an error', hasErr(bad({ dh: 18 }), 'dh'), true, ''));
        tests.push(flag('T8b: an end distance under half the hole is an error', hasErr(bad({ a: 10 }), 'edge'), true, ''));
        tests.push(flag('T8c: a width that cannot hold the bolts is an error', hasErr(bad({ w: 80 }), 'w'), true, ''));
        tests.push(flag('T8d: a fractional number of bolts is an error', hasErr(bad({ nl: 1.5 }), 'nl'), true, ''));
        tests.push(flag('T8e: a missing pitch is an error with several bolts in line', hasErr(bad({ pl: NaN }), 'pl'), true, ''));
        tests.push(flag('T8f: a pitch under the hole diameter is an error', hasErr(bad({ pl: 20 }), 'pl'), true, ''));
        tests.push(flag('T8g: a negative load is an error', hasErr(solveShear({ ...spec, load: { mode: 'joint', F: -5 } }), 'F'), true, ''));
        tests.push(flag('T8h: more planes with threads than shear planes is an error', hasErr(bad({ k: 3 }), 'threads'), true, ''));
        tests.push(flag('T8i: a blank yield strength is an error', hasErr(bad({ Sy2: NaN }), 'sy2'), true, ''));
        tests.push(flag('T8j: too many bolts is an error', hasErr(bad({ nw: 10, nl: 10 }), 'nw'), true, ''));
        tests.push(flag('T8k: a zero design factor is an error', hasErr(solveShear({ ...spec, nd: 0 }), 'nd'), true, ''));
        tests.push(flag('T8l: a lone bolt needs no pitch or spacing', solveShear({ ...spec, geometry: { ...spec.geometry, nw: 1, nl: 1, pw: NaN, pl: NaN } }).ok, true, ''));
        tests.push(flag('T8m: a tight side distance gives a warning', solveShear({ ...spec, geometry: { ...spec.geometry, w: 90 } }).warnings.some(w => w.field === 'w'), true, ''));
    }

    // Sweeps
    {
        const xs = [20, 30, 40, 60];
        const sw = sweepCapacity(spec, 'edge', xs);
        const here = solveShear({ ...spec, geometry: { ...spec.geometry, a: 40 }, load: { mode: 'joint', F: NaN } }).r;
        tests.push(check('T9a: the sweep at a = 40 matches the solver (envelope)', here.Fmax, sw.envelope[2], 1e-12));
        tests.push(check('T9b: the sweep at a = 40 matches the solver (tear-out, smallest group)', Math.min(...here.modes.filter(m => m.id === 'tearOut').map(m => m.Fmax)), sw.series.tearOut[2], 1e-12));
        tests.push(flag('T9c: tear-out grows with the end distance', sw.series.tearOut.every((v, i, a) => i === 0 || v > a[i - 1]), true, sw.series.tearOut));
        tests.push(flag('T9d: net tension does not depend on the end distance', sw.series.netTension.every(v => Math.abs(v - sw.series.netTension[0]) < 1e-9), true, ''));
        tests.push(flag('T9e: an invalid point (a = 10) is NaN', !isNum(sweepCapacity(spec, 'edge', [10]).envelope[0]), true, ''));
        const nb = sweepCapacity(spec, 'bolts', [1, 2, 4]);
        tests.push(check('T9f: the per-bolt modes double with the bolts in line', 2 * nb.series.boltShear[0], nb.series.boltShear[1], 1e-12));
        tests.push(flag('T9g: the envelope is the smallest of the modes', sw.envelope.every((e, i) => e <= Math.min(...MODE_IDS.map(id => sw.series[id][i])) + 1e-9), true, ''));
    }

    // Units used by this simulator
    ['SI', 'US'].forEach(sys => tests.push(check(`T10: ${sys}/area round trip`, 12.345, fromBase(sys, 'area', toBase(sys, 'area', 12.345)), 1e-12)));
    tests.push(check('T10: 1 in^2 = 645.16 mm^2', 645.16, toBase('US', 'area', 1), 1e-9));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { GEOMETRIES, LOAD_MODES, MODE_IDS, SWEEP_VARS, LIMITS, planesOf, buildGroups, boltShearArea, modeName, buildModes, evaluateLoad, verdictOf, solveShear, sweepCapacity, runValidationSuite };
