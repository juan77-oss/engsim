/**
 * @module plot
 * @description
 * Canvas renderers for the Self-locking & Efficiency Map simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawMap(canvas, data)     efficiency of the thread over the plane lead angle - friction, with the self-locking region.
 *   drawCurves(canvas, data)  efficiency against the lead angle for several friction coefficients.
 *   drawMessage(canvas, text) placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers and ready-formatted strings.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';
import { COLORS } from './constants.js';

export { drawMessage };

/** Color of an efficiency (0..1): dark blue, sky, green, yellow, orange. */
const STOPS = [[0, [15, 23, 42]], [0.2, [30, 58, 138]], [0.4, [14, 165, 233]], [0.6, [34, 197, 94]], [0.8, [250, 204, 21]], [1, [249, 115, 22]]];
export function heat(e) {
    const v = Math.min(1, Math.max(0, e));
    for (let i = 1; i < STOPS.length; i++) {
        if (v <= STOPS[i][0]) {
            const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
            const k = (v - a) / (b - a);
            return `rgb(${Math.round(ca[0] + (cb[0] - ca[0]) * k)}, ${Math.round(ca[1] + (cb[1] - ca[1]) * k)}, ${Math.round(ca[2] + (cb[2] - ca[2]) * k)})`;
        }
    }
    return 'rgb(249, 115, 22)';
}

/* =============================================================================
   MAP
   ============================================================================= */

/**
 * @param {Object} d
 * @param {{nx:number, ny:number, lambdaMax:number, fMax:number, values:Float64Array}} d.map
 * @param {{lambdaDeg:number, f:number}[]} d.border   the curve f = tan(lambda) cos(alpha)
 * @param {{lambdaDeg:number, f:number}[]} d.ridge    the best lead angle for each friction coefficient
 * @param {{lambdaDeg:number, f:number}} d.now        this screw
 * @param {Object} d.text   ready strings: xLabel, yLabel, lock, best, now, bar
 */
export function drawMap(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const padL = 46, padR = 14, padT = 20, padB = 78;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const { nx, ny, lambdaMax, fMax, values } = d.map;
    const X = (deg) => x0 + (deg / lambdaMax) * (x1 - x0);
    const Y = (f) => y1 - (f / fMax) * (y1 - y0);

    // Heat map
    const cw = (x1 - x0) / nx, ch = (y1 - y0) / ny;
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            ctx.fillStyle = heat(values[j * nx + i]);
            ctx.fillRect(x0 + i * cw, y1 - (j + 1) * ch, cw + 0.6, ch + 0.6);
        }
    }

    // Self-locking region: above the border curve
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    d.border.forEach(p => ctx.lineTo(X(p.lambdaDeg), Y(p.f)));
    const lastP = d.border[d.border.length - 1];
    ctx.lineTo(X(lambdaMax), Y(lastP.f > fMax ? fMax : lastP.f)); ctx.lineTo(X(lambdaMax), Y(fMax)); ctx.lineTo(X(0), Y(fMax)); ctx.closePath();
    ctx.fillStyle = 'rgba(11, 18, 32, 0.80)'; ctx.fill();
    ctx.clip();                                   // the stripes only inside the self-locking region
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.10)'; ctx.lineWidth = 1;
    for (let k = -H; k < W; k += 9) { ctx.beginPath(); ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); ctx.stroke(); }
    ctx.restore();

    // Border curve and the best-angle ridge
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.strokeStyle = COLORS.border; ctx.lineWidth = 2;
    ctx.beginPath(); d.border.forEach((p, i) => { i ? ctx.lineTo(X(p.lambdaDeg), Y(p.f)) : ctx.moveTo(X(p.lambdaDeg), Y(p.f)); }); ctx.stroke();
    ctx.strokeStyle = COLORS.ridge; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    ctx.beginPath(); d.ridge.forEach((p, i) => { i ? ctx.lineTo(X(p.lambdaDeg), Y(p.f)) : ctx.moveTo(X(p.lambdaDeg), Y(p.f)); }); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);

    // Texts inside the map
    label(ctx, d.text.lock, X(lambdaMax * 0.22), Y(fMax * 0.92), { align: 'center', color: '#e2e8f0', font: THEME.fontBold, bg: false });
    label(ctx, d.text.best, X(lambdaMax * 0.62), Y(fMax * 0.06), { align: 'center', color: COLORS.ridge, font: THEME.fontSmall, bg: true });

    // This screw
    if (d.now.lambdaDeg <= lambdaMax && d.now.f <= fMax) {
        const px = X(d.now.lambdaDeg), py = Y(d.now.f);
        ctx.fillStyle = COLORS.now; ctx.strokeStyle = '#0b1220'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = COLORS.now; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, py, 11, 0, Math.PI * 2); ctx.stroke();
        const right = px < x0 + (x1 - x0) * 0.55;
        label(ctx, d.text.now, px + (right ? 16 : -16), py - 2, { align: right ? 'left' : 'right', color: '#ffffff', font: THEME.fontBold, bg: true });
    }

    // Axes
    const xt = niceTicks(0, lambdaMax, 6), yt = niceTicks(0, fMax, 5);
    xt.forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    yt.forEach(t => label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 25, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Color bar
    const by = H - 24, bh = 9;
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    STOPS.forEach(([k, c]) => g.addColorStop(k, `rgb(${c[0]}, ${c[1]}, ${c[2]})`));
    ctx.fillStyle = g; ctx.fillRect(x0, by, x1 - x0, bh);
    ctx.strokeStyle = THEME.grid; ctx.strokeRect(x0, by, x1 - x0, bh);
    [0, 25, 50, 75, 100].forEach(v => label(ctx, `${v}%`, x0 + (v / 100) * (x1 - x0), by + bh + 10, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.bar, x0, by - 7, { color: THEME.muted, font: THEME.fontSmall, bg: false });
}

/* =============================================================================
   CURVES
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.lambdaDeg
 * @param {{f:number, e:number[], opt:{lambda:number, e:number}, color:string, width:number, name:string}[]} d.curves
 * @param {number} d.lockDeg      lead angle below which the typed friction locks the thread (deg), NaN for none
 * @param {{lambdaDeg:number, e:number}} d.now
 * @param {Object} d.text         ready strings: xLabel, yLabel, lock, now
 */
export function drawCurves(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const legendRows = Math.ceil(d.curves.length / 2);
    const padL = 46, padR = 14, padT = 38, padB = 42 + legendRows * 15;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const xmax = d.lambdaDeg[d.lambdaDeg.length - 1];
    const X = (v) => x0 + (v / xmax) * (x1 - x0);
    const Y = (v) => y1 - v * (y1 - y0);

    // Self-locking region of the typed friction
    if (isFinite(d.lockDeg)) {
        ctx.fillStyle = 'rgba(192, 132, 252, 0.13)'; ctx.fillRect(x0, y0, X(Math.min(d.lockDeg, xmax)) - x0, y1 - y0);
        label(ctx, d.text.lock, x0 + 6, y0 + 9, { color: COLORS.user, font: THEME.fontSmall, bg: false });
    }
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    [0, 0.25, 0.5, 0.75, 1].forEach(v => { ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke(); label(ctx, `${Math.round(v * 100)}%`, x0 - 6, Y(v), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.5)'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x0, Y(0.5)); ctx.lineTo(x1, Y(0.5)); ctx.stroke(); ctx.setLineDash([]);
    niceTicks(0, xmax, 6).forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 26, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    d.curves.forEach(c => {
        ctx.strokeStyle = c.color; ctx.lineWidth = c.width; ctx.beginPath();
        c.e.forEach((v, i) => { i ? ctx.lineTo(X(d.lambdaDeg[i]), Y(v)) : ctx.moveTo(X(d.lambdaDeg[i]), Y(v)); }); ctx.stroke();
        const od = (c.opt.lambda * 180) / Math.PI;
        if (od <= xmax) { ctx.fillStyle = c.color; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(od), Y(c.opt.e), 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    });

    if (d.now.lambdaDeg <= xmax) {
        ctx.strokeStyle = THEME.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(X(d.now.lambdaDeg), y0); ctx.lineTo(X(d.now.lambdaDeg), y1); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(d.now.lambdaDeg), Y(d.now.e), 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        label(ctx, d.text.now, X(d.now.lambdaDeg), y0 - 9, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    }

    const colW = (W - 20) / 2;
    d.curves.forEach((c, i) => {
        const lx = 10 + (i % 2) * colW, ly = H - legendRows * 15 + Math.floor(i / 2) * 15 + 2;
        ctx.fillStyle = c.color; ctx.fillRect(lx, ly - 3, 14, 4);
        label(ctx, c.name, lx + 20, ly, { color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
}

/** "Nice" tick values between min and max (about `count` of them). */
export function niceTicks(min, max, count) {
    const span = max - min || 1;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(Number(v.toPrecision(8)));
    return out;
}
