/**
 * simulator.js - Bolted Joint Static Tension
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The external-load inputs, orchestration of core.js and plot.js
 *   - Output writing to the DOM and the "explore the load" slider
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js and assets/js/shared/fasteners/)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt / class / preload / stiffness inputs (-> shared joint-form.js)
 *
 * The load slider is a what-if: it moves an "explored" load per bolt that
 * drives the diagrams only. The design results (cards, banner) always use the
 * load typed in the inputs.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, SLIDER_P, LABELS } from './constants.js';
import { fromBase } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm, JOINT_DECIMALS } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references (the shared blocks are handled by the joint form) ------- */
const $ = (id) => document.getElementById(id);
const DOM = {
    ptotal: $('input-ptotal'), loadMode: $('select-load-mode'), nFields: $('n-fields'), n: $('input-n'),
    nlFields: $('nl-fields'), nl: $('input-nl'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    sliderP: $('slider-p'), sliderPValue: $('slider-p-value'),
    exFb: $('ex-fb'), exFm: $('ex-fm'), exNp: $('ex-np'), exN0: $('ex-n0'), exStatus: $('ex-status'),
    btnResetP: $('btn-reset-p'), btnExample: $('btn-example'),
    canvasJoint: $('fx-canvas-joint'), canvasSketch: $('fx-canvas-sketch'),
    cardKmExp: $('card-km-exp')
};
const OUT = Object.fromEntries([
    'at', 'sp', 'fp', 'fi', 'sigma-i', 'grip', 'kb', 'km', 'c', 'km-exp', 'p', 'fb', 'fm', 'sigma-b',
    'np', 'nl', 'n0', 'p0', 'pproof', 'nreq', 'nused'
].map(k => [k, $(`out-${k}`)]));

const form = createJointForm({
    extraUnitInputs: [[DOM.ptotal, 'forceK']],
    extraFields: { Ptotal: DOM.ptotal, N: DOM.n, nL: DOM.nl },
    onChange: () => calculate()
});

/* -- State ----------------------------------------------------------------- */
let last = null;        // { spec, r } of the last valid solution
let explore = null;     // explored load per bolt (base N) or null
let pMax = 1;           // slider full scale (base N)

const { fmt, fmtU, show } = form;
const ratio = (v) => (isFinite(v) ? v.toFixed(JOINT_DECIMALS.ratio) : '\u2014');

/* -- Verdict ----------------------------------------------------------------- */
function renderVerdict(verdict) {
    if (!verdict) { show(DOM.verdict, false); return; }
    const cfg = LABELS.verdict[verdict];
    DOM.verdict.className = `status-banner status-banner--${cfg.tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = cfg.title;
    DOM.verdict.querySelector('.status-banner__message').textContent = cfg.message;
}

/* -- Spec ------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.load = {
        mode: DOM.loadMode.value,
        Ptotal: form.baseOf(DOM.ptotal, 'forceK'),
        N: form.num(DOM.n),
        nLTarget: form.num(DOM.nl)
    };
    return spec;
}

/* -- Results ------------------------------------------------------------------------ */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    show(DOM.cardKmExp, false);
    form.writeReadouts(null);
}

function writeResults(r) {
    const st = r.stiffness;
    OUT.at.textContent = fmt('area', r.At);
    OUT.sp.textContent = fmt('stress', r.Sp);
    OUT.fp.textContent = fmt('forceK', r.Fp);
    OUT.fi.textContent = fmt('forceK', r.Fi);
    OUT['sigma-i'].textContent = fmt('stress', r.sigma_i);
    OUT.grip.textContent = st ? fmt('length', st.grip) : '\u2014';
    OUT.kb.textContent = fmt('stiffness', r.kb);
    OUT.km.textContent = fmt('stiffness', r.km);
    OUT.c.textContent = r.C.toFixed(JOINT_DECIMALS.constant);
    const hasExp = !!st && isFinite(st.kmExp);
    show(DOM.cardKmExp, hasExp);
    OUT['km-exp'].textContent = hasExp ? fmt('stiffness', st.kmExp) : '\u2014';
    OUT.p.textContent = fmt('forceK', r.P);
    OUT.fb.textContent = fmt('forceK', r.Fb);
    OUT.fm.textContent = fmt('forceK', r.Fc);
    OUT['sigma-b'].textContent = fmt('stress', r.sigma_b);
    OUT.np.textContent = ratio(r.np);
    OUT.nl.textContent = ratio(r.nL);
    OUT.n0.textContent = ratio(r.n0);
    OUT.p0.textContent = fmt('forceK', r.P0);
    OUT.pproof.textContent = fmt('forceK', r.Pproof);
    OUT.nreq.textContent = isFinite(r.Nrequired) ? r.Nrequired.toFixed(2) : '\u2014';
    OUT.nused.textContent = String(r.N);
    form.writeReadouts(r);
}

/* -- Explore slider ----------------------------------------------------------------- */
function updateSlider() {
    const r = last.r;
    pMax = SLIDER_P.maxFactor * Math.max(r.P0, r.Pproof, r.P * 1.1);
    DOM.sliderP.max = String(SLIDER_P.steps);
    DOM.sliderP.value = String(Math.round((explore / pMax) * SLIDER_P.steps));
    DOM.sliderPValue.textContent = fmtU('forceK', explore);
}

function writeExploreReadout(ev) {
    DOM.exFb.textContent = fmtU('forceK', ev.Fb);
    DOM.exFm.textContent = fmtU('forceK', ev.Fc);
    DOM.exNp.textContent = ratio(ev.np);
    DOM.exN0.textContent = ratio(ev.n0);
    const cfg = LABELS.verdict[ev.verdict];
    DOM.exStatus.textContent = LABELS.status[ev.verdict];
    DOM.exStatus.className = `fx-status fx-status--${cfg.tone}`;
}

function onSliderP() {
    if (!last) return;
    explore = (Number(DOM.sliderP.value) / SLIDER_P.steps) * pMax;
    DOM.sliderPValue.textContent = fmtU('forceK', explore);
    drawAll();
}

/* -- Canvases --------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasJoint, 'Enter valid inputs to see the diagram');
        plot.drawMessage(DOM.canvasSketch, 'Enter valid inputs to see the joint');
        ['exFb', 'exFm', 'exNp', 'exN0'].forEach(k => { DOM[k].textContent = '\u2014'; });
        DOM.exStatus.textContent = '';
        DOM.sliderPValue.textContent = '\u2014';
        return;
    }
    const r = last.r;
    const ev = core.evaluateLoad(r, explore);
    writeExploreReadout(ev);

    const f = (v) => fmtU('forceK', v);
    plot.drawJointDiagram(DOM.canvasJoint, {
        kb: isFinite(r.kb) ? r.kb : 1, km: isFinite(r.km) ? r.km : 1,
        Fi: r.Fi, Fp: r.Fp, Fb: ev.Fb, Fc: ev.Fc, separated: ev.separated,
        text: {
            Fi: `Fi = ${f(r.Fi)}`, Fp: `Fp = ${f(r.Fp)} (proof)`,
            Fb: `Fb = ${f(ev.Fb)}`, Fc: `Fc = ${f(ev.Fc)}`,
            CP: ev.separated ? `P \u2212 Fi = ${f(ev.Fb - r.Fi)}` : `C\u00B7P = ${f(r.C * ev.P)}`,
            MP: `(1\u2212C)\u00B7P = ${f((1 - r.C) * ev.P)}`,
            bolt: 'Bolt (kb)', members: 'Members (km)', sep: 'Joint separated',
            yAxis: 'Force', xRight: 'Bolt elongation \u2192', xLeft: '\u2190 Member compression'
        }
    });
    plot.drawJointSketch(DOM.canvasSketch, {
        clamp: r.Fi > 0 ? ev.Fc / r.Fi : 0,
        boltRatio: ev.Fb / r.Fp,
        separated: ev.separated,
        gap: ev.separated ? Math.min(1, (ev.P - r.P0) / r.P0) : 0,
        pRatio: ev.P / r.P0,
        text: {
            P: `P = ${f(ev.P)}`, Fc: `Clamp force Fc = ${f(ev.Fc)}`, Fb: `Bolt load Fb = ${f(ev.Fb)}`,
            status: LABELS.status[ev.verdict]
        }
    });
}

/* -- Core calculation ----------------------------------------------------------------------- */
function applyLoadModes() {
    show(DOM.nFields, DOM.loadMode.value === 'set-n');
    show(DOM.nlFields, DOM.loadMode.value === 'size-n');
}

function calculate(opts = {}) {
    form.clearErrors();
    form.applyModes();
    applyLoadModes();
    const spec = readSpec();
    const res = core.solveJoint(spec);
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
    if (!opts.keepExplore || explore === null) explore = res.r.P;
    writeResults(res.r);
    renderVerdict(res.r.verdict);
    updateSlider();
    drawAll();
}

/* -- Example -------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState(s);
    form.setValue(DOM.ptotal, s.ptotal);
    DOM.loadMode.value = s.loadMode;
    form.setValue(DOM.n, s.n);
    form.setValue(DOM.nl, s.nl);
    explore = null;
    calculate();
}

/* -- Fullscreen (per container, redraw on change) -------------------------------------------------- */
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

/* -- Self-test (#selftest) -------------------------------------------------------------------------- */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init ------------------------------------------------------------------------------------------- */
function init() {
    form.init();
    [DOM.ptotal, DOM.n, DOM.nl, DOM.loadMode].forEach(el => el.addEventListener('input', () => calculate()));
    DOM.sliderP.addEventListener('input', onSliderP);
    DOM.btnResetP.addEventListener('click', () => { if (last) { explore = last.r.P; updateSlider(); drawAll(); } });
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
