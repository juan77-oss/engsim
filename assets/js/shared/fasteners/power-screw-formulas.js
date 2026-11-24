/**
 * power-screw-formulas.js - Pure power-screw mechanics, shared by the
 * "power screw" simulators (torque, efficiency map, stress, buckling).
 * engsimapp.com
 *
 * No DOM, no UI, no side effects. Every function is unit-agnostic: pass a
 * consistent set of units (e.g. mm and N -> torque in N*mm).
 *
 * THEORY NOTES:
 *   - Unwrapping one thread turn gives a right triangle: base = pi*dm,
 *     height = lead l. The lead angle is tan(lambda) = l / (pi*dm).
 *   - Square thread: the normal load on the flank is parallel to the axis.
 *   - Acme / trapezoidal thread (thread angle 2*alpha = 29 deg): the wedge
 *     action multiplies the friction terms by sec(alpha). The effect of the
 *     lead angle on the wedge is neglected, so the Acme equations are an
 *     approximation that is best for small lead angles.
 *   - Every Acme result equals the square-thread result with the effective
 *     friction coefficient f' = f * sec(alpha).
 *   - Collar (thrust bearing) friction is a separate torque, concentrated
 *     at the collar friction diameter dc.
 */

'use strict';

/** Half of the Acme thread angle (2*alpha = 29 degrees). */
export const ACME_HALF_ANGLE_DEG = 14.5;

export function secAlpha(alpha) {
    return 1 / Math.cos(alpha);
}

/** Effective friction coefficient f' = f * sec(alpha) (alpha = 0 for square). */
export function effectiveFriction(f, alpha) {
    return f * secAlpha(alpha);
}

/** Friction angle phi, tan(phi) = f * sec(alpha). */
export function frictionAngle(f, alpha) {
    return Math.atan(effectiveFriction(f, alpha));
}

/**
 * Thread geometry for a square/Acme power screw.
 * dm = d - p/2 (mean diameter), dr = d - p (root diameter), l = n*p (lead).
 */
export function threadGeometry(d, p, n) {
    const dm = d - p / 2;
    const dr = d - p;
    const l = n * p;
    const tanLambda = l / (Math.PI * dm);
    return { dm, dr, l, tanLambda, lambda: Math.atan(tanLambda) };
}

/**
 * Inverse of the lead-angle relation: the pitch that gives a lead angle
 * lambda for a screw of major diameter d and n starts.
 *   tan(lambda) = n*p / (pi*(d - p/2))  ->  p = pi*d*tan(lambda) / (n + (pi/2)*tan(lambda))
 */
export function pitchFromLeadAngle(d, n, lambda) {
    const t = Math.tan(lambda);
    return (Math.PI * d * t) / (n + (Math.PI / 2) * t);
}

/** Thread-only torque to RAISE the load (turn the screw against the load). */
export function raiseTorqueThread(F, dm, l, f, alpha) {
    const fe = effectiveFriction(f, alpha);
    return (F * dm / 2) * (l + Math.PI * fe * dm) / (Math.PI * dm - fe * l);
}

/**
 * Thread-only torque to LOWER the load. Negative means the thread alone
 * cannot hold the load (it would turn by itself).
 */
export function lowerTorqueThread(F, dm, l, f, alpha) {
    const fe = effectiveFriction(f, alpha);
    return (F * dm / 2) * (Math.PI * fe * dm - l) / (Math.PI * dm + fe * l);
}

/** Thrust-collar friction torque, load concentrated at the friction diameter dc. */
export function collarTorque(F, fc, dc) {
    return F * fc * dc / 2;
}

/** Efficiency e = (torque with zero friction) / (actual torque) = F*l / (2*pi*T). */
export function efficiency(F, l, T) {
    return (F * l) / (2 * Math.PI * T);
}

/** Smallest thread friction coefficient that makes the thread self-locking. */
export function minFrictionForSelfLocking(lambda, alpha) {
    return Math.tan(lambda) * Math.cos(alpha);
}

/** Self-locking condition (thread alone): f * sec(alpha) >= tan(lambda). */
export function isSelfLocking(f, lambda, alpha) {
    return effectiveFriction(f, alpha) >= Math.tan(lambda) * (1 - 1e-12);
}

/** Tangential force at the mean radius that produces torque T: P = 2T/dm. */
export function tangentialForce(T, dm) {
    return (2 * T) / dm;
}

/**
 * Normal force on the thread flank (effective-friction model) when raising
 * or lowering. mode: 'raise' | 'lower'.
 */
export function normalForce(F, lambda, fe, mode) {
    const s = mode === 'raise' ? -1 : 1;
    return F / (Math.cos(lambda) + s * fe * Math.sin(lambda));
}

export default {
    ACME_HALF_ANGLE_DEG, secAlpha, effectiveFriction, frictionAngle, threadGeometry,
    pitchFromLeadAngle, raiseTorqueThread, lowerTorqueThread, collarTorque, efficiency,
    minFrictionForSelfLocking, isSelfLocking, tangentialForce, normalForce
};
