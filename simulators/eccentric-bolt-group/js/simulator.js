/**
 * simulator.js - Eccentric Bolt Group
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The pattern, load and check inputs, the custom-position table
 *   - Orchestration of core.js and plot.js, output writing, dragging on the diagram
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt size and class inputs (-> shared joint-form.js)
 *
 * UNITS: the physics runs in base units (mm, N, N*mm, MPa). The unit selector CONVERTS the
 * typed values; the custom-position table keeps its positions in mm.
 *
 * DRAGGING: pointer events on the group canvas move the load point (and the bolts of a custom
 * pattern). The view is frozen while dragging so the point does not slip away from the pointer.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, LABELS, NEW_BOLT } from './constants.js';
import { toBase, fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), pattern: $('select-pattern'),
    patGrid: $('pat-grid'), patCircle: $('pat-circle'), patCustom: $('pat-custom'),
    nx: $('input-nx'), ny: $('input-ny'), sx: $('input-sx'), sy: $('input-sy'),
    circleN: $('input-circle-n'), radius: $('input-radius'), start: $('input-start'),
    customTable: $('custom-table'), btnAddBolt: $('btn-add-bolt'),
    load: $('input-load'), angle: $('input-angle'), lx: $('input-load-x'), ly: $('input-load-y'), m0: $('input-m0'),
    threads: $('check-threads'), t: $('input-t'), sym: $('input-sym'),
    showPrimary: $('check-primary'), showSecondary: $('check-secondary'), showResultant: $('check-resultant'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasGroup: $('fx-canvas-group'), canvasVector: $('fx-canvas-vector'),
    boltRows: $('bolt-rows'), tableUnits: $('table-units')
};
const OUT = Object.fromEntries([
    'n', 'xc', 'yc', 'sr2', 'v', 'm', 'crit', 'rmax', 'fprim', 'fsec', 'rmin', 'ratio',
    'tau', 'sigb', 'nshear', 'nbolt', 'nmember'
].map(k => [k, $(`out-${k}`)]));

const form = createJointForm({
    extraUnitInputs: [[DOM.sx, 'length'], [DOM.sy, 'length'], [DOM.radius, 'length'], [DOM.load, 'forceK'],
        [DOM.lx, 'length'], [DOM.ly, 'length'], [DOM.m0, 'momentK'], [DOM.t, 'length'], [DOM.sym, 'stress']],
    extraFields: {
        nx: DOM.nx, ny: DOM.ny, sx: DOM.sx, sy: DOM.sy, n: DOM.circleN, radius: DOM.radius, startDeg: DOM.start,
        F: DOM.load, angle: DOM.angle, loadx: DOM.lx, M0: DOM.m0
    },
    onChange: () => calculate()
});
const { fmt, fmtU, show } = form;

/* -- State ----------------------------------------------------------------------- */
let last = null;                                   // { spec, r }
let customBolts = [];                              // [{x, y, d}] in base units (mm); d = NaN means "same size"
let shownSystem = null;                            // system the custom table was rendered in
let view = null;                                   // last view transform of the group canvas
let drag = null;                                   // { kind, index, view } while dragging

const num = form.num;
const ratio = (v) => (isFinite(v) ? v.toFixed(2) : '\u2014');
const orZero = (v) => (isFinite(v) ? v : 0);

/* -- Custom positions table ------------------------------------------------------------ */
function disp(base) { return Number(fromBase(form.getSystem(), 'length', base).toPrecision(5)); }

function renderCustomTable() {
    shownSystem = form.getSystem();
    const unit = unitLabel(shownSystem, 'length');
    DOM.customTable.textContent = '';
    const head = document.createElement('div');
    head.className = 'fx-custom-row fx-custom-head';
    ['', `x (${unit})`, `y (${unit})`, `d (${unit})`, ''].forEach(t => { const s = document.createElement('span'); s.textContent = t; head.appendChild(s); });
    DOM.customTable.appendChild(head);
    customBolts.forEach((b, i) => {
        const row = document.createElement('div');
        row.className = 'fx-custom-row';
        row.dataset.index = String(i);
        const lab = document.createElement('span');
        lab.className = 'fx-custom-label';
        lab.textContent = core.boltLabel(i, customBolts.length);
        row.appendChild(lab);
        ['x', 'y', 'd'].forEach(k => {
            const inp = document.createElement('input');
            inp.type = 'number'; inp.step = 'any'; inp.dataset.k = k; inp.setAttribute('aria-label', `Bolt ${lab.textContent} ${k}`);
            if (k === 'd') inp.placeholder = 'same';
            inp.value = isFinite(b[k]) ? String(disp(b[k])) : '';
            inp.addEventListener('input', () => {
                const v = inp.value.trim() === '' ? NaN : toBase(form.getSystem(), 'length', Number(inp.value));
                customBolts[i][k] = v;
                calculate();
            });
            row.appendChild(inp);
        });
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'fx-custom-del'; del.textContent = '\u00D7';
        del.setAttribute('aria-label', `Remove bolt ${lab.textContent}`);
        del.disabled = customBolts.length <= 1;
        del.addEventListener('click', () => { customBolts.splice(i, 1); renderCustomTable(); calculate(); });
        row.appendChild(del);
        DOM.customTable.appendChild(row);
    });
}

/** Update the values of the table inputs without rebuilding them (used while dragging). */
function syncCustomInputs() {
    DOM.customTable.querySelectorAll('.fx-custom-row[data-index]').forEach(row => {
        const b = customBolts[Number(row.dataset.index)];
        row.querySelectorAll('input').forEach(inp => {
            if (inp.dataset.k !== 'd') inp.value = isFinite(b[inp.dataset.k]) ? String(disp(b[inp.dataset.k])) : '';
        });
    });
}

function markCustomErrors(errors) {
    errors.forEach(e => {
        const m = /^bolt(\d+)$/.exec(e.field);
        if (!m) return;
        const row = DOM.customTable.querySelector(`.fx-custom-row[data-index="${m[1]}"]`);
        if (row) row.querySelectorAll('input').forEach(inp => inp.classList.add('sim-input--invalid'));
    });
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    const kind = DOM.pattern.value;
    if (kind === 'grid') {
        spec.pattern = { kind, nx: num(DOM.nx), ny: num(DOM.ny), sx: form.baseOf(DOM.sx, 'length'), sy: form.baseOf(DOM.sy, 'length') };
    } else if (kind === 'circle') {
        spec.pattern = { kind, n: num(DOM.circleN), radius: form.baseOf(DOM.radius, 'length'), startDeg: num(DOM.start) };
    } else {
        spec.pattern = { kind, bolts: customBolts.map(b => ({ x: b.x, y: b.y, d: b.d })) };
    }
    spec.load = {
        F: form.baseOf(DOM.load, 'forceK'),
        angleDeg: num(DOM.angle),
        x: form.baseOf(DOM.lx, 'length'),
        y: form.baseOf(DOM.ly, 'length'),
        M0: orZero(form.baseOf(DOM.m0, 'momentK'))
    };
    spec.check = {
        threadsInPlane: DOM.threads.checked,
        t: form.baseOf(DOM.t, 'length'),
        SyMember: form.baseOf(DOM.sym, 'stress')
    };
    return spec;
}

/* -- Results --------------------------------------------------------------------------------- */
function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    const tone = LABELS.verdict[r.verdict];
    const names = r.criticalSet.map(i => r.bolts[i].label).join(' and ');
    const f = [['shear', r.check.nShear], ['boltBearing', r.check.nBearingBolt], ['memberBearing', r.check.nBearingMember]]
        .filter(([, v]) => isFinite(v)).sort((a, b) => a[1] - b[1])[0];
    DOM.verdict.className = `status-banner status-banner--${tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent =
        `${r.criticalSet.length > 1 ? 'Critical bolts' : 'Critical bolt'} ${names}: R = ${fmtU('forceK', r.Rmax)}`;
    DOM.verdict.querySelector('.status-banner__message').textContent =
        `Lowest factor of safety ${f[1].toFixed(2)} (${LABELS.mode[f[0]]}).` +
        (r.verdict === 'fail' ? ' It is below 1: the bolt fails in that mode.' : '');
}

function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    DOM.boltRows.textContent = '';
    DOM.tableUnits.textContent = '';
    form.writeReadouts(null);
}

function writeResults(r) {
    const sys = form.getSystem();
    const c = r.check;
    const L2 = Math.pow(fromBase(sys, 'length', 1), 2) * r.Sr2;
    OUT.n.textContent = String(r.n);
    OUT.xc.textContent = fmt('length', r.xc);
    OUT.yc.textContent = fmt('length', r.yc);
    OUT.sr2.textContent = L2.toFixed(sys === 'SI' ? 0 : 2);
    OUT.sr2.parentElement.querySelector('.sim-result-unit').textContent = `${unitLabel(sys, 'length')}\u00B2`;
    OUT.v.textContent = fmt('forceK', Math.hypot(r.Fx, r.Fy));
    OUT.m.textContent = fmt('momentK', r.M);
    const crit = r.bolts[r.critical];
    OUT.crit.textContent = r.criticalSet.map(i => r.bolts[i].label).join(', ');
    OUT.rmax.textContent = fmt('forceK', r.Rmax);
    OUT.fprim.textContent = fmt('forceK', crit.primary.mag);
    OUT.fsec.textContent = fmt('forceK', crit.secondary.mag);
    OUT.rmin.textContent = fmt('forceK', r.Rmin);
    OUT.ratio.textContent = ratio(r.ratio);
    OUT.tau.textContent = fmt('stress', c.tau);
    OUT.sigb.textContent = fmt('stress', c.sigma_b);
    OUT.nshear.textContent = ratio(c.nShear);
    OUT.nbolt.textContent = ratio(c.nBearingBolt);
    OUT.nmember.textContent = ratio(c.nBearingMember);
    form.writeReadouts({ ...r.boltData, Fi: NaN });

    // Table of all bolts
    DOM.boltRows.textContent = '';
    r.bolts.forEach(b => {
        const tr = document.createElement('tr');
        if (r.criticalSet.includes(b.index)) tr.className = 'is-critical';
        [b.label, fmt('length', b.r), fmt('forceK', b.primary.mag), fmt('forceK', b.secondary.mag), fmt('forceK', b.R.mag)].forEach(t => {
            const td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
        });
        DOM.boltRows.appendChild(tr);
    });
    DOM.tableUnits.textContent = `r in ${unitLabel(sys, 'length')}; forces in ${unitLabel(sys, 'forceK')}.`;
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasGroup, 'Enter valid inputs to see the bolt group');
        plot.drawMessage(DOM.canvasVector, 'Enter valid inputs to see the critical bolt');
        view = null;
        return;
    }
    const r = last.r, L = last.spec.load, sys = form.getSystem();
    const f = (v) => fmtU('forceK', v);
    view = plot.drawGroup(DOM.canvasGroup, {
        bolts: r.bolts.map(b => ({ ...b, critical: r.criticalSet.includes(b.index) })),
        centroid: { x: r.xc, y: r.yc },
        load: { x: L.x, y: L.y, Fx: r.Fx, Fy: r.Fy },
        M: r.M,
        show: { primary: DOM.showPrimary.checked, secondary: DOM.showSecondary.checked, resultant: DOM.showResultant.checked },
        view: drag ? drag.view : undefined,
        text: {
            load: `F = ${f(r.F)}`,
            moment: `M = ${fmtU('momentK', Math.abs(r.M))} ${r.M > 0 ? '(ccw)' : '(cw)'}`,
            unitHint: `lengths in ${unitLabel(sys, 'length')}`
        }
    });
    const crit = r.bolts[r.critical];
    plot.drawVector(DOM.canvasVector, {
        primary: crit.primary, secondary: crit.secondary, R: crit.R,
        text: {
            primary: `F\u2032 = ${f(crit.primary.mag)}`,
            secondary: `F\u2033 = ${f(crit.secondary.mag)}`,
            resultant: `R = ${f(crit.R.mag)}`,
            angle: `Bolt ${crit.label}: R points ${crit.R.angleDeg.toFixed(0)}\u00B0 from +x`
        }
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function applyPatternModes() {
    const k = DOM.pattern.value;
    show(DOM.patGrid, k === 'grid');
    show(DOM.patCircle, k === 'circle');
    show(DOM.patCustom, k === 'custom');
}

function calculate() {
    form.clearErrors();
    form.applyModes();
    applyPatternModes();
    if (shownSystem !== form.getSystem()) renderCustomTable();
    const spec = readSpec();
    const res = core.solveGroup(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        markCustomErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    last = { spec, r: res.r };
    writeResults(res.r);
    renderVerdict(res.r);
    drawAll();
}

/* -- Dragging on the diagram ------------------------------------------------------------------------- */
function canvasPoint(e) {
    const rect = DOM.canvasGroup.getBoundingClientRect();
    const p = e.touches ? e.touches[0] : e;
    return { x: p.clientX - rect.left, y: p.clientY - rect.top };
}

function hitTest(px, py) {
    if (!view || !last) return null;
    const toScreen = (x, y) => ({ x: view.ox + x * view.scale, y: view.oy - y * view.scale });
    const L = last.spec.load, lp = toScreen(L.x, L.y);
    if (Math.hypot(px - lp.x, py - lp.y) <= 16) return { kind: 'load' };
    if (DOM.pattern.value === 'custom') {
        for (let i = last.r.bolts.length - 1; i >= 0; i--) {
            const b = last.r.bolts[i], bp = toScreen(b.x, b.y);
            if (Math.hypot(px - bp.x, py - bp.y) <= 16) return { kind: 'bolt', index: i };
        }
    }
    return null;
}

/** Model position (base units) from a pointer, snapped to a "round" step in the display units. */
function modelPoint(px, py, fixedView) {
    const sys = form.getSystem();
    const mmPerDisp = toBase(sys, 'length', 1);
    const pxPerDisp = fixedView.scale * mmPerDisp;
    const step = Math.pow(10, Math.floor(Math.log10(6 / pxPerDisp)));
    const snap = (mm) => toBase(sys, 'length', Math.round(fromBase(sys, 'length', mm) / step) * step);
    return { x: snap((px - fixedView.ox) / fixedView.scale), y: snap((fixedView.oy - py) / fixedView.scale) };
}

function onPointerDown(e) {
    const p = canvasPoint(e);
    const h = hitTest(p.x, p.y);
    if (!h) return;
    drag = { ...h, view };
    DOM.canvasGroup.setPointerCapture(e.pointerId);
    e.preventDefault();
}

function onPointerMove(e) {
    const p = canvasPoint(e);
    if (!drag) {
        DOM.canvasGroup.style.cursor = hitTest(p.x, p.y) ? 'grab' : 'default';
        return;
    }
    DOM.canvasGroup.style.cursor = 'grabbing';
    const m = modelPoint(p.x, p.y, drag.view);
    if (drag.kind === 'load') {
        form.setBase(DOM.lx, 'length', m.x);
        form.setBase(DOM.ly, 'length', m.y);
    } else {
        customBolts[drag.index].x = m.x;
        customBolts[drag.index].y = m.y;
        syncCustomInputs();
    }
    calculate();
}

function onPointerUp(e) {
    if (!drag) return;
    drag = null;
    try { DOM.canvasGroup.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
    drawAll();   // reframe the view
}

function onTouchStart(e) {
    const p = canvasPoint(e);
    if (hitTest(p.x, p.y)) e.preventDefault();   // stop the page from scrolling while a point is grabbed
}

/* -- Example ------------------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s, preload: undefined });
    DOM.pattern.value = s.pattern;
    [[DOM.nx, s.nx], [DOM.ny, s.ny], [DOM.sx, s.sx], [DOM.sy, s.sy], [DOM.circleN, s.circleN], [DOM.radius, s.radius],
     [DOM.start, s.startDeg], [DOM.load, s.F], [DOM.angle, s.angle], [DOM.lx, s.loadX], [DOM.ly, s.loadY], [DOM.m0, s.M0],
     [DOM.t, s.t], [DOM.sym, s.sy_member]].forEach(([el, v]) => form.setValue(el, v));
    DOM.threads.checked = s.threadsInPlane;
    customBolts = core.buildPattern({ kind: 'grid', nx: s.nx, ny: s.ny, sx: toBase(s.system, 'length', s.sx), sy: toBase(s.system, 'length', s.sy) })
        .map(b => ({ x: b.x, y: b.y, d: NaN }));
    renderCustomTable();
    calculate();
}

function onPatternChange() {
    if (DOM.pattern.value === 'custom' && last) {       // start the custom list from the pattern on screen
        customBolts = last.r.bolts.map(b => ({ x: b.x, y: b.y, d: NaN }));
        renderCustomTable();
    }
    calculate();
}

/* -- Fullscreen (per container, redraw on change) ----------------------------------------------------------------- */
function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function wireFullscreen() {
    document.querySelectorAll('.sim-chart-fullscreen-btn').forEach(btn => {
        const wrap = btn.closest('.sim-chart-wrap');
        if (!wrap) return;
        btn.addEventListener('click', () => {
            if (fsElement() === wrap) {
                (document.exitFullscreen || document.webkitExitFullscreen).call(document);
            } else {
                const req = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
                if (req) req.call(wrap);
            }
        });
    });
    const onChange = () => {
        document.querySelectorAll('.sim-chart-wrap').forEach(wrap => {
            const on = fsElement() === wrap;
            const btn = wrap.querySelector('.sim-chart-fullscreen-btn');
            if (btn) {
                btn.classList.toggle('is-fullscreen', on);
                btn.setAttribute('aria-pressed', String(on));
            }
        });
        requestAnimationFrame(() => requestAnimationFrame(drawAll));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
}

/* -- Self-test (#selftest) --------------------------------------------------------------------------------------------- */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init ------------------------------------------------------------------------------------------------------------------- */
function init() {
    form.init();
    [DOM.nx, DOM.ny, DOM.sx, DOM.sy, DOM.circleN, DOM.radius, DOM.start, DOM.load, DOM.angle, DOM.lx, DOM.ly, DOM.m0,
     DOM.threads, DOM.t, DOM.sym, DOM.showPrimary, DOM.showSecondary, DOM.showResultant]
        .forEach(el => el.addEventListener('input', () => calculate()));
    DOM.pattern.addEventListener('input', onPatternChange);
    DOM.btnAddBolt.addEventListener('click', () => {
        customBolts.push({ x: NEW_BOLT.x, y: NEW_BOLT.y, d: NaN });
        renderCustomTable();
        calculate();
    });
    DOM.btnExample.addEventListener('click', loadExample);

    const cv = DOM.canvasGroup;
    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('pointerup', onPointerUp);
    cv.addEventListener('pointercancel', onPointerUp);
    cv.addEventListener('touchstart', onTouchStart, { passive: false });

    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
