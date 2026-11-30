/**
 * @module plot
 * @description
 * Canvas renderers for the Eccentric Bolt Group simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawGroup(canvas, data)   the bolt pattern, its centroid, the load and, on every bolt, the primary,
 *                             secondary and resultant shear forces. Returns the view transform so the
 *                             simulator can turn pointer positions into model coordinates (dragging).
 *   drawVector(canvas, data)  vector addition of the critical bolt (F' + F'' = R).
 *   drawMessage(canvas, text) placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers (any consistent length and force unit) and
 * ready-formatted strings. y points UP in the model; the canvas y axis is flipped here.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, arrow, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';

export { drawMessage };

export const COLORS = {
    primary: '#60a5fa',
    secondary: '#fbbf24',
    resultant: '#34d399',
    critical: '#f87171',
    load: '#c084fc',
    bolt: '#94a3b8'
};

/* -- Bolt group ----------------------------------------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {Array<Object>} d.bolts  {x, y, w, label, primary:{x,y,mag}, secondary:{x,y,mag}, R:{x,y,mag}, critical}
 * @param {{x:number,y:number}} d.centroid
 * @param {{x:number,y:number,Fx:number,Fy:number}} d.load   point of application and force components
 * @param {number} d.M            moment about the centroid (sign: counterclockwise positive)
 * @param {{primary:boolean,secondary:boolean,resultant:boolean}} d.show
 * @param {{scale:number,ox:number,oy:number}} [d.view]  fixed view (used while dragging)
 * @param {Object} d.text         ready strings: load, moment, unitHint
 * @returns {{scale:number,ox:number,oy:number,width:number,height:number}} view transform (model -> px)
 */
export function drawGroup(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    // View: fit the bolts, the centroid and the load point
    let view = d.view;
    if (!view) {
        const xs = [d.centroid.x, d.load.x, ...d.bolts.map(b => b.x)];
        const ys = [d.centroid.y, d.load.y, ...d.bolts.map(b => b.y)];
        const pad = 44;
        let minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        let spanX = maxX - minX, spanY = maxY - minY;
        const span = Math.max(spanX, spanY, 1e-9);
        if (spanX < span * 0.25) { const c = (minX + maxX) / 2; minX = c - span * 0.125; maxX = c + span * 0.125; spanX = maxX - minX; }
        if (spanY < span * 0.25) { const c = (minY + maxY) / 2; minY = c - span * 0.125; maxY = c + span * 0.125; spanY = maxY - minY; }
        const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
        view = {
            scale,
            ox: W / 2 - ((minX + maxX) / 2) * scale,
            oy: H / 2 + ((minY + maxY) / 2) * scale
        };
    }
    const X = (x) => view.ox + x * view.scale;
    const Y = (y) => view.oy - y * view.scale;

    // Common scale for every force vector: the largest resultant gets a fixed length
    const Lmax = Math.min(74, 0.2 * Math.min(W, H));
    const Rmax = Math.max(...d.bolts.map(b => b.R.mag), 1e-12);
    const k = Lmax / Rmax;

    // Dotted radius lines from the centroid
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = THEME.faint; ctx.lineWidth = 1;
    d.bolts.forEach(b => {
        ctx.beginPath(); ctx.moveTo(X(d.centroid.x), Y(d.centroid.y)); ctx.lineTo(X(b.x), Y(b.y)); ctx.stroke();
    });
    ctx.setLineDash([]);

    // Line of action of the load
    const lx = X(d.load.x), ly = Y(d.load.y);
    const Fm = Math.hypot(d.load.Fx, d.load.Fy);
    if (Fm > 0) {
        const ux = d.load.Fx / Fm, uy = -d.load.Fy / Fm;     // canvas direction
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.45)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(lx - ux * 3000, ly - uy * 3000); ctx.lineTo(lx + ux * 3000, ly + uy * 3000); ctx.stroke();
        ctx.setLineDash([]);
    }

    // Moment sense at the centroid (an open ring with an arrow head)
    const cx = X(d.centroid.x), cy = Y(d.centroid.y);
    if (Math.abs(d.M) > 1e-9) {
        const r = 20, ccw = d.M > 0, start = 0.3, sweep = 4.4;
        const end = ccw ? start - sweep : start + sweep;           // canvas angles: visual ccw = decreasing
        ctx.strokeStyle = COLORS.load; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, r, start, end, ccw); ctx.stroke();
        const ex = cx + r * Math.cos(end), ey = cy + r * Math.sin(end);
        const tx = ccw ? Math.sin(end) : -Math.sin(end), ty = ccw ? -Math.cos(end) : Math.cos(end);
        arrow(ctx, ex - tx * 3, ey - ty * 3, tx * 7, ty * 7, COLORS.load, 2);
    }
    // Centroid marker
    ctx.strokeStyle = THEME.text; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx - 6, cy); ctx.lineTo(cx + 6, cy); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6); ctx.stroke();

    // Bolts and their vectors
    d.bolts.forEach(b => {
        const bx = X(b.x), by = Y(b.y);
        const rad = Math.max(5, Math.min(15, 8 * Math.sqrt(b.w)));
        const vec = (v, color, width) => arrow(ctx, bx, by, v.x * k, -v.y * k, color, width);
        if (d.show.primary) vec(b.primary, COLORS.primary, 1.8);
        if (d.show.secondary) vec(b.secondary, COLORS.secondary, 1.8);
        if (d.show.resultant) vec(b.R, b.critical ? COLORS.critical : COLORS.resultant, b.critical ? 3 : 2.4);
        ctx.beginPath(); ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fillStyle = b.critical ? 'rgba(248, 113, 113, 0.30)' : 'rgba(148, 163, 184, 0.30)'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = b.critical ? COLORS.critical : COLORS.bolt; ctx.stroke();
        label(ctx, b.label, bx - rad - 3, by - rad - 3, { align: 'right', color: b.critical ? COLORS.critical : THEME.text, font: THEME.fontBold, bg: false });
    });

    // The load: arrow ending at the point of application, and a handle to drag
    if (Fm > 0) {
        const L = 56;
        const ux = d.load.Fx / Fm, uy = -d.load.Fy / Fm;
        arrow(ctx, lx - ux * L, ly - uy * L, ux * (L - 9), uy * (L - 9), COLORS.load, 3);
    }
    ctx.beginPath(); ctx.arc(lx, ly, 8, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.load; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    label(ctx, d.text.load, Math.min(W - 6, Math.max(6, lx)), ly + 22, { align: 'center', color: COLORS.load, font: THEME.fontBold });
    if (Math.abs(d.M) > 1e-9) label(ctx, d.text.moment, 10, 14, { color: COLORS.load, font: THEME.fontBold, bg: false });

    // Legend
    const items = [];
    if (d.show.primary) items.push([COLORS.primary, "F\u2032 primary"]);
    if (d.show.secondary) items.push([COLORS.secondary, "F\u2033 secondary"]);
    if (d.show.resultant) items.push([COLORS.resultant, 'R resultant']);
    let x = 10;
    items.forEach(([c, t]) => {
        ctx.fillStyle = c; ctx.fillRect(x, H - 18, 14, 3);
        label(ctx, t, x + 19, H - 16, { color: THEME.muted, font: THEME.fontSmall, bg: false });
        ctx.font = THEME.fontSmall; x += 19 + ctx.measureText(t).width + 14;
    });
    label(ctx, d.text.unitHint, W - 8, 14, { align: 'right', color: THEME.faint, font: THEME.fontSmall, bg: false });

    return { ...view, width: W, height: H };
}

/* -- Vector addition for the critical bolt ----------------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {{x:number,y:number}} d.primary
 * @param {{x:number,y:number}} d.secondary
 * @param {{x:number,y:number}} d.R
 * @param {Object} d.text  ready strings: primary, secondary, resultant, angle
 */
export function drawVector(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const pts = [{ x: 0, y: 0 }, d.primary, d.secondary, d.R];
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    const padX = 48, padY = 44;
    const spanX = Math.max(maxX - minX, 1e-12), spanY = Math.max(maxY - minY, 1e-12);
    const s = Math.min((W - 2 * padX) / spanX, (H - 2 * padY) / spanY);
    const ox = W / 2 - ((minX + maxX) / 2) * s, oy = H / 2 + ((minY + maxY) / 2) * s;
    const X = (x) => ox + x * s, Y = (y) => oy - y * s;

    // Parallelogram sides
    ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2;
    ctx.strokeStyle = COLORS.primary;
    ctx.beginPath(); ctx.moveTo(X(d.secondary.x), Y(d.secondary.y)); ctx.lineTo(X(d.R.x), Y(d.R.y)); ctx.stroke();
    ctx.strokeStyle = COLORS.secondary;
    ctx.beginPath(); ctx.moveTo(X(d.primary.x), Y(d.primary.y)); ctx.lineTo(X(d.R.x), Y(d.R.y)); ctx.stroke();
    ctx.setLineDash([]);

    const o = { x: X(0), y: Y(0) };
    const tipP = arrow(ctx, o.x, o.y, X(d.primary.x) - o.x, Y(d.primary.y) - o.y, COLORS.primary, 2.4);
    const tipS = arrow(ctx, o.x, o.y, X(d.secondary.x) - o.x, Y(d.secondary.y) - o.y, COLORS.secondary, 2.4);
    const tipR = arrow(ctx, o.x, o.y, X(d.R.x) - o.x, Y(d.R.y) - o.y, COLORS.critical, 3.4);
    ctx.beginPath(); ctx.arc(o.x, o.y, 3.5, 0, Math.PI * 2); ctx.fillStyle = THEME.text; ctx.fill();

    // Each label sits beyond the tip of its vector, on the side the vector points to
    const tag = (tip, text, color) => {
        const dx = tip.x - o.x, dy = tip.y - o.y, len = Math.hypot(dx, dy) || 1;
        const left = dx < -4;
        label(ctx, text, tip.x + (left ? -8 : 8) + (dx / len) * 4, tip.y + (dy / len) * 10, { align: left ? 'right' : 'left', color, font: THEME.fontBold });
    };
    tag(tipP, d.text.primary, COLORS.primary);
    tag(tipS, d.text.secondary, COLORS.secondary);
    tag(tipR, d.text.resultant, COLORS.critical);
    label(ctx, d.text.angle, 10, H - 14, { color: THEME.muted, font: THEME.fontSmall, bg: false });
}
