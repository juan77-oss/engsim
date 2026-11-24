/**
 * simulator.js - Power Screw Torque & Efficiency
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - Input reading and unit conversion at the UI boundary
 *   - Orchestration of core.js (physics) and plot.js (canvas rendering)
 *   - Output writing to the DOM, sliders, mode toggle, animation loop
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js and shared/fasteners/power-screw-formulas.js)
 *   - Canvas drawing (-> plot.js)
 *
 * UNITS: the physics always runs in the family base units (mm, N, N*mm).
 * The unit selector CONVERTS the typed values (SI <-> US customary).
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import {
    DEFAULT_STATE, SLIDERS, STEPS, CONVERT_SIG_FIGS, DECIMALS, ANIMATION, LABELS
} from './constants.js';
import { toBase, fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';

/* -- DOM references ---------------------------------------------------- */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'),
    selectSystem: $('select-system'),
    selectProfile: $('select-profile'),
    inputD: $('input-d'),
    inputP: $('input-p'),
    inputN: $('input-n'),
    inputF: $('input-f'),          // thread friction coefficient
    inputLoad: $('input-load'),    // axial load F
    checkCollar: $('check-collar'),
    collarFields: $('collar-fields'),
    inputFc: $('input-fc'),
    inputDc: $('input-dc'),
    errorEl: $('sim-error'),
    warningsBox: $('warnings-box'),
    warningsList: $('warnings-list'),
    verdict: $('verdict-banner'),
    selftest: $('selftest-banner'),
    btnRaise: $('btn-mode-raise'),
    btnLower: $('btn-mode-lower'),
    sliderF: $('slider-f'),
    sliderFValue: $('slider-f-value'),
    sliderL: $('slider-lambda'),
    sliderLValue: $('slider-lambda-value'),
    canvasThread: $('fx-canvas-thread'),
    canvasBars: $('fx-canvas-bars'),
    out: {
        dm: $('out-dm'), dr: $('out-dr'), l: $('out-l'), lambda: $('out-lambda'),
        phi: $('out-phi'), fmin: $('out-fmin'),
        trThread: $('out-tr-thread'), tc: $('out-tc'), tr: $('out-tr'), pr: $('out-pr'),
        tlThread: $('out-tl-thread'), tl: $('out-tl'),
        effScrew: $('out-eff-screw'), eff: $('out-eff')
    }
};

const FIELD_INPUTS = {
    d: DOM.inputD, p: DOM.inputP, n: DOM.inputN, f: DOM.inputF,
    F: DOM.inputLoad, fc: DOM.inputFc, dc: DOM.inputDc
};

/* -- State ------------------------------------------------------------- */
let system = DEFAULT_STATE.system;
let mode = DEFAULT_STATE.mode;
let last = null;   // { base, res } of the last valid calculation
const anim = { raf: 0, running: false, progress: ANIMATION.staticPosition, last: 0 };

/* -- Small helpers ----------------------------------------------------- */
const num = (el) => (el.value.trim() === '' ? NaN : Number(el.value));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const roundSig = (v, s) => Number(v.toPrecision(s));
const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * Base value (mm or N) of a unit-bearing input. If the field still shows the
 * rounded display of a value we converted ourselves, the exact base value is
 * reused so SI -> US -> SI never drifts; otherwise the typed value is converted.
 */
function baseOf(el, kind) {
    const v = num(el);
    if (!isFinite(v)) return NaN;
    const b = Number(el.dataset.base);
    if (isFinite(b) && roundSig(fromBase(system, kind, b), CONVERT_SIG_FIGS) === v) return b;
    return toBase(system, kind, v);
}

function fmtLength(v) { return fromBase(system, 'length', v).toFixed(DECIMALS.length[system]); }
function fmtForce(v) { return fromBase(system, 'force', v).toFixed(DECIMALS.force[system]); }
function fmtTorque(v) { return fromBase(system, 'torque', v).toFixed(DECIMALS.torque[system]); }
function fmtPercent(e) { return isFinite(e) ? (e * 100).toFixed(DECIMALS.percent) : '\u2014'; }

/* -- Errors, warnings, verdict ----------------------------------------- */
function showErrors(errors) {
    DOM.errorEl.textContent = errors.map(e => e.message).join(' ');
    DOM.errorEl.classList.add('is-visible');
    errors.forEach(e => {
        const wrap = FIELD_INPUTS[e.field] && FIELD_INPUTS[e.field].closest('.sim-input-wrap');
        if (wrap) {
            wrap.classList.remove('sim-input--invalid');
            void wrap.offsetWidth;
            wrap.classList.add('sim-input--invalid');
        }
    });
}

function clearErrors() {
    DOM.errorEl.textContent = '';
    DOM.errorEl.classList.remove('is-visible');
    document.querySelectorAll('.sim-input-wrap.sim-input--invalid')
        .forEach(el => el.classList.remove('sim-input--invalid'));
}

function renderWarnings(list) {
    DOM.warningsList.textContent = '';
    list.forEach(w => {
        const li = document.createElement('li');
        li.textContent = w.message;
        DOM.warningsList.appendChild(li);
    });
    DOM.warningsBox.classList.toggle('is-hidden', list.length === 0);
}

function renderVerdict(verdict) {
    if (!verdict) { DOM.verdict.classList.add('is-hidden'); return; }
    const cfg = LABELS.verdict[verdict];
    DOM.verdict.className = `status-banner status-banner--${cfg.tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = cfg.title;
    DOM.verdict.querySelector('.status-banner__message').textContent = cfg.message;
}

/* -- Units ------------------------------------------------------------- */
function updateUnitLabels() {
    ['length', 'force', 'torque'].forEach(kind => {
        document.querySelectorAll(`.js-unit-${kind}`).forEach(el => { el.textContent = unitLabel(system, kind); });
    });
    document.querySelectorAll('[data-kind]').forEach(el => {
        el.step = String(STEPS[system][el.dataset.kind]);
    });
}

/** Convert the typed values to another unit system (keeps the physical case). */
function changeSystem(next) {
    if (next === system) return;
    const fields = [[DOM.inputD, 'length'], [DOM.inputP, 'length'], [DOM.inputDc, 'length'], [DOM.inputLoad, 'force']];
    const bases = fields.map(([el, kind]) => baseOf(el, kind));   // exact values, in the OLD system
    system = next;
    fields.forEach(([el, kind], i) => {
        if (!isFinite(bases[i])) return;
        el.dataset.base = String(bases[i]);
        el.value = String(roundSig(fromBase(system, kind, bases[i]), CONVERT_SIG_FIGS));
    });
    updateUnitLabels();
}

/* -- Inputs ------------------------------------------------------------ */
function readBaseInputs() {
    return {
        profile: DOM.selectProfile.value,
        d: baseOf(DOM.inputD, 'length'),
        p: baseOf(DOM.inputP, 'length'),
        n: num(DOM.inputN),
        f: num(DOM.inputF),
        F: baseOf(DOM.inputLoad, 'force'),
        collarEnabled: DOM.checkCollar.checked,
        fc: num(DOM.inputFc),
        dc: baseOf(DOM.inputDc, 'length')
    };
}

function loadExample() {
    const s = DEFAULT_STATE;
    DOM.selectSystem.value = s.system;
    system = s.system;
    DOM.selectProfile.value = s.profile;
    DOM.inputD.value = s.d;
    DOM.inputP.value = s.p;
    DOM.inputN.value = s.n;
    DOM.inputF.value = s.f;
    DOM.inputLoad.value = s.F;
    DOM.checkCollar.checked = s.collarEnabled;
    DOM.inputFc.value = s.fc;
    DOM.inputDc.value = s.dc;
    [DOM.inputD, DOM.inputP, DOM.inputDc, DOM.inputLoad].forEach(el => { delete el.dataset.base; });
    setMode(s.mode, false);
    updateUnitLabels();
    toggleCollarFields();
    calculate();
}

function toggleCollarFields() {
    DOM.collarFields.classList.toggle('is-hidden', !DOM.checkCollar.checked);
}

/* -- Results ----------------------------------------------------------- */
function resetResults() {
    Object.values(DOM.out).forEach(el => { el.textContent = '\u2014'; });
}

function writeResults(res) {
    const o = DOM.out, g = res.geometry;
    o.dm.textContent = fmtLength(g.dm);
    o.dr.textContent = fmtLength(g.dr);
    o.l.textContent = fmtLength(g.l);
    o.lambda.textContent = g.lambda_deg.toFixed(DECIMALS.angle);
    o.phi.textContent = res.phi_deg.toFixed(DECIMALS.angle);
    o.fmin.textContent = res.fMinSelfLocking.toFixed(DECIMALS.coefficient);

    o.trThread.textContent = fmtTorque(res.raise.thread);
    o.tc.textContent = fmtTorque(res.raise.collar);
    o.tr.textContent = fmtTorque(res.raise.total);
    o.pr.textContent = fmtForce(res.raise.force);

    o.tlThread.textContent = fmtTorque(res.lower.thread);
    o.tl.textContent = fmtTorque(res.lower.total);

    o.effScrew.textContent = fmtPercent(res.raise.efficiencyScrew);
    o.eff.textContent = fmtPercent(res.raise.efficiencyOverall);
}

function syncSliders(res, source) {
    const f = num(DOM.inputF);
    if (isFinite(f)) {
        DOM.sliderF.value = clamp(f, SLIDERS.f.min, SLIDERS.f.max);
        DOM.sliderFValue.textContent = f.toFixed(DECIMALS.coefficient);
    }
    if (source !== 'lambda') {
        DOM.sliderL.value = clamp(res.geometry.lambda_deg, SLIDERS.lambda.min, SLIDERS.lambda.max);
    }
    DOM.sliderLValue.textContent = `\u03BB = ${res.geometry.lambda_deg.toFixed(DECIMALS.angle)}\u00B0`;
}

/* -- Canvases ---------------------------------------------------------- */
function threadData(progress) {
    const { base, res } = last;
    const side = res[mode];
    const unit = unitLabel(system, 'force');
    const fric = res.profile === 'acme' ? 'f\u2032\u00B7N' : 'f\u00B7N';
    const P = side.force;
    const pLabel = (mode === 'lower' && P < 0)
        ? `P (hold) = ${fmtForce(Math.abs(P))} ${unit}`
        : `P = ${fmtForce(Math.abs(P))} ${unit}`;
    const lam = res.geometry.lambda_deg, phi = res.phi_deg;
    return {
        mode,
        lambda_deg: lam,
        phi_deg: phi,
        F: base.F,
        N: side.normal,
        fN: res.fEffective * side.normal,
        P,
        progress,
        text: {
            F: `F = ${fmtForce(base.F)} ${unit}`,
            N: `N = ${fmtForce(side.normal)} ${unit}`,
            fN: `${fric} = ${fmtForce(res.fEffective * side.normal)} ${unit}`,
            P: pLabel,
            base: '\u03C0\u00B7dm',
            lead: 'l',
            lambda: '\u03BB',
            lambdaShort: `${lam.toFixed(2)}\u00B0`,
            phiShort: `${phi.toFixed(2)}\u00B0`,
            caption: res.threadSelfLocking ? LABELS.angleCaption.holds : LABELS.angleCaption.slips
        }
    };
}

function barsData() {
    const { res } = last;
    const T = (v) => fromBase(system, 'torque', v);
    return {
        raise: { thread: T(res.raise.thread), collar: T(res.raise.collar), total: T(res.raise.total) },
        lower: { thread: T(res.lower.thread), collar: T(res.lower.collar), total: T(res.lower.total) },
        collarEnabled: DOM.checkCollar.checked,
        text: {
            unit: unitLabel(system, 'torque'),
            raise: LABELS.modeLabel.raise,
            lower: LABELS.modeLabel.lower,
            thread: 'Screw thread',
            collar: 'Collar',
            fmt: (v) => v.toFixed(DECIMALS.torque[system])
        }
    };
}

function drawThread() {
    if (!last) return;
    plot.drawThreadDiagram(DOM.canvasThread, threadData(anim.progress));
}

function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasThread, 'Enter valid inputs to see the diagram');
        plot.drawMessage(DOM.canvasBars, 'Enter valid inputs to see the torques');
        return;
    }
    drawThread();
    plot.drawTorqueBreakdown(DOM.canvasBars, barsData());
}

/* -- Animation: the block slides down while the thread alone overhauls --- */
function wantsAnimation() {
    return !!last && mode === 'lower' && !last.res.threadSelfLocking && !reducedMotion() && !document.hidden;
}

function tick(now) {
    if (!anim.running) return;
    const dt = Math.min(0.05, (now - anim.last) / 1000);
    anim.last = now;
    anim.progress -= ANIMATION.speed * dt;
    if (anim.progress < 0) anim.progress = 1;
    drawThread();
    anim.raf = requestAnimationFrame(tick);
}

function updateAnimation() {
    if (wantsAnimation()) {
        if (!anim.running) {
            anim.running = true;
            anim.last = performance.now();
            anim.raf = requestAnimationFrame(tick);
        }
    } else if (anim.running) {
        cancelAnimationFrame(anim.raf);
        anim.running = false;
        anim.progress = ANIMATION.staticPosition;
        drawThread();
    }
}

/* -- Mode toggle ------------------------------------------------------- */
function setMode(next, redraw = true) {
    mode = next;
    [[DOM.btnRaise, 'raise'], [DOM.btnLower, 'lower']].forEach(([btn, m]) => {
        btn.classList.toggle('is-active', m === mode);
        btn.setAttribute('aria-pressed', String(m === mode));
    });
    if (redraw) { drawThread(); updateAnimation(); }
}

/* -- Core calculation -------------------------------------------------- */
/**
 * Reads inputs, validates, runs the physics and redraws everything.
 * @param {{source?: 'f'|'lambda'}} opts  which slider triggered the call
 */
function calculate(opts = {}) {
    clearErrors();
    const base = readBaseInputs();
    const v = core.validateInputs(base);
    renderWarnings(v.warnings);

    if (!v.ok) {
        showErrors(v.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        updateAnimation();
        drawAll();
        return;
    }

    const res = core.computePowerScrew(base);
    last = { base, res };
    writeResults(res);
    renderVerdict(res.verdict);
    syncSliders(res, opts.source);
    drawAll();
    updateAnimation();
}

/* -- Sliders ----------------------------------------------------------- */
function onSliderF() {
    const f = Number(DOM.sliderF.value);
    DOM.inputF.value = String(Number(f.toFixed(3)));
    calculate({ source: 'f' });
}

/** The lambda slider changes the pitch (d and starts stay fixed). */
function onSliderLambda() {
    const d = baseOf(DOM.inputD, 'length');
    const n = num(DOM.inputN);
    if (!(d > 0) || !Number.isInteger(n) || n < 1) return;
    const pBase = core.pitchFromLeadAngleDeg(d, n, Number(DOM.sliderL.value));
    DOM.inputP.dataset.base = String(pBase);
    DOM.inputP.value = String(roundSig(fromBase(system, 'length', pBase), CONVERT_SIG_FIGS));
    calculate({ source: 'lambda' });
}

/* -- Fullscreen (per container, redraw on change) ---------------------- */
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
        // Canvases size themselves from their container: redraw after layout.
        requestAnimationFrame(() => requestAnimationFrame(drawAll));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
}

/* -- Self-test (#selftest) --------------------------------------------- */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init -------------------------------------------------------------- */
function init() {
    DOM.sliderF.min = SLIDERS.f.min;
    DOM.sliderF.max = SLIDERS.f.max;
    DOM.sliderF.step = SLIDERS.f.step;
    DOM.sliderL.min = SLIDERS.lambda.min;
    DOM.sliderL.max = SLIDERS.lambda.max;
    DOM.sliderL.step = SLIDERS.lambda.step;

    [DOM.inputD, DOM.inputP, DOM.inputN, DOM.inputF, DOM.inputLoad, DOM.inputFc, DOM.inputDc, DOM.selectProfile]
        .forEach(el => el.addEventListener('input', () => calculate()));

    DOM.selectSystem.addEventListener('change', () => { changeSystem(DOM.selectSystem.value); calculate(); });
    DOM.checkCollar.addEventListener('change', () => { toggleCollarFields(); calculate(); });
    DOM.sliderF.addEventListener('input', onSliderF);
    DOM.sliderL.addEventListener('input', onSliderLambda);
    DOM.btnRaise.addEventListener('click', () => setMode('raise'));
    DOM.btnLower.addEventListener('click', () => setMode('lower'));
    DOM.btnExample.addEventListener('click', loadExample);

    window.addEventListener('resize', drawAll);
    document.addEventListener('visibilitychange', updateAnimation);
    window.addEventListener('hashchange', runSelfTestIfRequested);

    wireFullscreen();
    updateUnitLabels();
    toggleCollarFields();
    setMode(mode, false);
    calculate();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
