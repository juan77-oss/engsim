/**
 * simulator.js - Joint Stiffness
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The bolt, layer, washer-face and fit inputs
 *   - Orchestration of core.js and plot.js, output writing
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt size inputs (-> shared joint-form.js)
 *
 * UNITS: the physics runs in base units (mm, N, MPa, mm^2, N/mm). The unit selector CONVERTS the typed
 * values; the layers live in base units and are redrawn in the display units.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, DECIMALS, SWEEP, LABELS, LAYER_COLORS, LIMITS_UI } from './constants.js';
import { fromBase, toBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), type: $('select-joint-type'),
    L: $('input-L'), ltAuto: $('check-lt-auto'), lt: $('input-lt'), eb: $('input-eb'), dw: $('input-dw'),
    A: $('input-a'), B: $('input-b'),
    layerList: $('layer-list'), btnAdd: $('btn-add-layer'), layerHint: $('layer-hint'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasJoint: $('fx-canvas-joint'), canvasK: $('fx-canvas-k'), canvasC: $('fx-canvas-c'),
    frustaRows: $('frusta-rows'), frustaUnits: $('frusta-units')
};
const OUT = Object.fromEntries([
    'kb', 'km', 'c', 'cm', 'kmexp', 'cexp', 'diff', 'grip', 'ld', 'lt', 'dl'
].map(k => [k, $(`out-${k}`)]));

const form = createJointForm({
    extraFields: { lt: DOM.lt, eb: DOM.eb, fitA: DOM.A, fitB: DOM.B, layers: DOM.layerList },
    onChange: () => calculate()
});
const { show } = form;

/* -- State ----------------------------------------------------------------------- */
let layers = [];          // [{t, E}] in base units (mm, MPa); NaN = blank
let shownSystem = null;   // system the layer rows were drawn in
let last = null;          // { spec, r, sweep }

const sys = () => form.getSystem();
const fmt = (kind, base) => (isFinite(base) ? fromBase(sys(), kind, base).toFixed(DECIMALS[kind][sys()]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(sys(), kind)}`;
const fixed = (v, n) => (isFinite(v) ? v.toFixed(n) : '\u2014');
const disp = (kind, base) => fromBase(sys(), kind, base);
const trim = (kind, base, n = 3) => `${Number(fromBase(sys(), kind, base).toFixed(n))} ${unitLabel(sys(), kind)}`;

/* -- Layer rows ------------------------------------------------------------------ */
function layerValue(kind, base) {
    if (!isFinite(base)) return '';
    return String(Number(fromBase(sys(), kind, base).toPrecision(6)));
}

function renderLayers() {
    shownSystem = sys();
    const cap = DOM.type.value === core.JOINT_TYPES.CAP;
    DOM.layerList.textContent = '';
    const head = document.createElement('div');
    head.className = 'fx-custom-row fx-custom-row--layers fx-custom-head';
    ['', `t (${unitLabel(sys(), 'length')})`, `E (${unitLabel(sys(), 'modulus')})`, ''].forEach(t => {
        const s = document.createElement('span'); s.textContent = t; head.appendChild(s);
    });
    DOM.layerList.appendChild(head);
    layers.forEach((L, i) => {
        const row = document.createElement('div');
        row.className = 'fx-custom-row fx-custom-row--layers';
        row.dataset.index = String(i);
        const lab = document.createElement('span');
        lab.className = 'fx-custom-label fx-layer-dot';
        lab.textContent = String(i + 1);
        lab.style.setProperty('--fx-layer', LAYER_COLORS[i % LAYER_COLORS.length]);
        lab.title = i === 0 ? 'Under the head' : (cap && i === layers.length - 1 ? 'The member the screw is threaded into' : `Layer ${i + 1}`);
        row.appendChild(lab);
        [['t', 'length'], ['E', 'modulus']].forEach(([k, kind]) => {
            const inp = document.createElement('input');
            inp.type = 'number'; inp.step = 'any'; inp.min = '0'; inp.dataset.k = k;
            inp.setAttribute('aria-label', `Layer ${i + 1} ${k === 't' ? 'thickness' : 'modulus'}`);
            inp.value = layerValue(kind, L[k]);
            inp.addEventListener('input', () => {
                layers[i][k] = inp.value.trim() === '' ? NaN : toBase(sys(), kind, Number(inp.value));
                calculate();
            });
            row.appendChild(inp);
        });
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'fx-custom-del'; del.textContent = '\u00D7';
        del.setAttribute('aria-label', `Remove layer ${i + 1}`);
        del.disabled = layers.length <= 1;
        del.addEventListener('click', () => { layers.splice(i, 1); renderLayers(); calculate(); });
        row.appendChild(del);
        DOM.layerList.appendChild(row);
    });
    DOM.btnAdd.disabled = layers.length >= LIMITS_UI.maxLayers;
    DOM.layerHint.textContent = cap
        ? 'Layer 1 is under the head. The last layer is the member the screw is threaded into. Add washers as thin layers.'
        : 'Layer 1 is under the head and the last layer is against the nut. Add each washer as a thin layer.';
}

function markLayerErrors(errors) {
    errors.forEach(e => {
        const m = /^layer-([tE])-(\d+)$/.exec(e.field);
        if (!m) return;
        const row = DOM.layerList.querySelector(`.fx-custom-row[data-index="${m[2]}"]`);
        const inp = row && row.querySelector(`input[data-k="${m[1]}"]`);
        if (inp) { inp.classList.remove('sim-input--invalid'); void inp.offsetWidth; inp.classList.add('sim-input--invalid'); }
    });
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.geometry = {
        type: DOM.type.value,
        L: form.baseOf(DOM.L, 'length'),
        LTAuto: DOM.ltAuto.checked,
        LT: form.baseOf(DOM.lt, 'length'),
        Eb: form.baseOf(DOM.eb, 'modulus'),
        dw: form.baseOf(DOM.dw, 'length'),
        layers: layers.map(L => ({ t: L.t, E: L.E })),
        A: form.num(DOM.A), B: form.num(DOM.B)
    };
    return spec;
}

/* -- Results --------------------------------------------------------------------------------- */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    DOM.frustaRows.textContent = '';
    DOM.frustaUnits.textContent = '';
    form.writeReadouts(null);
}

function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    DOM.verdict.className = 'status-banner status-banner--info';
    DOM.verdict.querySelector('.status-banner__title').textContent = `Joint constant C = ${fixed(r.C, 3)}`;
    DOM.verdict.querySelector('.status-banner__message').textContent =
        `Of any extra tension load, the bolt takes ${fixed(100 * r.C, 1)}% and the members ${fixed(100 * (1 - r.C), 1)}%. A lower C means a smaller alternating load on the bolt in fatigue.`;
}

function writeResults(r) {
    OUT.kb.textContent = fmt('stiffness', r.kb);
    OUT.km.textContent = fmt('stiffness', r.km);
    OUT.c.textContent = fixed(r.C, 3);
    OUT.cm.textContent = fixed(100 * (1 - r.C), 1);
    OUT.kmexp.textContent = isFinite(r.kmExp) ? fmt('stiffness', r.kmExp) : '\u2014';
    OUT.cexp.textContent = isFinite(r.CExp) ? fixed(r.CExp, 3) : '\u2014';
    OUT.diff.textContent = isFinite(r.diffPct) ? `${r.diffPct >= 0 ? '+' : ''}${fixed(r.diffPct, 1)}` : '\u2014';
    OUT.grip.textContent = fmt('length', r.grip);
    OUT.ld.textContent = fmt('length', r.ld);
    OUT.lt.textContent = fmt('length', r.lt);
    OUT.dl.textContent = fixed(r.ratio, 3);
    form.writeReadouts({ ...r.bolt, Fi: NaN });

    DOM.frustaRows.textContent = '';
    const side = LABELS.side[r.type];
    r.frusta.forEach(f => {
        const tr = document.createElement('tr');
        [`${f.layer + 1}`, side[f.side], fmt('length', f.D), fmt('length', f.t), fmt('stiffness', f.k)].forEach((t, i) => {
            const td = document.createElement('td'); td.textContent = t; if (i === 0) td.className = 'fx-mode-name'; tr.appendChild(td);
        });
        DOM.frustaRows.appendChild(tr);
    });
    DOM.frustaUnits.textContent = `Lengths in ${unitLabel(sys(), 'length')}, stiffness in ${unitLabel(sys(), 'stiffness')}. D is the diameter at the small end of each frustum. The frusta act in series: 1/km is the sum of 1/k.`;
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasJoint, 'Enter valid inputs to see the joint');
        plot.drawMessage(DOM.canvasK, 'Enter valid inputs to see the stiffness');
        plot.drawMessage(DOM.canvasC, 'Enter valid inputs to see C');
        return;
    }
    const { r, sweep } = last;
    plot.drawJoint(DOM.canvasJoint, {
        type: r.type, d: r.d, dw: r.dw, grip: r.grip, L: r.L, LT: r.LT, h: r.h,
        layers: r.layers,
        text: {
            title: 'Section through the bolt', mid: 'mid-plane',
            grip: `l = ${trim('length', r.grip)}`,
            ld: `ld = ${trim('length', r.ld)}`, lt: `lt = ${trim('length', r.lt)}`,
            layers: r.layers.map((L, i) => `${i + 1}: ${trim('length', L.t)} \u00B7 ${trim('modulus', L.E, 1)}`)
        }
    });
    const k = (v) => (isFinite(v) ? disp('stiffness', v) : NaN);
    const kSeries = (a) => a.map(k);
    const yNow = Math.max(k(r.kb), k(r.km));
    plot.drawCurves(DOM.canvasK, {
        x: sweep.x,
        series: [
            { name: 'Bolt kb', color: plot.COLORS.bolt, y: kSeries(sweep.kb) },
            { name: 'Members km (frusta)', color: plot.COLORS.frusta, y: kSeries(sweep.km) },
            { name: 'Members km (exponential)', color: plot.COLORS.exp, y: kSeries(sweep.kmExp), dashed: true }
        ],
        nowX: r.grip / r.d,
        dots: [{ y: k(r.kb), color: plot.COLORS.bolt }, { y: k(r.km), color: plot.COLORS.frusta }, { y: k(r.kmExp), color: plot.COLORS.exp }],
        yMax: yNow * 1.7,
        text: { xLabel: 'Grip over diameter, l/d', yLabel: `Stiffness, ${unitLabel(sys(), 'stiffness')}`, now: 'this joint' }
    });
    plot.drawCurves(DOM.canvasC, {
        x: sweep.x,
        series: [
            { name: 'C (frusta)', color: plot.COLORS.frusta, y: sweep.C },
            { name: 'C (exponential)', color: plot.COLORS.exp, y: sweep.CExp, dashed: true }
        ],
        nowX: r.grip / r.d,
        dots: [{ y: r.C, color: plot.COLORS.frusta }, { y: r.CExp, color: plot.COLORS.exp }],
        yMax: NaN,
        text: { xLabel: 'Grip over diameter, l/d', yLabel: 'Joint constant C', now: 'this joint' }
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function applyUI() {
    const cap = DOM.type.value === core.JOINT_TYPES.CAP;
    DOM.lt.disabled = DOM.ltAuto.checked;
    if (shownSystem !== sys()) renderLayers();
    else if (DOM.layerHint.dataset.cap !== String(cap)) renderLayers();
    DOM.layerHint.dataset.cap = String(cap);
}

function calculate() {
    form.clearErrors();
    DOM.layerList.querySelectorAll('.sim-input--invalid').forEach(e => e.classList.remove('sim-input--invalid'));
    form.applyModes();
    applyUI();
    const spec = readSpec();
    const res = core.solveStiffness(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        markLayerErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    const r = res.r;
    DOM.dw.placeholder = isFinite(spec.geometry.dw) ? '' : `${Number(fromBase(sys(), 'length', r.dw).toFixed(3))} (auto)`;
    if (DOM.ltAuto.checked) form.setBase(DOM.lt, 'length', r.LT);
    const scales = Array.from({ length: SWEEP.points }, (_, i) => SWEEP.min + (SWEEP.max - SWEEP.min) * i / (SWEEP.points - 1));
    last = { spec, r, sweep: core.sweepGrip(spec, r, scales) };
    writeResults(r);
    renderVerdict(r);
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s, preload: undefined });
    DOM.type.value = s.jointType;
    DOM.ltAuto.checked = s.ltAuto;
    [[DOM.L, s.L], [DOM.lt, s.lt], [DOM.eb, s.eb], [DOM.dw, s.dw], [DOM.A, s.fitA], [DOM.B, s.fitB]]
        .forEach(([el, v]) => form.setValue(el, v));
    layers = s.layers.map(L => ({ t: toBase(s.system, 'length', L.t), E: toBase(s.system, 'modulus', L.E) }));
    renderLayers();
    calculate();
}

/* -- Fullscreen (per container, redraw on change) ----------------------------------------------------- */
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

/* -- Self-test (#selftest) ------------------------------------------------------------------------------ */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init ------------------------------------------------------------------------------------------------ */
function init() {
    form.init();
    DOM.btnAdd.addEventListener('click', () => {
        if (layers.length >= LIMITS_UI.maxLayers) return;
        const lastL = layers[layers.length - 1] || { t: 10, E: 207000 };
        layers.push({ t: lastL.t, E: lastL.E });
        renderLayers();
        calculate();
    });
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
