/**
 * joint-form.js - Shared UI logic for the bolted-joint simulators
 * engsimapp.com
 *
 * Wires the common input blocks (units, bolt size, bolt class and, when the page has
 * them, preload and joint stiffness) that the joint simulators show, and returns the exact
 * spec that joint-core.js resolveJoint() expects, in BASE units.
 *
 * The matching HTML markup lives in each simulator's index.html (same ids).
 * Everything that is NOT in these blocks (the external load, the canvases,
 * the results) stays in the simulator's own simulator.js.
 *
 * Units: the physics runs in base units (mm, N, MPa, N/mm). The unit selector
 * CONVERTS the typed values (SI <-> US customary), keeping the exact base
 * value so SI -> US -> SI never drifts.
 */

'use strict';

import { toBase, fromBase, unitLabel } from './units.js';
import { SERIES, sizesOf } from './thread-data.js';
import { GRADES, gradeStrengths } from './bolt-grades.js';

/** Input steps per unit system and kind. */
export const JOINT_STEPS = Object.freeze({
    SI: Object.freeze({ length: 0.5, forceK: 1, stress: 10, modulus: 5, area: 1, stiffness: 10, momentK: 0.1 }),
    US: Object.freeze({ length: 0.01, forceK: 0.1, stress: 1, modulus: 0.5, area: 0.001, stiffness: 0.1, momentK: 1 })
});

/** Significant figures kept when converting a typed value between systems. */
export const CONVERT_SIG_FIGS = 5;

/** Result decimals by kind and system. */
export const JOINT_DECIMALS = Object.freeze({
    length: Object.freeze({ SI: 2, US: 4 }),
    forceK: Object.freeze({ SI: 2, US: 2 }),
    stress: Object.freeze({ SI: 1, US: 2 }),
    area: Object.freeze({ SI: 1, US: 4 }),
    stiffness: Object.freeze({ SI: 1, US: 2 }),
    modulus: Object.freeze({ SI: 1, US: 2 }),
    momentK: Object.freeze({ SI: 2, US: 1 }),
    ratio: 2,
    constant: 3
});

const roundSig = (v, s) => Number(v.toPrecision(s));

/**
 * @param {Object} opts
 * @param {Array<[HTMLElement,string]>} opts.extraUnitInputs  more unit-bearing inputs [element, kind]
 * @param {Object<string,HTMLElement>} opts.extraFields       error field -> element, for the simulator's own inputs
 * @param {Function} opts.onChange                            called after any shared input changes
 */
export function createJointForm({ extraUnitInputs = [], extraFields = {}, onChange = () => {} } = {}) {
    const $ = (id) => document.getElementById(id);
    const el = {
        system: $('select-system'),
        btnBoltPreset: $('btn-bolt-preset'), btnBoltManual: $('btn-bolt-manual'),
        boltPreset: $('bolt-preset'), boltManual: $('bolt-manual'),
        series: $('select-series'), size: $('select-size'), form: $('select-form'),
        d: $('input-d'), p: $('input-p'), at: $('input-at'), boltReadout: $('bolt-readout'),
        btnGradePreset: $('btn-grade-preset'), btnGradeManual: $('btn-grade-manual'),
        gradePreset: $('grade-preset'), gradeManual: $('grade-manual'),
        grade: $('select-grade'), sp: $('input-sp'), sut: $('input-sut'), gradeReadout: $('grade-readout'),
        preload: $('select-preload'), preloadManual: $('preload-manual'), fi: $('input-fi'), preloadReadout: $('preload-readout'),
        stiffMode: $('select-stiff-mode'), stiffC: $('stiff-c'), stiffKbkm: $('stiff-kbkm'), stiffGeo: $('stiff-geo'),
        c: $('input-c'), kb: $('input-kb'), km: $('input-km'),
        jointType: $('select-joint-type'), L: $('input-L'), lt: $('input-lt'), ltAuto: $('check-lt-auto'), eb: $('input-eb'),
        tw: $('input-tw'), dw: $('input-dw'), t1: $('input-t1'), e1: $('input-e1'), t2: $('input-t2'), e2: $('input-e2'),
        method: $('select-method'), expFields: $('exp-fields'), a: $('input-a'), b: $('input-b'),
        errorEl: $('sim-error'), warningsBox: $('warnings-box'), warningsList: $('warnings-list')
    };

    const unitInputs = [
        [el.d, 'length'], [el.p, 'length'], [el.at, 'area'], [el.sp, 'stress'], [el.fi, 'forceK'],
        [el.kb, 'stiffness'], [el.km, 'stiffness'], [el.L, 'length'], [el.lt, 'length'], [el.eb, 'modulus'],
        [el.tw, 'length'], [el.dw, 'length'], [el.t1, 'length'], [el.e1, 'modulus'], [el.t2, 'length'],
        [el.e2, 'modulus'], ...(el.sut ? [[el.sut, 'stress']] : []), ...extraUnitInputs
    ].filter(([e]) => e);   // blocks that this page does not have are skipped

    const fieldElements = {
        size: el.size, d: el.d, p: el.p, At: el.at, grade: el.grade, Sp: el.sp, Sut: el.sut, Fi: el.fi, C: el.c,
        kb: el.kb, km: el.km, L: el.L, LT: el.lt, Eb: el.eb, tw: el.tw, t1: el.t1, E1: el.e1, t2: el.t2,
        E2: el.e2, dw: el.dw, A: el.a, B: el.b, ...extraFields
    };

    let system = 'SI';
    let boltMode = 'preset';
    let gradeMode = 'preset';

    /* -- helpers ------------------------------------------------------ */
    const num = (e) => (e.value.trim() === '' ? NaN : Number(e.value));
    const show = (e, on) => e.classList.toggle('is-hidden', !on);

    function baseOf(e, kind) {
        const v = num(e);
        if (!isFinite(v)) return NaN;
        const b = Number(e.dataset.base);
        if (isFinite(b) && roundSig(fromBase(system, kind, b), CONVERT_SIG_FIGS) === v) return b;
        return toBase(system, kind, v);
    }

    function setBase(e, kind, base) {
        if (!isFinite(base)) { e.value = ''; delete e.dataset.base; return; }
        e.dataset.base = String(base);
        e.value = String(roundSig(fromBase(system, kind, base), CONVERT_SIG_FIGS));
    }

    function setValue(e, v) {
        delete e.dataset.base;
        e.value = v === '' || v === null || v === undefined ? '' : String(v);
    }

    const fmt = (kind, base) => (isFinite(base) ? fromBase(system, kind, base).toFixed(JOINT_DECIMALS[kind][system]) : '\u2014');
    const fmtU = (kind, base) => `${fmt(kind, base)} ${unitLabel(system, kind)}`;

    function setSeg(btnA, btnB, firstActive) {
        [[btnA, firstActive], [btnB, !firstActive]].forEach(([btn, on]) => {
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', String(on));
        });
    }

    /* -- errors and warnings ------------------------------------------ */
    function clearErrors() {
        el.errorEl.textContent = '';
        el.errorEl.classList.remove('is-visible');
        document.querySelectorAll('.sim-input--invalid').forEach(e => e.classList.remove('sim-input--invalid'));
    }

    function showErrors(errors) {
        el.errorEl.textContent = errors.map(e => e.message).join(' ');
        el.errorEl.classList.add('is-visible');
        errors.forEach(e => {
            const target0 = fieldElements[e.field];
            if (!target0) return;
            const target = target0.closest('.sim-input-wrap') || target0;
            target.classList.remove('sim-input--invalid');
            void target.offsetWidth;
            target.classList.add('sim-input--invalid');
        });
    }

    function renderWarnings(list) {
        el.warningsList.textContent = '';
        list.forEach(w => {
            const li = document.createElement('li');
            li.textContent = w.message;
            el.warningsList.appendChild(li);
        });
        show(el.warningsBox, list.length > 0);
    }

    /* -- units ---------------------------------------------------------- */
    function updateUnitLabels() {
        Object.keys(JOINT_STEPS[system]).forEach(kind => {
            document.querySelectorAll(`.js-unit-${kind}`).forEach(e => { e.textContent = unitLabel(system, kind); });
        });
        document.querySelectorAll('[data-kind]').forEach(e => { e.step = String(JOINT_STEPS[system][e.dataset.kind]); });
    }

    function changeSystem(next) {
        if (next === system) return;
        const bases = unitInputs.map(([e, kind]) => baseOf(e, kind));   // exact values in the OLD system
        system = next;
        unitInputs.forEach(([e, kind], i) => { if (isFinite(bases[i])) setBase(e, kind, bases[i]); });
        updateUnitLabels();
    }

    /* -- option lists --------------------------------------------------- */
    function fillOptions(select, options) {
        select.textContent = '';
        options.forEach(([value, text]) => {
            const o = document.createElement('option');
            o.value = value; o.textContent = text;
            select.appendChild(o);
        });
    }

    function populateSizes(seriesId, nearestD) {
        const sizes = sizesOf(seriesId);
        fillOptions(el.size, sizes.map(s => [s.id, s.label]));
        if (isFinite(nearestD) && sizes.length) {
            const best = sizes.reduce((a, b) => (Math.abs(b.d - nearestD) < Math.abs(a.d - nearestD) ? b : a));
            el.size.value = best.id;
        }
    }

    function populateLists() {
        fillOptions(el.series, SERIES.map(s => [s.id, s.label]));
        el.grade.textContent = '';
        [['SAE grades', 'SAE'], ['Metric property classes', 'metric']].forEach(([title, family]) => {
            const g = document.createElement('optgroup');
            g.label = title;
            GRADES.filter(x => x.family === family).forEach(x => {
                const o = document.createElement('option');
                o.value = x.id; o.textContent = x.label;
                g.appendChild(o);
            });
            el.grade.appendChild(g);
        });
    }

    /* -- modes ------------------------------------------------------------ */
    const currentPresetSize = () => sizesOf(el.series.value).find(s => s.id === el.size.value) || null;

    const showIf = (e, on) => { if (e) show(e, on); };

    function applyModes() {
        show(el.boltPreset, boltMode === 'preset');
        show(el.boltManual, boltMode === 'manual');
        setSeg(el.btnBoltPreset, el.btnBoltManual, boltMode === 'preset');
        show(el.gradePreset, gradeMode === 'preset');
        show(el.gradeManual, gradeMode === 'manual');
        setSeg(el.btnGradePreset, el.btnGradeManual, gradeMode === 'preset');
        if (el.preload) showIf(el.preloadManual, el.preload.value === 'manual');
        if (el.stiffMode) {
            const sm = el.stiffMode.value;
            showIf(el.stiffC, sm === 'c');
            showIf(el.stiffKbkm, sm === 'kbkm');
            showIf(el.stiffGeo, sm === 'geometry');
            showIf(el.expFields, el.method.value === 'exp');
            el.lt.disabled = el.ltAuto.checked;
        }
    }

    function setBoltMode(next) {
        if (next === boltMode) return;
        if (next === 'manual') {                       // carry the preset size over to the manual fields
            const s = currentPresetSize();
            if (s) {
                el.form.value = s.form;
                setBase(el.d, 'length', s.d);
                setBase(el.p, 'length', s.p);
                if (el.at) setValue(el.at, '');
            }
        } else {
            populateSizes(el.series.value, baseOf(el.d, 'length'));
        }
        boltMode = next;
        applyModes();
    }

    function setGradeMode(next) {
        if (next === gradeMode) return;
        if (next === 'manual') {                       // carry the class strengths over
            const dBase = boltMode === 'preset' ? (currentPresetSize() || {}).d : baseOf(el.d, 'length');
            const st = isFinite(dBase) ? gradeStrengths(el.grade.value, dBase) : null;
            if (st) {
                setBase(el.sp, 'stress', st.Sp);
                if (el.sut) setBase(el.sut, 'stress', st.Sut);
            }
        }
        gradeMode = next;
        applyModes();
    }

    /* -- spec ------------------------------------------------------------- */
    function readSpec() {
        const orZero = (v) => (isFinite(v) ? v : 0);
        const spec = {
            bolt: boltMode === 'preset'
                ? { mode: 'preset', series: el.series.value, sizeId: el.size.value, At: NaN }
                : { mode: 'manual', form: el.form.value, d: baseOf(el.d, 'length'), p: baseOf(el.p, 'length'), At: el.at ? baseOf(el.at, 'area') : NaN },
            grade: gradeMode === 'preset'
                ? { mode: 'preset', gradeId: el.grade.value }
                : { mode: 'manual', Sp: baseOf(el.sp, 'stress'), Sut: el.sut ? baseOf(el.sut, 'stress') : NaN }
        };
        if (el.preload) spec.preload = { mode: el.preload.value, Fi: baseOf(el.fi, 'forceK') };
        if (el.stiffMode) {
            spec.stiffness = {
                mode: el.stiffMode.value,
                C: num(el.c),
                kb: baseOf(el.kb, 'stiffness'),
                km: baseOf(el.km, 'stiffness'),
                geometry: {
                    type: el.jointType.value,
                    L: baseOf(el.L, 'length'),
                    LTAuto: el.ltAuto.checked,
                    LT: baseOf(el.lt, 'length'),
                    Eb: baseOf(el.eb, 'modulus'),
                    tw: orZero(baseOf(el.tw, 'length')),
                    t1: baseOf(el.t1, 'length'),
                    E1: baseOf(el.e1, 'modulus'),
                    t2: orZero(baseOf(el.t2, 'length')),
                    E2: baseOf(el.e2, 'modulus'),
                    dw: baseOf(el.dw, 'length'),
                    method: el.method.value,
                    A: num(el.a),
                    B: num(el.b)
                }
            };
        }
        return spec;
    }

    /** Readouts under the inputs. j = the joint constants from resolveJoint (or null). */
    function writeReadouts(j) {
        if (!j) {
            el.boltReadout.textContent = ''; el.gradeReadout.textContent = '';
            if (el.preloadReadout) el.preloadReadout.textContent = '';
            return;
        }
        el.boltReadout.textContent = `d = ${fmtU('length', j.d)}, pitch = ${fmtU('length', j.p)}, At = ${fmtU('area', j.At)}`;
        if (gradeMode === 'preset') {
            el.gradeReadout.textContent = `Sp = ${fmtU('stress', j.Sp)}, Sut = ${fmtU('stress', j.Sut)}, Sy = ${fmtU('stress', j.Sy)}`
                + (j.gradeNote ? ` (sizes ${j.gradeNote})` : '');
        } else {
            el.gradeReadout.textContent = '';
        }
        if (el.preloadReadout && isFinite(j.Fi)) {
            el.preloadReadout.textContent = `Fi = ${fmtU('forceK', j.Fi)} = ${(100 * j.Fi / j.Fp).toFixed(0)}% of the proof load`;
        }
        if (el.stiffMode && el.stiffMode.value === 'geometry' && el.ltAuto.checked && j.stiffness) {
            setBase(el.lt, 'length', j.stiffness.LT);   // show the standard thread length that was used
        }
    }

    /** Fill the shared blocks from a state object (display units of state.system). */
    function loadState(s) {
        el.system.value = s.system;
        system = s.system;
        boltMode = s.boltMode;
        gradeMode = s.gradeMode;
        el.series.value = s.series;
        populateSizes(s.series);
        el.size.value = s.sizeId;
        el.form.value = s.form;
        const pairs = [[el.d, s.d], [el.p, s.p], [el.sp, s.sp]];
        if (el.at) pairs.push([el.at, s.at]);
        if (el.sut) pairs.push([el.sut, s.sut]);
        if (el.stiffMode) {
            pairs.push([el.fi, s.fi], [el.kb, s.kb], [el.km, s.km], [el.L, s.L], [el.lt, s.lt], [el.eb, s.eb],
                [el.tw, s.tw], [el.dw, s.dw], [el.t1, s.t1], [el.e1, s.e1], [el.t2, s.t2], [el.e2, s.e2],
                [el.c, s.c], [el.a, s.a], [el.b, s.b]);
        }
        pairs.forEach(([e, v]) => setValue(e, v));
        el.grade.value = s.gradeId;
        if (el.preload) el.preload.value = s.preload;
        if (el.stiffMode) {
            el.stiffMode.value = s.stiffMode;
            el.jointType.value = s.jointType;
            el.ltAuto.checked = s.ltAuto;
            el.method.value = s.method;
        }
        updateUnitLabels();
        applyModes();
    }

    /** Populate the lists and wire the shared events. */
    function init() {
        populateLists();
        const inputs = [el.d, el.p, el.at, el.sp, el.fi, el.c, el.kb, el.km, el.L, el.lt, el.eb, el.tw, el.dw, el.t1, el.e1,
            el.t2, el.e2, el.a, el.b, el.form, el.size, el.grade, el.preload, el.stiffMode, el.jointType, el.method, el.ltAuto,
            el.sut].filter(Boolean);
        const changed = () => { applyModes(); onChange(); };
        inputs.forEach(e => e.addEventListener('input', changed));
        if (el.ltAuto) el.ltAuto.addEventListener('change', changed);
        el.series.addEventListener('input', () => {
            const cur = currentPresetSize();
            populateSizes(el.series.value, cur ? cur.d : NaN);
            changed();
        });
        el.system.addEventListener('change', () => { changeSystem(el.system.value); changed(); });
        el.btnBoltPreset.addEventListener('click', () => { setBoltMode('preset'); changed(); });
        el.btnBoltManual.addEventListener('click', () => { setBoltMode('manual'); changed(); });
        el.btnGradePreset.addEventListener('click', () => { setGradeMode('preset'); changed(); });
        el.btnGradeManual.addEventListener('click', () => { setGradeMode('manual'); changed(); });
    }

    return {
        el, init, loadState, readSpec, writeReadouts, applyModes, updateUnitLabels,
        clearErrors, showErrors, renderWarnings,
        num, show, baseOf, setBase, setValue, fmt, fmtU,
        getSystem: () => system
    };
}

export default { createJointForm, JOINT_STEPS, JOINT_DECIMALS, CONVERT_SIG_FIGS };
