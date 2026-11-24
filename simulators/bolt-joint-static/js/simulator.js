/**
 * simulator.js - Bolted Joint Static Tension
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - Input reading and unit conversion at the UI boundary
 *   - Orchestration of core.js (physics) and plot.js (canvas rendering)
 *   - Output writing to the DOM, preset/manual modes, the "explore the load" slider
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js and assets/js/shared/fasteners/)
 *   - Canvas drawing (-> plot.js)
 *
 * UNITS: the physics always runs in the family base units (mm, N, MPa, N/mm).
 * The unit selector CONVERTS the typed values (SI <-> US customary).
 *
 * The load slider is a what-if: it moves an "explored" load per bolt that
 * drives the diagrams only. The design results (cards, banner) always use the
 * load typed in the inputs.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, STEPS, CONVERT_SIG_FIGS, DECIMALS, SLIDER_P, LABELS } from './constants.js';
import { toBase, fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { SERIES, sizesOf } from '../../../assets/js/shared/fasteners/thread-data.js';
import { GRADES, gradeStrengths } from '../../../assets/js/shared/fasteners/bolt-grades.js';

/* -- DOM references ---------------------------------------------------- */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'), system: $('select-system'),
    btnBoltPreset: $('btn-bolt-preset'), btnBoltManual: $('btn-bolt-manual'),
    boltPreset: $('bolt-preset'), boltManual: $('bolt-manual'),
    series: $('select-series'), size: $('select-size'), form: $('select-form'),
    d: $('input-d'), p: $('input-p'), at: $('input-at'), boltReadout: $('bolt-readout'),
    btnGradePreset: $('btn-grade-preset'), btnGradeManual: $('btn-grade-manual'),
    gradePreset: $('grade-preset'), gradeManual: $('grade-manual'),
    grade: $('select-grade'), sp: $('input-sp'), gradeReadout: $('grade-readout'),
    preload: $('select-preload'), preloadManual: $('preload-manual'), fi: $('input-fi'), preloadReadout: $('preload-readout'),
    stiffMode: $('select-stiff-mode'), stiffC: $('stiff-c'), stiffKbkm: $('stiff-kbkm'), stiffGeo: $('stiff-geo'),
    c: $('input-c'), kb: $('input-kb'), km: $('input-km'),
    jointType: $('select-joint-type'), L: $('input-L'), lt: $('input-lt'), ltAuto: $('check-lt-auto'), eb: $('input-eb'),
    tw: $('input-tw'), dw: $('input-dw'), t1: $('input-t1'), e1: $('input-e1'), t2: $('input-t2'), e2: $('input-e2'),
    method: $('select-method'), expFields: $('exp-fields'), a: $('input-a'), b: $('input-b'),
    ptotal: $('input-ptotal'), loadMode: $('select-load-mode'), nFields: $('n-fields'), n: $('input-n'),
    nlFields: $('nl-fields'), nl: $('input-nl'),
    errorEl: $('sim-error'), warningsBox: $('warnings-box'), warningsList: $('warnings-list'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    sliderP: $('slider-p'), sliderPValue: $('slider-p-value'),
    exFb: $('ex-fb'), exFm: $('ex-fm'), exNp: $('ex-np'), exN0: $('ex-n0'), exStatus: $('ex-status'),
    btnResetP: $('btn-reset-p'),
    canvasJoint: $('fx-canvas-joint'), canvasSketch: $('fx-canvas-sketch'),
    cardKmExp: $('card-km-exp')
};
const OUT = Object.fromEntries([
    'at', 'sp', 'fp', 'fi', 'sigma-i', 'grip', 'kb', 'km', 'c', 'km-exp', 'p', 'fb', 'fm', 'sigma-b',
    'np', 'nl', 'n0', 'p0', 'pproof', 'nreq', 'nused'
].map(k => [k, $(`out-${k}`)]));

/** Unit-bearing inputs: [element, kind]. Their base value is tracked for exact conversions. */
const UNIT_INPUTS = [
    [DOM.d, 'length'], [DOM.p, 'length'], [DOM.at, 'area'], [DOM.sp, 'stress'], [DOM.fi, 'forceK'],
    [DOM.kb, 'stiffness'], [DOM.km, 'stiffness'], [DOM.L, 'length'], [DOM.lt, 'length'], [DOM.eb, 'modulus'],
    [DOM.tw, 'length'], [DOM.dw, 'length'], [DOM.t1, 'length'], [DOM.e1, 'modulus'], [DOM.t2, 'length'],
    [DOM.e2, 'modulus'], [DOM.ptotal, 'forceK']
];

/** Error field -> input element. */
const FIELD_ELEMENTS = {
    size: DOM.size, d: DOM.d, p: DOM.p, At: DOM.at, grade: DOM.grade, Sp: DOM.sp, Fi: DOM.fi, C: DOM.c,
    kb: DOM.kb, km: DOM.km, L: DOM.L, LT: DOM.lt, Eb: DOM.eb, tw: DOM.tw, t1: DOM.t1, E1: DOM.e1, t2: DOM.t2,
    E2: DOM.e2, dw: DOM.dw, A: DOM.a, B: DOM.b, Ptotal: DOM.ptotal, N: DOM.n, nL: DOM.nl
};

/* -- State ------------------------------------------------------------- */
let system = DEFAULT_STATE.system;
let boltMode = 'preset';
let gradeMode = 'preset';
let last = null;        // { spec, r } of the last valid solution
let explore = null;     // explored load per bolt (base N) or null
let pMax = 1;           // slider full scale (base N)

/* -- Small helpers ----------------------------------------------------- */
const num = (el) => (el.value.trim() === '' ? NaN : Number(el.value));
const roundSig = (v, s) => Number(v.toPrecision(s));
const show = (el, on) => el.classList.toggle('is-hidden', !on);

/** Base value of a unit-bearing input (exact when we converted it ourselves). */
function baseOf(el, kind) {
    const v = num(el);
    if (!isFinite(v)) return NaN;
    const b = Number(el.dataset.base);
    if (isFinite(b) && roundSig(fromBase(system, kind, b), CONVERT_SIG_FIGS) === v) return b;
    return toBase(system, kind, v);
}

/** Put a base value into an input (in the current units). */
function setBase(el, kind, base) {
    if (!isFinite(base)) { el.value = ''; delete el.dataset.base; return; }
    el.dataset.base = String(base);
    el.value = String(roundSig(fromBase(system, kind, base), CONVERT_SIG_FIGS));
}

/** Put a typed-style value (display units) into an input. */
function setValue(el, v) {
    delete el.dataset.base;
    el.value = v === '' || v === null || v === undefined ? '' : String(v);
}

const fmt = (kind, base) => (isFinite(base) ? fromBase(system, kind, base).toFixed(DECIMALS[kind][system]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(system, kind)}`;
const ratio = (v) => (isFinite(v) ? v.toFixed(DECIMALS.ratio) : '\u2014');

function setSeg(btnA, btnB, firstActive) {
    [[btnA, firstActive], [btnB, !firstActive]].forEach(([btn, on]) => {
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', String(on));
    });
}

/* -- Errors, warnings, verdict ----------------------------------------- */
function clearErrors() {
    DOM.errorEl.textContent = '';
    DOM.errorEl.classList.remove('is-visible');
    document.querySelectorAll('.sim-input--invalid').forEach(el => el.classList.remove('sim-input--invalid'));
}

function showErrors(errors) {
    DOM.errorEl.textContent = errors.map(e => e.message).join(' ');
    DOM.errorEl.classList.add('is-visible');
    errors.forEach(e => {
        const el = FIELD_ELEMENTS[e.field];
        if (!el) return;
        const target = el.closest('.sim-input-wrap') || el;
        target.classList.remove('sim-input--invalid');
        void target.offsetWidth;
        target.classList.add('sim-input--invalid');
    });
}

function renderWarnings(list) {
    DOM.warningsList.textContent = '';
    list.forEach(w => {
        const li = document.createElement('li');
        li.textContent = w.message;
        DOM.warningsList.appendChild(li);
    });
    show(DOM.warningsBox, list.length > 0);
}

function renderVerdict(verdict) {
    if (!verdict) { show(DOM.verdict, false); return; }
    const cfg = LABELS.verdict[verdict];
    DOM.verdict.className = `status-banner status-banner--${cfg.tone}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = cfg.title;
    DOM.verdict.querySelector('.status-banner__message').textContent = cfg.message;
}

/* -- Units ------------------------------------------------------------- */
function updateUnitLabels() {
    Object.keys(STEPS[system]).forEach(kind => {
        document.querySelectorAll(`.js-unit-${kind}`).forEach(el => { el.textContent = unitLabel(system, kind); });
    });
    document.querySelectorAll('[data-kind]').forEach(el => { el.step = String(STEPS[system][el.dataset.kind]); });
}

function changeSystem(next) {
    if (next === system) return;
    const bases = UNIT_INPUTS.map(([el, kind]) => baseOf(el, kind));   // exact values in the OLD system
    system = next;
    UNIT_INPUTS.forEach(([el, kind], i) => { if (isFinite(bases[i])) setBase(el, kind, bases[i]); });
    updateUnitLabels();
}

/* -- Option lists -------------------------------------------------------- */
function fillOptions(select, options) {
    select.textContent = '';
    options.forEach(([value, text]) => {
        const o = document.createElement('option');
        o.value = value; o.textContent = text;
        select.appendChild(o);
    });
}

function populateSeries() {
    fillOptions(DOM.series, SERIES.map(s => [s.id, s.label]));
}

function populateSizes(seriesId, nearestD) {
    const sizes = sizesOf(seriesId);
    fillOptions(DOM.size, sizes.map(s => [s.id, s.label]));
    if (isFinite(nearestD) && sizes.length) {
        const best = sizes.reduce((a, b) => (Math.abs(b.d - nearestD) < Math.abs(a.d - nearestD) ? b : a));
        DOM.size.value = best.id;
    }
}

function populateGrades() {
    DOM.grade.textContent = '';
    [['SAE grades', 'SAE'], ['Metric property classes', 'metric']].forEach(([title, family]) => {
        const g = document.createElement('optgroup');
        g.label = title;
        GRADES.filter(x => x.family === family).forEach(x => {
            const o = document.createElement('option');
            o.value = x.id; o.textContent = x.label;
            g.appendChild(o);
        });
        DOM.grade.appendChild(g);
    });
}

/* -- Modes ----------------------------------------------------------------- */
function currentPresetSize() {
    return sizesOf(DOM.series.value).find(s => s.id === DOM.size.value) || null;
}

function applyModes() {
    show(DOM.boltPreset, boltMode === 'preset');
    show(DOM.boltManual, boltMode === 'manual');
    setSeg(DOM.btnBoltPreset, DOM.btnBoltManual, boltMode === 'preset');
    show(DOM.gradePreset, gradeMode === 'preset');
    show(DOM.gradeManual, gradeMode === 'manual');
    setSeg(DOM.btnGradePreset, DOM.btnGradeManual, gradeMode === 'preset');
    show(DOM.preloadManual, DOM.preload.value === 'manual');
    const sm = DOM.stiffMode.value;
    show(DOM.stiffC, sm === 'c');
    show(DOM.stiffKbkm, sm === 'kbkm');
    show(DOM.stiffGeo, sm === 'geometry');
    show(DOM.expFields, DOM.method.value === 'exp');
    show(DOM.nFields, DOM.loadMode.value === 'set-n');
    show(DOM.nlFields, DOM.loadMode.value === 'size-n');
    DOM.lt.disabled = DOM.ltAuto.checked;
}

function setBoltMode(next) {
    if (next === boltMode) return;
    if (next === 'manual') {                       // carry the preset size over to the manual fields
        const s = currentPresetSize();
        if (s) {
            DOM.form.value = s.form;
            setBase(DOM.d, 'length', s.d);
            setBase(DOM.p, 'length', s.p);
            setValue(DOM.at, '');
        }
    } else {
        const dBase = baseOf(DOM.d, 'length');
        populateSizes(DOM.series.value, dBase);
    }
    boltMode = next;
    applyModes();
}

function setGradeMode(next) {
    if (next === gradeMode) return;
    if (next === 'manual') {                       // carry the class strength over
        const dBase = boltMode === 'preset' ? (currentPresetSize() || {}).d : baseOf(DOM.d, 'length');
        const st = isFinite(dBase) ? gradeStrengths(DOM.grade.value, dBase) : null;
        if (st) setBase(DOM.sp, 'stress', st.Sp);
    }
    gradeMode = next;
    applyModes();
}

/* -- Spec ------------------------------------------------------------------- */
function readSpec() {
    const orZero = (v) => (isFinite(v) ? v : 0);
    return {
        bolt: boltMode === 'preset'
            ? { mode: 'preset', series: DOM.series.value, sizeId: DOM.size.value, At: NaN }
            : { mode: 'manual', form: DOM.form.value, d: baseOf(DOM.d, 'length'), p: baseOf(DOM.p, 'length'), At: baseOf(DOM.at, 'area') },
        grade: gradeMode === 'preset'
            ? { mode: 'preset', gradeId: DOM.grade.value }
            : { mode: 'manual', Sp: baseOf(DOM.sp, 'stress') },
        preload: { mode: DOM.preload.value, Fi: baseOf(DOM.fi, 'forceK') },
        stiffness: {
            mode: DOM.stiffMode.value,
            C: num(DOM.c),
            kb: baseOf(DOM.kb, 'stiffness'),
            km: baseOf(DOM.km, 'stiffness'),
            geometry: {
                type: DOM.jointType.value,
                L: baseOf(DOM.L, 'length'),
                LTAuto: DOM.ltAuto.checked,
                LT: baseOf(DOM.lt, 'length'),
                Eb: baseOf(DOM.eb, 'modulus'),
                tw: orZero(baseOf(DOM.tw, 'length')),
                t1: baseOf(DOM.t1, 'length'),
                E1: baseOf(DOM.e1, 'modulus'),
                t2: orZero(baseOf(DOM.t2, 'length')),
                E2: baseOf(DOM.e2, 'modulus'),
                dw: baseOf(DOM.dw, 'length'),
                method: DOM.method.value,
                A: num(DOM.a),
                B: num(DOM.b)
            }
        },
        load: {
            mode: DOM.loadMode.value,
            Ptotal: baseOf(DOM.ptotal, 'forceK'),
            N: num(DOM.n),
            nLTarget: num(DOM.nl)
        }
    };
}

/* -- Results -------------------------------------------------------------- */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    show(DOM.cardKmExp, false);
    DOM.boltReadout.textContent = '';
    DOM.gradeReadout.textContent = '';
    DOM.preloadReadout.textContent = '';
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
    OUT.c.textContent = r.C.toFixed(DECIMALS.constant);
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

    // Readouts under the inputs
    DOM.boltReadout.textContent = `d = ${fmtU('length', r.d)}, pitch = ${fmtU('length', r.p)}, At = ${fmtU('area', r.At)}`;
    if (gradeMode === 'preset') {
        DOM.gradeReadout.textContent = `Sp = ${fmtU('stress', r.Sp)}, Sut = ${fmtU('stress', r.Sut)}, Sy = ${fmtU('stress', r.Sy)}`
            + (r.gradeNote ? ` (sizes ${r.gradeNote})` : '');
    } else {
        DOM.gradeReadout.textContent = '';
    }
    DOM.preloadReadout.textContent = `Fi = ${fmtU('forceK', r.Fi)} = ${(100 * r.Fi / r.Fp).toFixed(0)}% of the proof load`;
    if (last && last.spec.stiffness.mode === 'geometry' && DOM.ltAuto.checked && st) {
        setBase(DOM.lt, 'length', st.LT);   // show the standard thread length that was used
    }
}

/* -- Explore slider ------------------------------------------------------- */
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

/* -- Canvases ------------------------------------------------------------- */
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

/* -- Core calculation ------------------------------------------------------- */
/**
 * Reads the inputs, solves the joint and redraws everything.
 * @param {{keepExplore?: boolean}} opts
 */
function calculate(opts = {}) {
    clearErrors();
    applyModes();
    const spec = readSpec();
    const res = core.solveJoint(spec);
    renderWarnings(res.warnings);

    if (!res.ok) {
        showErrors(res.errors);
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

/* -- Example ------------------------------------------------------------------ */
function loadExample() {
    const s = DEFAULT_STATE;
    DOM.system.value = s.system;
    system = s.system;
    boltMode = s.boltMode;
    gradeMode = s.gradeMode;
    DOM.series.value = s.series;
    populateSizes(s.series);
    DOM.size.value = s.sizeId;
    DOM.form.value = s.form;
    [[DOM.d, s.d], [DOM.p, s.p], [DOM.at, s.at], [DOM.sp, s.sp], [DOM.fi, s.fi], [DOM.kb, s.kb], [DOM.km, s.km],
     [DOM.L, s.L], [DOM.lt, s.lt], [DOM.eb, s.eb], [DOM.tw, s.tw], [DOM.dw, s.dw], [DOM.t1, s.t1], [DOM.e1, s.e1],
     [DOM.t2, s.t2], [DOM.e2, s.e2], [DOM.ptotal, s.ptotal]].forEach(([el, v]) => setValue(el, v));
    DOM.grade.value = s.gradeId;
    DOM.preload.value = s.preload;
    DOM.stiffMode.value = s.stiffMode;
    DOM.jointType.value = s.jointType;
    DOM.ltAuto.checked = s.ltAuto;
    DOM.method.value = s.method;
    setValue(DOM.c, s.c); setValue(DOM.a, s.a); setValue(DOM.b, s.b);
    DOM.loadMode.value = s.loadMode;
    setValue(DOM.n, s.n); setValue(DOM.nl, s.nl);
    updateUnitLabels();
    explore = null;
    calculate();
}

/* -- Fullscreen (per container, redraw on change) ---------------------------- */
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

/* -- Self-test (#selftest) ------------------------------------------------------ */
function runSelfTestIfRequested() {
    if (window.location.hash !== '#selftest') return;
    const r = core.runValidationSuite();
    console.log(`[self-test] ${r.summary}`, r.tests);
    DOM.selftest.textContent = r.summary;
    DOM.selftest.className = `status-banner status-banner--${r.allPass ? 'success' : 'danger'}`;
}

/* -- Init ------------------------------------------------------------------------ */
function init() {
    populateSeries();
    populateGrades();

    const recalc = () => calculate();
    [DOM.d, DOM.p, DOM.at, DOM.sp, DOM.fi, DOM.c, DOM.kb, DOM.km, DOM.L, DOM.lt, DOM.eb, DOM.tw, DOM.dw, DOM.t1, DOM.e1,
     DOM.t2, DOM.e2, DOM.a, DOM.b, DOM.ptotal, DOM.n, DOM.nl, DOM.form, DOM.size, DOM.grade, DOM.preload,
     DOM.stiffMode, DOM.jointType, DOM.method, DOM.loadMode, DOM.ltAuto].forEach(el => el.addEventListener('input', recalc));
    DOM.ltAuto.addEventListener('change', recalc);

    DOM.series.addEventListener('input', () => {
        const cur = currentPresetSize();
        populateSizes(DOM.series.value, cur ? cur.d : NaN);
        calculate();
    });
    DOM.system.addEventListener('change', () => { changeSystem(DOM.system.value); calculate(); });
    DOM.btnBoltPreset.addEventListener('click', () => { setBoltMode('preset'); calculate(); });
    DOM.btnBoltManual.addEventListener('click', () => { setBoltMode('manual'); calculate(); });
    DOM.btnGradePreset.addEventListener('click', () => { setGradeMode('preset'); calculate(); });
    DOM.btnGradeManual.addEventListener('click', () => { setGradeMode('manual'); calculate(); });
    DOM.btnExample.addEventListener('click', loadExample);
    DOM.sliderP.addEventListener('input', onSliderP);
    DOM.btnResetP.addEventListener('click', () => { if (last) { explore = last.r.P; updateSlider(); drawAll(); } });

    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);

    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
