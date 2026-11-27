/**
 * @module plot
 * @description
 * Canvas renderers for the Bolted Joint Fatigue simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawFatigueDiagram(canvas, data)  sigma_a - sigma_m diagram: the four failure lines,
 *                                     the load line from the preload stress, the
 *                                     operating point and where the load line meets each line.
 *   drawPreloadChart(canvas, data)    fatigue factors and proof factor against the preload.
 *   drawMessage(canvas, text)         placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers (any consistent stress or
 * force unit) and ready-formatted strings. Curve shapes are given as functions.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, arrow, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';

export { drawMessage };

const COLORS = {
    goodman: '#fbbf24',
    gerber: '#34d399',
    asme: '#a78bfa',
    langer: '#f87171',
    load: '#60a5fa',
    point: '#ffffff'
};

/** About n "nice" tick values covering [lo, hi]. */
function niceTicks(lo, hi, n = 4) {
    const span = hi - lo;
    if (!(span > 0)) return [lo];
    const raw = span / n;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
    return out;
}

/* -- Stress diagram ---------------------------------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {{xmin:number,xmax:number,ymax:number}} d.view  visible window (stress units)
 * @param {{Se:number,Sut:number,Sp:number}} d.S           strengths
 * @param {number} d.sigma_i   preload stress
 * @param {number} d.k         load-line slope (NaN when there is no alternating stress)
 * @param {{Sm:number,Sa:number}} d.B   operating point
 * @param {Object<string,{Sa:number,Sm:number}>} d.points  intersections by criterion
 * @param {Object<string,number>} d.nf  factors by criterion
 * @param {Function} d.curve  (kind, Sm) -> Sa of the failure line
 * @param {Object} d.text     ready strings: xAxis, yAxis, nowhere, names{kind}, tick(v), factor(v)
 */
export function drawFatigueDiagram(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const padL = 42, padR = 14, top = 24, bottom = 100;
    const plotW = W - padL - padR, plotH = H - top - bottom;
    const { xmin, xmax, ymax } = d.view;
    const X = (v) => padL + ((v - xmin) / (xmax - xmin)) * plotW;
    const Y = (v) => top + plotH - (v / ymax) * plotH;
    const y0 = top + plotH;

    // Grid and ticks
    ctx.lineWidth = 1;
    ctx.font = THEME.fontSmall;
    niceTicks(xmin, xmax, 4).forEach(v => {
        ctx.strokeStyle = THEME.grid;
        ctx.beginPath(); ctx.moveTo(X(v), top); ctx.lineTo(X(v), y0); ctx.stroke();
        label(ctx, d.text.tick(v), X(v), y0 + 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
    niceTicks(0, ymax, 4).forEach(v => {
        ctx.strokeStyle = THEME.grid;
        ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(W - padR, Y(v)); ctx.stroke();
        label(ctx, d.text.tick(v), padL - 5, Y(v), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
    ctx.strokeStyle = THEME.faint;
    ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(W - padR, y0); ctx.moveTo(padL, top); ctx.lineTo(padL, y0); ctx.stroke();
    label(ctx, d.text.xAxis, W - padR, y0 + 28, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yAxis, padL + 6, top - 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Everything below is clipped to the plot area
    ctx.save();
    ctx.beginPath(); ctx.rect(padL, top, plotW, plotH); ctx.clip();

    // Failure lines
    ['goodman', 'gerber', 'asme', 'langer'].forEach(kind => {
        ctx.strokeStyle = COLORS[kind];
        ctx.lineWidth = 1.8;
        ctx.setLineDash(kind === 'langer' ? [6, 4] : []);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= 160; i++) {
            const sm = xmin + ((xmax - xmin) * i) / 160;
            const sa = d.curve(kind, sm);
            if (!isFinite(sa)) { started = false; continue; }
            if (!started) { ctx.moveTo(X(sm), Y(sa)); started = true; } else ctx.lineTo(X(sm), Y(sa));
        }
        ctx.stroke();
    });
    ctx.setLineDash([]);

    // Load line from (sigma_i, 0)
    if (isFinite(d.k)) {
        const xEnd = Math.min(xmax, d.sigma_i + ymax / d.k);
        ctx.strokeStyle = COLORS.load;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(d.sigma_i), Y(0)); ctx.lineTo(X(xEnd), Y(d.k * (xEnd - d.sigma_i))); ctx.stroke();
        // Intersections
        Object.keys(d.points).forEach(kind => {
            const p = d.points[kind];
            if (p.Sa <= 0) return;
            ctx.beginPath(); ctx.arc(X(p.Sm), Y(p.Sa), 4.5, 0, Math.PI * 2);
            ctx.fillStyle = COLORS[kind]; ctx.fill();
            ctx.lineWidth = 1.5; ctx.strokeStyle = THEME.bg; ctx.stroke();
        });
    }

    // Preload point A and operating point B
    ctx.beginPath(); ctx.arc(X(d.sigma_i), Y(0), 3.5, 0, Math.PI * 2); ctx.fillStyle = THEME.muted; ctx.fill();
    ctx.beginPath(); ctx.arc(X(d.B.Sm), Y(d.B.Sa), 6, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.load; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = COLORS.point; ctx.stroke();
    ctx.restore();

    label(ctx, d.text.A, Math.max(padL + 4, Math.min(W - padR - 40, X(d.sigma_i))), y0 - 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.B, Math.min(W - padR, X(d.B.Sm) + 10), Math.max(top + 8, Y(d.B.Sa) - 12), { color: COLORS.load, font: THEME.fontBold });
    if (d.text.note) {
        label(ctx, d.text.note, W - padR - 4, top + 12, { align: 'right', color: THEME.bad, font: THEME.fontBold });
    }

    // Legend: factor of each criterion (2 x 2)
    const cols = [padL, padL + plotW / 2];
    ['goodman', 'gerber', 'asme', 'langer'].forEach((kind, i) => {
        const x = cols[i % 2], y = y0 + 46 + Math.floor(i / 2) * 20;
        ctx.strokeStyle = COLORS[kind]; ctx.lineWidth = 2.5;
        ctx.setLineDash(kind === 'langer' ? [4, 3] : []);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 16, y); ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, `${d.text.names[kind]}  ${d.text.factor(d.nf[kind])}`, x + 22, y, { color: THEME.text, font: THEME.fontSmall, bg: false });
    });
}

/* -- Preload chart --------------------------------------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {Array<{Fi:number,goodman:number,gerber:number,np:number,separated:boolean}>} d.sweep
 * @param {number} d.Fp  proof load (right end of the axis)
 * @param {number} d.Fi  current preload
 * @param {number} d.FiSep    preload below which the joint separates at Pmax
 * @param {number} d.FiLimit  preload above which preload stops helping (Goodman)
 * @param {number} d.nf0      Goodman factor without preload
 * @param {Object} d.text     ready strings: xAxis, yAxis, tickFi(v), names, sepLabel, curLabel, limitLabel, noPreload
 */
export function drawPreloadChart(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const padL = 36, padR = 14, top = 26, bottom = 78;
    const plotW = W - padL - padR, plotH = H - top - bottom;
    const finite = [];
    d.sweep.forEach(p => [p.goodman, p.gerber, p.np].forEach(v => { if (isFinite(v)) finite.push(v); }));
    if (isFinite(d.nf0)) finite.push(d.nf0);
    const ymax = Math.min(12, Math.max(2.5, 1.15 * Math.max(...finite)));
    const X = (Fi) => padL + (Fi / d.Fp) * plotW;
    const Y = (v) => top + plotH - (Math.min(v, ymax) / ymax) * plotH;
    const y0 = top + plotH;

    // Separated region
    if (d.FiSep > 0) {
        const xs = X(Math.min(d.FiSep, d.Fp));
        ctx.fillStyle = 'rgba(248, 113, 113, 0.10)';
        ctx.fillRect(padL, top, xs - padL, plotH);
        label(ctx, d.text.sepLabel, padL + 6, top + 10, { color: THEME.bad, font: THEME.fontSmall, bg: false });
    }

    // Grid, ticks
    ctx.lineWidth = 1;
    niceTicks(0, ymax, 4).forEach(v => {
        ctx.strokeStyle = THEME.grid;
        ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(W - padR, Y(v)); ctx.stroke();
        label(ctx, String(v), padL - 5, Y(v), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
    [0, 0.25, 0.5, 0.75, 1].forEach(t => {
        label(ctx, d.text.tickFi(d.Fp * t), X(d.Fp * t), y0 + 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    });
    ctx.strokeStyle = THEME.faint;
    ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(W - padR, y0); ctx.moveTo(padL, top); ctx.lineTo(padL, y0); ctx.stroke();
    label(ctx, d.text.xAxis, W - padR, y0 + 28, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yAxis, padL + 6, top - 12, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // nf = 1 and the no-preload reference
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = THEME.faint; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, Y(1)); ctx.lineTo(W - padR, Y(1)); ctx.stroke();
    if (isFinite(d.nf0)) {
        ctx.strokeStyle = THEME.muted;
        ctx.beginPath(); ctx.moveTo(padL, Y(d.nf0)); ctx.lineTo(W - padR, Y(d.nf0)); ctx.stroke();
        label(ctx, d.text.noPreload, W - padR - 2, Y(d.nf0) - 9, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
    }
    ctx.setLineDash([]);

    // Curves
    ctx.save();
    ctx.beginPath(); ctx.rect(padL, top, plotW, plotH); ctx.clip();
    [['goodman', COLORS.goodman, []], ['gerber', COLORS.gerber, []], ['np', COLORS.langer, [6, 4]]].forEach(([key, color, dash]) => {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        d.sweep.forEach(p => {
            const v = p[key];
            if (!isFinite(v)) { started = false; return; }
            if (!started) { ctx.moveTo(X(p.Fi), Y(v)); started = true; } else ctx.lineTo(X(p.Fi), Y(v));
        });
        ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.restore();

    // Markers: separation limit, benefit limit, current preload
    const marker = (Fi, color, text, row, dashed) => {
        if (!(Fi > 0) || Fi > d.Fp * 1.0001) return;
        ctx.strokeStyle = color; ctx.lineWidth = 1.5;
        ctx.setLineDash(dashed ? [2, 3] : []);
        ctx.beginPath(); ctx.moveTo(X(Fi), top); ctx.lineTo(X(Fi), y0); ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, text, Math.min(W - padR - 2, X(Fi) + 4), top + 10 + row * 15, { color, font: THEME.fontSmall });
    };
    marker(d.FiSep, THEME.bad, d.text.sepLimit, 1, true);
    marker(d.FiLimit, THEME.muted, d.text.limitLabel, 2, true);
    marker(d.Fi, '#ffffff', d.text.curLabel, 0, false);

    // Legend
    [['goodman', COLORS.goodman, []], ['gerber', COLORS.gerber, []], ['np', COLORS.langer, [4, 3]]].forEach(([key, color, dash], i) => {
        const x = padL + (i * plotW) / 3, y = y0 + 52;
        ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.setLineDash(dash);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14, y); ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, d.text.names[key], x + 19, y, { color: THEME.text, font: THEME.fontSmall, bg: false });
    });
}
