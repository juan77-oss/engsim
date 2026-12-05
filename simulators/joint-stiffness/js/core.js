/**
 * @module core
 * @description
 * Pure physics core for the Joint Stiffness simulator.
 * engsimapp.com
 *
 * Stiffness of a bolted joint: the bolt (kb), the clamped members (km) and the joint constant
 * C = kb / (kb + km), which is the fraction of an external tension load that the bolt carries.
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2, N/mm).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   Grip l = the clamped thickness.
 *     Through bolt (nut)  : l = sum of the layers (plates and washers).
 *     Cap screw           : l = h + t2/2 if t2 < d, or h + d/2 if t2 >= d, with h = the layers above
 *                           the last one and t2 = the last layer (the member the screw is threaded into).
 *   Bolt: unthreaded length in the grip ld = L - LT, threaded length lt = l - ld,
 *       kb = Ad At E / (Ad lt + At ld)        (two springs in series)
 *   Members: hollow pressure cones with a half apex angle of 30 degrees. Each frustum of thickness t and
 *   small-end diameter D has the stiffness given by frustumStiffness(). The joint is two mirrored cones
 *   that meet at the mid-plane of the grip, with the washer-face diameter dw at both faces. The layers
 *   cut the cones into frusta, and the frusta act in series: 1/km = sum(1/ki).
 *   Exponential fit (one material, standard washer face): km = E d A exp(B d / l), with A and B typed.
 *   The shared stiffness functions live in assets/js/shared/fasteners/joint-stiffness.js.
 */

'use strict';

import { resolveBolt } from '../../../assets/js/shared/fasteners/joint-core.js';
import { threadAreas, standardThreadLength, FORMS } from '../../../assets/js/shared/fasteners/thread-data.js';
import * as js from '../../../assets/js/shared/fasteners/joint-stiffness.js';
import { toBase, fromBase } from '../../../assets/js/shared/fasteners/units.js';

export const JOINT_TYPES = Object.freeze({ THROUGH: 'through', CAP: 'cap' });

/** Engineering limits used for warnings and validation (assumptions of the simulator, not a code). */
export const LIMITS = Object.freeze({
    maxLayers: 6,
    washerFaceRatio: 1.5,       // dw = 1.5 d for a standard hex head or nut
    nutRatio: 0.8,              // rough nut thickness / d, to check the length of a through bolt
    capEngagementRatio: 1.5,    // a cap screw needs L > h + 1.5 d
    fitRatioMin: 0.1,           // exponential fit: d / l range of the data it was fitted to
    fitRatioMax: 1.9
});

const TAN_ALPHA = Math.tan((js.ALPHA_DEG * Math.PI) / 180);
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isPos = (v) => isNum(v) && v > 0;
const SAME_E = 1e-9;

// -----------------------------------------------------------------------------
// GRIP
// -----------------------------------------------------------------------------

/**
 * Grip of the joint from its layers.
 * @param {string} type  JOINT_TYPES
 * @param {Array<{t:number}>} layers  head side first
 * @param {number} d bolt diameter
 * @returns {{grip:number, h:number, t2:number}}  h = layers above the last (cap screw), t2 = the last layer
 */
export function gripOf(type, layers, d) {
    if (type === JOINT_TYPES.CAP) {
        const h = layers.slice(0, -1).reduce((s, L) => s + L.t, 0);
        const t2 = layers[layers.length - 1].t;
        return { grip: h + (t2 < d ? t2 / 2 : d / 2), h, t2 };
    }
    return { grip: layers.reduce((s, L) => s + L.t, 0), h: NaN, t2: NaN };
}

// -----------------------------------------------------------------------------
// MEMBER STIFFNESS: frusta tagged by layer and side
// -----------------------------------------------------------------------------

/**
 * The same frusta as joint-stiffness.js memberStiffness(), but each one is tagged with the layer it
 * belongs to, the side of the cone it is on and the depth range it covers (for the table and the drawing).
 * @returns {{frusta:Array<{layer:number, side:'head'|'nut', E:number, D:number, t:number, k:number, z1:number, z2:number}>, km:number}}
 */
export function memberFrusta(layers, d, dw, grip) {
    const placed = [];
    let z = 0;
    layers.forEach((L, i) => {
        const t = Math.min(L.t, grip - z);
        if (!(t > 0)) return;
        placed.push({ i, a: z, b: z + t, E: L.E });
        z += t;
    });
    const half = grip / 2;
    const frusta = [];
    for (const { i, a, b, E } of placed) {
        if (a < half) {
            const t = Math.min(b, half) - a;
            const D = dw + 2 * a * TAN_ALPHA;
            frusta.push({ layer: i, side: 'head', E, D, t, k: js.frustumStiffness(E, d, D, t), z1: a, z2: a + t });
        }
        if (b > half) {
            const t = b - Math.max(a, half);
            const D = dw + 2 * (grip - b) * TAN_ALPHA;
            frusta.push({ layer: i, side: 'nut', E, D, t, k: js.frustumStiffness(E, d, D, t), z1: b - t, z2: b });
        }
    }
    const km = 1 / frusta.reduce((s, f) => s + 1 / f.k, 0);
    return { frusta, km };
}

/** Radius of the pressure cone at depth z (0 = head face), for the drawing. */
export function coneDiameterAt(z, dw, grip) {
    return dw + 2 * Math.min(z, grip - z) * TAN_ALPHA;
}

// -----------------------------------------------------------------------------
// MAIN SOLVER
// -----------------------------------------------------------------------------

/**
 * @param {Object} spec  (base units; NaN = blank)
 * @param {Object} spec.bolt   shared bolt-size spec (resolveBolt)
 * @param {Object} spec.geometry
 * @param {string} spec.geometry.type    JOINT_TYPES
 * @param {number} spec.geometry.L       bolt length (under the head)
 * @param {boolean} spec.geometry.LTAuto standard thread length
 * @param {number} spec.geometry.LT      thread length when typed
 * @param {number} spec.geometry.Eb      bolt modulus
 * @param {number} spec.geometry.dw      washer-face diameter (NaN = 1.5 d)
 * @param {Array<{t:number,E:number}>} spec.geometry.layers  head side first
 * @param {number} spec.geometry.A       exponential-fit constant (NaN = not used)
 * @param {number} spec.geometry.B       exponential-fit constant (NaN = not used)
 * @returns {{ok:boolean, errors:Array, warnings:Array, r:Object|null}}
 */
export function solveStiffness(spec) {
    const errors = [];
    const warnings = [];
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });

    // The bolt class does not matter for the stiffness: a dummy proof strength lets the shared resolver run.
    const rb = resolveBolt({ bolt: spec.bolt, grade: { mode: 'manual', Sp: 1, Sut: NaN } });
    rb.warnings.filter(w => w.field !== 'grade' && w.field !== 'Sp').forEach(w => warnings.push(w));
    rb.errors.filter(e => e.field !== 'grade' && e.field !== 'Sp').forEach(e => errors.push(e));

    const g = spec.geometry;
    const cap = g.type === JOINT_TYPES.CAP;
    const layers = g.layers || [];

    if (!isPos(g.L)) err('L', 'Enter the bolt length, measured under the head.');
    if (!isPos(g.Eb)) err('eb', 'Enter the modulus of the bolt.');
    if (!g.LTAuto && !isPos(g.LT)) err('lt', 'Enter the thread length, or use the standard one.');
    if (layers.length < 1) err('layers', 'Add at least one layer.');
    if (layers.length > LIMITS.maxLayers) err('layers', `Use at most ${LIMITS.maxLayers} layers.`);
    layers.forEach((L, i) => {
        if (!isPos(L.t)) err(`layer-t-${i}`, `Enter the thickness of layer ${i + 1}.`);
        if (!isPos(L.E)) err(`layer-E-${i}`, `Enter the modulus of layer ${i + 1}.`);
    });
    if (cap && layers.length < 2) err('layers', 'A cap screw needs the member it is threaded into as the last layer, and at least one clamped plate above it.');
    const hasA = isPos(g.A), hasB = isPos(g.B);
    if (hasA !== hasB && (isNum(g.A) || isNum(g.B))) err(hasA ? 'fitB' : 'fitA', 'Enter both exponential-fit constants A and B, or leave both empty.');
    if (isNum(g.dw) && g.dw <= 0) err('dw', 'The washer-face diameter must be positive.');

    if (errors.length) return { ok: false, errors, warnings, r: null };

    const { d, p, form, At } = rb.b;
    const dw = isPos(g.dw) ? g.dw : LIMITS.washerFaceRatio * d;
    if (dw <= d) { err('dw', 'The washer-face diameter must be larger than the bolt diameter.'); return { ok: false, errors, warnings, r: null }; }

    const { grip, h, t2 } = gripOf(g.type, layers, d);
    const LT = g.LTAuto ? standardThreadLength(form, d, g.L) : g.LT;
    if (!cap && g.L <= grip) err('L', 'The bolt is shorter than the grip. Use a longer bolt.');
    if (cap && g.L <= h) err('L', 'The screw is shorter than the plates it clamps.');
    if (errors.length) return { ok: false, errors, warnings, r: null };

    // Length checks (warnings)
    if (cap) {
        if (g.L <= h + LIMITS.capEngagementRatio * d) warn('L', 'The cap screw is short: its length should exceed the clamped plates plus 1.5 d of engagement.');
        else if (g.L > h + t2) warn('L', 'The cap screw is longer than the stack: it would come out of the member it is threaded into.');
    } else if (g.L < grip + LIMITS.nutRatio * d) {
        warn('L', 'The bolt may be too short: its length should cover the grip plus the nut.');
    }

    // Bolt
    const bolt = js.boltStiffness({ d, At, E: g.Eb, L: g.L, LT, grip });
    // Members
    const mem = memberFrusta(layers, d, dw, grip);
    const shared = js.memberStiffness(layers, d, dw, grip);           // same value, from the shared module
    const km = shared.km;
    const C = js.jointConstant(bolt.kb, km);

    // Exponential fit: one material over the grip, and A and B typed
    const inGrip = layers.filter((L, i) => mem.frusta.some(f => f.layer === i));
    const E0 = inGrip[0].E;
    const oneMaterial = inGrip.every(L => Math.abs(L.E / E0 - 1) < SAME_E);
    let kmExp = NaN, CExp = NaN, diffPct = NaN;
    const ratio = d / grip;
    if (hasA && hasB) {
        if (!oneMaterial) {
            warn('fitA', 'The exponential fit assumes one material, so it is not computed: the layers have different moduli.');
        } else {
            kmExp = js.memberStiffnessExp(E0, d, grip, g.A, g.B);
            CExp = js.jointConstant(bolt.kb, kmExp);
            diffPct = 100 * (kmExp / km - 1);
            if (ratio < LIMITS.fitRatioMin || ratio > LIMITS.fitRatioMax) {
                warn('fitA', `The exponential fit was obtained for d/l between ${LIMITS.fitRatioMin} and ${LIMITS.fitRatioMax}; this joint has d/l = ${ratio.toFixed(2)}.`);
            }
        }
    }

    return {
        ok: true, errors, warnings,
        r: {
            type: g.type, bolt: rb.b, d, p, form, At, Ad: bolt.Ad,
            grip, h, t2, L: g.L, LT, ld: bolt.ld, lt: bolt.lt, dw,
            kb: bolt.kb, km, kmFrusta: km, kmExp, diffPct, C, CExp, oneMaterial,
            frusta: mem.frusta, layers: layers.map(L => ({ ...L })), ratio,
            shank: bolt.ld / grip                              // fraction of the grip that is unthreaded shank
        }
    };
}

// -----------------------------------------------------------------------------
// SWEEP: stiffness against the grip
// -----------------------------------------------------------------------------

/**
 * Stiffnesses for a range of grips, made by scaling the thickness of every layer together. The bolt keeps the
 * same proportion of unthreaded shank and thread inside the grip as in the solved joint.
 * @param {Object} spec     the same spec as solveStiffness
 * @param {Object} r        the result of solveStiffness
 * @param {number[]} scales thickness factors (1 = the joint as it is)
 * @returns {{x:number[], grip:number[], kb:number[], km:number[], kmExp:number[], C:number[], CExp:number[]}}  x = grip / d
 */
export function sweepGrip(spec, r, scales) {
    const out = { x: [], grip: [], kb: [], km: [], kmExp: [], C: [], CExp: [] };
    const g = spec.geometry;
    const Ad = r.Ad, At = r.At;
    scales.forEach(s => {
        const layers = g.layers.map(L => ({ t: L.t * s, E: L.E }));
        const { grip } = gripOf(g.type, layers, r.d);
        const km = js.memberStiffness(layers, r.d, r.dw, grip).km;
        const kb = g.Eb / (grip * (r.shank / Ad + (1 - r.shank) / At));
        let kmExp = NaN;
        if (isPos(g.A) && isPos(g.B) && r.oneMaterial) kmExp = js.memberStiffnessExp(layers[0].E, r.d, grip, g.A, g.B);
        out.x.push(grip / r.d);
        out.grip.push(grip);
        out.kb.push(kb);
        out.km.push(km);
        out.kmExp.push(kmExp);
        out.C.push(js.jointConstant(kb, km));
        out.CExp.push(isNum(kmExp) ? js.jointConstant(kb, kmExp) : NaN);
    });
    return out;
}

// -----------------------------------------------------------------------------
// VALIDATION SUITE
// -----------------------------------------------------------------------------

/**
 * Self-contained test suite. Run it from the browser by opening the page with #selftest.
 * The reference cases use US units converted to the base units (mm, N, MPa).
 */
export function runValidationSuite() {
    function check(name, expected, actual, relTol = 1e-9, absTol = 1e-12) {
        const delta = Math.abs(actual - expected);
        const tol = Math.max(absTol, relTol * Math.abs(expected));
        return { name, pass: delta <= tol, expected, actual, delta };
    }
    const flag = (name, pass, expected, actual) => ({ name, pass, expected, actual, delta: 0 });
    const tests = [];

    const IN = 25.4;
    const MPSI = 6894.757293168;                     // MPa per Mpsi
    const MLBF_IN = 175126.8353;                     // N/mm per Mlbf/in
    const toMlbf = (k) => k / MLBF_IN;
    const E_STEEL = 30 * MPSI, E_CI14 = 14 * MPSI, E_CI145 = 14.5 * MPSI, E_CI16 = 16 * MPSI;
    const unf = (id) => ({ mode: 'preset', series: 'unf', sizeId: id, At: NaN });
    const unc = (id) => ({ mode: 'preset', series: 'unc', sizeId: id, At: NaN });
    const geo = (o) => ({ type: 'through', L: NaN, LTAuto: true, LT: NaN, Eb: E_STEEL, dw: NaN, layers: [], A: NaN, B: NaN, ...o });
    const solve = (bolt, geometry) => solveStiffness({ bolt, geometry });

    // --- T1: the frustum formula against a numerical integration of the cone ---------------------------
    {
        const cases = [[200000, 10, 15, 8], [70000, 12, 18, 20], [100000, 5, 7.5, 3], [206842, 16, 24, 30]];
        cases.forEach(([E, d, D, t], i) => {
            // k = 1 / integral( dx / (E A(x)) ), A(x) = pi/4 [ (D + 2 x tan a)^2 - d^2 ]   (Simpson, 4000 steps)
            const n = 4000, hstep = t / n;
            const f = (x) => 1 / (E * (Math.PI / 4) * (Math.pow(D + 2 * x * TAN_ALPHA, 2) - d * d));
            let s = f(0) + f(t);
            for (let j = 1; j < n; j++) s += f(j * hstep) * (j % 2 ? 4 : 2);
            const integral = (s * hstep) / 3;
            tests.push(check(`T1.${i + 1}: frustum stiffness = 1 / integral of the cone`, 1 / integral, js.frustumStiffness(E, d, D, t), 1e-7));
        });
    }

    // --- T2: member stiffness properties -------------------------------------------------------------------
    {
        const d = 12, dw = 18, E = 206000;
        const one = js.memberStiffness([{ t: 30, E }], d, dw, 30).km;
        const split = js.memberStiffness([{ t: 10, E }, { t: 20, E }], d, dw, 30).km;
        const split3 = js.memberStiffness([{ t: 5, E }, { t: 5, E }, { t: 12, E }, { t: 8, E }], d, dw, 30).km;
        tests.push(check('T2a: splitting one layer in two of the same modulus does not change km', one, split, 1e-12));
        tests.push(check('T2b: splitting it in four does not change km', one, split3, 1e-12));
        const half = js.frustumStiffness(E, d, dw, 15);
        tests.push(check('T2c: one material, two mirrored cones: km = k(half)/2', half / 2, one, 1e-12));
        const closed = (Math.PI * E * d * TAN_ALPHA) / (2 * Math.log(((30 * TAN_ALPHA + dw - d) * (dw + d)) / ((30 * TAN_ALPHA + dw + d) * (dw - d))));
        tests.push(check('T2d: one material: km = pi E d tan(a) / (2 ln(...)) with the grip', closed, one, 1e-12));
        const dd = 12, l = 30;
        const simple = (0.5774 * Math.PI * E * dd) / (2 * Math.log(5 * (0.5774 * l + 0.5 * dd) / (0.5774 * l + 2.5 * dd)));
        tests.push(check('T2e: with dw = 1.5 d the simplified form agrees (0.5774 approximates tan 30)', simple, js.memberStiffness([{ t: l, E }], dd, 1.5 * dd, l).km, 5e-4));
        const k1 = js.memberStiffness([{ t: 20, E: 100000 }], 10, 15, 20).km / (100000 * 10);
        const k2 = js.memberStiffness([{ t: 20, E: 200000 }], 10, 15, 20).km / (200000 * 10);
        tests.push(check('T2f: km / (E d) does not depend on E', k1, k2, 1e-12));
        const k3 = js.memberStiffness([{ t: 40, E: 100000 }], 20, 30, 40).km / (100000 * 20);
        tests.push(check('T2g: km / (E d) depends only on d/l (scale invariance)', k1, k3, 1e-12));
        const soft = js.memberStiffness([{ t: 15, E }, { t: 15, E: E / 10 }], d, dw, 30).km;
        tests.push(flag('T2h: a soft layer lowers km', soft < one, true, soft));
        tests.push(flag('T2i: a longer grip gives a lower km', js.memberStiffness([{ t: 40, E }], d, dw, 40).km < one, true, ''));
    }

    // --- T3: grip and bolt stiffness (hand checks) ---------------------------------------------------------------
    {
        const d = 10, At = 58, Ad = Math.PI * 100 / 4, E = 205000;
        const a = js.boltStiffness({ d, At, E, L: 60, LT: 26, grip: 30 });      // ld = 34 > grip: all shank
        tests.push(check('T3a: a grip inside the shank: kb = Ad E / l', Ad * E / 30, a.kb, 1e-12));
        tests.push(check('T3b: ... with ld = grip and lt = 0', 0, a.lt, 0, 1e-12));
        const b = js.boltStiffness({ d, At, E, L: 40, LT: 40, grip: 30 });      // all thread
        tests.push(check('T3c: a grip all in the thread: kb = At E / l', At * E / 30, b.kb, 1e-12));
        const c = js.boltStiffness({ d, At, E, L: 50, LT: 26, grip: 36 });      // ld = 24, lt = 12
        tests.push(check('T3d: shank and thread in series: kb = Ad At E / (Ad lt + At ld)', Ad * At * E / (Ad * 12 + At * 24), c.kb, 1e-12));
        const g1 = gripOf('through', [{ t: 10 }, { t: 25 }, { t: 5 }], 10);
        tests.push(check('T3e: through bolt: grip = sum of the layers', 40, g1.grip, 1e-12));
        const g2 = gripOf('cap', [{ t: 12 }, { t: 5 }, { t: 6 }], 10);          // t2 = 6 < d: h + t2/2
        tests.push(check('T3f: cap screw with t2 < d: grip = h + t2/2', 17 + 3, g2.grip, 1e-12));
        tests.push(check('T3g: ... and h is the layers above the last', 17, g2.h, 1e-12));
        const g3 = gripOf('cap', [{ t: 12 }, { t: 20 }], 10);                   // t2 = 20 >= d: h + d/2
        tests.push(check('T3h: cap screw with t2 >= d: grip = h + d/2', 12 + 5, g3.grip, 1e-12));
        tests.push(check('T3i: the joint constant is kb / (kb + km)', 0.25, js.jointConstant(1, 3), 1e-12));
    }

    // --- T4: reference cases (US units) ---------------------------------------------------------------------------
    {
        // Reference case 1: 1/2-20 UNF x 1.5 in, standard washer 0.095 under the head, steel plate 0.5 in over a gray-iron plate 0.75 in.
        const r1 = solve(unf('1/2-20'), geo({ L: 1.5 * IN, layers: [{ t: 0.095 * IN, E: E_STEEL }, { t: 0.5 * IN, E: E_STEEL }, { t: 0.75 * IN, E: E_CI145 }] }));
        tests.push(flag('T4.1a: reference case 1 solves', r1.ok, true, r1.ok));
        tests.push(check('T4.1b: grip = 0.095 + 0.5 + 0.75 = 1.345 in', 1.345 * IN, r1.r.grip, 1e-12));
        tests.push(check('T4.1c: standard thread length = 2d + 1/4 = 1.25 in', 1.25 * IN, r1.r.LT, 1e-12));
        tests.push(check('T4.1d: members of steel over gray iron: km = 9.378 Mlbf/in', 9.378, toMlbf(r1.r.km), 5e-4));
        tests.push(check('T4.1e: bolt: kb = 3.69 Mlbf/in', 3.69, toMlbf(r1.r.kb), 2e-3));
        // Reference case 2: the same joint, all steel
        const r2 = solve(unf('1/2-20'), geo({ L: 1.5 * IN, layers: [{ t: 1.345 * IN, E: E_STEEL }], A: 0.78715, B: 0.62873 }));
        tests.push(check('T4.2a: all steel, frusta: km = 14.64 Mlbf/in', 14.64, toMlbf(r2.r.km), 5e-4));
        tests.push(check('T4.2b: all steel, exponential fit: km = 14.92 Mlbf/in', 14.92, toMlbf(r2.r.kmExp), 5e-4));
        tests.push(check('T4.2c: the fit is within 2% of the frusta', 1.9, r2.r.diffPct, 0, 1.0));
        tests.push(check('T4.2d: C = kb / (kb + km) with the frusta', js.jointConstant(r2.r.kb, r2.r.km), r2.r.C, 1e-12));
        // Reference case 3: 5/8-11 UNC x 2.25 in, gray iron 14 Mpsi, grip 1.5 in
        const r3 = solve(unc('5/8-11'), geo({ L: 2.25 * IN, layers: [{ t: 1.5 * IN, E: E_CI14 }], A: 0.77871, B: 0.61616 }));
        tests.push(check('T4.3a: thread length 1.5 in, unthreaded length in the grip 0.75 in', 0.75 * IN, r3.r.ld, 1e-12));
        tests.push(check('T4.3b: kb = 5.21 Mlbf/in', 5.21, toMlbf(r3.r.kb), 2e-3));
        tests.push(check('T4.3c: km = 8.95 Mlbf/in', 8.95, toMlbf(r3.r.km), 5e-4));
        tests.push(check('T4.3d: km with the exponential fit = 8.81 Mlbf/in', 8.81, toMlbf(r3.r.kmExp), 5e-4));
        tests.push(check('T4.3e: C = 0.368', 0.368, r3.r.C, 2e-3));
        // Reference case 4: cap screw 5/8-11 UNC, washer 1/16, steel 5/8, gray iron 16 Mpsi 5/8 (fully threaded in the grip)
        const r4 = solve(unc('5/8-11'), geo({ type: 'cap', L: 1.25 * IN, layers: [{ t: 0.0625 * IN, E: E_STEEL }, { t: 0.625 * IN, E: E_STEEL }, { t: 0.625 * IN, E: E_CI16 }] }));
        tests.push(check('T4.4a: cap screw: grip = h + d/2 = 1 in', 1 * IN, r4.r.grip, 1e-12));
        tests.push(check('T4.4b: cap screw: km = 17.40 Mlbf/in', 17.40, toMlbf(r4.r.km), 5e-4));
        tests.push(check('T4.4c: cap screw: kb = At E / l = 6.78 Mlbf/in', 6.78, toMlbf(r4.r.kb), 2e-3));
        tests.push(check('T4.4d: cap screw: C = 0.280', 0.280, r4.r.C, 2e-3));
        tests.push(flag('T4.4e: the frusta are cut at the steel/iron interface', r4.r.frusta.some(f => f.layer === 2) && r4.r.frusta.some(f => f.layer === 0), true, r4.r.frusta.length));
        tests.push(check('T4.4f: the frusta are in series: 1/km = sum 1/k', 1 / r4.r.frusta.reduce((s, f) => s + 1 / f.k, 0), r4.r.km, 1e-12));
        // Reference cases 5 to 7: steel members clamped by a 1/2-13 UNC steel bolt, grips of 2, 3 and 4 in (length = grip + 1/2 in)
        [[2, 2.57, 12.69, 0.168], [3, 1.79, 11.33, 0.136], [4, 1.37, 10.63, 0.114]].forEach(([l, kb, km, C], i) => {
            const rr = solve(unc('1/2-13'), geo({ L: (l + 0.5) * IN, layers: [{ t: l * IN, E: E_STEEL }] }));
            tests.push(check(`T4.${5 + i}a: grip ${l} in: kb = ${kb} Mlbf/in`, kb, toMlbf(rr.r.kb), 3e-3));
            tests.push(check(`T4.${5 + i}b: grip ${l} in: km = ${km} Mlbf/in`, km, toMlbf(rr.r.km), 3e-3));
            tests.push(check(`T4.${5 + i}c: grip ${l} in: C = ${C}`, C, rr.r.C, 1e-2));
        });
    }

    // --- T5: the tagged frusta and the shared function -----------------------------------------------------------------
    {
        const layers = [{ t: 4, E: 206000 }, { t: 12, E: 206000 }, { t: 20, E: 71000 }, { t: 9, E: 110000 }];
        const d = 12, dw = 18, grip = 45;
        const tagged = memberFrusta(layers, d, dw, grip);
        const shared = js.memberStiffness(layers, d, dw, grip);
        tests.push(check('T5a: the tagged frusta give the km of the shared module', shared.km, tagged.km, 1e-12));
        tests.push(flag('T5b: same number of frusta', tagged.frusta.length === shared.frusta.length, shared.frusta.length, tagged.frusta.length));
        tests.push(check('T5c: the frusta cover the whole grip', grip, tagged.frusta.reduce((s, f) => s + f.t, 0), 1e-12));
        tests.push(flag('T5d: a frustum at the mid-plane has both sides', tagged.frusta.some(f => f.side === 'head') && tagged.frusta.some(f => f.side === 'nut'), true, ''));
        tests.push(check('T5e: the small end of the first frustum is the washer face', dw, tagged.frusta[0].D, 1e-12));
        tests.push(check('T5f: the cone is widest at the mid-plane', dw + 2 * (grip / 2) * TAN_ALPHA, coneDiameterAt(grip / 2, dw, grip), 1e-12));
    }

    // --- T6: standard thread length and validation ---------------------------------------------------------------------
    {
        const m = solve({ mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ L: 80, layers: [{ t: 40, E: 206000 }], Eb: 206000 }));
        tests.push(check('T6a: metric thread length for L <= 125 is 2d + 6 = 30 mm', 30, m.r.LT, 1e-12));
        const m2 = solve({ mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ L: 150, layers: [{ t: 100, E: 206000 }], Eb: 206000 }));
        tests.push(check('T6b: metric thread length for 125 < L <= 200 is 2d + 12 = 36 mm', 36, m2.r.LT, 1e-12));
        const m3 = solve({ mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ L: 80, LTAuto: false, LT: 25, layers: [{ t: 40, E: 206000 }], Eb: 206000 }));
        tests.push(check('T6c: a typed thread length is used', 25, m3.r.LT, 1e-12));
        const base = { L: 80, layers: [{ t: 40, E: 206000 }], Eb: 206000 };
        const bad = (g, b) => solve(b || { mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ ...base, ...g }));
        const has = (res, f) => !res.ok && res.errors.some(e => e.field === f);
        tests.push(flag('T6d: no layers is an error', has(bad({ layers: [] }), 'layers'), true, ''));
        tests.push(flag('T6e: a zero thickness is an error', has(bad({ layers: [{ t: 0, E: 206000 }] }), 'layer-t-0'), true, ''));
        tests.push(flag('T6f: a blank modulus is an error', has(bad({ layers: [{ t: 10, E: NaN }] }), 'layer-E-0'), true, ''));
        tests.push(flag('T6g: a through bolt shorter than the grip is an error', has(bad({ L: 30 }), 'L'), true, ''));
        tests.push(flag('T6h: a cap screw with one layer is an error', has(bad({ type: 'cap' }), 'layers'), true, ''));
        tests.push(flag('T6i: a washer face not larger than the bolt is an error', has(bad({ dw: 10 }), 'dw'), true, ''));
        tests.push(flag('T6j: seven layers is an error', has(bad({ layers: Array.from({ length: 7 }, () => ({ t: 5, E: 206000 })) }), 'layers'), true, ''));
        tests.push(flag('T6k: a blank bolt modulus is an error', has(bad({ Eb: NaN }), 'eb'), true, ''));
        tests.push(flag('T6l: only one of A and B is an error', has(bad({ A: 0.78 }), 'fitB'), true, ''));
        tests.push(flag('T6m: a short bolt gives a warning', bad({ L: 42 }).warnings.some(w => w.field === 'L'), true, ''));
        tests.push(flag('T6n2: a cap screw longer than the stack gives a warning', solve({ mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ ...base, type: 'cap', layers: [{ t: 20, E: 206000 }, { t: 30, E: 206000 }], L: 80 })).warnings.some(w => w.field === 'L'), true, ''));
        tests.push(flag('T6n: a short cap screw gives a warning', solve({ mode: 'preset', series: 'metric-coarse', sizeId: 'M12', At: NaN }, geo({ ...base, type: 'cap', layers: [{ t: 20, E: 206000 }, { t: 30, E: 206000 }], L: 30 })).warnings.some(w => w.field === 'L'), true, ''));
        const mixed = bad({ layers: [{ t: 20, E: 206000 }, { t: 20, E: 71000 }], A: 0.78, B: 0.62 });
        tests.push(flag('T6o: different moduli with A and B: the fit is not computed, with a warning', mixed.ok && !isNum(mixed.r.kmExp) && mixed.warnings.some(w => w.field === 'fitA'), true, ''));
        const out = bad({ layers: [{ t: 3, E: 206000 }], L: 20, A: 0.78, B: 0.62 });
        tests.push(flag('T6p: d/l outside the range of the fit gives a warning', out.ok && out.warnings.some(w => w.field === 'fitA'), true, ''));
        tests.push(flag('T6q: without A and B there is no exponential result', !isNum(bad({}).r.kmExp), true, ''));
        tests.push(flag('T6r: 0 < C < 1', bad({}).r.C > 0 && bad({}).r.C < 1, true, bad({}).r.C));
        tests.push(flag('T6s: a longer grip gives a lower C', [2, 3, 4].map(l => solve(unc('1/2-13'), geo({ L: (l + 0.5) * IN, layers: [{ t: l * IN, E: E_STEEL }] })).r.C).every((c, i, a) => i === 0 || c < a[i - 1]), true, ''));
    }

    // --- T7: sweep ------------------------------------------------------------------------------------------------------------
    {
        const spec = { bolt: unf('1/2-20'), geometry: geo({ L: 1.5 * IN, layers: [{ t: 0.095 * IN, E: E_STEEL }, { t: 0.5 * IN, E: E_STEEL }, { t: 0.75 * IN, E: E_CI145 }], A: 0.78715, B: 0.62873 }) };
        const r = solveStiffness(spec).r;
        const sw = sweepGrip(spec, r, [0.5, 1, 2]);
        tests.push(check('T7a: the sweep at the current scale gives kb', r.kb, sw.kb[1], 1e-12));
        tests.push(check('T7b: ... km', r.km, sw.km[1], 1e-12));
        tests.push(check('T7c: ... C', r.C, sw.C[1], 1e-12));
        tests.push(check('T7d: x = grip / d', r.grip / r.d, sw.x[1], 1e-12));
        tests.push(check('T7e: kb is inversely proportional to the grip (same shank proportion)', sw.kb[1] / 2, sw.kb[2], 1e-12));
        tests.push(flag('T7f: km falls as the grip grows', sw.km[0] > sw.km[1] && sw.km[1] > sw.km[2], true, ''));
        tests.push(flag('T7g: the iron layer means no exponential curve', sw.kmExp.every(v => !isNum(v)), true, ''));
        const spec2 = { bolt: unf('1/2-20'), geometry: geo({ L: 1.5 * IN, layers: [{ t: 1.345 * IN, E: E_STEEL }], A: 0.78715, B: 0.62873 }) };
        const r2 = solveStiffness(spec2).r;
        const sw2 = sweepGrip(spec2, r2, [1]);
        tests.push(check('T7h: one material: the exponential curve gives the fit at the current scale', r2.kmExp, sw2.kmExp[0], 1e-12));
    }

    // --- T8: units -------------------------------------------------------------------------------------------------------------------
    ['SI', 'US'].forEach(sys => {
        tests.push(check(`T8: ${sys}/stiffness round trip`, 12.345, fromBase(sys, 'stiffness', toBase(sys, 'stiffness', 12.345)), 1e-12));
        tests.push(check(`T8: ${sys}/modulus round trip`, 30.5, fromBase(sys, 'modulus', toBase(sys, 'modulus', 30.5)), 1e-12));
    });
    tests.push(check('T8: 1 Mlbf/in = 175.127 MN/m', 175126.8353, toBase('US', 'stiffness', 1), 1e-6));

    const allPass = tests.every(t => t.pass);
    const nFail = tests.filter(t => !t.pass).length;
    const summary = allPass
        ? `\u2705 ALL ${tests.length} TESTS PASSED`
        : `\u274C FAIL: ${nFail}/${tests.length} failed`;
    return { allPass, tests, summary };
}

export default { JOINT_TYPES, LIMITS, gripOf, memberFrusta, coneDiameterAt, solveStiffness, sweepGrip, runValidationSuite };
