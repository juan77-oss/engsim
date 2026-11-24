/**
 * canvas-utils.js - Canvas helpers shared by the fasteners simulators
 * engsimapp.com
 *
 * HiDPI setup, themed labels that stay inside the canvas, and arrows.
 * The canvases keep their own dark theme regardless of the site theme (same
 * as the other simulators). The caller redraws on resize and fullscreen.
 */

'use strict';

export const THEME = {
    bg: '#0f1117',
    text: '#e2e8f0',
    muted: '#94a3b8',
    faint: '#4a5568',
    grid: '#1e2533',
    bolt: '#3b82f6',
    boltFill: 'rgba(59, 130, 246, 0.18)',
    member: '#fbbf24',
    memberFill: 'rgba(251, 191, 36, 0.16)',
    proof: '#f87171',
    good: '#34d399',
    bad: '#f87171',
    steel: '#64748b',
    labelBg: 'rgba(15, 17, 23, 0.62)',
    font: '12px "Inter", "Segoe UI", sans-serif',
    fontSmall: '11px "Inter", "Segoe UI", sans-serif',
    fontBold: 'bold 12px "Inter", "Segoe UI", sans-serif',
    mono: '11px "JetBrains Mono", "Courier New", monospace'
};

let viewW = 0;   // CSS width of the canvas being drawn (labels are kept inside it)

export function setupHiDPI(canvas) {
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

export function clearBg(ctx, W, H) {
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, W, H);
}

/** Text label, kept inside the canvas, with an optional soft background. */
export function label(ctx, text, x, y, opts = {}) {
    const { align = 'left', color = THEME.text, font = THEME.font, bg = true } = opts;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    let left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (viewW > 0) left = Math.max(4, Math.min(left, viewW - 4 - w));
    if (bg) {
        ctx.fillStyle = THEME.labelBg;
        ctx.fillRect(left - 3, y - 8, w + 6, 16);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, left, y);
}

/** Arrow from (x, y) with vector (dx, dy) in px. Returns the tip. */
export function arrow(ctx, x, y, dx, dy, color, width = 2) {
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

export function drawMessage(canvas, text) {
    const { ctx, W, H } = setupHiDPI(canvas);
    clearBg(ctx, W, H);
    label(ctx, text, W / 2, H / 2, { align: 'center', color: THEME.muted, bg: false });
}

export default { THEME, setupHiDPI, clearBg, label, arrow, drawMessage };
