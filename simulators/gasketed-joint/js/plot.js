/**
 * @module plot
 * @description
 * Canvas renderers for the Gasketed Joint simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawFlange(canvas, data)    plan view: the gasket, the bolt circle and the bolts, colored by the spacing rule.
 *   drawPressure(canvas, data)  gasket pressure against the load factor, with the limits and the key load factors.
 *   drawFactors(canvas, data)   load factors against the number of bolts, with the range allowed by the spacing.
 *   drawMessage(canvas, text)   placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers and ready-formatted strings.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';
import { COLORS } from './constants.js';

export { drawMessage };

const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/* =============================================================================
   FLANGE: plan view
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number} d.N        bolts
 * @param {number} d.Db       bolt circle diameter
 * @param {number} d.d        bolt diameter
 * @param {number} d.dOut     gasket outer diameter (NaN when the area was typed)
 * @param {number} d.dIn      gasket inner diameter (NaN when the area was typed)
 * @param {boolean} d.ok      spacing inside the limits
 * @param {number} d.ratio    spacing ratio pi Db / (N d)
 * @param {Object} d.text     ready strings: ratio, spacing, rule, Db
 */
export function drawFlange(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const cx = W / 2, cy = H / 2 + 6;
    const rOuter = Math.max(d.Db / 2 + 1.6 * d.d, isFinite(d.dOut) ? d.dOut / 2 + 0.3 * d.d : 0);
    const s = Math.min((W - 28) / (2 * rOuter), (H - 62) / (2 * rOuter));
    const col = d.ok ? COLORS.ok : COLORS.bad;

    // Flange disc
    ctx.fillStyle = rgba('#94a3b8', 0.07); ctx.strokeStyle = rgba('#94a3b8', 0.5); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, rOuter * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Gasket
    if (isFinite(d.dOut) && isFinite(d.dIn)) {
        ctx.fillStyle = rgba(COLORS.gasket, 0.32);
        ctx.beginPath(); ctx.arc(cx, cy, (d.dOut / 2) * s, 0, Math.PI * 2); ctx.arc(cx, cy, (d.dIn / 2) * s, 0, Math.PI * 2, true); ctx.fill('evenodd');
        ctx.strokeStyle = rgba(COLORS.gasket, 0.8); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, cy, (d.dOut / 2) * s, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, (d.dIn / 2) * s, 0, Math.PI * 2); ctx.stroke();
    }

    // Bolt circle and the arcs between neighbouring bolts
    const R = (d.Db / 2) * s;
    ctx.strokeStyle = rgba(col, 0.35); ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    const dAng = (Math.PI * 2) / d.N;
    for (let i = 0; i < d.N; i++) {
        const a0 = -Math.PI / 2 + i * dAng, a1 = a0 + dAng;
        ctx.strokeStyle = col; ctx.lineWidth = 2.4;
        const gap = Math.min(0.5 * (d.d * s) / R, dAng * 0.3);
        if (d.N > 1) { ctx.beginPath(); ctx.arc(cx, cy, R, a0 + gap, a1 - gap); ctx.stroke(); }
    }

    // Bolts
    const rb = Math.max(2.5, (d.d / 2) * s);
    for (let i = 0; i < d.N; i++) {
        const a = -Math.PI / 2 + i * dAng;
        const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
        ctx.fillStyle = rgba('#60a5fa', 0.4); ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x, y, rb, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Texts
    label(ctx, d.text.ratio, cx, cy - 8, { align: 'center', color: col, font: THEME.fontBold, bg: false });
    label(ctx, d.text.spacing, cx, cy + 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.rule, 10, 14, { color: col, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.Db, W - 10, 14, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
}

/* =============================================================================
   PRESSURE against the load factor
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.n, d.p       curve (display units for p)
 * @param {number} d.pMin, d.pMax   limits (display units), NaN for none
 * @param {number} d.nService       1 (the load as given)
 * @param {number} d.pService       pressure at n = 1
 * @param {number} d.n0             separation factor
 * @param {number} d.nSeal          factor that drops the pressure to pMin, NaN for none
 * @param {Object} d.text           ready strings: xLabel, yLabel, service, sep, seal, max, min
 */
export function drawPressure(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const padL = 52, padR = 14, padT = 38, padB = 42;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const nEnd = d.n[d.n.length - 1];
    const ymax = Math.max(...d.p, isFinite(d.pMax) ? d.pMax : 0) * 1.12 || 1;
    const X = (v) => x0 + (v / nEnd) * (x1 - x0);
    const Y = (v) => y1 - (v / ymax) * (y1 - y0);

    // Allowed band
    if (isFinite(d.pMin) || isFinite(d.pMax)) {
        const lo = isFinite(d.pMin) ? d.pMin : 0, hi = isFinite(d.pMax) ? d.pMax : ymax;
        ctx.fillStyle = rgba(COLORS.ok, 0.13); ctx.fillRect(x0, Y(hi), x1 - x0, Y(lo) - Y(hi));
    }
    // Grid
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    const yt = niceTicks(0, ymax, 5), xt = niceTicks(0, nEnd, 5);
    yt.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, Y(t)); ctx.lineTo(x1, Y(t)); ctx.stroke(); label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    xt.forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 27, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 11, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Limits
    const hline = (v, color, text) => {
        if (!isFinite(v)) return;
        ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, text, x1 - 4, Y(v) - 8, { align: 'right', color, font: THEME.fontSmall, bg: false });
    };
    hline(d.pMax, COLORS.bad, d.text.max);
    hline(d.pMin, COLORS.warn, d.text.min);

    // Curve
    ctx.strokeStyle = COLORS.pressure; ctx.lineWidth = 3;
    ctx.beginPath(); d.n.forEach((v, i) => { i ? ctx.lineTo(X(v), Y(d.p[i])) : ctx.moveTo(X(v), Y(d.p[i])); }); ctx.stroke();

    // Key load factors
    const vline = (v, color, text, up) => {
        if (!isFinite(v) || v < 0 || v > nEnd) return;
        ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(X(v), y0); ctx.lineTo(X(v), y1); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, text, X(v), up ? y0 - 9 : y0 + 10, { align: 'center', color, font: THEME.fontSmall, bg: true });
    };
    vline(d.n0, COLORS.n0, d.text.sep, true);
    vline(d.nSeal, COLORS.warn, d.text.seal, false);
    vline(d.nService, THEME.muted, d.text.service, true);
    if (d.nService >= 0 && d.nService <= nEnd) {
        ctx.fillStyle = COLORS.pressure; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(X(d.nService), Y(d.pService), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
}

/* =============================================================================
   FACTORS against the number of bolts
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.N
 * @param {number[]} d.nL, d.np, d.n0
 * @param {number} d.Ncurrent, d.NspMin, d.NspMax
 * @param {number} d.target        target load factor (NaN for none)
 * @param {number} d.yMax          top of the y axis
 * @param {Object} d.text          ready strings: xLabel, yLabel, nL, np, n0, range, now
 */
export function drawFactors(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const items = [[COLORS.nL, d.text.nL], [COLORS.np, d.text.np], [COLORS.n0, d.text.n0], [rgba(COLORS.ok, 0.5), d.text.range]];
    const legendRows = 2;
    const padL = 46, padR = 14, padT = 38, padB = 40 + legendRows * 15;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const xmin = d.N[0], xmax = d.N[d.N.length - 1];
    const ymax = d.yMax * 1.04;
    const X = (v) => x0 + ((v - xmin) / ((xmax - xmin) || 1)) * (x1 - x0);
    const Y = (v) => y1 - (Math.min(v, ymax * 2) / ymax) * (y1 - y0);

    // Spacing band
    if (isFinite(d.NspMin) && isFinite(d.NspMax) && d.NspMax >= d.NspMin) {
        const a = Math.max(d.NspMin, xmin) - 0.5, b = Math.min(d.NspMax, xmax) + 0.5;
        ctx.fillStyle = rgba(COLORS.ok, 0.14); ctx.fillRect(X(a), y0, X(b) - X(a), y1 - y0);
    }
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    const yt = niceTicks(0, ymax, 5), xt = niceTicks(xmin, xmax, 6);
    yt.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, Y(t)); ctx.lineTo(x1, Y(t)); ctx.stroke(); label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    xt.forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 25, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 11, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // factor = 1 and the target
    const ref = (v, color, text) => {
        if (!isFinite(v) || v > ymax) return;
        ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, text, x1 - 3, Y(v) - 8, { align: 'right', color, font: THEME.fontSmall, bg: false });
    };
    ref(1, '#f87171', '1');
    ref(d.target, COLORS.warn, d.text.target);

    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 4); ctx.clip();
    const line = (ys, color) => {
        ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.beginPath();
        ys.forEach((v, i) => { i ? ctx.lineTo(X(d.N[i]), Y(v)) : ctx.moveTo(X(d.N[i]), Y(v)); }); ctx.stroke();
        ctx.fillStyle = color; ys.forEach((v, i) => { ctx.beginPath(); ctx.arc(X(d.N[i]), Y(v), 2.2, 0, Math.PI * 2); ctx.fill(); });
    };
    line(d.nL, COLORS.nL); line(d.np, COLORS.np); line(d.n0, COLORS.n0);
    ctx.restore();

    // Current number of bolts
    if (d.Ncurrent >= xmin && d.Ncurrent <= xmax) {
        ctx.strokeStyle = THEME.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(X(d.Ncurrent), y0); ctx.lineTo(X(d.Ncurrent), y1); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, d.text.now, X(d.Ncurrent), y0 - 9, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    }

    const colW = (W - 20) / 2;
    items.forEach(([c, t], i) => {
        const lx = 10 + (i % 2) * colW, ly = H - legendRows * 15 + Math.floor(i / 2) * 15 + 2;
        ctx.fillStyle = c; ctx.fillRect(lx, ly - 3, 14, 4);
        label(ctx, t, lx + 20, ly, { color: THEME.muted, font: THEME.fontSmall, bg: false });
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
