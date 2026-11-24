/**
 * @module plot
 * @description
 * Canvas renderers for the Bolted Joint Static Tension simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawJointDiagram(canvas, data)  force-deformation diagram: the bolt line
 *                                   (slope kb, to the right) and the member line
 *                                   (slope km, to the left), with the preload,
 *                                   the operating points under load and the proof load.
 *   drawJointSketch(canvas, data)   side view of the joint: clamp force fades and
 *                                   a gap opens when the joint separates.
 *   drawMessage(canvas, text)       placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers (base units, any
 * consistent unit works) and ready-formatted label strings.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, arrow, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';

export { drawMessage };

/* -- Force-deformation diagram --------------------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {number} d.kb  bolt stiffness
 * @param {number} d.km  member stiffness
 * @param {number} d.Fi  preload
 * @param {number} d.Fp  proof load
 * @param {number} d.Fb  bolt load at the explored load
 * @param {number} d.Fc  clamp force in the members at the explored load (>= 0)
 * @param {boolean} d.separated
 * @param {Object} d.text ready strings: Fi, Fp, Fb, Fc, CP, MP, bolt, members,
 *                        sep, xRight, xLeft, yAxis
 */
export function drawJointDiagram(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const padL = 14, padR = 14, top = 30, bottom = 92;
    const plotW = W - padL - padR;
    const plotH = H - top - bottom;
    const ymax = Math.max(d.Fp * 1.12, d.Fb * 1.1, d.Fi * 1.2);
    const extBolt = ymax / d.kb;                 // deformation reached by the bolt at ymax
    const extMember = ymax / d.km;               // ... and by the members
    const total = extBolt + extMember;
    const sx = plotW / total;                    // px per unit of deformation
    const x0 = padL + extMember * sx;            // origin (zero deformation)
    const y0 = top + plotH;                      // zero force
    const X = {
        bolt: (F) => x0 + (F / d.kb) * sx,
        member: (F) => x0 - (F / d.km) * sx
    };
    const Y = (F) => y0 - (F / ymax) * plotH;

    // Axes
    ctx.strokeStyle = THEME.faint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y0); ctx.lineTo(W - padR, y0);
    ctx.moveTo(x0, y0); ctx.lineTo(x0, top - 6);
    ctx.stroke();
    label(ctx, d.text.yAxis, x0 + 6, top - 12, { color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.xRight, W - padR, y0 + 14, { align: 'right', color: THEME.bolt, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.xLeft, padL, y0 + 14, { color: THEME.member, font: THEME.fontSmall, bg: false });

    // Stiffness lines, with their names low on the lines (away from the crowded top)
    ctx.lineWidth = 2;
    ctx.strokeStyle = THEME.bolt;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(X.bolt(ymax), Y(ymax)); ctx.stroke();
    ctx.strokeStyle = THEME.member;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(X.member(ymax), Y(ymax)); ctx.stroke();
    label(ctx, d.text.bolt, X.bolt(ymax * 0.2) + 8, Y(ymax * 0.2), { color: THEME.bolt, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.members, X.member(ymax * 0.2) - 8, Y(ymax * 0.2), { align: 'right', color: THEME.member, font: THEME.fontSmall, bg: false });

    // Proof load
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = THEME.proof;
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(padL, Y(d.Fp)); ctx.lineTo(W - padR, Y(d.Fp)); ctx.stroke();
    label(ctx, d.text.Fp, x0 + 8, Y(d.Fp) - 10, { color: THEME.proof, font: THEME.fontSmall, bg: false });

    // Preload
    ctx.strokeStyle = THEME.muted;
    ctx.beginPath(); ctx.moveTo(X.member(d.Fi), Y(d.Fi)); ctx.lineTo(X.bolt(d.Fi), Y(d.Fi)); ctx.stroke();
    ctx.setLineDash([]);
    label(ctx, d.text.Fi, x0 + 8, Y(d.Fi) + 11, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Share of the external load: thick segments from the preload to the operating points
    const xb = X.bolt(d.Fb), yb = Y(d.Fb);
    const xm = X.member(d.Fc), ym = Y(d.Fc);
    ctx.lineCap = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = THEME.bolt;
    ctx.beginPath(); ctx.moveTo(X.bolt(d.Fi), Y(d.Fi)); ctx.lineTo(xb, yb); ctx.stroke();
    ctx.strokeStyle = THEME.member;
    ctx.beginPath(); ctx.moveTo(X.member(d.Fi), Y(d.Fi)); ctx.lineTo(xm, ym); ctx.stroke();

    // Preload dots and operating points
    dot(ctx, X.bolt(d.Fi), Y(d.Fi), 3.5, THEME.muted);
    dot(ctx, X.member(d.Fi), Y(d.Fi), 3.5, THEME.muted);
    dot(ctx, xb, yb, 6, THEME.bolt, true);
    dot(ctx, xm, ym, 6, THEME.member, true);

    // How the load P is shared (vertical arrows next to the points; values are in the footer)
    if (d.Fb - d.Fi > 1e-9) {
        arrow(ctx, Math.min(W - padR - 6, xb + 14), Y(d.Fi), 0, yb - Y(d.Fi), THEME.bolt, 2);
    }
    if (!d.separated && d.Fi - d.Fc > 1e-9) {
        arrow(ctx, Math.max(padL + 6, xm - 14), Y(d.Fi), 0, ym - Y(d.Fi), THEME.member, 2);
    }

    // Short symbols at the operating points
    label(ctx, 'Fb', xb - 10, yb - 12, { align: 'right', color: THEME.bolt, font: THEME.fontBold, bg: false });
    label(ctx, 'Fc', xm + 10, ym + 12, { color: THEME.member, font: THEME.fontBold, bg: false });

    if (d.separated) {
        label(ctx, d.text.sep, x0, top + 6, { align: 'center', color: THEME.bad, font: THEME.fontBold });
    }

    // Footer: the numbers, in two columns under the axis (never overlap the lines)
    const f0 = y0 + 36, f1 = y0 + 54;
    label(ctx, d.text.Fc, padL, f0, { color: THEME.member, font: THEME.fontBold, bg: false });
    label(ctx, d.text.MP, padL, f1, { color: THEME.member, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.Fb, W - padR, f0, { align: 'right', color: THEME.bolt, font: THEME.fontBold, bg: false });
    label(ctx, d.text.CP, W - padR, f1, { align: 'right', color: THEME.bolt, font: THEME.fontSmall, bg: false });
}

function dot(ctx, x, y, r, color, ring = false) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (ring) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
    }
}

/* -- Joint sketch ------------------------------------------------------------ */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {number} d.clamp      clamp force fraction Fc/Fi (0 when separated)
 * @param {number} d.boltRatio  Fb/Fp (>= 1 means above the proof load)
 * @param {boolean} d.separated
 * @param {number} d.gap        0..1 how far the joint has opened
 * @param {number} d.pRatio     P/P0, sizes the external load arrows
 * @param {Object} d.text       ready strings: P, Fc, Fb, status
 */
export function drawJointSketch(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const cx = W / 2;
    const pw = Math.min(W * 0.66, 260);
    const ph = Math.min(H * 0.17, 40);
    const gapPx = d.separated ? 5 + 24 * Math.min(1, d.gap) : 0;
    const midY = H * 0.44;
    const topY = midY - ph - gapPx / 2;       // top edge of the upper plate
    const botY = midY + gapPx / 2;            // top edge of the lower plate
    const left = cx - pw / 2;

    // Plates: opacity follows the clamp force
    const alpha = 0.22 + 0.58 * Math.max(0, Math.min(1, d.clamp));
    [[topY, 'upper'], [botY, 'lower']].forEach(([y]) => {
        ctx.fillStyle = `rgba(100, 116, 139, ${alpha})`;
        ctx.fillRect(left, y, pw, ph);
        ctx.strokeStyle = THEME.steel;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(left, y, pw, ph);
    });

    // Bolt: shank, head (follows the upper plate) and nut (follows the lower plate)
    const sw = 12;
    const headH = 12, nutH = 14;
    const shankTop = topY - headH, shankBot = botY + ph + nutH;
    const t = Math.max(0, Math.min(1, (d.boltRatio - 0.85) / 0.2));        // blue -> red near proof
    const boltColor = mix([59, 130, 246], [248, 113, 113], t);
    ctx.fillStyle = boltColor;
    ctx.fillRect(cx - sw / 2, shankTop, sw, shankBot - shankTop);
    ctx.fillRect(cx - 19, topY - headH, 38, headH);
    ctx.fillRect(cx - 19, botY + ph, 38, nutH);

    // Gap
    if (d.separated) {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = THEME.bad;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(left - 8, midY); ctx.lineTo(left + pw + 8, midY);
        ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, 'gap', left + pw + 10, midY, { color: THEME.bad, font: THEME.fontSmall, bg: false });
    } else if (d.clamp > 0.02) {
        // Clamp pressure arrows at the interface
        const len = 8 + 14 * Math.min(1, d.clamp);
        [left + pw * 0.14, left + pw * 0.86].forEach(x => {
            arrow(ctx, x, midY - len, 0, len - 1, THEME.member, 2);
            arrow(ctx, x, midY + len, 0, -(len - 1), THEME.member, 2);
        });
    }

    // External load P: pulls the plates apart
    const aLen = Math.max(12, Math.min(38, 12 + 22 * Math.min(1.4, d.pRatio)));
    [left + 6, left + pw - 6].forEach(x => {
        arrow(ctx, x, topY, 0, -aLen, THEME.good, 2.4);
        arrow(ctx, x, botY + ph, 0, aLen, THEME.good, 2.4);
    });
    label(ctx, d.text.P, 12, 16, { color: THEME.good, font: THEME.fontBold, bg: false });

    // Readouts
    label(ctx, d.text.Fc, 12, H - 38, { color: THEME.member, font: THEME.fontBold, bg: false });
    label(ctx, d.text.Fb, 12, H - 18, { color: boltColor, font: THEME.fontBold, bg: false });
    label(ctx, d.text.status, W - 12, 16, {
        align: 'right', color: d.separated || d.boltRatio >= 1 ? THEME.bad : THEME.good, font: THEME.fontBold, bg: false
    });
}

function mix(a, b, t) {
    const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
