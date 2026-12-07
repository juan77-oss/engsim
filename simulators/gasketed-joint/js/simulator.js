/**
 * simulator.js - Gasketed Joint
 * engsimapp.com
 *
 * WHAT GOES HERE:
 *   - The load, gasket and bolt-circle inputs, orchestration of core.js and plot.js, output writing
 *
 * WHAT DOES NOT GO HERE:
 *   - Navbar, footer, theme toggle (-> platform.js)
 *   - Layout or styling (-> simulator.css / fasteners.css)
 *   - Physics (-> core.js)
 *   - Canvas drawing (-> plot.js)
 *   - The bolt, class, preload and stiffness inputs (-> shared joint-form.js)
 *
 * UNITS: the physics runs in base units (mm, N, MPa, mm^2, N/mm). The unit selector CONVERTS the typed values.
 */

'use strict';

import * as core from './core.js';
import * as plot from './plot.js';
import { DEFAULT_STATE, DECIMALS, LABELS } from './constants.js';
import { fromBase, unitLabel } from '../../../assets/js/shared/fasteners/units.js';
import { createJointForm } from '../../../assets/js/shared/fasteners/joint-form.js';

/* -- DOM references ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const DOM = {
    btnExample: $('btn-example'),
    loadInput: $('select-loadinput'), ptotal: $('input-ptotal'), pint: $('input-pint'), dseal: $('input-dseal'),
    governs: $('check-gasket-gov'), govFields: $('gasket-gov-fields'), eg: $('input-eg'), tg: $('input-tg'),
    dout: $('input-dout'), din: $('input-din'), agm: $('input-agm'), pmin: $('input-pmin'), pmax: $('input-pmax'),
    nmode: $('select-nmode'), nFields: $('n-fields'), nlFields: $('nl-fields'), n: $('input-n'), nl: $('input-nl'), db: $('input-db'),
    verdict: $('verdict-banner'), selftest: $('selftest-banner'),
    canvasFlange: $('fx-canvas-flange'), canvasPressure: $('fx-canvas-pressure'), canvasFactors: $('fx-canvas-factors'),
    wrapNreq: $('wrap-nreq'), wrapNseal: $('wrap-nseal')
};
const OUT = Object.fromEntries([
    'n', 'p', 'c', 'fb', 'np', 'nl', 'n0', 'nreq', 'ag', 'pa', 'ps', 'nseal', 'ratio', 'space', 'nrange', 'fi', 'fp'
].map(k => [k, $(`out-${k}`)]));
const WRAP_PTOTAL = DOM.ptotal.closest('.sim-field');
const WRAP_PINT = DOM.pint.closest('.sim-field');
const WRAP_DSEAL = DOM.dseal.closest('.sim-field');

const form = createJointForm({
    extraUnitInputs: [[DOM.ptotal, 'forceK'], [DOM.pint, 'stress'], [DOM.dseal, 'length'], [DOM.eg, 'modulus'], [DOM.tg, 'length'],
        [DOM.dout, 'length'], [DOM.din, 'length'], [DOM.agm, 'area'], [DOM.pmin, 'stress'], [DOM.pmax, 'stress'], [DOM.db, 'length']],
    extraFields: {
        Ptotal: DOM.ptotal, pInt: DOM.pint, dSeal: DOM.dseal, Eg: DOM.eg, tg: DOM.tg, dOut: DOM.dout, pMin: DOM.pmin, pMax: DOM.pmax,
        N: DOM.n, nL: DOM.nl, Db: DOM.db
    },
    onChange: () => calculate()
});
const { show } = form;

/* -- State ----------------------------------------------------------------------- */
let last = null;          // { spec, r, curve, sweep }

const sys = () => form.getSystem();
const fmt = (kind, base) => (isFinite(base) ? fromBase(sys(), kind, base).toFixed(DECIMALS[kind][sys()]) : '\u2014');
const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(sys(), kind)}`;
const fixed = (v, n) => (isFinite(v) ? v.toFixed(n) : '\u2014');
const disp = (kind, base) => fromBase(sys(), kind, base);

/* -- Interface that depends on the modes ------------------------------------------- */
function applyUI() {
    const pressure = DOM.loadInput.value === core.LOAD_INPUT.PRESSURE;
    show(WRAP_PTOTAL, !pressure);
    show(WRAP_PINT, pressure);
    show(WRAP_DSEAL, pressure);
    show(DOM.govFields, DOM.governs.checked);
    const size = DOM.nmode.value === core.N_MODE.SIZE;
    show(DOM.nFields, !size);
    show(DOM.nlFields, size);
}

/* -- Spec -------------------------------------------------------------------------------- */
function readSpec() {
    const spec = form.readSpec();
    spec.gasket = { governs: DOM.governs.checked, Eg: form.baseOf(DOM.eg, 'modulus'), t: form.baseOf(DOM.tg, 'length') };
    spec.area = {
        dOut: form.baseOf(DOM.dout, 'length'), dIn: form.baseOf(DOM.din, 'length'), Ag: form.baseOf(DOM.agm, 'area'),
        pMin: form.baseOf(DOM.pmin, 'stress'), pMax: form.baseOf(DOM.pmax, 'stress')
    };
    spec.load = { mode: DOM.loadInput.value, Ptotal: form.baseOf(DOM.ptotal, 'forceK'), p: form.baseOf(DOM.pint, 'stress'), dSeal: form.baseOf(DOM.dseal, 'length') };
    spec.bolts = { mode: DOM.nmode.value, N: form.num(DOM.n), nLTarget: form.num(DOM.nl), Db: form.baseOf(DOM.db, 'length') };
    return spec;
}

/* -- Results --------------------------------------------------------------------------------- */
function resetResults() {
    Object.values(OUT).forEach(el => { el.textContent = '\u2014'; });
    form.writeReadouts(null);
}

function verdictOf(r) {
    const hasP = isFinite(r.pMin) || isFinite(r.pMax);
    if (r.separated) return ['separates', 'The joint separates', `The load is ${fixed(1 / r.n0, 2)} times the separation load (n0 = ${fixed(r.n0, 2)}). The clamping force is gone and the gasket carries no pressure.`];
    if (r.np < 1) return ['separates', 'The bolts go beyond their proof load', `The proof factor is ${fixed(r.np, 2)}: the load is too high for these bolts. Add bolts or lower the load.`];
    if (isFinite(r.pMin) && r.pService < r.pMin) return ['seal', 'The gasket pressure is too low to seal', `In service the gasket has ${fmtU('stress', r.pService)}, below the ${fmtU('stress', r.pMin)} needed. Raise the preload, use more bolts or a smaller gasket area.`];
    if (isFinite(r.pMax) && r.pAssembly > r.pMax) return ['seal', 'The gasket may be crushed', `At assembly the gasket has ${fmtU('stress', r.pAssembly)}, above the ${fmtU('stress', r.pMax)} it can take. Lower the preload or enlarge the gasket area.`];
    if (!r.spacingOk) return ['spacing', 'The bolt spacing is outside 3 to 6 diameters', `The spacing is ${fixed(r.ratio, 2)} d. ${r.ratio > 6 ? 'The gasket pressure will be uneven between the bolts' : 'There may be no room for the wrench'}: ${r.NspMin} to ${r.NspMax} bolts would be inside the rule.`];
    if (r.np < 1.1) return ['low', 'Low margin on the proof strength', `The proof factor is ${fixed(r.np, 2)}. The gasket pressure is ${fmtU('stress', r.pService)} in service.`];
    return ['ok', 'The joint holds and the gasket stays loaded', `${r.N} bolts: proof factor ${fixed(r.np, 2)}, load factor ${fixed(r.nL, 2)}, separation factor ${fixed(r.n0, 2)}. The gasket has ${fmtU('stress', r.pService)} in service${hasP ? ', inside its limits' : ''}.`];
}

function renderVerdict(r) {
    if (!r) { show(DOM.verdict, false); return; }
    const [tone, title, msg] = verdictOf(r);
    DOM.verdict.className = `status-banner status-banner--${LABELS.verdict[tone]}`;
    DOM.verdict.querySelector('.status-banner__title').textContent = title;
    DOM.verdict.querySelector('.status-banner__message').textContent = msg;
}

function writeResults(r) {
    OUT.n.textContent = String(r.N);
    OUT.p.textContent = fmt('forceK', r.P);
    OUT.c.textContent = fixed(r.C, 3);
    OUT.fb.textContent = fmt('forceK', r.Fb);
    OUT.np.textContent = fixed(r.np, 2);
    OUT.nl.textContent = fixed(r.nL, 2);
    OUT.n0.textContent = fixed(r.n0, 2);
    show(DOM.wrapNreq, r.mode === core.N_MODE.SIZE && isFinite(r.Nrequired));
    OUT.nreq.textContent = fixed(r.Nrequired, 2);
    OUT.ag.textContent = fmt('area', r.Ag);
    OUT.pa.textContent = fmt('stress', r.pAssembly);
    OUT.ps.textContent = fmt('stress', r.pService);
    show(DOM.wrapNseal, isFinite(r.nSeal));
    OUT.nseal.textContent = fixed(r.nSeal, 2);
    OUT.ratio.textContent = fixed(r.ratio, 2);
    OUT.space.textContent = fmt('length', r.spacing);
    OUT.nrange.textContent = r.NspMin <= r.NspMax ? `${r.NspMin} to ${r.NspMax}` : 'none';
    OUT.fi.textContent = fmt('forceK', r.Fi);
    OUT.fp.textContent = fmt('forceK', r.Fp);
    form.writeReadouts({ ...r, Fi: r.Fi });
}

/* -- Canvases ----------------------------------------------------------------------------------- */
function drawAll() {
    if (!last) {
        plot.drawMessage(DOM.canvasFlange, 'Enter valid inputs to see the flange');
        plot.drawMessage(DOM.canvasPressure, 'Enter valid inputs to see the gasket pressure');
        plot.drawMessage(DOM.canvasFactors, 'Enter valid inputs to see the factors');
        return;
    }
    const { r, curve, sweep } = last;
    const P = (v) => disp('stress', v);
    const L = (v) => `${Number(fromBase(sys(), 'length', v).toFixed(2))} ${unitLabel(sys(), 'length')}`;

    plot.drawFlange(DOM.canvasFlange, {
        N: r.N, Db: r.Db, d: r.d, dOut: r.dOut, dIn: r.dIn, ok: r.spacingOk, ratio: r.ratio,
        text: {
            ratio: `${fixed(r.ratio, 2)} d`, spacing: `spacing ${L(r.spacing)}`,
            rule: r.spacingOk ? 'Spacing inside 3\u20136 d' : (r.ratio > 6 ? 'Spacing above 6 d' : 'Spacing below 3 d'),
            Db: `Db = ${L(r.Db)}`
        }
    });

    plot.drawPressure(DOM.canvasPressure, {
        n: curve.n, p: curve.p.map(P), pMin: isFinite(r.pMin) ? P(r.pMin) : NaN, pMax: isFinite(r.pMax) ? P(r.pMax) : NaN,
        nService: 1, pService: P(r.pService), n0: r.n0, nSeal: isFinite(r.nSeal) && r.nSeal > 0 ? r.nSeal : NaN,
        text: {
            xLabel: 'Load factor n (1 = the load as given)', yLabel: `Gasket pressure, ${unitLabel(sys(), 'stress')}`,
            service: 'now', sep: 'separates', seal: 'loses seal', max: 'max', min: 'min seal'
        }
    });

    const yTop = Math.max(isFinite(r.n0) ? r.n0 : 0, r.nL, r.np, isFinite(r.nLTarget) ? r.nLTarget : 0, 2) * 1.5;
    plot.drawFactors(DOM.canvasFactors, {
        N: sweep.N, nL: sweep.nL, np: sweep.np, n0: sweep.n0, Ncurrent: r.N, NspMin: r.NspMin, NspMax: r.NspMax,
        target: r.mode === core.N_MODE.SIZE ? r.nLTarget : NaN, yMax: yTop,
        text: { xLabel: 'Number of bolts N', yLabel: 'Factor', nL: 'Load factor nL', np: 'Proof factor np', n0: 'Separation factor n0', range: 'N inside 3\u20136 d', target: 'target', now: 'now' }
    });
}

/* -- Core calculation ---------------------------------------------------------------------------- */
function calculate() {
    form.clearErrors();
    form.applyModes();
    applyUI();
    const spec = readSpec();
    const res = core.solveGasketed(spec);
    form.renderWarnings(res.warnings);

    if (!res.ok) {
        form.showErrors(res.errors);
        last = null;
        resetResults();
        renderVerdict(null);
        drawAll();
        return;
    }
    const r = res.r;
    last = { spec, r, curve: core.pressureCurve(r), sweep: core.sweepBolts(r, Math.max(12, 2 * r.N, r.NspMax + 2)) };
    writeResults(r);
    renderVerdict(r);
    drawAll();
}

/* -- Example --------------------------------------------------------------------------------------- */
function loadExample() {
    const s = DEFAULT_STATE;
    form.loadState({ ...s });
    DOM.loadInput.value = s.loadInput;
    DOM.governs.checked = s.governs;
    DOM.nmode.value = s.nmode;
    [[DOM.ptotal, s.ptotal], [DOM.pint, s.pint], [DOM.dseal, s.dseal], [DOM.eg, s.eg], [DOM.tg, s.tg], [DOM.dout, s.dout], [DOM.din, s.din],
     [DOM.agm, s.agm], [DOM.pmin, s.pmin], [DOM.pmax, s.pmax], [DOM.n, s.n], [DOM.nl, s.nl], [DOM.db, s.db]]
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
    [DOM.loadInput, DOM.ptotal, DOM.pint, DOM.dseal, DOM.governs, DOM.eg, DOM.tg, DOM.dout, DOM.din, DOM.agm, DOM.pmin, DOM.pmax,
     DOM.nmode, DOM.n, DOM.nl, DOM.db].forEach(el => el.addEventListener('input', () => calculate()));
    DOM.governs.addEventListener('change', () => calculate());
    DOM.btnExample.addEventListener('click', loadExample);
    window.addEventListener('resize', drawAll);
    window.addEventListener('hashchange', runSelfTestIfRequested);
    wireFullscreen();
    loadExample();
    runSelfTestIfRequested();
}

document.addEventListener('DOMContentLoaded', init);
