/**
 * simulator.js - Preload & Tightening Torque
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The tightening and friction inputs, orchestration of core.js and plot.js, output writing
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt size, class and preload inputs (-> shared joint-form.js)
 *
 * UNITS: the physics runs in base units (mm, N, N*mm, MPa, mm^2). The unit selector CONVERTS the typed values.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, DECIMALS, COLORS, LABELS } from './constants.js';
import { fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), direction: $('select-direction'),
    preloadBlock: $('wrap-preload-block'), wrench: $('input-wrench'),
    k: $('input-kcoef'), spread: $('input-spread'), fThread: $('input-fthread'), fCollar: $('input-fcollar'), dCollar: $('input-dcollar'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasGauge: $('fx-canvas-gauge'), canvasChart: $('fx-canvas-chart'), canvasSplit: $('fx-canvas-split'),
    wrapFid: $('wrap-fid'), wrapTs: $('wrap-ts'), wrapTd: $('wrap-td'), wrapDiff: $('wrap-diff'), wrapTw: $('wrap-tw'), wrapSpread: $('wrap-spread')
};
const OUT = Object.fromEntries([
    'fp', 'fi', 'firatio', 'sigma', 'fid', 'ts', 'td', 'diff', 'tw', 'keff', 'filow', 'fihigh', 'dm', 'dr', 'lambda', 'dc'
].map(k => [k, $(`out-${k}`)]));
const WRAP_WRENCH = DOM.wrench.closest('.sim-field');
const LABEL_FI = OUT.fi.parentElement.querySelector('.sim-result-label');

const form = createJointForm({
    extraUnitInputs: [[DOM.wrench, 'torque'], [DOM.dCollar, 'length']],
    extraFields: { K: DOM.k, f: DOM.fThread, fc: DOM.fCollar, dc: DOM.dCollar, spread: DOM.spread, wrench: DOM.wrench },
    onChange: () => calculate()
});
const { show } = form;

/* -- State ----------------------------------------------------------------------- */
let last = null;          // { spec, r, sweep }

const sys = () => form.getSystem();
const fmt = (kind, base) => (isFinite(base) ? fromBase(sys(), kind, base).toFixed(DECIMALS[kind][sys()]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(sys(), kind)}`;
const fixed = (v, n) => (isFinite(v) ? v.toFixed(n) : '\u2014');
const disp = (kind, base) => fromBase(sys(), kind, base);
const pct = (v) => `${Math.round(100 * v)}%`;

/* -- Interface that depends on the direction -------------------------------------- */
function applyUI() {
    const inverse = DOM.direction.value === core.DIRECTIONS.FROM_TORQUE;
    show(DOM.preloadBlock, !inverse);
    show(WRAP_WRENCH, inverse);
    show(DOM.wrapFid, inverse);
    show(DOM.wrapTw, inverse);
    show(DOM.wrapTs, !inverse);
    show(DOM.wrapTd, !inverse);
    show(DOM.wrapDiff, !inverse);
    LABEL_FI.textContent = inverse ? 'Preload (simple K)' : 'Preload Fi';
    document.querySelectorAll('.js-unit-torque').forEach(e => { e.textContent = unitLabel(sys(), 'torque'); });
    DOM.dCollar.placeholder = last ? `${Number(fromBase(sys(), 'length', last.r.dc).toFixed(3))} (1.25 d)` : '1.25 d';
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.direction = DOM.direction.value;
    spec.wrench = form.baseOf(DOM.wrench, 'torque');
    spec.friction = { K: form.num(DOM.k), f: form.num(DOM.fThread), fc: form.num(DOM.fCollar), dc: form.baseOf(DOM.dCollar, 'length') };
    spec.spreadPct = form.num(DOM.spread);
    return spec;
}

/* -- Results --------------------------------------------------------------------------------- */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    form.writeReadouts(null);
}

function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    const inverse = r.direction === core.DIRECTIONS.FROM_TORQUE;
    const ratio = r.FiRatio;
    let tone, title, msg;
    if (inverse) {
        tone = ratio > 1 ? 'over' : (ratio < 0.6 || ratio > 0.9) ? (ratio < 0.6 ? 'low' : 'high') : 'ok';
        title = `A torque of ${fmtU('torque', r.Twrench)} gives a preload of ${fmtU('forceK', r.Fi)}`;
        msg = `That is ${pct(ratio)} of the proof load with the simple method (K = ${fixed(r.K, 2)}) and ${pct(r.FidRatio)} with the detailed one (Keff = ${fixed(r.Keff, 3)}).`;
    } else {
        tone = ratio > 1 ? 'over' : ratio < 0.6 ? 'low' : ratio > 0.9 ? 'high' : 'ok';
        title = `${fmtU('torque', r.Tsimple)} for a preload of ${fmtU('forceK', r.Fi)}`;
        msg = `The preload is ${pct(ratio)} of the proof load. The detailed method asks for ${fmtU('torque', r.Tdetailed)}, ${fixed(Math.abs(r.diffPct), 1)}% ${r.diffPct < 0 ? 'less' : 'more'} than the simple one.`;
    }
    DOM.verdict.className = `status-banner status-banner--${LABELS.verdict[tone]}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = title;
    DOM.verdict.querySelector('.status-banner__message').textContent = msg;
}

function writeResults(r) {
    const inverse = r.direction === core.DIRECTIONS.FROM_TORQUE;
    OUT.fp.textContent = fmt('forceK', r.Fp);
    OUT.fi.textContent = fmt('forceK', r.Fi);
    OUT.firatio.textContent = fixed(100 * r.FiRatio, 1);
    OUT.sigma.textContent = fmt('stress', r.sigmaI);
    OUT.fid.textContent = fmt('forceK', r.Fid);
    OUT.ts.textContent = fmt('torque', r.Tsimple);
    OUT.td.textContent = fmt('torque', r.Tdetailed);
    OUT.diff.textContent = `${r.diffPct >= 0 ? '+' : ''}${fixed(r.diffPct, 1)}`;
    OUT.tw.textContent = fmt('torque', r.Twrench);
    OUT.keff.textContent = fixed(r.Keff, 3);
    show(DOM.wrapSpread, r.spread > 0);
    OUT.filow.textContent = `${fmt('forceK', r.FiLow)} (${pct(r.FiLowRatio)})`;
    OUT.fihigh.textContent = `${fmt('forceK', r.FiHigh)} (${pct(r.FiHighRatio)})`;
    OUT.dm.textContent = fmt('length', r.dm);
    OUT.dr.textContent = fmt('length', r.dr);
    OUT.lambda.textContent = fixed((r.lambda * 180) / Math.PI, 3);
    OUT.dc.textContent = fmt('length', r.dc);
    form.writeReadouts({ ...r.bolt, Fi: r.Fi, Fp: r.Fp });
    void inverse;
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasGauge, 'Enter valid inputs to see the preload');
        plot.drawMessage(DOM.canvasChart, 'Enter valid inputs to see the torque');
        plot.drawMessage(DOM.canvasSplit, 'Enter valid inputs to see the split');
        return;
    }
    const { r, sweep } = last;
    const inverse = r.direction === core.DIRECTIONS.FROM_TORQUE;
    const alt = inverse && Math.abs(r.Fid / r.Fi - 1) > 0.005;

    plot.drawGauge(DOM.canvasGauge, {
        ratio: r.FiRatio, ratioAlt: alt ? r.FidRatio : NaN,
        low: r.spread > 0 ? r.FiLowRatio : NaN, high: r.spread > 0 ? r.FiHighRatio : NaN,
        text: {
            fi: inverse ? `simple ${pct(r.FiRatio)}` : `Fi ${pct(r.FiRatio)}`,
            fiAlt: `detailed ${pct(r.FidRatio)}`,
            rangeLow: pct(r.FiLowRatio), rangeHigh: pct(r.FiHighRatio),
            scatter: `with K \u00B1${fixed(r.spread, 0)}% at the same torque`,
            zones: ['may loosen', 'target', 'over Fp']
        }
    });

    const T = (v) => disp('torque', v), F = (v) => disp('forceK', v);
    plot.drawChart(DOM.canvasChart, {
        x: sweep.Fi.map(F), simple: sweep.Tsimple.map(T), detailed: sweep.Tdetailed.map(T),
        low: sweep.TsimpleLow.map(T), high: sweep.TsimpleHigh.map(T), hasBand: r.spread > 0,
        fp: F(r.Fp), recLow: F(r.recommended.low), recHigh: F(r.recommended.high),
        dots: inverse
            ? [{ x: F(r.Fi), y: T(r.Twrench), color: COLORS.simple }, { x: F(r.Fid), y: T(r.Twrench), color: COLORS.detailed }]
            : [{ x: F(r.Fi), y: T(r.Tsimple), color: COLORS.simple }, { x: F(r.Fi), y: T(r.Tdetailed), color: COLORS.detailed }],
        range: r.spread > 0 ? { x1: F(r.FiLow), x2: F(r.FiHigh), y: T(r.Twrench) } : null,
        text: {
            xLabel: `Preload Fi, ${unitLabel(sys(), 'forceK')}`, yLabel: `Torque, ${unitLabel(sys(), 'torque')}`,
            simple: `Simple, K = ${fixed(r.K, 2)}`, detailed: `Detailed, Keff = ${fixed(r.Keff, 3)}`,
            band: `K \u00B1${fixed(r.spread, 0)}%`, rangeLegend: 'Preload at this torque', rec: '75\u201390% of Fp'
        }
    });

    const parts = [
        { key: 'tension', color: COLORS.tension, name: 'Stretches the bolt', value: r.shares.tension, v: r.parts.tension },
        { key: 'thread', color: COLORS.thread, name: 'Thread friction', value: r.shares.thread, v: r.parts.thread },
        { key: 'collar', color: COLORS.collar, name: 'Collar friction', value: r.shares.collar, v: r.parts.collar }
    ];
    plot.drawSplit(DOM.canvasSplit, {
        title: `Where the ${fmtU('torque', r.parts.total)} goes (detailed)`,
        parts: parts.map(p => ({ ...p, pct: `${fixed(100 * p.value, 0)}%`, text: `${fmtU('torque', p.v)}  \u00B7  ${fixed(100 * p.value, 1)}%` }))
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function calculate() {
    form.clearErrors();
    form.applyModes();
    applyUI();
    const spec = readSpec();
    const res = core.solveTorque(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    last = { spec, r: res.r, sweep: core.sweepTorque(res.r) };
    applyUI();
    writeResults(res.r);
    renderVerdict(res.r);
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s });
    DOM.direction.value = s.direction;
    [[DOM.wrench, s.wrench], [DOM.k, s.k], [DOM.spread, s.spread], [DOM.fThread, s.fThread], [DOM.fCollar, s.fCollar], [DOM.dCollar, s.dCollar]]
        .forEach(([el, v]) => form.setValue(el, v));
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
    [DOM.direction, DOM.wrench, DOM.k, DOM.spread, DOM.fThread, DOM.fCollar, DOM.dCollar]
        .forEach(el => el.addEventListener('input', () => calculate()));
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
