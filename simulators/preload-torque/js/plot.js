/**
 * @module plot
 * @description
 * Canvas renderers for the Preload & Tightening Torque simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawGauge(canvas, data)   the preload as a share of the proof load, with the recommended zone and the scatter range.
 *   drawChart(canvas, data)   torque against preload: simple and detailed lines, scatter band, recommended zone.
 *   drawSplit(canvas, data)   one stacked bar: how the detailed torque splits into tension, thread friction and collar friction.
 *   drawMessage(canvas, text) placeholder for invalid inputs.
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
   GAUGE: the preload against the proof load
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number} d.ratio        Fi / Fp
 * @param {number} d.ratioAlt     second preload (detailed method in the inverse direction), NaN for none
 * @param {number} d.low          lowest preload with the scatter of K (as a share of Fp), NaN for none
 * @param {number} d.high         highest preload with the scatter (as a share of Fp), NaN for none
 * @param {Object} d.text         ready strings: fi, fiAlt, rangeLow, rangeHigh, zones[]
 */
export function drawGauge(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const padL = 18, padR = 18, top = 62, bh = 26;
    const x0 = padL, x1 = W - padR;
    const vmax = Math.max(1.15, d.ratio * 1.08, isFinite(d.high) ? d.high * 1.04 : 0, isFinite(d.ratioAlt) ? d.ratioAlt * 1.08 : 0);
    const X = (v) => x0 + (v / vmax) * (x1 - x0);

    // Zones
    const zones = [
        [0, 0.6, '#f59e0b', 0.32],        // may loosen
        [0.6, 0.75, '#94a3b8', 0.18],
        [0.75, 0.9, '#34d399', 0.5],      // recommended
        [0.9, 1.0, '#fbbf24', 0.32],      // permanent joints only
        [1.0, vmax, '#f87171', 0.45]      // above the proof load
    ];
    zones.forEach(([a, b, c, al]) => { ctx.fillStyle = rgba(c, al); ctx.fillRect(X(a), top, X(b) - X(a), bh); });
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1; ctx.strokeRect(x0, top, x1 - x0, bh);

    // Ticks
    [0, 0.6, 0.75, 0.9, 1.0].forEach(v => {
        ctx.strokeStyle = THEME.muted; ctx.beginPath(); ctx.moveTo(X(v), top + bh); ctx.lineTo(X(v), top + bh + 5); ctx.stroke();
        label(ctx, v === 1 ? 'Fp' : `${Math.round(v * 100)}%`, X(v), top + bh + 15, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
    label(ctx, d.text.zones[0], X(0.3), top - 8, { align: 'center', color: '#f59e0b', font: THEME.fontSmall, bg: false });
    label(ctx, d.text.zones[1], X(0.825), top - 8, { align: 'center', color: '#34d399', font: THEME.fontSmall, bg: false });
    label(ctx, d.text.zones[2], X(Math.min(vmax - 0.05, 1.07)), top - 8, { align: 'center', color: '#f87171', font: THEME.fontSmall, bg: false });

    // Scatter range (under the bar)
    if (isFinite(d.low) && isFinite(d.high)) {
        const ys = top + bh + 28;
        ctx.strokeStyle = COLORS.scatter; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X(d.low), ys); ctx.lineTo(X(d.high), ys); ctx.stroke(); ctx.lineCap = 'butt';
        [d.low, d.high].forEach(v => { ctx.beginPath(); ctx.moveTo(X(v), ys - 5); ctx.lineTo(X(v), ys + 5); ctx.lineWidth = 2; ctx.stroke(); });
        label(ctx, d.text.rangeLow, X(d.low) - 4, ys, { align: 'right', color: COLORS.scatter, font: THEME.fontSmall, bg: false });
        label(ctx, d.text.rangeHigh, X(d.high) + 4, ys, { align: 'left', color: COLORS.scatter, font: THEME.fontSmall, bg: false });
        label(ctx, d.text.scatter, (x0 + x1) / 2, ys + 18, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    }

    // Markers
    const marker = (v, col, text, row) => {
        const x = X(v);
        ctx.fillStyle = col; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x, top + bh + 1); ctx.lineTo(x - 6, top + bh + 11); ctx.lineTo(x + 6, top + bh + 11); ctx.closePath(); ctx.fill();
        ctx.fillRect(x - 1.5, top - 4, 3, bh + 8);
        label(ctx, text, x, row === 2 ? 31 : 13, { align: 'center', color: col, font: THEME.fontBold, bg: true });
    };
    marker(d.ratio, COLORS.simple, d.text.fi, 1);
    if (isFinite(d.ratioAlt)) marker(d.ratioAlt, COLORS.detailed, d.text.fiAlt, 2);
}

/* =============================================================================
   CHART: torque against preload
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.x            preloads (display units)
 * @param {number[]} d.simple, d.detailed, d.low, d.high   torques (display units); low/high are NaN-free when there is scatter
 * @param {boolean} d.hasBand
 * @param {number} d.fp             proof load (display units)
 * @param {number} d.recLow, d.recHigh   recommended preload zone (display units)
 * @param {{x:number, y:number, color:string}[]} d.dots   the current point(s)
 * @param {{x1:number, x2:number, y:number}|null} d.range  preload range at the torque, with scatter
 * @param {Object} d.text  ready strings: xLabel, yLabel, simple, detailed, band, rec
 */
export function drawChart(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const legendRows = 2;
    const padL = 52, padR = 14, padT = 22, padB = 40 + legendRows * 15;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const xmax = d.x[d.x.length - 1];
    const ymaxRaw = Math.max(...d.simple, ...d.detailed, ...(d.hasBand ? d.high : []));
    const ymax = ymaxRaw * 1.06;
    const X = (v) => x0 + (v / xmax) * (x1 - x0);
    const Y = (v) => y1 - (v / ymax) * (y1 - y0);

    // Recommended preload zone
    ctx.fillStyle = rgba('#34d399', 0.16);
    ctx.fillRect(X(d.recLow), y0, X(d.recHigh) - X(d.recLow), y1 - y0);
    label(ctx, d.text.rec, (X(d.recLow) + X(d.recHigh)) / 2, y0 + 9, { align: 'center', color: '#34d399', font: THEME.fontSmall, bg: false });

    // Grid and ticks
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    const yt = niceTicks(0, ymax, 5), xt = niceTicks(0, xmax, 5);
    yt.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, Y(t)); ctx.lineTo(x1, Y(t)); ctx.stroke(); label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    xt.forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 25, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Proof load
    ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.4; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(X(d.fp), y0); ctx.lineTo(X(d.fp), y1); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, 'Fp', X(d.fp), y1 - 8, { align: 'center', color: '#f87171', font: THEME.fontSmall, bg: true });

    // Scatter band
    if (d.hasBand) {
        ctx.fillStyle = rgba(COLORS.simple, 0.16);
        ctx.beginPath();
        d.x.forEach((v, i) => { i ? ctx.lineTo(X(v), Y(d.high[i])) : ctx.moveTo(X(v), Y(d.high[i])); });
        [...d.x].reverse().forEach((v, j) => { const i = d.x.length - 1 - j; ctx.lineTo(X(v), Y(d.low[i])); });
        ctx.closePath(); ctx.fill();
    }
    const line = (ys, color, w, dash) => {
        ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash || []);
        ctx.beginPath(); ys.forEach((v, i) => { i ? ctx.lineTo(X(d.x[i]), Y(v)) : ctx.moveTo(X(d.x[i]), Y(v)); }); ctx.stroke(); ctx.setLineDash([]);
    };
    line(d.simple, COLORS.simple, 2.4);
    line(d.detailed, COLORS.detailed, 2.4, [7, 4]);

    // Preload range at the torque
    if (d.range) {
        ctx.strokeStyle = COLORS.scatter; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X(d.range.x1), Y(d.range.y)); ctx.lineTo(X(d.range.x2), Y(d.range.y)); ctx.stroke(); ctx.lineCap = 'butt';
    }
    (d.dots || []).forEach(p => {
        ctx.fillStyle = p.color; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });

    // Legend
    const items = [[COLORS.simple, d.text.simple], [COLORS.detailed, d.text.detailed]];
    if (d.hasBand) items.push([rgba(COLORS.simple, 0.4), d.text.band]);
    if (d.range) items.push([COLORS.scatter, d.text.rangeLegend]);
    const colW = (W - 20) / 2;
    items.forEach(([c, t], i) => {
        const lx = 10 + (i % 2) * colW, ly = H - legendRows * 15 + Math.floor(i / 2) * 15 + 2;
        ctx.fillStyle = c; ctx.fillRect(lx, ly - 3, 14, 4);
        label(ctx, t, lx + 20, ly, { color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
}

/* =============================================================================
   SPLIT: the parts of the detailed torque
   ============================================================================= */

/**
 * @param {Object} d
 * @param {{key:string, value:number, text:string, name:string, color:string}[]} d.parts   in order, value = share (0..1)
 * @param {string} d.title   ready string
 */
export function drawSplit(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const padX = 14, bh = 34, top = 38;
    const x0 = padX, x1 = W - padX;
    label(ctx, d.title, x0, 14, { color: THEME.text, font: THEME.fontBold, bg: false });
    let x = x0;
    d.parts.forEach(p => {
        const w = (x1 - x0) * p.value;
        ctx.fillStyle = rgba(p.color, 0.85); ctx.fillRect(x, top, w, bh);
        ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5; ctx.strokeRect(x, top, w, bh);
        if (w > 26) label(ctx, p.pct, x + w / 2, top + bh / 2, { align: 'center', color: '#0b1220', font: THEME.fontBold, bg: false });
        x += w;
    });
    // legend: one line per part
    d.parts.forEach((p, i) => {
        const ly = top + bh + 22 + i * 21;
        ctx.fillStyle = rgba(p.color, 0.9); ctx.fillRect(x0, ly - 5, 12, 10);
        label(ctx, p.name, x0 + 20, ly, { color: THEME.text, font: THEME.fontSmall, bg: false });
        label(ctx, p.text, x1, ly, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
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
