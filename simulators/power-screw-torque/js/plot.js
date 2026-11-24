/**
 * @module plot
 * @description
 * HTML5 Canvas renderers for the Power Screw Torque & Efficiency simulator.
 * engsimapp.com
 *
 * Public API:
 *   drawThreadDiagram(canvas, data)   unwrapped-thread triangle with the forces
 *                                     on the load block, plus a lambda vs phi bar.
 *   drawTorqueBreakdown(canvas, data) raise / lower torque split into thread
 *                                     and collar contributions.
 *   drawMessage(canvas, text)         placeholder when the inputs are invalid.
 *
 * Depends on: nothing. No physics here: the simulator passes ready numbers and
 * ready-formatted label strings, so this module is unit-agnostic.
 *
 * The canvases keep their own dark theme regardless of the site theme (same
 * as the other simulators). Honours devicePixelRatio; the caller redraws on
 * resize and on fullscreen changes.
 *
 * Note: the triangle's angle is EXAGGERATED for readability (a real lead
 * angle of 3-8 degrees would be a flat sliver). The bars below show the
 * true angles.
 */

'use strict';

const THEME = {
    bg: '#0f1117',
    text: '#e2e8f0',
    muted: '#94a3b8',
    faint: '#4a5568',
    grid: '#1e2533',
    wedge: '#3b82f6',
    wedgeFill: 'rgba(59, 130, 246, 0.09)',
    block: '#64748b',
    blockFill: 'rgba(100, 116, 139, 0.55)',
    force: '#f87171',     // F
    normal: '#60a5fa',    // N
    friction: '#fbbf24',  // fN
    push: '#34d399',      // P
    good: '#34d399',
    bad: '#f87171',
    thread: '#3b82f6',
    collar: '#fbbf24',
    labelBg: 'rgba(15, 17, 23, 0.62)',
    font: '12px "Inter", "Segoe UI", sans-serif',
    fontSmall: '11px "Inter", "Segoe UI", sans-serif',
    fontBold: 'bold 12px "Inter", "Segoe UI", sans-serif',
    mono: '11px "JetBrains Mono", "Courier New", monospace'
};

/* -- Canvas setup --------------------------------------------- */

let viewW = 0;   // CSS width of the canvas being drawn (labels are kept inside it)

function setupHiDPI(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    viewW = rect.width;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);   // reset so frames never accumulate scale
    ctx.scale(dpr, dpr);
    return { ctx, W: rect.width, H: rect.height };
}

function clearBg(ctx, W, H) {
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, W, H);
}

/* -- Drawing helpers ------------------------------------------ */

function label(ctx, text, x, y, opts = {}) {
    const { align = 'left', color = THEME.text, font = THEME.font, bg = true } = opts;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    let left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (viewW > 0) left = Math.max(4, Math.min(left, viewW - 4 - w));   // keep inside the canvas
    if (bg) {
        ctx.fillStyle = THEME.labelBg;
        ctx.fillRect(left - 3, y - 8, w + 6, 16);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, left, y);
}

/** Arrow from (x, y) with vector (dx, dy) in px. Returns the tip. */
function arrow(ctx, x, y, dx, dy, color, width = 2) {
    const len = Math.hypot(dx, dy);
    if (len < 1) return { x, y };
    const ux = dx / len, uy = dy / len;
    const tx = x + dx, ty = y + dy;
    const head = Math.min(9, len * 0.45);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx - ux * head * 0.6, ty - uy * head * 0.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - ux * head + uy * head * 0.45, ty - uy * head - ux * head * 0.45);
    ctx.lineTo(tx - ux * head - uy * head * 0.45, ty - uy * head + ux * head * 0.45);
    ctx.closePath();
    ctx.fill();
    return { x: tx, y: ty };
}

/** Length in px for a force: proportional to its size, never tiny. */
function arrowLen(value, ref, refPx, minPx) {
    return Math.max(minPx, (Math.abs(value) / ref) * refPx);
}

/* -- Public: message ------------------------------------------ */

export function drawMessage(canvas, text) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    label(ctx, text, W / 2, H / 2, { align: 'center', color: THEME.muted, bg: false });
}

/* -- Public: unwrapped thread diagram ------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {'raise'|'lower'} d.mode
 * @param {number} d.lambda_deg   true lead angle (degrees)
 * @param {number} d.phi_deg      true friction angle (degrees)
 * @param {number} d.F            axial load (any unit, only the ratios matter)
 * @param {number} d.N            normal force, same unit as F
 * @param {number} d.fN           friction force, same unit as F
 * @param {number} d.P            signed tangential force for the current mode
 *                                (raise: >0 pushes up; lower: >0 pushes down)
 * @param {number} d.progress     0..1 position of the block along the incline
 * @param {Object} d.text         ready strings: F, N, fN, P, lambda, lambdaShort,
 *                                phiShort, caption, base ("pi*dm"), lead ("l")
 */
export function drawThreadDiagram(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const raise = d.mode === 'raise';
    const holds = d.phi_deg >= d.lambda_deg;

    // Layout: incline area on top, angle bars at the bottom.
    const barsH = Math.min(86, H * 0.27);
    const areaTop = 30;
    const areaBottom = H - barsH - 22;
    const marginX = Math.max(16, W * 0.05);

    // Exaggerated drawing angle (monotonic in the true lead angle).
    const theta = Math.min(52, 26 + d.lambda_deg * 1.5) * Math.PI / 180;
    let bw = W - 2 * marginX - 28;
    let bh = bw * Math.tan(theta);
    const availH = areaBottom - areaTop;
    if (bh > availH) { bh = availH; bw = bh / Math.tan(theta); }
    const x0 = (W - bw) / 2 - 10;
    const yBase = areaBottom;
    const A = { x: x0, y: yBase };
    const B = { x: x0 + bw, y: yBase };
    const C = { x: x0 + bw, y: yBase - bh };

    // Wedge
    ctx.fillStyle = THEME.wedgeFill;
    ctx.strokeStyle = THEME.wedge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Dimension labels
    label(ctx, d.text.base, (A.x + B.x) / 2, A.y + 12, { align: 'center', color: THEME.muted, font: THEME.fontSmall, bg: false });
    label(ctx, d.text.lead, B.x + 9, (B.y + C.y) / 2, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Lead-angle arc at A
    ctx.strokeStyle = THEME.muted;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(A.x, A.y, 38, -theta, 0);
    ctx.stroke();
    label(ctx, d.text.lambda, A.x + 46, A.y - 9, { color: THEME.muted, font: THEME.fontSmall, bg: false });

    // Block on the incline (centre of its base is the contact point)
    const u = { x: Math.cos(theta), y: -Math.sin(theta) };        // along the incline, upward
    const n = { x: -Math.sin(theta), y: -Math.cos(theta) };       // outward normal
    const s = 0.30 + 0.50 * d.progress;
    const px = A.x + (C.x - A.x) * s;                             // contact point
    const py = A.y + (C.y - A.y) * s;
    const bwid = 40, bhgt = 22;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-theta);
    ctx.fillStyle = THEME.blockFill;
    ctx.strokeStyle = THEME.block;
    ctx.lineWidth = 1.5;
    ctx.fillRect(-bwid / 2, -bhgt, bwid, bhgt);
    ctx.strokeRect(-bwid / 2, -bhgt, bwid, bhgt);
    ctx.restore();
    const cx = px + n.x * (bhgt / 2);                             // block centre
    const cy = py + n.y * (bhgt / 2);

    // Arrow lengths: proportional to the force, never tiny, F never reaches the base.
    const REF = Math.max(34, Math.min(58, bh * 0.26));
    const minPx = 28;

    const labels = [];

    // F (down)
    const tipF = arrow(ctx, cx, cy, 0, REF, THEME.force);
    labels.push([d.text.F, tipF.x + 8, tipF.y - 2, { color: THEME.force, font: THEME.fontBold }]);

    // N (perpendicular to the incline, away from the surface)
    const lN = Math.max(REF * 1.35, arrowLen(d.N, d.F, REF, minPx));
    const tipN = arrow(ctx, cx, cy, n.x * lN, n.y * lN, THEME.normal);
    labels.push([d.text.N, tipN.x + 8, tipN.y - 6, { color: THEME.normal }]);

    // Friction along the incline, drawn on the contact surface, opposing the motion
    const fdir = raise ? -1 : 1;                                  // raise: down-incline; lower: up-incline
    const lf = arrowLen(d.fN, d.F, REF, minPx);
    const tipf = arrow(ctx, px, py, u.x * lf * fdir, u.y * lf * fdir, THEME.friction);
    labels.push([d.text.fN, tipf.x + (fdir > 0 ? 8 : -8), tipf.y + 16,
        { align: fdir > 0 ? 'left' : 'right', color: THEME.friction }]);

    // P: horizontal push at the block's side. raise: from the left; lower: from the right (> 0).
    const pDir = (raise ? 1 : -1) * (d.P >= 0 ? 1 : -1);          // +1 = pointing right
    const lP = arrowLen(d.P, d.F, REF, minPx);
    const gap = (bwid / 2) * Math.cos(theta) + 3;
    const tipX = cx - pDir * gap;                                 // arrow ends at the block's side
    const tailX = tipX - pDir * lP;
    const pY = cy - 4;
    arrow(ctx, tailX, pY, pDir * lP, 0, THEME.push, 2.4);
    labels.push([d.text.P, tailX, pY - 16, { align: pDir > 0 ? 'left' : 'right', color: THEME.push, font: THEME.fontBold }]);

    labels.forEach(([t, x, y, o]) => label(ctx, t, x, y, o));

    // Not-to-scale note
    label(ctx, 'Angle exaggerated for clarity', W - 10, 14, { align: 'right', color: THEME.faint, font: THEME.fontSmall, bg: false });

    // Angle bars: true lambda and phi
    const by0 = H - barsH + 2;
    const labelW = 22, valW = 62;
    const barX = marginX + labelW;
    const barMax = W - marginX - valW - barX;
    const scaleMax = Math.max(d.lambda_deg, d.phi_deg, 1e-6) * 1.15;
    const rowH = 16, gapY = 8;
    [
        { sym: '\u03BB', v: d.lambda_deg, color: THEME.thread, str: d.text.lambdaShort },
        { sym: '\u03C6', v: d.phi_deg, color: holds ? THEME.good : THEME.bad, str: d.text.phiShort }
    ].forEach((row, i) => {
        const y = by0 + i * (rowH + gapY);
        label(ctx, row.sym, marginX, y + rowH / 2, { color: THEME.muted, font: THEME.fontBold, bg: false });
        ctx.fillStyle = THEME.grid;
        ctx.fillRect(barX, y, barMax, rowH);
        ctx.fillStyle = row.color;
        ctx.fillRect(barX, y, Math.max(2, (row.v / scaleMax) * barMax), rowH);
        label(ctx, row.str, barX + barMax + 8, y + rowH / 2, { color: THEME.text, font: THEME.mono, bg: false });
    });
    label(ctx, d.text.caption, W / 2, by0 + 2 * (rowH + gapY) + 6, {
        align: 'center', color: holds ? THEME.good : THEME.bad, font: THEME.fontBold, bg: false
    });
}

/* -- Public: torque breakdown --------------------------------- */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} d
 * @param {{thread:number, collar:number, total:number}} d.raise  display units
 * @param {{thread:number, collar:number, total:number}} d.lower  display units
 * @param {boolean} d.collarEnabled
 * @param {Object} d.text   {unit, raise, lower, thread, collar, fmt: (v)=>string}
 */
export function drawTorqueBreakdown(canvas, d) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);

    const rows = [
        { name: d.text.raise, v: d.raise },
        { name: d.text.lower, v: d.lower }
    ];
    const padL = 86, padR = 14, top = 34;
    const plotW = W - padL - padR;
    const vals = [0];
    rows.forEach(r => {
        const th = r.v.thread, tot = r.v.total;
        vals.push(th, tot, th + (d.collarEnabled ? r.v.collar : 0));
    });
    const hi = Math.max(...vals);
    const rawLo = Math.min(...vals);
    const lo = rawLo < 0 ? rawLo - 0.04 * hi : 0;   // keep a small negative sliver visible
    const span = (hi - lo) || 1;
    const x = (v) => padL + ((v - lo) / span) * plotW * 0.86;
    const zeroX = x(0);

    // Legend
    ctx.font = THEME.fontSmall;
    let lx = padL;
    const legend = [[THEME.thread, d.text.thread]].concat(d.collarEnabled ? [[THEME.collar, d.text.collar]] : []);
    legend.forEach(([c, t]) => {
        ctx.fillStyle = c; ctx.fillRect(lx, 12, 10, 10);
        label(ctx, t, lx + 14, 17, { color: THEME.muted, font: THEME.fontSmall, bg: false });
        lx += 14 + ctx.measureText(t).width + 16;
    });
    label(ctx, d.text.unit, W - padR, 17, { align: 'right', color: THEME.faint, font: THEME.fontSmall, bg: false });

    const rowH = Math.min(30, (H - top - 16) / 2 - 18);
    rows.forEach((r, i) => {
        const y = top + i * (rowH + 34);
        label(ctx, r.name, 8, y + rowH / 2, { color: THEME.text, font: THEME.fontBold, bg: false });

        // Stacked segments: thread from 0, collar stacked after it
        const th = r.v.thread;
        const col = d.collarEnabled ? r.v.collar : 0;
        ctx.fillStyle = THEME.thread;
        ctx.fillRect(Math.min(x(0), x(th)), y, Math.max(3, Math.abs(x(th) - x(0))), rowH);
        if (col !== 0) {
            ctx.fillStyle = THEME.collar;
            ctx.fillRect(Math.min(x(th), x(th + col)), y, Math.max(2, Math.abs(x(th + col) - x(th))), rowH);
        }

        // Total marker
        const tx = x(th + col);
        ctx.strokeStyle = THEME.text;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(tx, y - 4); ctx.lineTo(tx, y + rowH + 4); ctx.stroke();
        label(ctx, d.text.fmt(r.v.total), tx + 6, y + rowH / 2, { color: THEME.text, font: THEME.fontBold, bg: false });

        // Breakdown line
        const parts = d.collarEnabled
            ? `${d.text.fmt(th)} + ${d.text.fmt(col)}`
            : d.text.fmt(th);
        label(ctx, parts, zeroX + 6, y + rowH + 14, { color: THEME.muted, font: THEME.mono, bg: false });
    });

    // Zero axis
    ctx.strokeStyle = THEME.faint;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(zeroX, top - 8); ctx.lineTo(zeroX, H - 8); ctx.stroke();
    ctx.setLineDash([]);
}
