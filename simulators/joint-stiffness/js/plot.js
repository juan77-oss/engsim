/**
 * @module plot
 * @description
 * Canvas renderers for the Joint Stiffness simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawJoint(canvas, data)   section through the bolt: layers, pressure cones, shank and thread, grip.
 *   drawCurves(canvas, data)  one or more curves against the grip-to-diameter ratio, with a marker at the joint.
 *   drawMessage(canvas, text) placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers (any consistent length unit) and ready-formatted strings.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';
import { LAYER_COLORS } from './constants.js';

export { drawMessage };

export const COLORS = {
    bolt: '#60a5fa',
    frusta: '#fb923c',
    exp: '#34d399',
    dim: '#94a3b8',
    now: '#c084fc'
};

const TAN30 = Math.tan(Math.PI / 6);

const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** Diameter of the pressure cone at depth z (0 = head face). */
const coneD = (z, dw, grip) => dw + 2 * Math.min(z, grip - z) * TAN30;

/* =============================================================================
   JOINT SECTION
   ============================================================================= */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {'through'|'cap'} d.type
 * @param {number} d.d      bolt diameter
 * @param {number} d.dw     washer-face diameter
 * @param {number} d.grip   grip l
 * @param {number} d.L      bolt length under the head
 * @param {number} d.LT     thread length
 * @param {number} d.h      (cap screw) thickness above the last layer
 * @param {Array<{t:number}>} d.layers   head side first (full thickness)
 * @param {Object} d.text   ready strings: grip, ld, lt, mid, layers: string[]
 */
export function drawJoint(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const cap = d.type === 'cap';
    const grip = d.grip;
    const dMax = d.dw + grip * TAN30;                          // widest cone, at the mid-plane
    const headH = 0.65 * d.d, nutH = 0.8 * d.d;
    // drawn depth of the layers: a cap screw shows the whole last layer
    const total = d.layers.reduce((s, L) => s + L.t, 0);
    const bodyH = cap ? total : grip;
    const below = cap ? 0 : nutH + Math.min(Math.max(d.L - grip - nutH, 0), 1.2 * d.d);
    const padT = 30, padB = 34, padL = 74, padR = 18;
    const widthM = Math.max(dMax * 1.12, d.dw * 1.5);              // what the scale has to fit; the plates run wider
    const s = Math.min((H - padT - padB) / (headH + bodyH + below), (W - padL - padR) / widthM);
    const plateW = W - padL - padR;
    const cx = padL + plateW / 2;
    const y0 = padT + ((H - padT - padB) - (headH + bodyH + below) * s) / 2 + headH * s;     // top face of layer 1
    const Y = (z) => y0 + z * s;
    const bw = d.d * s;

    // Layers
    let z = 0;
    const rects = [];
    d.layers.forEach((L, i) => {
        const col = LAYER_COLORS[i % LAYER_COLORS.length];
        const a = z, b = z + L.t;
        rects.push({ i, a, b, col });
        z = b;
        ctx.fillStyle = rgba(col, 0.13); ctx.strokeStyle = col; ctx.lineWidth = 1.3;
        ctx.fillRect(cx - plateW / 2, Y(a), plateW, (b - a) * s);
        ctx.strokeRect(cx - plateW / 2, Y(a), plateW, (b - a) * s);
    });

    // Pressure cones: shaded where they cross each layer, cut at the grip
    rects.forEach(R => {
        const a = Math.min(R.a, grip), b = Math.min(R.b, grip);
        if (!(b > a)) return;
        const pts = [];
        const n = 24;
        for (let j = 0; j <= n; j++) { const zz = a + (b - a) * j / n; pts.push([zz, coneD(zz, d.dw, grip)]); }
        // the cone is made of two straight sides that meet at the mid-plane: add the vertex if it falls inside
        const half = grip / 2;
        if (half > a && half < b) pts.push([half, coneD(half, d.dw, grip)]);
        pts.sort((p, q) => p[0] - q[0]);
        ctx.beginPath();
        pts.forEach(([zz, D], j) => { const x = cx - D * s / 2; j ? ctx.lineTo(x, Y(zz)) : ctx.moveTo(x, Y(zz)); });
        [...pts].reverse().forEach(([zz, D]) => ctx.lineTo(cx + D * s / 2, Y(zz)));
        ctx.closePath();
        ctx.fillStyle = rgba(R.col, 0.38); ctx.fill();
    });
    // cone outline over everything
    ctx.strokeStyle = rgba('#ffffff', 0.55); ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx - d.dw * s / 2, Y(0)); ctx.lineTo(cx - coneD(grip / 2, d.dw, grip) * s / 2, Y(grip / 2)); ctx.lineTo(cx - d.dw * s / 2, Y(grip));
    ctx.moveTo(cx + d.dw * s / 2, Y(0)); ctx.lineTo(cx + coneD(grip / 2, d.dw, grip) * s / 2, Y(grip / 2)); ctx.lineTo(cx + d.dw * s / 2, Y(grip));
    ctx.stroke(); ctx.setLineDash([]);

    // Mid-plane
    ctx.strokeStyle = THEME.muted; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(cx - plateW / 2 - 6, Y(grip / 2)); ctx.lineTo(cx + plateW / 2 + 6, Y(grip / 2)); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, d.text.mid, cx + plateW / 2 - 2, Y(grip / 2) - 8, { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Bolt: head, shank, thread
    const tip = cap ? Math.min(d.L - (d.h || 0), d.layers[d.layers.length - 1].t) + (d.h || 0) : d.L;
    const shankEnd = cap ? tip : Math.min(d.L, grip + below / 1.0);
    const boltBottom = cap ? tip : Math.min(d.L, grip + (below - nutH) + nutH);
    ctx.fillStyle = rgba(COLORS.bolt, 0.30); ctx.strokeStyle = COLORS.bolt; ctx.lineWidth = 1.5;
    const hw = 1.55 * bw;
    ctx.fillRect(cx - hw / 2, Y(0) - headH * s, hw, headH * s); ctx.strokeRect(cx - hw / 2, Y(0) - headH * s, hw, headH * s);
    const shankZ = cap ? tip : grip + Math.max(below - nutH, 0);
    ctx.fillRect(cx - bw / 2, Y(0), bw, (shankZ) * s); ctx.strokeRect(cx - bw / 2, Y(0), bw, shankZ * s);
    if (!cap) { ctx.fillStyle = rgba(COLORS.bolt, 0.30); ctx.fillRect(cx - hw / 2, Y(grip), hw, nutH * s); ctx.strokeRect(cx - hw / 2, Y(grip), hw, nutH * s); }

    // Thread: hatch from the start of the thread to the tip
    const ldTotal = Math.max(d.L - d.LT, 0);
    const zThreadStart = Math.min(ldTotal, shankZ);
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - bw / 2, Y(zThreadStart), bw, (shankZ - zThreadStart) * s); ctx.clip();
    ctx.strokeStyle = COLORS.bolt; ctx.lineWidth = 1;
    for (let yy = Y(zThreadStart) - bw; yy < Y(shankZ) + bw; yy += 5) { ctx.beginPath(); ctx.moveTo(cx - bw / 2, yy + bw / 2); ctx.lineTo(cx + bw / 2, yy - bw / 2); ctx.stroke(); }
    ctx.restore();
    // thread start tick
    if (zThreadStart > 0 && zThreadStart < shankZ) { ctx.strokeStyle = COLORS.bolt; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(cx - bw / 2 - 5, Y(zThreadStart)); ctx.lineTo(cx + bw / 2 + 5, Y(zThreadStart)); ctx.stroke(); }

    // Grip dimension on the left
    const xd = padL - 40;
    ctx.strokeStyle = COLORS.dim; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(xd, Y(0)); ctx.lineTo(xd, Y(grip)); ctx.stroke();
    [0, grip].forEach(zz => { ctx.beginPath(); ctx.moveTo(xd - 5, Y(zz)); ctx.lineTo(xd + 5, Y(zz)); ctx.stroke(); });
    ctx.save(); ctx.translate(xd - 9, Y(grip / 2)); ctx.rotate(-Math.PI / 2);
    ctx.font = THEME.fontSmall; ctx.fillStyle = THEME.text; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(d.text.grip, 0, 0); ctx.restore();

    // Unthreaded / threaded lengths inside the grip, next to the bolt
    const ldG = Math.min(ldTotal, grip), ltG = grip - ldG;
    const xr = cx + bw / 2 + 12;
    const tag = (z1, z2, text, col) => {
        if (!(z2 - z1 > 1e-9)) return;
        ctx.strokeStyle = col; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(xr, Y(z1) + 1); ctx.lineTo(xr, Y(z2) - 1); ctx.stroke();
        label(ctx, text, xr + 6, (Y(z1) + Y(z2)) / 2, { color: col, font: THEME.fontSmall, bg: true });
    };
    tag(0, ldG, d.text.ld, THEME.text);
    tag(ldG, grip, d.text.lt, COLORS.bolt);

    // Layer labels, on the left edge of every layer
    rects.forEach(R => {
        const ym = Y((R.a + R.b) / 2);
        label(ctx, d.text.layers[R.i], cx - plateW / 2 + 5, ym, { color: R.col, font: THEME.fontSmall, bg: true });
    });
    label(ctx, d.text.title, 8, 12, { color: THEME.muted, font: THEME.fontSmall, bg: false });
}

/* =============================================================================
   CURVES against the grip-to-diameter ratio
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.x         l/d values
 * @param {Array<{name:string, color:string, y:number[], dashed?:boolean, width?:number}>} d.series
 * @param {number} d.nowX        l/d of the joint
 * @param {Array<{y:number, color:string}>} d.dots   the joint's value on every curve
 * @param {number} d.yMax        top of the y axis (NaN = auto)
 * @param {Object} d.text        ready strings: xLabel, yLabel, now
 */
export function drawCurves(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const series = d.series.filter(s => s.y.some(v => isFinite(v)));
    const legendRows = Math.ceil(series.length / 2);
    const padL = 54, padR = 14, padT = 24, padB = 40 + legendRows * 15;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const xmin = d.x[0], xmax = d.x[d.x.length - 1];
    const all = series.flatMap(s => s.y.filter(isFinite));
    const ymax = (isFinite(d.yMax) ? d.yMax : Math.max(...all, 1e-9)) * 1.06;
    const X = (v) => x0 + ((v - xmin) / ((xmax - xmin) || 1)) * (x1 - x0);
    const Y = (v) => y1 - (v / ymax) * (y1 - y0);

    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    const yt = niceTicks(0, ymax, 5), xt = niceTicks(xmin, xmax, 5);
    yt.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, Y(t)); ctx.lineTo(x1, Y(t)); ctx.stroke(); label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    xt.forEach(t => label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 25, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 4); ctx.clip();
    series.forEach(s => {
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2.2; ctx.setLineDash(s.dashed ? [6, 4] : []);
        ctx.beginPath(); let pen = false;
        s.y.forEach((v, i) => {
            if (!isFinite(v)) { pen = false; return; }
            const px = X(d.x[i]), py = Y(v);
            if (!pen) { ctx.moveTo(px, py); pen = true; } else ctx.lineTo(px, py);
        });
        ctx.stroke(); ctx.setLineDash([]);
    });
    ctx.restore();

    if (isFinite(d.nowX) && d.nowX >= xmin && d.nowX <= xmax) {
        ctx.strokeStyle = COLORS.now; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(X(d.nowX), y0); ctx.lineTo(X(d.nowX), y1); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, d.text.now, X(d.nowX), y0 - 9, { align: 'center', color: COLORS.now, font: THEME.fontSmall, bg: false });
        (d.dots || []).forEach(p => { if (!isFinite(p.y)) return; ctx.fillStyle = p.color; ctx.strokeStyle = THEME.bg; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(d.nowX), Y(p.y), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    }

    const colW = (W - 20) / 2;
    series.forEach((s, i) => {
        const lx = 10 + (i % 2) * colW, ly = H - legendRows * 15 + Math.floor(i / 2) * 15 + 2;
        ctx.fillStyle = s.color; ctx.fillRect(lx, ly - 3, 14, 4);
        label(ctx, s.name, lx + 20, ly, { color: THEME.muted, font: THEME.fontSmall, bg: false });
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
