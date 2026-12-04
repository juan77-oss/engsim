/**
 * simulator.js - Shear Joint
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The geometry, member, load and design-factor inputs
 *   - Orchestration of core.js and plot.js, output writing, the "explore the load" slider
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt size and class inputs (-> shared joint-form.js)
 *
 * UNITS: the physics runs in base units (mm, N, MPa, mm^2). The unit selector CONVERTS the
 * typed values.
 *
 * WHAT-IF: the load slider moves an "explored" load on the bar chart. It never changes the
 * design results; "Design load" puts it back.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, DECIMALS, LABELS, SLIDER_F, SWEEP_POINTS } from './constants.js';
import { fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), geom: $('select-geom'),
    wrapPattern: $('wrap-pattern'), nw: $('input-nw'), nl: $('input-nl'),
    pw: $('input-pw'), pl: $('input-pl'),
    tm1: $('input-tm1'), tm2: $('input-tm2'), sy1: $('input-sy1'), sy2: $('input-sy2'),
    w: $('input-w'), dh: $('input-dh'), edge: $('input-edge'), threads: $('select-threads'),
    loadMode: $('select-loadmode'), load: $('input-load'), nd: $('input-nd'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasSketch: $('fx-canvas-sketch'), canvasModes: $('fx-canvas-modes'), canvasSweep: $('fx-canvas-sweep'),
    slider: $('slider-f'), sliderValue: $('slider-f-value'), btnReset: $('btn-reset-f'),
    exFb: $('ex-fb'), exN: $('ex-n'), exStatus: $('ex-status'),
    sweepVar: $('select-sweep'), sweepBolts: $('opt-sweep-bolts'),
    rows: $('mode-rows'), tableUnits: $('table-units'),
    wrapN: $('wrap-n'), wrapFmaxBolt: $('wrap-fmaxbolt'), wrapNet: $('wrap-net')
};
// the spacing fields are hidden through their own .sim-field (direct child of the grid: keeps min-width: 0)
const WRAP_PW = DOM.pw.closest('.sim-field');
const WRAP_PL = DOM.pl.closest('.sim-field');
const OUT = Object.fromEntries([
    'limit', 'member', 'fmax', 'fmaxbolt', 'nmin', 'n', 'fb', 'as', 'aef', 'net'
].map(k => [k, $(`out-${k}`)]));
const LABEL_FMAX = OUT.fmax.parentElement.querySelector('.sim-result-label');

const form = createJointForm({
    extraUnitInputs: [[DOM.tm1, 'length'], [DOM.tm2, 'length'], [DOM.sy1, 'stress'], [DOM.sy2, 'stress'],
        [DOM.w, 'length'], [DOM.dh, 'length'], [DOM.edge, 'length'], [DOM.pw, 'length'], [DOM.pl, 'length'], [DOM.load, 'forceK']],
    extraFields: {
        nw: DOM.nw, nl: DOM.nl, pw: DOM.pw, pl: DOM.pl, tm1: DOM.tm1, tm2: DOM.tm2, sy1: DOM.sy1, sy2: DOM.sy2,
        w: DOM.w, dh: DOM.dh, edge: DOM.edge, threads: DOM.threads, F: DOM.load, nd: DOM.nd
    },
    onChange: () => calculate()
});
const { show } = form;

/* -- State ----------------------------------------------------------------------- */
let last = null;          // { spec, r, sweep }
let explore = NaN;        // explored load (base N)
let sliderMax = 1;        // slider full scale (base N)
let builtPlanes = 0;      // number of shear planes the "planes through the threads" list was built for

const num = form.num;
const sys = () => form.getSystem();
const fmt = (kind, base) => (isFinite(base) ? fromBase(sys(), kind, base).toFixed(DECIMALS[kind][sys()]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(sys(), kind)}`;
const ratio = (v) => (isFinite(v) ? v.toFixed(2) : '\u2014');
const disp = (kind, base) => fromBase(sys(), kind, base);

/** Text of a failure mode: "Net tension of the main member". */
function modeText(m) {
    if (!m.groupLabel) return m.name;
    return m.id === 'boltBearing' ? `${m.name} against the ${m.groupLabel}` : `${m.name} of the ${m.groupLabel}`;
}
const rowLabel = (m) => (m.groupShort ? `${m.name} (${m.groupShort})` : m.name);

/* -- Interface that depends on the geometry and the load mode ---------------------------- */
function applyGeometryUI() {
    const type = DOM.geom.value;
    const joint = DOM.loadMode.value === core.LOAD_MODES.JOINT;
    const L = LABELS.geometry[type];
    [['tm1', 't1'], ['tm2', 't2'], ['sy1', 'sy1'], ['sy2', 'sy2']].forEach(([k, key]) => {
        const lab = document.querySelector(`label[for="${DOM[k].id}"]`);
        if (lab) lab.firstChild.textContent = L[key] + ' ';
    });
    // planes through the threads
    const planes = core.planesOf(type);
    if (planes !== builtPlanes) {
        const keep = Number(DOM.threads.value);
        DOM.threads.textContent = '';
        for (let k = 0; k <= planes; k++) {
            const o = document.createElement('option');
            o.value = String(k);
            o.textContent = k === 0 ? 'None (shank only)' : planes === 1 ? 'The plane crosses the threads' : k === planes ? `All ${planes} planes` : `${k} of ${planes} planes`;
            DOM.threads.appendChild(o);
        }
        DOM.threads.value = String(Math.min(isFinite(keep) ? keep : 0, planes));
        builtPlanes = planes;
    }
    // pattern fields only matter when the load is on the joint
    show(DOM.wrapPattern, joint);
    show(WRAP_PW, num(DOM.nw) > 1);
    show(WRAP_PL, num(DOM.nl) > 1);
    show(DOM.wrapN, joint);
    show(DOM.wrapFmaxBolt, joint);
    show(DOM.wrapNet, joint);
    LABEL_FMAX.textContent = joint ? 'Maximum load on the joint' : 'Maximum load on one bolt';
    const loadLab = document.querySelector(`label[for="${DOM.load.id}"]`);
    if (loadLab) loadLab.firstChild.textContent = (joint ? 'Load on the joint ' : 'Load on one bolt ');
    // the "bolts in line" sweep needs several bolts
    DOM.sweepBolts.disabled = !joint;
    DOM.sweepBolts.hidden = !joint;
    if (!joint && DOM.sweepVar.value === 'bolts') DOM.sweepVar.value = 'edge';
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.geometry = {
        type: DOM.geom.value,
        t1: form.baseOf(DOM.tm1, 'length'), t2: form.baseOf(DOM.tm2, 'length'),
        Sy1: form.baseOf(DOM.sy1, 'stress'), Sy2: form.baseOf(DOM.sy2, 'stress'),
        w: form.baseOf(DOM.w, 'length'), dh: form.baseOf(DOM.dh, 'length'), a: form.baseOf(DOM.edge, 'length'),
        nw: num(DOM.nw), nl: num(DOM.nl),
        pw: form.baseOf(DOM.pw, 'length'), pl: form.baseOf(DOM.pl, 'length'),
        k: Number(DOM.threads.value)
    };
    spec.load = { mode: DOM.loadMode.value, F: form.baseOf(DOM.load, 'forceK') };
    spec.nd = num(DOM.nd);
    return spec;
}

/* -- Sweep ----------------------------------------------------------------------------------- */
function computeSweep(spec, r) {
    const v = DOM.sweepVar.value;
    const g = spec.geometry;
    let xs, current, integerX = false, xLabel;
    const lin = (lo, hi) => Array.from({ length: SWEEP_POINTS }, (_, i) => lo + (hi - lo) * i / (SWEEP_POINTS - 1));
    if (v === 'bolts') {
        xs = [1, 2, 3, 4, 5, 6, 7, 8]; current = g.nl; integerX = true;
        xLabel = LABELS.sweep.bolts;
    } else if (v === 'thickness') {
        xs = lin(0.25 * g.t1, 2.5 * g.t1); current = g.t1;
        xLabel = `${LABELS.sweep.thickness}, ${unitLabel(sys(), 'length')}`;
    } else {
        const d = r.bolt.d;
        xs = lin(g.dh / 2 + 0.25 * d, Math.max(4 * d, 1.6 * g.a)); current = g.a;
        xLabel = `${LABELS.sweep.edge}, ${unitLabel(sys(), 'length')}`;
    }
    const res = core.sweepCapacity(spec, v, xs);
    const f = (a) => a.map(y => (isFinite(y) ? disp('forceK', y) : NaN));
    const series = {};
    Object.keys(res.series).forEach(id => { series[id] = f(res.series[id]); });
    const toX = integerX ? (x) => x : (x) => disp('length', x);
    return { xs: xs.map(toX), series, envelope: f(res.envelope), current: toX(current), integerX, xLabel };
}

/* -- Results --------------------------------------------------------------------------------- */
function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    const tone = LABELS.verdict[r.verdict];
    const lim = modeText(r.limiting);
    const where = r.loadMode === core.LOAD_MODES.JOINT ? 'on the joint' : 'on one bolt';
    let title, msg;
    if (r.verdict === 'limit') {
        title = `Maximum load ${where}: ${fmtU('forceK', r.Fmax)}`;
        msg = `Limited by ${lim.charAt(0).toLowerCase()}${lim.slice(1)}, with a design factor of ${r.nd}. Enter a load to see the factor of every mode.`;
    } else if (r.verdict === 'ok') {
        title = `Lowest factor ${r.nMin.toFixed(2)}: ${lim.charAt(0).toLowerCase()}${lim.slice(1)}`;
        msg = `Above the design factor ${r.nd}. The load is ${(100 * r.F / r.Fmax).toFixed(0)}% of the maximum load of ${fmtU('forceK', r.Fmax)}.`;
    } else if (r.verdict === 'below-nd') {
        title = `Factor ${r.nMin.toFixed(2)} is below the design factor ${r.nd}`;
        msg = `The joint does not fail yet, but the load is above the maximum load of ${fmtU('forceK', r.Fmax)} set by ${lim.charAt(0).toLowerCase()}${lim.slice(1)}.`;
    } else {
        title = `The joint fails: factor ${r.nMin.toFixed(2)} in ${lim.charAt(0).toLowerCase()}${lim.slice(1)}`;
        msg = `The load is above the ultimate load of that mode. Reduce the load or strengthen the limiting member.`;
    }
    DOM.verdict.className = `status-banner status-banner--${tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = title;
    DOM.verdict.querySelector('.status-banner__message').textContent = msg;
}

function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    DOM.rows.textContent = '';
    DOM.tableUnits.textContent = '';
    form.writeReadouts(null);
}

function writeResults(r) {
    OUT.limit.textContent = r.limiting.name;
    OUT.member.textContent = r.limiting.groupShort ? (r.limiting.id === 'boltBearing' ? `vs ${r.limiting.groupShort}` : r.limiting.groupShort) : 'bolt';
    OUT.fmax.textContent = fmt('forceK', r.Fmax);
    OUT.fmaxbolt.textContent = fmt('forceK', r.FmaxBolt);
    OUT.nmin.textContent = ratio(r.nMin);
    OUT.n.textContent = String(r.n);
    OUT.fb.textContent = fmt('forceK', r.Fb);
    OUT.as.textContent = fmt('area', r.As);
    OUT.aef.textContent = fmt('length', r.aEf);
    OUT.net.textContent = fmt('area', r.netAreaMin);
    form.writeReadouts({ ...r.bolt, Fi: NaN });

    DOM.rows.textContent = '';
    r.modes.forEach(m => {
        const tr = document.createElement('tr');
        if (m.id === r.limiting.id && m.group === r.limiting.group) tr.className = 'is-critical';
        [rowLabel(m), fmt('stress', m.stress), fmt('stress', m.strength), fmt('forceK', m.Fmax), ratio(m.n)].forEach((t, i) => {
            const td = document.createElement('td'); td.textContent = t; if (i === 0) td.className = 'fx-mode-name'; tr.appendChild(td);
        });
        DOM.rows.appendChild(tr);
    });
    DOM.tableUnits.textContent = `Stress and strength in ${unitLabel(sys(), 'stress')}; loads in ${unitLabel(sys(), 'forceK')}. The factor n is the ultimate load of the mode over the load.`;
}

/* -- Explore slider -------------------------------------------------------------------------- */
function designLoad(r) { return r.hasLoad ? r.F : r.Fmax; }

function updateSlider() {
    const r = last.r;
    sliderMax = Math.max(1.15 * r.Fmax * Math.max(r.nd, 1), 1.3 * (r.hasLoad ? r.F : 0));
    DOM.slider.max = String(SLIDER_F.steps);
    DOM.slider.value = String(Math.round((explore / sliderMax) * SLIDER_F.steps));
}

function writeExploreReadout() {
    const r = last.r;
    const ev = core.evaluateLoad(r, explore);
    const isBolt = r.loadMode === core.LOAD_MODES.BOLT;
    DOM.sliderValue.textContent = fmtU('forceK', explore);
    DOM.exFb.textContent = fmtU('forceK', isBolt ? explore : explore / r.n);
    DOM.exN.textContent = ratio(ev.nMin);
    const tone = ev.verdict === 'ok' ? 'success' : ev.verdict === 'below-nd' ? 'warning' : ev.verdict === 'fail' ? 'danger' : '';
    DOM.exStatus.textContent = LABELS.status[ev.verdict];
    DOM.exStatus.className = `fx-status${tone ? ` fx-status--${tone}` : ''}`;
}

function onSlider() {
    if (!last) return;
    explore = (Number(DOM.slider.value) / SLIDER_F.steps) * sliderMax;
    drawAll();
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasSketch, 'Enter valid inputs to see the joint');
        plot.drawMessage(DOM.canvasModes, 'Enter valid inputs to see the failure modes');
        plot.drawMessage(DOM.canvasSweep, 'Enter valid inputs to see the sweep');
        DOM.sliderValue.textContent = '\u2014';
        ['exFb', 'exN'].forEach(k => { DOM[k].textContent = '\u2014'; });
        DOM.exStatus.textContent = '';
        return;
    }
    const { spec, r, sweep } = last;
    const g = spec.geometry;
    const joint = r.loadMode === core.LOAD_MODES.JOINT;
    const L = (v) => `${Number(fromBase(sys(), 'length', v).toFixed(3))} ${unitLabel(sys(), 'length')}`;
    writeExploreReadout();

    plot.drawSketch(DOM.canvasSketch, {
        type: r.type, nw: r.nw, nl: r.nl, d: r.bolt.d, dh: g.dh, w: g.w, a: g.a,
        pl: isFinite(g.pl) ? g.pl : 0, pw: isFinite(g.pw) ? g.pw : 0, t1: g.t1, t2: g.t2,
        limit: { id: r.limiting.id, group: r.limiting.group },
        text: {
            plan: 'Plan view', section: 'Section through a bolt',
            mode: `Limits: ${r.limiting.name.toLowerCase()}${r.limiting.groupShort ? ` (${r.limiting.groupShort})` : ''}`,
            a: `a = ${L(g.a)}`, pl: `p = ${L(g.pl)}`, pw: `s = ${L(g.pw)}`, w: `w = ${L(g.w)}`,
            t1: `t = ${L(g.t1)}`, t2: `t = ${L(g.t2)}`,
            planes: r.planes === 1 ? '1 shear plane' : '2 shear planes',
            load: joint ? 'F' : 'Fb', loadBolt: 'Fb', loadHalf: 'Fb/2'
        }
    });

    plot.drawModes(DOM.canvasModes, {
        rows: r.modes.map(m => ({
            id: m.id, label: rowLabel(m), value: disp('forceK', m.Fmax), text: fmt('forceK', m.Fmax),
            limiting: m.id === r.limiting.id && m.group === r.limiting.group
        })),
        load: disp('forceK', explore),
        text: { loadLabel: `${joint ? 'F' : 'Fb'} = ${fmt('forceK', explore)}`, axis: `Maximum load of each mode at nd = ${r.nd}, ${unitLabel(sys(), 'forceK')}` }
    });

    const names = {};
    core.MODE_IDS.forEach(id => { names[id] = core.modeName(id); });
    plot.drawSweep(DOM.canvasSweep, {
        xs: sweep.xs, series: sweep.series, envelope: sweep.envelope, current: sweep.current,
        load: r.hasLoad ? disp('forceK', r.F) : NaN, names, integerX: sweep.integerX,
        text: {
            xLabel: sweep.xLabel, yLabel: `Maximum load, ${unitLabel(sys(), 'forceK')}`,
            currentLabel: 'now', loadLabel: joint ? 'F' : 'Fb', envelope: 'Joint (lowest)'
        }
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function calculate() {
    form.clearErrors();
    form.applyModes();
    applyGeometryUI();
    const spec = readSpec();
    const res = core.solveShear(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    last = { spec, r: res.r, sweep: null };
    last.sweep = computeSweep(spec, res.r);
    explore = designLoad(res.r);
    updateSlider();
    writeResults(res.r);
    renderVerdict(res.r);
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s, preload: undefined });
    DOM.geom.value = s.geometry;
    DOM.loadMode.value = s.loadMode;
    DOM.sweepVar.value = s.sweepVar;
    applyGeometryUI();
    [[DOM.nw, s.nw], [DOM.nl, s.nl], [DOM.pw, s.pw], [DOM.pl, s.pl], [DOM.tm1, s.tm1], [DOM.tm2, s.tm2],
     [DOM.sy1, s.sy1], [DOM.sy2, s.sy2], [DOM.w, s.w], [DOM.dh, s.dh], [DOM.edge, s.edge],
     [DOM.load, s.load], [DOM.nd, s.nd]].forEach(([el, v]) => form.setValue(el, v));
    DOM.threads.value = String(s.threads);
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
    OUT.limit.parentElement.classList.add('fx-result-text');
    OUT.member.parentElement.classList.add('fx-result-text');
    [DOM.geom, DOM.nw, DOM.nl, DOM.pw, DOM.pl, DOM.tm1, DOM.tm2, DOM.sy1, DOM.sy2, DOM.w, DOM.dh, DOM.edge,
     DOM.threads, DOM.loadMode, DOM.load, DOM.nd, DOM.sweepVar]
        .forEach(el => el.addEventListener('input', () => calculate()));
    DOM.slider.addEventListener('input', onSlider);
    DOM.btnReset.addEventListener('click', () => {
        if (!last) return;
        explore = designLoad(last.r);
        updateSlider();
        drawAll();
    });
    DOM.btnExample.addEventListener('click', loadExample);

    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
