/**
 * @module plot
 * @description
 * Canvas renderers for the Shear Joint simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawSketch(canvas, data)  plan view of the bolt pattern and section through a bolt, with the
 *                             limiting failure mode highlighted.
 *   drawModes(canvas, data)   horizontal bars with the maximum load of every failure mode and a line at the load.
 *   drawSweep(canvas, data)   maximum load of every mode against one design variable.
 *   drawMessage(canvas, text) placeholder for invalid inputs.
 *
 * No physics here: the simulator passes ready numbers (any consistent length and force unit) and
 * ready-formatted strings.
 */

'use strict';

import { THEME, setupHiDPI, clearBg, label, arrow, drawMessage } from '../../../assets/js/shared/fasteners/canvas-utils.js';

export { drawMessage };

export const COLORS = {
    member1: '#fbbf24',
    member2: '#a78bfa',
    bolt: '#60a5fa',
    hit: '#f87171',
    load: '#c084fc',
    dim: '#94a3b8',
    modes: {
        boltShear: '#60a5fa',
        boltBearing: '#22d3ee',
        memberBearing: '#fbbf24',
        netTension: '#34d399',
        tearOut: '#fb923c'
    }
};

const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/* -- Dimension line --------------------------------------------------------------------- */
function dimH(ctx, x1, x2, y, text, opts = {}) {
    ctx.strokeStyle = COLORS.dim; ctx.fillStyle = COLORS.dim; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
    [x1, x2].forEach(x => { ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.stroke(); });
    label(ctx, text, (x1 + x2) / 2, y + (opts.below === false ? -10 : 11), { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
}
function dimV(ctx, x, y1, y2, text, opts = {}) {
    ctx.strokeStyle = COLORS.dim; ctx.fillStyle = COLORS.dim; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke();
    [y1, y2].forEach(y => { ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.stroke(); });
    if (opts.rotate) {                       // text along the line, on the outer side
        ctx.save();
        ctx.translate(x - 8, (y1 + y2) / 2); ctx.rotate(-Math.PI / 2);
        ctx.font = THEME.fontSmall; ctx.fillStyle = THEME.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(text, 0, 0);
        ctx.restore();
        return;
    }
    label(ctx, text, x + (opts.side === 'right' ? 4 : -4), (y1 + y2) / 2, { align: opts.side === 'right' ? 'left' : 'right', color: THEME.muted, font: THEME.fontSmall, bg: false });
}

/* =============================================================================
   SKETCH: plan view + section
   ============================================================================= */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {'lap'|'butt'} d.type
 * @param {number} d.nw  bolts across the width
 * @param {number} d.nl  bolts in line with the load
 * @param {number} d.d   bolt diameter
 * @param {number} d.dh  hole diameter
 * @param {number} d.w   member width
 * @param {number} d.a   end distance (bolt center to the end)
 * @param {number} d.pl  pitch in line with the load
 * @param {number} d.pw  spacing across the width
 * @param {number} d.t1  thickness of the first member (main member / member A)
 * @param {number} d.t2  thickness of the second member (each cover / member B)
 * @param {{id:string, group:string}} d.limit  limiting mode (id of the mode, group 'g1' | 'g2' | null)
 * @param {Object} d.text ready strings: a, pl, pw, w, t1, t2, d, load, loadBolt, planes, plan, section, mode
 */
export function drawSketch(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const side = W / H > 1.25;
    const plan = side ? { x: 0, y: 0, w: W * 0.58, h: H } : { x: 0, y: 0, w: W, h: H * 0.56 };
    const sec = side ? { x: W * 0.58, y: 0, w: W * 0.42, h: H } : { x: 0, y: H * 0.56, w: W, h: H * 0.44 };
    drawPlan(ctx, plan, d);
    if (!side) {
        ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(10, sec.y); ctx.lineTo(W - 10, sec.y); ctx.stroke();
    } else {
        ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sec.x, 10); ctx.lineTo(sec.x, H - 10); ctx.stroke();
    }
    drawSection(ctx, sec, d);
}

function drawPlan(ctx, area, d) {
    const nl = d.nl, nw = d.nw;
    const run = (nl - 1) * (nl > 1 ? d.pl : 0);
    const spanW = (nw - 1) * (nw > 1 ? d.pw : 0);
    const L = d.a + run + Math.max(1.6 * d.a, 3 * d.dh);        // drawn length of the member
    const padL = 44, padR = 62, padT = 30, padB = 68;
    const s = Math.min((area.w - padL - padR) / L, (area.h - padT - padB) / d.w);
    const x0 = area.x + padL + ((area.w - padL - padR) - L * s) / 2;
    const y0 = area.y + padT + ((area.h - padT - padB) - d.w * s) / 2;
    const yc = y0 + (d.w * s) / 2;
    const lim = d.limit || {};

    label(ctx, d.text.plan, area.x + 8, area.y + 12, { color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.mode, area.x + area.w - 8, area.y + 12, { align: 'right', color: COLORS.hit, font: THEME.fontBold, bg: false });

    // Member (end at the left, broken at the right). Its color is the one of the member that limits.
    const xr = x0 + L * s;
    const mcol = lim.group === 'g2' ? COLORS.member2 : COLORS.member1;
    ctx.fillStyle = rgba(mcol, 0.14);
    ctx.strokeStyle = mcol; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, y0); ctx.lineTo(xr, y0);
    const zz = 5;
    for (let i = 0; i <= 4; i++) ctx.lineTo(xr + (i % 2 ? -zz : zz) * 0.6, y0 + (d.w * s) * (i + 1) / 5);
    ctx.lineTo(xr, y0 + d.w * s); ctx.lineTo(x0, y0 + d.w * s); ctx.closePath();
    ctx.fill(); ctx.stroke();

    const hx = (i) => x0 + (d.a + i * (nl > 1 ? d.pl : 0)) * s;
    const hy = (j) => yc + (j - (nw - 1) / 2) * (nw > 1 ? d.pw : 0) * s;
    const rh = (d.dh / 2) * s, rb = (d.d / 2) * s;

    // Net section highlight: the row of holes nearest to the load
    const xn = hx(nl - 1);
    if (lim.id === 'netTension') {
        ctx.strokeStyle = COLORS.hit; ctx.lineWidth = 3.2; ctx.lineCap = 'butt';
        let y = y0;
        const cuts = Array.from({ length: nw }, (_, j) => [hy(j) - rh, hy(j) + rh]);
        cuts.forEach(([c1, c2]) => { ctx.beginPath(); ctx.moveTo(xn, y); ctx.lineTo(xn, c1); ctx.stroke(); y = c2; });
        ctx.beginPath(); ctx.moveTo(xn, y); ctx.lineTo(xn, y0 + d.w * s); ctx.stroke();
        ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeStyle = rgba(COLORS.hit, 0.6);
        ctx.beginPath(); ctx.moveTo(xn, y0 - 8); ctx.lineTo(xn, y0 + d.w * s + 8); ctx.stroke(); ctx.setLineDash([]);
    }

    // Tear-out planes of the bolts in the end column
    if (lim.id === 'tearOut') {
        for (let j = 0; j < nw; j++) {
            ctx.strokeStyle = COLORS.hit; ctx.lineWidth = 2.6; ctx.setLineDash([5, 3]);
            [-1, 1].forEach(sg => {
                ctx.beginPath(); ctx.moveTo(x0, hy(j) + sg * rh); ctx.lineTo(hx(0) - rh * 0.2, hy(j) + sg * rh); ctx.stroke();
            });
            ctx.setLineDash([]);
            ctx.fillStyle = rgba(COLORS.hit, 0.14);
            ctx.fillRect(x0, hy(j) - rh, hx(0) - rh - x0, 2 * rh);
        }
    }

    // Holes and bolts
    for (let i = 0; i < nl; i++) {
        for (let j = 0; j < nw; j++) {
            const cx = hx(i), cy = hy(j);
            ctx.lineWidth = 1.2; ctx.strokeStyle = THEME.steel; ctx.fillStyle = THEME.bg;
            ctx.beginPath(); ctx.arc(cx, cy, rh, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = lim.id === 'boltShear' ? rgba(COLORS.hit, 0.55) : rgba(COLORS.bolt, 0.30);
            ctx.strokeStyle = lim.id === 'boltShear' ? COLORS.hit : COLORS.bolt; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(cx, cy, rb, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            // bearing contact: the left side of the hole / bolt (the member is pulled to the right)
            if (lim.id === 'memberBearing' || lim.id === 'boltBearing') {
                ctx.strokeStyle = COLORS.hit; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
                const rr = lim.id === 'memberBearing' ? rh : rb;
                ctx.beginPath(); ctx.arc(cx, cy, rr, Math.PI * 0.62, Math.PI * 1.38); ctx.stroke(); ctx.lineCap = 'butt';
            }
        }
    }

    // Dimensions
    const yb = y0 + d.w * s + 14;
    dimH(ctx, x0, hx(0), yb, d.text.a);
    if (nl > 1) dimH(ctx, hx(0), hx(1), yb + 30, d.text.pl);
    dimV(ctx, x0 - 12, y0, y0 + d.w * s, d.text.w, { rotate: true });
    if (nw > 1) {
        const xd = hx(nl - 1) + rh + 12;
        dimV(ctx, Math.min(xd, xr - 8), hy(0), hy(1), d.text.pw, { side: 'right' });
    }

    // Load: the member is pulled to the right
    const ax = xr + 8;
    arrow(ctx, ax, yc, 42, 0, COLORS.load, 2.6);
    label(ctx, d.text.load, ax + 20, yc - 14, { align: 'center', color: COLORS.load, font: THEME.fontBold, bg: false });
}

function drawSection(ctx, area, d) {
    const butt = d.type === 'butt';
    const lim = d.limit || {};
    const stack = butt ? d.t1 + 2 * d.t2 : d.t1 + d.t2;
    const headH = 0.65 * d.d;
    const padT = 34, padB = 26, padX = 46;
    const s = Math.min((area.h - padT - padB) / (stack + 2 * headH + 0.4 * d.d), (area.w - 2 * padX) / (7.4 * d.d));
    const cx = area.x + area.w / 2;
    const total = (stack + 2 * headH) * s;
    let y = area.y + padT + ((area.h - padT - padB) - total) / 2 + headH * s;     // top of the first member
    const ext = 3.6 * d.d * s, inn = 1.5 * d.d * s;
    const bw = d.d * s;

    label(ctx, d.text.section, area.x + 8, area.y + 12, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Layers, top to bottom
    const layers = butt
        ? [{ g: 'g2', t: d.t2, c: COLORS.member2, dir: -1 }, { g: 'g1', t: d.t1, c: COLORS.member1, dir: 1 }, { g: 'g2', t: d.t2, c: COLORS.member2, dir: -1 }]
        : [{ g: 'g1', t: d.t1, c: COLORS.member1, dir: -1 }, { g: 'g2', t: d.t2, c: COLORS.member2, dir: 1 }];
    const yTop = y;
    const rects = [];
    layers.forEach(L => {
        const h = L.t * s;
        const x1 = L.dir < 0 ? cx - ext : cx - inn;
        const x2 = L.dir < 0 ? cx + inn : cx + ext;
        rects.push({ ...L, x1, x2, y1: y, y2: y + h });
        y += h;
    });
    const yBot = y;

    // Members
    rects.forEach(R => {
        ctx.fillStyle = rgba(R.c, 0.16); ctx.strokeStyle = R.c; ctx.lineWidth = 1.4;
        ctx.fillRect(R.x1, R.y1, R.x2 - R.x1, R.y2 - R.y1); ctx.strokeRect(R.x1, R.y1, R.x2 - R.x1, R.y2 - R.y1);
    });

    // Bolt: head, shank, nut
    const hw = 1.55 * bw;
    const boltCol = COLORS.bolt;
    ctx.fillStyle = rgba(boltCol, 0.35); ctx.strokeStyle = boltCol; ctx.lineWidth = 1.4;
    ctx.fillRect(cx - hw / 2, yTop - headH * s, hw, headH * s); ctx.strokeRect(cx - hw / 2, yTop - headH * s, hw, headH * s);
    ctx.fillRect(cx - hw / 2, yBot, hw, headH * s); ctx.strokeRect(cx - hw / 2, yBot, hw, headH * s);
    ctx.fillRect(cx - bw / 2, yTop, bw, yBot - yTop); ctx.strokeRect(cx - bw / 2, yTop, bw, yBot - yTop);

    // Bolt bearing highlight: the bolt where it touches the group with the smallest thickness
    if (lim.id === 'boltBearing') {
        rects.filter(R => R.g === lim.group).forEach(R => {
            ctx.fillStyle = rgba(COLORS.hit, 0.6); ctx.fillRect(cx - bw / 2, R.y1, bw, R.y2 - R.y1);
            ctx.strokeStyle = COLORS.hit; ctx.lineWidth = 1.6; ctx.strokeRect(cx - bw / 2, R.y1, bw, R.y2 - R.y1);
        });
    }
    // Member highlight (bearing, net tension, tear-out)
    if (['memberBearing', 'netTension', 'tearOut'].includes(lim.id)) {
        rects.filter(R => R.g === lim.group).forEach(R => {
            ctx.strokeStyle = COLORS.hit; ctx.lineWidth = 2.4; ctx.strokeRect(R.x1, R.y1, R.x2 - R.x1, R.y2 - R.y1);
        });
    }

    // Shear planes: the interfaces between members
    const planesY = [];
    for (let i = 0; i < rects.length - 1; i++) planesY.push(rects[i].y2);
    planesY.forEach(py => {
        ctx.strokeStyle = lim.id === 'boltShear' ? COLORS.hit : THEME.text; ctx.lineWidth = lim.id === 'boltShear' ? 2.8 : 1.2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath(); ctx.moveTo(cx - bw / 2 - 8, py); ctx.lineTo(cx + bw / 2 + 8, py); ctx.stroke();
        ctx.setLineDash([]);
    });
    label(ctx, d.text.planes, cx, yBot + headH * s + 14, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Loads on the members (per bolt)
    const arrowLen = Math.min(34, Math.max(22, area.w * 0.07));
    rects.forEach(R => {
        const yy = (R.y1 + R.y2) / 2;
        const half = butt && R.g === 'g2';
        if (R.dir > 0) { arrow(ctx, R.x2 + 4, yy, arrowLen, 0, COLORS.load, 2.2); label(ctx, half ? d.text.loadHalf : d.text.loadBolt, R.x2 + 4 + arrowLen / 2, yy - 11, { align: 'center', color: COLORS.load, font: THEME.fontSmall, bg: false }); }
        else { arrow(ctx, R.x1 - 4, yy, -arrowLen, 0, COLORS.load, 2.2); label(ctx, half ? d.text.loadHalf : d.text.loadBolt, R.x1 - 4 - arrowLen / 2, yy - 11, { align: 'center', color: COLORS.load, font: THEME.fontSmall, bg: false }); }
    });

    // Thickness dimensions, drawn inside the free band of each member
    const r1 = rects.find(R => R.g === 'g1'), r2 = rects.find(R => R.g === 'g2');
    dimV(ctx, cx + inn + 8, r1.y1, r1.y2, d.text.t1, { side: 'right' });
    dimV(ctx, cx - inn - 8, r2.y1, r2.y2, d.text.t2, { side: 'left' });
}

/* =============================================================================
   BARS: maximum load of every mode
   ============================================================================= */

/**
 * @param {Object} d
 * @param {Array<{label:string, id:string, value:number, limiting:boolean, text:string}>} d.rows
 * @param {number} d.load            the explored load (same unit as value), NaN for none
 * @param {Object} d.text            ready strings: loadLabel, axis
 */
export function drawModes(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const n = d.rows.length;
    const labW = Math.min(160, W * 0.42), padR = 60, padT = 24, padB = 40;
    const x0 = labW, x1 = W - padR;
    const vmax = Math.max(...d.rows.map(r => r.value), isFinite(d.load) ? d.load : 0) * 1.1 || 1;
    const rowH = (H - padT - padB) / n;
    const X = (v) => x0 + (v / vmax) * (x1 - x0);

    // Grid and axis
    const ticks = niceTicks(0, vmax, 4);
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    ticks.forEach(t => { ctx.beginPath(); ctx.moveTo(X(t), padT); ctx.lineTo(X(t), H - padB); ctx.stroke(); });
    ticks.forEach(t => label(ctx, String(t), X(t), H - padB + 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    label(ctx, d.text.axis, (x0 + x1) / 2, H - 7, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });

    if (isFinite(d.load)) {
        ctx.strokeStyle = COLORS.load; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(X(d.load), padT - 6); ctx.lineTo(X(d.load), H - padB); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, d.text.loadLabel, X(d.load), 10, { align: 'center', color: COLORS.load, font: THEME.fontBold, bg: false });
    }

    d.rows.forEach((r, i) => {
        const yc = padT + rowH * (i + 0.5);
        const bh = Math.min(18, rowH * 0.62);
        const col = COLORS.modes[r.id];
        const over = isFinite(d.load) && r.value < d.load;
        ctx.fillStyle = over ? rgba(COLORS.hit, 0.55) : rgba(col, r.limiting ? 0.95 : 0.5);
        ctx.fillRect(x0, yc - bh / 2, Math.max(1, X(r.value) - x0), bh);
        if (r.limiting) { ctx.strokeStyle = THEME.text; ctx.lineWidth = 1.4; ctx.strokeRect(x0, yc - bh / 2, Math.max(1, X(r.value) - x0), bh); }
        label(ctx, r.label, labW - 8, yc, { align: 'right', color: r.limiting ? THEME.text : THEME.muted, font: r.limiting ? THEME.fontBold : THEME.fontSmall, bg: false });
        label(ctx, r.text, X(r.value) + 6, yc, { color: over ? COLORS.hit : THEME.text, font: THEME.fontSmall });
    });

}

/* =============================================================================
   SWEEP: maximum load of each mode against one variable
   ============================================================================= */

/**
 * @param {Object} d
 * @param {number[]} d.xs            values of the variable (display units)
 * @param {Object<string,number[]>} d.series   mode id -> maximum load (display units), NaN where invalid
 * @param {number[]} d.envelope
 * @param {number} d.current         the current value of the variable (display units)
 * @param {number} d.load            the load (display units), NaN for none
 * @param {Object<string,string>} d.names  mode id -> legend text
 * @param {Object} d.text            ready strings: xLabel, yLabel, currentLabel, loadLabel, envelope
 * @param {boolean} d.integerX       the variable takes whole numbers (bolts)
 */
export function drawSweep(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    const ids = Object.keys(d.series).filter(id => d.series[id].some(v => isFinite(v)));
    const legendRows = Math.ceil((ids.length + 1) / 2);
    const padL = 52, padR = 14, padT = 22, padB = 38 + legendRows * 15;
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
    const xmin = d.xs[0], xmax = d.xs[d.xs.length - 1];
    const all = [...ids.flatMap(id => d.series[id].filter(isFinite)), ...(isFinite(d.load) ? [d.load] : [])];
    // keep the useful part: up to 1.6 x the largest envelope value
    const envMax = Math.max(...d.envelope.filter(isFinite), 1e-9);
    const ymax = Math.min(Math.max(...all, 1e-9), envMax * 1.8) * 1.05;
    const X = (v) => x0 + ((v - xmin) / ((xmax - xmin) || 1)) * (x1 - x0);
    const Y = (v) => y1 - (v / ymax) * (y1 - y0);

    const yt = niceTicks(0, ymax, 5), xt = d.integerX ? d.xs : niceTicks(xmin, xmax, 5);
    ctx.strokeStyle = THEME.grid; ctx.lineWidth = 1;
    yt.forEach(t => { ctx.beginPath(); ctx.moveTo(x0, Y(t)); ctx.lineTo(x1, Y(t)); ctx.stroke(); });
    yt.forEach(t => label(ctx, String(t), x0 - 6, Y(t), { align: 'right', color: THEME.muted, font: THEME.fontSmall, bg: false }));
    xt.forEach(t => { if (t >= xmin && t <= xmax) label(ctx, String(t), X(t), y1 + 11, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false }); });
    label(ctx, d.text.xLabel, (x0 + x1) / 2, y1 + 25, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.yLabel, 6, 10, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    const line = (ys, color, width, dash) => {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
        ctx.beginPath(); let pen = false;
        ys.forEach((v, i) => {
            if (!isFinite(v)) { pen = false; return; }
            const px = X(d.xs[i]), py = Y(v);
            if (!pen) { ctx.moveTo(px, py); pen = true; } else ctx.lineTo(px, py);
        });
        ctx.stroke(); ctx.setLineDash([]);
        if (d.integerX) ys.forEach((v, i) => { if (isFinite(v)) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(d.xs[i]), Y(v), 2.6, 0, Math.PI * 2); ctx.fill(); } });
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 4); ctx.clip();      // lines that leave the plot are cut, not flattened
    ids.forEach(id => line(d.series[id], rgba(COLORS.modes[id], 0.85), 1.6));
    line(d.envelope, THEME.text, 3);
    ctx.restore();

    if (isFinite(d.current) && d.current >= xmin && d.current <= xmax) {
        ctx.strokeStyle = THEME.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(X(d.current), y0); ctx.lineTo(X(d.current), y1); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, d.text.currentLabel, X(d.current), y0 - 8, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    }
    if (isFinite(d.load) && d.load <= ymax) {
        ctx.strokeStyle = COLORS.load; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(x0, Y(d.load)); ctx.lineTo(x1, Y(d.load)); ctx.stroke(); ctx.setLineDash([]);
        label(ctx, d.text.loadLabel, x1 - 4, Y(d.load) - 9, { align: 'right', color: COLORS.load, font: THEME.fontSmall, bg: false });
    }

    // Legend
    const items = [...ids.map(id => [COLORS.modes[id], d.names[id]]), [THEME.text, d.text.envelope]];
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
