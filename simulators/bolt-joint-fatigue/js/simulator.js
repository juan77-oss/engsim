/**
 * simulator.js - Bolted Joint Fatigue
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The fatigue-load inputs, orchestration of core.js and plot.js
 *   - Output writing to the DOM, the zoom toggle and the load-multiplier slider
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js and assets/js/shared/fasteners/)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt / class / preload / stiffness inputs (-> shared joint-form.js)
 *
 * The load-multiplier slider is a what-if: it scales Pmax and Pmin together and
 * drives the diagrams and the readout only. The cards and the banner always use
 * the loads typed in the inputs.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, SLIDER_M, VIEW, LABELS } from './constants.js';
import { fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm, JOINT_DECIMALS } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references (the shared blocks are handled by the joint form) ------- */
const $ = (id) => document.getElementById(id);
const DOM = {
    se: $('input-se'), loading: $('select-loading'), pmax: $('input-pmax'), pminFields: $('pmin-fields'),
    pmin: $('input-pmin'), n: $('input-n'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'), btnExample: $('btn-example'),
    btnViewZoom: $('btn-view-zoom'), btnViewFull: $('btn-view-full'),
    sliderM: $('slider-m'), sliderMValue: $('slider-m-value'), btnResetM: $('btn-reset-m'),
    exPmax: $('ex-pmax'), exSa: $('ex-sa'), exSm: $('ex-sm'), exNf: $('ex-nf'), exStatus: $('ex-status'),
    canvasFatigue: $('fx-canvas-fatigue'), canvasPreload: $('fx-canvas-preload')
};
const OUT = Object.fromEntries([
    'at', 'sp', 'sut', 'se', 'fp', 'fi', 'sigma-i', 'kb', 'km', 'c', 'sigma-a', 'sigma-m', 'fbmax', 'fbmin',
    'nf-goodman', 'nf-gerber', 'nf-asme', 'np', 'nf-langer', 'nf0', 'ratio', 'filimit'
].map(k => [k, $(`out-${k}`)]));

const form = createJointForm({
    extraUnitInputs: [[DOM.se, 'stress'], [DOM.pmax, 'forceK'], [DOM.pmin, 'forceK']],
    extraFields: { Se: DOM.se, Pmax: DOM.pmax, Pmin: DOM.pmin, N: DOM.n },
    onChange: () => calculate()
});
const { fmt, fmtU, show } = form;

/* -- State ----------------------------------------------------------------- */
let last = null;          // { spec, r } of the last valid solution
let mult = 1;             // what-if load multiplier
let mMax = SLIDER_M.minMax;
let viewMode = 'zoom';    // 'zoom' | 'full'

const INF = '\u221E';
const factor = (v) => (isFinite(v) ? v.toFixed(JOINT_DECIMALS.ratio) : INF);
const tick = (v) => String(Number(v.toFixed(1)));

/* -- Verdict ----------------------------------------------------------------- */
function renderVerdict(verdict) {
    if (!verdict) { show(DOM.verdict, false); return; }
    const cfg = LABELS.verdict[verdict];
    DOM.verdict.className = `status-banner status-banner--${cfg.tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = cfg.title;
    DOM.verdict.querySelector('.status-banner__message').textContent = cfg.message;
}

/* -- Spec ---------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.Se = form.baseOf(DOM.se, 'stress');
    spec.load = {
        mode: DOM.loading.value,
        Pmax: form.baseOf(DOM.pmax, 'forceK'),
        Pmin: form.baseOf(DOM.pmin, 'forceK'),
        N: form.num(DOM.n)
    };
    return spec;
}

/* -- Results ------------------------------------------------------------------------ */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    form.writeReadouts(null);
}

function writeResults(r) {
    OUT.at.textContent = fmt('area', r.At);
    OUT.sp.textContent = fmt('stress', r.Sp);
    OUT.sut.textContent = fmt('stress', r.Sut);
    OUT.se.textContent = fmt('stress', r.Se);
    OUT.fp.textContent = fmt('forceK', r.Fp);
    OUT.fi.textContent = fmt('forceK', r.Fi);
    OUT['sigma-i'].textContent = fmt('stress', r.sigma_i);
    OUT.kb.textContent = fmt('stiffness', r.kb);
    OUT.km.textContent = fmt('stiffness', r.km);
    OUT.c.textContent = r.C.toFixed(JOINT_DECIMALS.constant);
    OUT['sigma-a'].textContent = fmt('stress', r.sigma_a);
    OUT['sigma-m'].textContent = fmt('stress', r.sigma_m);
    OUT.fbmax.textContent = fmt('forceK', r.Fbmax);
    OUT.fbmin.textContent = fmt('forceK', r.Fbmin);
    OUT['nf-goodman'].textContent = factor(r.nf.goodman);
    OUT['nf-gerber'].textContent = factor(r.nf.gerber);
    OUT['nf-asme'].textContent = factor(r.nf.asme);
    OUT.np.textContent = factor(r.np);
    OUT['nf-langer'].textContent = factor(r.nf.langer);
    OUT.nf0.textContent = factor(r.nf0);
    OUT.ratio.textContent = isFinite(r.nfRatio) ? `${r.nfRatio.toFixed(2)}\u00D7` : '\u2014';
    OUT.filimit.textContent = fmt('forceK', r.FiLimit);
    form.writeReadouts(r);
}

/* -- What-if slider ------------------------------------------------------------------- */
function updateSlider() {
    const r = last.r;
    const finite = [r.nf.goodman, r.nf.gerber, r.nf.langer].filter(isFinite);
    mMax = Math.min(SLIDER_M.maxMax, Math.max(SLIDER_M.minMax, SLIDER_M.headroom * Math.max(1.5, ...finite)));
    DOM.sliderM.max = String(SLIDER_M.steps);
    DOM.sliderM.value = String(Math.round((mult / mMax) * SLIDER_M.steps));
    DOM.sliderMValue.textContent = `\u00D7${mult.toFixed(2)}`;
}

function onSliderM() {
    if (!last) return;
    mult = (Number(DOM.sliderM.value) / SLIDER_M.steps) * mMax;
    DOM.sliderMValue.textContent = `\u00D7${mult.toFixed(2)}`;
    drawAll();
}

/* -- Canvases ------------------------------------------------------------------------------ */
function viewWindow(ev, r) {
    if (viewMode === 'full') return { xmin: 0, xmax: r.Sut * 1.04, ymax: r.Se * VIEW.yHeadroom };
    const pts = core.CRITERIA.map(c => ev.points[c]).filter(Boolean);
    const xhi = Math.max(r.Sp, ev.sigma_m, ...pts.map(p => p.Sm)) * (1 + VIEW.padHigh);
    const xlo = ev.sigma_i < xhi ? Math.max(0, ev.sigma_i - VIEW.padLow * (xhi - ev.sigma_i)) : xhi * 0.8;
    const ytop = Math.max(ev.sigma_a, ...pts.map(p => p.Sa), 0.25 * r.Se);
    return { xmin: xlo, xmax: xhi, ymax: Math.min(r.Se * VIEW.yHeadroom, ytop * VIEW.yHeadroom) };
}

function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasFatigue, 'Enter valid inputs to see the diagram');
        plot.drawMessage(DOM.canvasPreload, 'Enter valid inputs to see the chart');
        ['exPmax', 'exSa', 'exSm', 'exNf'].forEach(k => { DOM[k].textContent = '\u2014'; });
        DOM.exStatus.textContent = '';
        DOM.sliderMValue.textContent = '\u2014';
        return;
    }
    const r = last.r;
    const Pmax = r.Pmax * mult, Pmin = r.Pmin * mult;
    const ev = core.evaluateFatigue(r, Pmax, Pmin);
    const verdict = core.verdictOf(ev);
    const stressUnit = unitLabel(form.getSystem(), 'stress');

    // Readout
    DOM.exPmax.textContent = fmtU('forceK', Pmax);
    DOM.exSa.textContent = fmtU('stress', ev.sigma_a);
    DOM.exSm.textContent = fmtU('stress', ev.sigma_m);
    DOM.exNf.textContent = factor(ev.nf.goodman);
    DOM.exStatus.textContent = LABELS.status[verdict];
    DOM.exStatus.className = `fx-status fx-status--${LABELS.verdict[verdict].tone}`;

    // Stress diagram
    const sys = form.getSystem();
    const toDisp = (v) => fromBase(sys, 'stress', v);
    plot.drawFatigueDiagram(DOM.canvasFatigue, {
        view: (() => { const w = viewWindow(ev, r); return { xmin: toDisp(w.xmin), xmax: toDisp(w.xmax), ymax: toDisp(w.ymax) }; })(),
        S: { Se: toDisp(r.Se), Sut: toDisp(r.Sut), Sp: toDisp(r.Sp) },
        sigma_i: toDisp(ev.sigma_i),
        k: ev.k,
        B: { Sm: toDisp(ev.sigma_m), Sa: toDisp(ev.sigma_a) },
        points: Object.fromEntries(Object.entries(ev.points).map(([c, p]) => [c, { Sa: toDisp(p.Sa), Sm: toDisp(p.Sm) }])),
        nf: ev.nf,
        curve: (kind, sm) => core.failureCurve(kind, sm, { Se: toDisp(r.Se), Sut: toDisp(r.Sut), Sp: toDisp(r.Sp) }),
        text: {
            xAxis: `\u03C3m (${stressUnit})`, yAxis: `\u03C3a (${stressUnit})`,
            A: '\u03C3i', B: 'B',
            note: ev.noAlternating ? 'No alternating stress' : (ev.separated ? 'Joint separated' : ''),
            names: LABELS.criteria, factor, tick
        }
    });

    // Preload chart
    const fToDisp = (v) => fromBase(sys, 'forceK', v);
    plot.drawPreloadChart(DOM.canvasPreload, {
        sweep: core.preloadSweep(r, Pmax, Pmin, 80),
        Fp: r.Fp, Fi: r.Fi, FiSep: (1 - r.C) * Pmax, FiLimit: r.FiLimit,
        nf0: core.noPreloadFactor(r, Pmax, Pmin),
        text: {
            xAxis: `Fi (${unitLabel(sys, 'forceK')})`, yAxis: 'Factor',
            tickFi: (v) => String(Number(fToDisp(v).toFixed(sys === 'SI' ? 0 : 1))),
            names: { goodman: 'Goodman nf', gerber: 'Gerber nf', np: 'Proof np' },
            sepLabel: 'Joint separates', sepLimit: 'Separation limit', limitLabel: 'Preload limit',
            curLabel: 'Fi', noPreload: 'Goodman, no preload'
        }
    });
}

/* -- Core calculation --------------------------------------------------------------------------- */
function applyLoadModes() {
    show(DOM.pminFields, DOM.loading.value === 'fluctuating');
}

function calculate(opts = {}) {
    form.clearErrors();
    form.applyModes();
    applyLoadModes();
    const spec = readSpec();
    const res = core.solveFatigue(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    last = { spec, r: res.r };
    if (!opts.keepMult) mult = 1;
    writeResults(res.r);
    renderVerdict(res.r.verdict);
    updateSlider();
    drawAll();
}

/* -- View toggle ------------------------------------------------------------------------------------ */
function setView(next) {
    viewMode = next;
    [[DOM.btnViewZoom, 'zoom'], [DOM.btnViewFull, 'full']].forEach(([btn, v]) => {
        btn.classList.toggle('is-active', v === viewMode);
        btn.setAttribute('aria-pressed', String(v === viewMode));
    });
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState(s);
    form.setValue(DOM.se, s.se);
    DOM.loading.value = s.loadMode;
    form.setValue(DOM.pmax, s.pmax);
    form.setValue(DOM.pmin, s.pmin);
    form.setValue(DOM.n, s.n);
    mult = 1;
    calculate();
}

/* -- Fullscreen (per container, redraw on change) ------------------------------------------------------------ */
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

/* -- Self-test (#selftest) --------------------------------------------------------------------------------------- */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init -------------------------------------------------------------------------------------------------------------- */
function init() {
    form.init();
    [DOM.se, DOM.loading, DOM.pmax, DOM.pmin, DOM.n].forEach(el => el.addEventListener('input', () => calculate()));
    DOM.sliderM.addEventListener('input', onSliderM);
    DOM.btnResetM.addEventListener('click', () => { if (last) { mult = 1; updateSlider(); drawAll(); } });
    DOM.btnViewZoom.addEventListener('click', () => setView('zoom'));
    DOM.btnViewFull.addEventListener('click', () => setView('full'));
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
