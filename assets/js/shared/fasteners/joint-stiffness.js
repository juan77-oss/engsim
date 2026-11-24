/**
 * joint-stiffness.js - Bolt and member stiffness for bolted joints
 * engsimapp.com
 *
 * Pure functions, unit-agnostic (use consistent units, e.g. mm, MPa, N/mm).
 *
 * THEORY NOTES:
 *   Bolt: the grip is made of an unthreaded part (area Ad = pi d^2/4) and a
 *   threaded part (area At) acting as springs in series:
 *       kb = E / ( ld/Ad + lt/At )         (ld, lt = lengths inside the grip)
 *   Members: the clamped material spreads the load in a hollow cone (half
 *   apex angle alpha = 30 deg). One frustum of thickness t and SMALL-end
 *   diameter D has the stiffness
 *       k = pi E d tan(alpha) / ln[ (t tan(alpha)*2 + D - d)(D + d) /
 *                                   ((2 t tan(alpha) + D + d)(D - d)) ]
 *   The joint is modelled as two mirrored cones that meet at the mid-plane of
 *   the grip; the cone diameter at each face is the washer-face diameter dw.
 *   Layers with different moduli split the cones into several frusta and the
 *   member stiffness is the series sum:  1/km = sum(1/ki).
 *   Exponential fit (same material, standard washer face):
 *       km = E d A exp(B d / l)         with A, B typed by the user.
 */

'use strict';

export const ALPHA_DEG = 30;
const TAN_ALPHA = Math.tan((ALPHA_DEG * Math.PI) / 180);

/** Stiffness of one conical frustum: thickness t, small-end diameter D, bolt diameter d. */
export function frustumStiffness(E, d, D, t) {
    const a = 2 * t * TAN_ALPHA;
    return (Math.PI * E * d * TAN_ALPHA) / Math.log(((a + D - d) * (D + d)) / ((a + D + d) * (D - d)));
}

/**
 * Member stiffness for a stack of layers (from the HEAD side down).
 * @param {Array<{t:number,E:number}>} layers  thickness and modulus, head side first
 * @param {number} d     bolt major diameter
 * @param {number} dw    washer-face diameter (cone diameter at the faces)
 * @param {number} grip  effective grip l; layers are truncated at this depth
 * @returns {{km:number, frusta:Array<{E:number,D:number,t:number,k:number}>}}
 */
export function memberStiffness(layers, d, dw, grip) {
    // Position each layer along the grip, truncating at `grip`.
    const placed = [];
    let z = 0;
    for (const L of layers) {
        const t = Math.min(L.t, grip - z);
        if (!(t > 0)) break;
        placed.push({ a: z, b: z + t, E: L.E });
        z += t;
    }
    const half = grip / 2;
    const frusta = [];
    for (const { a, b, E } of placed) {
        if (a < half) {                           // head-side cone: small end at depth a
            const t = Math.min(b, half) - a;
            const D = dw + 2 * a * TAN_ALPHA;
            frusta.push({ E, D, t, k: frustumStiffness(E, d, D, t) });
        }
        if (b > half) {                           // far-side cone: small end at depth b
            const t = b - Math.max(a, half);
            const D = dw + 2 * (grip - b) * TAN_ALPHA;
            frusta.push({ E, D, t, k: frustumStiffness(E, d, D, t) });
        }
    }
    const km = 1 / frusta.reduce((s, f) => s + 1 / f.k, 0);
    return { km, frusta };
}

/** Exponential-fit member stiffness: km = E d A exp(B d / l). */
export function memberStiffnessExp(E, d, grip, A, B) {
    return E * d * A * Math.exp((B * d) / grip);
}

/**
 * Bolt stiffness over the grip.
 * @param {{d:number, At:number, E:number, L:number, LT:number, grip:number}} p
 *   L = bolt length, LT = thread length (both measured from the head).
 */
export function boltStiffness({ d, At, E, L, LT, grip }) {
    const Ad = (Math.PI * d * d) / 4;
    const ld = Math.min(Math.max(L - LT, 0), grip);   // unthreaded length inside the grip
    const lt = grip - ld;                             // threaded length inside the grip
    return { kb: E / (ld / Ad + lt / At), ld, lt, Ad };
}

/** Joint stiffness constant C = kb / (kb + km). */
export function jointConstant(kb, km) {
    return kb / (kb + km);
}

export default { ALPHA_DEG, frustumStiffness, memberStiffness, memberStiffnessExp, boltStiffness, jointConstant };
