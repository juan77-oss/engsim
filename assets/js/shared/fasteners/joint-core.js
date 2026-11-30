/**
 * @module joint-core
 * @description
 * Shared physics for the bolted-joint simulators (static tension, fatigue, ...).
 * engsimapp.com
 *
 * resolveJoint(spec) turns the common inputs (bolt size, bolt class, preload,
 * joint stiffness) into the joint constants every joint calculation needs:
 *   At, Sp, Sut, Fp, Fi, kb, km, C.
 *
 * Units: BASE units of the fasteners family (mm, N, MPa, mm^2, N/mm).
 * No DOM, no UI, no side effects.
 *
 * THEORY NOTES:
 *   Proof load Fp = At*Sp. Preload Fi = 0.75 Fp (reusable) or 0.90 Fp (permanent).
 *   Joint constant C = kb / (kb + km). See joint-stiffness.js for kb and km.
 */

'use strict';

import { FORMS, threadAreas, standardThreadLength, sizesOf } from './thread-data.js';
import { gradeStrengths } from './bolt-grades.js';
import * as js from './joint-stiffness.js';

export const PRELOAD = Object.freeze({ REUSABLE: 'reusable', PERMANENT: 'permanent', MANUAL: 'manual' });
export const STIFFNESS = Object.freeze({ GEOMETRY: 'geometry', C: 'c', KBKM: 'kbkm' });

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


// -----------------------------------------------------------------------------
// RESOLVE THE COMMON JOINT INPUTS
// -----------------------------------------------------------------------------

/**
 * @param {Object} spec  (base units; NaN = missing)
 * @param {{mode:'preset'|'manual', series?:string, sizeId?:string, form?:string,
 *          d?:number, p?:number, At?:number}} spec.bolt   At = optional override
 * @param {{mode:'preset'|'manual', gradeId?:string, Sp?:number, Sut?:number}} spec.grade
 * @param {{mode:string, Fi?:number}} spec.preload
 * @param {{mode:string, C?:number, kb?:number, km?:number, geometry?:Object}} spec.stiffness
 * @returns {{ok:boolean, errors:Array, warnings:Array, j:Object|null}}
 */
/**
 * Resolve only the bolt size and class (no preload, no stiffness).
 * Same spec.bolt / spec.grade shape as resolveJoint.
 * @returns {{ok:boolean, errors:Array, warnings:Array, b:Object|null}}
 *   b = { d, p, form, At, Ar, Sp, Sut, Sy, gradeNote }
 */
export function resolveBolt(spec) {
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
    let Sp = NaN, Sut = NaN, Sy = NaN, strengths = null;
    if (spec.grade.mode === 'preset') {
        if (isNum(d)) {
            strengths = gradeStrengths(spec.grade.gradeId, d);
            if (!strengths) err('grade', 'Choose a bolt class.');
            else {
                Sp = strengths.Sp; Sut = strengths.Sut; Sy = strengths.Sy;
                if (!strengths.inRange) {
                    warn('grade', `This class is specified for sizes ${strengths.rangeText}; the bolt is outside that range. Check the proof strength.`);
                }
            }
        }
    } else {
        Sp = spec.grade.Sp;
        if (!isNum(Sp) || Sp <= 0) err('Sp', 'Enter a positive proof strength.');
        if (isNum(spec.grade.Sut) && spec.grade.Sut > 0) Sut = spec.grade.Sut;
    }

    if (errors.length) return { ok: false, errors, warnings, b: null };
    const Ar = threadAreas(form, d, p).Ar;
    return { ok: true, errors, warnings, b: { d, p, form, At, Ar, Sp, Sut, Sy, gradeNote: strengths ? (strengths.inRange ? strengths.rangeText : null) : null } };
}

export function resolveJoint(spec) {
    const rb = resolveBolt(spec);
    if (!rb.ok) return { ok: false, errors: rb.errors, warnings: rb.warnings, j: null };
    const errors = [];
    const warnings = rb.warnings.slice();
    const err = (field, message) => errors.push({ field, message });
    const warn = (field, message) => warnings.push({ field, message });
    const { d, p, form, At, Sp, Sut, Sy, gradeNote } = rb.b;

    // ---- 3. Proof load and preload -------------------------------------------
    const Fp = At * Sp;
    let Fi;
    if (spec.preload.mode === PRELOAD.MANUAL) {
        Fi = spec.preload.Fi;
        if (!isNum(Fi) || Fi <= 0) { err('Fi', 'Enter a positive preload.'); return { ok: false, errors, warnings, j: null }; }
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
    if (errors.length) return { ok: false, errors, warnings, j: null };

    if (Fi > Fp) warn('Fi', 'The preload is above the proof load: the bolt is tightened into its plastic range.');
    else if (Fi < THRESHOLDS.minPreloadRatio * Fp) {
        warn('Fi', 'The preload is below 60% of the proof load: the joint may loosen under cyclic loads or vibration.');
    }

    return {
        ok: true, errors, warnings,
        j: {
            d, p, form, At, Sp, Sut, Sy,
            gradeNote,
            Fp, Fi, sigma_i: Fi / At,
            stiffness: stiff, kb, km, C
        }
    };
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


/**
 * Load sharing of one bolt at an external load P (base units).
 * Needs C and Fi. The joint separates when P exceeds P0 = Fi / (1 - C); from
 * then on the bolt carries the whole load (Fb = P) and the members carry none.
 * @returns {{P0:number, separated:boolean, Fb:number, Fm:number, Fc:number}}
 *   Fm = signed member load (negative = compression); Fc = clamp force left (>= 0)
 */
export function loadSharing(C, Fi, P) {
    const P0 = Fi / (1 - C);
    const separated = P > P0;
    const Fb = separated ? P : C * P + Fi;
    const Fm = separated ? 0 : (1 - C) * P - Fi;
    return { P0, separated, Fb, Fm, Fc: Math.max(0, -Fm) };
}

export default { PRELOAD, STIFFNESS, THRESHOLDS, resolveBolt, resolveJoint, loadSharing };
