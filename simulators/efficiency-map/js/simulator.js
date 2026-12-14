/**
 * simulator.js - Self-locking & Efficiency Map
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The screw, friction and load inputs, orchestration of core.js and plot.js, output writing
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js and shared/fasteners/power-screw-formulas.js)
 *   - Canvas drawing (-> plot.js)
 *
 * UNITS: the physics runs in base units (mm, N, N*mm). The unit selector CONVERTS the typed values.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, DECIMALS, MAP, CURVE_FRICTIONS, COLORS } from './constants.js';
import { fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), profile: $('select-profile'), alpha: $('input-alpha'),
    d: $('input-dscrew'), p: $('input-pscrew'), starts: $('input-starts'), f: $('input-fthread'),
    collar: $('check-collar'), collarFields: $('collar-fields'), fc: $('input-fcollar'), dc: $('input-dcollar'), load: $('input-load'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasMap: $('fx-canvas-map'), canvasCurves: $('fx-canvas-curves'),
    wrapEg: $('wrap-eglobal'), wrapTorques: $('wrap-torques'), wrapCollarT: $('wrap-tcollar')
};
const OUT = Object.fromEntries([
    'lambda', 'dm', 'l', 'tan', 'fe', 'fmin', 'margin', 'ethread', 'eglobal', 'lopt', 'emax', 'eratio', 'tr', 'tl', 'trt', 'tlt', 'tc'
].map(k => [k, $(`out-${k}`)]));
const WRAP_ALPHA = DOM.alpha.closest('.sim-field');

const form = createJointForm({
    extraUnitInputs: [[DOM.d, 'length'], [DOM.p, 'length'], [DOM.dc, 'length'], [DOM.load, 'forceK']],
    extraFields: { d: DOM.d, p: DOM.p, n: DOM.starts, f: DOM.f, fc: DOM.fc, dc: DOM.dc, F: DOM.load, alpha: DOM.alpha },
    onChange: () => calculate()
});
const { show } = form;

/* -- State ----------------------------------------------------------------------- */
let last = null;          // { spec, r }

const sys = () => form.getSystem();
const fmt = (kind, base) => (isFinite(base) ? fromBase(sys(), kind, base).toFixed(DECIMALS[kind][sys()]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(sys(), kind)}`;
const fixed = (v, n) => (isFinite(v) ? v.toFixed(n) : '\u2014');
const pct = (v, n = 1) => (isFinite(v) ? `${(100 * v).toFixed(n)}` : '\u2014');

/* -- Interface -------------------------------------------------------------------- */
function applyUI() {
    show(WRAP_ALPHA, DOM.profile.value === core.PROFILES.CUSTOM);
    show(DOM.collarFields, DOM.collar.checked);
    document.querySelectorAll('.js-unit-torque').forEach(e => { e.textContent = unitLabel(sys(), 'torque'); });
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    return {
        profile: { type: DOM.profile.value, halfAngleDeg: form.num(DOM.alpha) },
        d: form.baseOf(DOM.d, 'length'), p: form.baseOf(DOM.p, 'length'), n: form.num(DOM.starts), f: form.num(DOM.f),
        collar: { on: DOM.collar.checked, fc: form.num(DOM.fc), dc: form.baseOf(DOM.dc, 'length') },
        F: form.baseOf(DOM.load, 'forceK')
    };
}

/* -- Results --------------------------------------------------------------------------------- */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    form.writeReadouts(null);
}

function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    let tone, title, msg;
    if (r.selfLocking) {
        tone = 'success';
        title = 'Self-locking: the thread holds the load by itself';
        msg = `f = ${fixed(r.f, 3)} is at least tan(\u03BB)\u00B7cos(\u03B1) = ${fixed(r.fMin, 3)}. The price is an efficiency of ${pct(r.eThread)}% for the thread, always below 50%.`;
    } else if (r.collarOn && r.holdsWithCollar) {
        tone = 'warning';
        title = 'The thread alone does not lock, but the collar friction holds the load';
        msg = `The thread needs f of at least ${fixed(r.fMin, 3)} and has ${fixed(r.f, 3)}. With the collar the load stays up, as long as the collar friction does not drop. Efficiency ${pct(r.eGlobal)}% overall, ${pct(r.eThread)}% for the thread.`;
    } else {
        tone = 'danger';
        title = 'Not self-locking: the load can turn the screw';
        msg = `The thread needs f of at least ${fixed(r.fMin, 3)} (it has ${fixed(r.f, 3)}). It needs a brake or another way to hold the load. Efficiency ${pct(r.eGlobal)}%.`;
    }
    DOM.verdict.className = `status-banner status-banner--${tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = title;
    DOM.verdict.querySelector('.status-banner__message').textContent = msg;
}

function writeResults(r) {
    OUT.lambda.textContent = fixed(r.lambdaDeg, 3);
    OUT.dm.textContent = fmt('length', r.dm);
    OUT.l.textContent = fmt('length', r.l);
    OUT.tan.textContent = fixed(r.tanLambda, 4);
    OUT.fe.textContent = fixed(r.fe, 4);
    OUT.fmin.textContent = fixed(r.fMin, 4);
    OUT.margin.textContent = `${r.marginSL >= 0 ? '+' : ''}${fixed(r.marginSL, 4)}`;
    OUT.ethread.textContent = pct(r.eThread);
    show(DOM.wrapEg, r.collarOn);
    OUT.eglobal.textContent = pct(r.eGlobal);
    OUT.lopt.textContent = fixed(r.lambdaOptDeg, 2);
    OUT.emax.textContent = pct(r.eMax);
    OUT.eratio.textContent = pct(r.eRatio, 0);
    const t = r.torques;
    show(DOM.wrapTorques, !!t);
    show(DOM.wrapCollarT, !!t && r.collarOn);
    OUT.tr.textContent = t ? fmt('torque', t.raise) : '\u2014';
    OUT.tl.textContent = t ? fmt('torque', t.lower) : '\u2014';
    OUT.trt.textContent = t ? fmt('torque', t.raiseThread) : '\u2014';
    OUT.tlt.textContent = t ? fmt('torque', t.lowerThread) : '\u2014';
    OUT.tc.textContent = t ? fmt('torque', t.collar) : '\u2014';
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasMap, 'Enter valid inputs to see the map');
        plot.drawMessage(DOM.canvasCurves, 'Enter valid inputs to see the curves');
        return;
    }
    const { r } = last;
    const lambdaMax = Math.max(MAP.lambdaMaxDeg, Math.ceil(r.lambdaDeg * 1.15));
    const fMax = Math.max(MAP.fMax, Math.ceil(r.f * 125) / 100);
    const map = core.efficiencyMap(r.alpha, MAP.nx, MAP.ny, lambdaMax, fMax);
    const border = core.lockBorder(r.alpha, lambdaMax, fMax);
    const ridge = [];
    for (let k = 0; k <= 40; k++) {
        const f = (fMax * k) / 40;
        const o = core.optimum(f, r.alpha);
        const deg = (o.lambda * 180) / Math.PI;
        if (deg <= lambdaMax) ridge.push({ lambdaDeg: deg, f });
    }
    const profileName = r.profile === core.PROFILES.ACME ? 'Acme' : r.profile === core.PROFILES.CUSTOM ? `${fixed(r.alphaDeg, 1)}\u00B0 half angle` : 'square';
    plot.drawMap(DOM.canvasMap, {
        map, border, ridge, now: { lambdaDeg: r.lambdaDeg, f: r.f },
        text: {
            xLabel: `Lead angle \u03BB, degrees (${profileName} thread)`, yLabel: 'Friction f', lock: 'self-locking', best: 'best angle for each f',
            now: `${fixed(r.lambdaDeg, 1)}\u00B0, f ${fixed(r.f, 2)}: ${pct(r.eThread, 0)}%`, bar: 'Efficiency of the thread'
        }
    });

    const fList = [...CURVE_FRICTIONS];
    const curves = fList.map((f, i) => ({ f, color: COLORS.curves[i], width: 1.8, name: `f = ${f.toFixed(2)}` }));
    const typedIsListed = fList.some(f => Math.abs(f - r.f) < 1e-9);
    if (!typedIsListed) curves.push({ f: r.f, color: COLORS.user, width: 3, name: `f = ${fixed(r.f, 3)} (yours)` });
    const cv = core.efficiencyCurves(r.alpha, curves.map(c => c.f), lambdaMax);
    plot.drawCurves(DOM.canvasCurves, {
        lambdaDeg: cv.lambdaDeg,
        curves: curves.map((c, i) => ({ ...c, e: cv.curves[i].e, opt: cv.curves[i].opt, width: Math.abs(c.f - r.f) < 1e-9 ? 3 : c.width })),
        lockDeg: (Math.atan(r.fe) * 180) / Math.PI,
        now: { lambdaDeg: r.lambdaDeg, e: r.eThread },
        text: { xLabel: 'Lead angle \u03BB, degrees', yLabel: 'Efficiency of the thread', lock: 'self-locking', now: 'this screw' }
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function calculate() {
    form.clearErrors();
    form.applyModes();
    applyUI();
    const spec = readSpec();
    const res = core.solveEfficiency(spec);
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
    writeResults(res.r);
    renderVerdict(res.r);
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s });
    DOM.profile.value = s.profile;
    DOM.collar.checked = s.collar;
    [[DOM.alpha, s.alpha], [DOM.d, s.dScrew], [DOM.p, s.pScrew], [DOM.starts, s.starts], [DOM.f, s.fThread],
     [DOM.fc, s.fCollar], [DOM.dc, s.dCollar], [DOM.load, s.load]].forEach(([el, v]) => form.setValue(el, v));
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
    [DOM.profile, DOM.alpha, DOM.d, DOM.p, DOM.starts, DOM.f, DOM.collar, DOM.fc, DOM.dc, DOM.load]
        .forEach(el => el.addEventListener('input', () => calculate()));
    DOM.collar.addEventListener('change', () => calculate());
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
