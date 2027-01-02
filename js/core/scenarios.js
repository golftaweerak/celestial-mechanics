/**
 * Celestial Mechanics Lab — Bridge Schema, 10 Scenarios, Glossary & Mechanism Summaries
 * Pure DOM-free ES Module (zero forbidden curriculum tier labels, zero emojis).
 */

import { solveConicFromLaunch } from './physics-conics-energy.js?v=8';
import { solveTwoBodySystem, solveOrbitalElements3D, TWO_BODY_PRESETS } from './physics-twobody-elements.js?v=8';
import { solveLagrangePoints, solveRocheLimit, getCr3bpPresetDisplay, CR3BP_PRESETS, ROCHE_PRIMARY_PRESETS, ROUTH_MASS_RATIO_CRIT } from './physics-lagrange-roche.js?v=8';
import { solveSatelliteOrbit, solveGravityAssist, SATELLITE_PRESETS } from './physics-maneuvers-satellites.js?v=8';

export const CM_BRIDGE_SCHEMA = {
  defaultSub: '1A',
  validModes: ['mode1', 'mode2', 'mode3', 'mode4', 'charts'],
  subMap: {
    '1A': { mode: 'mode1', subKey: 'mode1SubView' },
    '1B': { mode: 'mode1', subKey: 'mode1SubView' },
    '2A': { mode: 'mode2', subKey: 'mode2SubView' },
    '2B': { mode: 'mode2', subKey: 'mode2SubView' },
    '3A': { mode: 'mode3', subKey: 'mode3SubView' },
    '3B': { mode: 'mode3', subKey: 'mode3SubView' },
    '4A': { mode: 'mode4', subKey: 'mode4SubView' },
    '4B': { mode: 'mode4', subKey: 'mode4SubView' }
  },
  fields: [
    { key: 'r0', stateKey: 'r0Re', type: 'number', min: 1.04, max: 4.0, subs: ['1A', '1B'] },
    { key: 'eta', stateKey: 'eta', type: 'number', min: 0.2, max: 2.2, subs: ['1A', '1B'] },
    { key: 'gamma', stateKey: 'gammaDeg', type: 'number', min: -45, max: 45, subs: ['1A', '1B'] },
    { key: 'tbPreset', stateKey: 'twoBodyPresetId', type: 'enum', allowed: ['earth-moon', 'pluto-charon', 'sirius-ab', 'equal-binary'], subs: ['2A'] },
    { key: 'q', stateKey: 'massRatioQ', type: 'number', min: 0.01, max: 1.0, subs: ['2A'] },
    { key: 'tbEcc', stateKey: 'twoBodyEcc', type: 'number', min: 0.0, max: 0.78, subs: ['2A'] },
    { key: 'a', stateKey: 'elemA', type: 'number', min: 0.8, max: 4.0, subs: ['2B'] },
    { key: 'e', stateKey: 'elemE', type: 'number', min: 0.0, max: 0.82, subs: ['2B'] },
    { key: 'inc', stateKey: 'elemIncDeg', type: 'number', min: 0, max: 180, subs: ['2B'] },
    { key: 'raan', stateKey: 'elemRaanDeg', type: 'number', min: 0, max: 360, subs: ['2B'] },
    { key: 'argp', stateKey: 'elemArgpDeg', type: 'number', min: 0, max: 360, subs: ['2B'] },
    { key: 'nu', stateKey: 'elemNuDeg', type: 'number', min: 0, max: 360, subs: ['2B'] },
    { key: 'crPreset', stateKey: 'cr3bpPresetId', type: 'enum', allowed: ['sun-earth', 'earth-moon', 'sun-jupiter', 'demo-binary', 'unstable-pair'], subs: ['3A'] },
    { key: 'mu', stateKey: 'cr3bpMu', type: 'number', min: 0.0005, max: 0.12, subs: ['3A'] },
    { key: 'frame', stateKey: 'cr3bpFrame', type: 'enum', allowed: ['corotating', 'inertial'], subs: ['3A'] },
    { key: 'rocheD', stateKey: 'rocheDistanceRp', type: 'number', min: 1.18, max: 5.0, subs: ['3B'] },
    { key: 'rhoRatio', stateKey: 'rocheRhoRatio', type: 'number', min: 0.3, max: 4.0, subs: ['3B'] },
    { key: 'bodyType', stateKey: 'rocheBodyType', type: 'enum', allowed: ['fluid', 'rigid'], subs: ['3B'] },
    { key: 'satPreset', stateKey: 'satPresetId', type: 'enum', allowed: ['leo', 'meo', 'molniya', 'geo'], subs: ['4A'] },
    { key: 'alt', stateKey: 'satAltitudeKm', type: 'number', min: 200, max: 42000, subs: ['4A'] },
    { key: 'satE', stateKey: 'satEcc', type: 'number', min: 0.0, max: 0.8, subs: ['4A'] },
    { key: 'satInc', stateKey: 'satIncDeg', type: 'number', min: 0, max: 98, subs: ['4A'] },
    { key: 'dv', stateKey: 'satDeltaVKms', type: 'number', min: -2.0, max: 3.0, subs: ['4A'] },
    { key: 'di', stateKey: 'satPlaneChangeDeg', type: 'number', min: 0, max: 60, subs: ['4A'] },
    { key: 'trRatio', stateKey: 'transferRatio', type: 'number', min: 2, max: 25, subs: ['4A'] },
    { key: 'gaPlanet', stateKey: 'gaPlanetId', type: 'enum', allowed: ['venus', 'earth', 'mars', 'jupiter', 'saturn'], subs: ['4B'] },
    { key: 'gaSide', stateKey: 'gaApproachSide', type: 'enum', allowed: ['trailing', 'leading'], subs: ['4B'] },
    { key: 'gaRp', stateKey: 'gaRpRadii', type: 'number', min: 1.3, max: 10.0, subs: ['4B'] },
    { key: 'gaVInf', stateKey: 'gaVInfKms', type: 'number', min: 3.0, max: 18.0, subs: ['4B'] },
    { key: 'scale1to1', stateKey: 'trueScale', type: 'bool', subs: ['2A', '3B', '4A'] }
  ]
};

export function getActiveParamSubview(state) {
  if (!state) return '1A';
  if (state.activeMode === 'mode1') return state.mode1SubView || '1A';
  if (state.activeMode === 'mode2') return state.mode2SubView || '2A';
  if (state.activeMode === 'mode3') return state.mode3SubView || '3A';
  if (state.activeMode === 'mode4') return state.mode4SubView || '4A';
  return state.chartParamSub || '1A';
}

export const QUICK_SCENARIOS = Object.freeze([
  {
    id: 'newton-circular',
    titleTh: 'ปืนใหญ่นิวตัน: วงโคจรวงกลม (η = 1.00)',
    descTh: 'ยิงแนวระดับที่อัตราเร็ววงโคจรพอดี (e = 0, ε < 0)',
    patch: { activeMode: 'mode1', mode1SubView: '1A', r0Re: 1.2, eta: 1.0, gammaDeg: 0 }
  },
  {
    id: 'parabolic-escape',
    titleTh: 'ความเร็วหลุดพ้นพาราโบลา (η = √2)',
    descTh: 'พลังงานจำเพาะ ε = 0 หลุดพ้นสนามโน้มถ่วงโลกด้วย e = 1',
    patch: { activeMode: 'mode1', mode1SubView: '1A', r0Re: 1.2, eta: 1.414214, gammaDeg: 0 }
  },
  {
    id: 'hyperbolic-flyout',
    titleTh: 'วิถีไฮเปอร์โบลา (η = 1.75)',
    descTh: 'พลังงานจำเพาะเป็นบวก (ε > 0) และมีความเร็วส่วนเกิน v∞',
    patch: { activeMode: 'mode1', mode1SubView: '1A', r0Re: 1.2, eta: 1.75, gammaDeg: 0 }
  },
  {
    id: 'pluto-charon',
    titleTh: 'พลูโต–คารอน (จุดศูนย์กลางมวลนอกดาว)',
    descTh: 'อัตราส่วนมวล q = 0.122 ดึงจุดศูนย์กลางมวลออกมานอกตัวพลูโต',
    patch: { activeMode: 'mode2', mode2SubView: '2A', twoBodyPresetId: 'pluto-charon', massRatioQ: 0.122, twoBodyEcc: 0.08 }
  },
  {
    id: 'retrograde-inclined',
    titleTh: 'วงโคจรเอียงย้อนทิศ (i = 128°, e = 0.45)',
    descTh: 'มุมเอียงระนาบเกิน 90° ทำให้ดาวโคจรย้อนทิศจากตะวันออกไปตะวันตก',
    patch: { activeMode: 'mode2', mode2SubView: '2B', elemA: 2.2, elemE: 0.45, elemIncDeg: 128, elemRaanDeg: 45, elemArgpDeg: 55 }
  },
  {
    id: 'jwst-l2',
    titleTh: 'กล้องเจมส์เวบบ์ที่จุด L2',
    descTh: 'วงโคจรแบบ Halo รอบจุด L2 ในกรอบอ้างอิงที่หมุนตามโลก',
    patch: { activeMode: 'mode3', mode3SubView: '3A', cr3bpPresetId: 'sun-earth', cr3bpMu: 0.015, cr3bpFrame: 'corotating' }
  },
  {
    id: 'jupiter-trojans',
    titleTh: 'กลุ่มดาวเคราะห์น้อยโทรจัน (L4 / L5)',
    descTh: 'อัตราส่วนมวล M₁/M₂ > 24.96 ทำให้จุด L4 และ L5 เสถียร',
    patch: { activeMode: 'mode3', mode3SubView: '3A', cr3bpPresetId: 'sun-jupiter', cr3bpMu: 0.018, cr3bpFrame: 'corotating' }
  },
  {
    id: 'saturn-roche-rings',
    titleTh: 'วงแหวนดาวเสาร์ภายในขีดจำกัดโรช',
    descTh: 'ดวงจันทร์แบบของเหลวถูกแรงไทดัลฉีกแตกกระจายที่ d < 2.44 R(ρM/ρm)¹/³',
    patch: { activeMode: 'mode3', mode3SubView: '3B', rocheBodyType: 'fluid', rocheRhoRatio: 0.75, rocheDistanceRp: 1.55 }
  },
  {
    id: 'geo-stationary',
    titleTh: 'ดาวเทียมค้างฟ้า GEO (35,786 km)',
    descTh: 'คาบโคจรเท่ากับวันดาราคติ 23 ชม. 56 นาที 4 วินาที จึงลอยนิ่งเหนือเส้นศูนย์สูตร',
    patch: { activeMode: 'mode4', mode4SubView: '4A', satPresetId: 'geo', satAltitudeKm: 35786, satEcc: 0.0, satIncDeg: 0.0, satDeltaVKms: 0 }
  },
  {
    id: 'jupiter-slingshot',
    titleTh: 'เหวี่ยงตัวผ่านดาวพฤหัสบดี (Trailing Boost)',
    descTh: 'เฉียดด้านหลังดาวเคราะห์เพื่อรับความเร็วเพิ่มในกรอบดวงอาทิตย์',
    patch: { activeMode: 'mode4', mode4SubView: '4B', gaPlanetId: 'jupiter', gaApproachSide: 'trailing', gaRpRadii: 2.5, gaVInfKms: 10.0 }
  }
]);

export const GLOSSARY_TERMS = Object.freeze({
  ConicSections: {
    term: 'ภาคตัดกรวยและพลังงานจำเพาะ',
    title: 'ภาคตัดกรวยและพลังงานจำเพาะ',
    formulaLatex: '\\varepsilon = \\frac{v^2}{2} - \\frac{\\mu}{r} = -\\frac{\\mu}{2a}',
    definition: 'รูปทรงวงโคจรขึ้นกับเครื่องหมายของพลังงานจำเพาะ ε และความรี e: ε < 0 ได้วงกลม/วงรี (e < 1), ε = 0 ได้พาราโบลา (e = 1, ความเร็วหลุดพ้น), ε > 0 ได้ไฮเปอร์โบลา (e > 1)',
    body: 'ε < 0 ได้วงกลมหรือวงรี (e < 1) • ε = 0 ได้พาราโบลาหลุดพ้น (e = 1) • ε > 0 ได้ไฮเปอร์โบลา (e > 1)'
  },
  EscapeVelocity: {
    term: 'ความเร็วหลุดพ้น',
    title: 'ความเร็วหลุดพ้น',
    formulaLatex: 'v_{\\text{esc}} = \\sqrt{\\frac{2\\mu}{r}} = \\sqrt{2}\\,v_{\\text{circ}}',
    definition: 'อัตราเร็วต่ำสุดที่ทำให้วัตถุหลุดออกจากสนามโน้มถ่วงไปได้ถึงระยะอนันต์โดยไม่ย้อนกลับ ไม่ขึ้นกับมวลของวัตถุที่ถูกยิง',
    body: 'vesc = √(2GM/r) = √2 · vcirc (~1.414 เท่าของความเร็ววงโคจรวงกลม) ไม่ขึ้นกับมวลของวัตถุที่เคลื่อนที่หนี'
  },
  VirialTheorem: {
    term: 'ทฤษฎีบทวิเรียล',
    title: 'ทฤษฎีบทวิเรียล',
    formulaLatex: '2⟨K⟩ + ⟨U⟩ = 0',
    definition: 'สำหรับวงโคจรแบบปิดที่เสถียรภายใต้แรงโน้มถ่วงกำลังสองผกผัน พลังงานจลน์เฉลี่ยเท่ากับครึ่งหนึ่งของพลังงานศักย์เฉลี่ย (⟨K⟩ = −E และ ⟨U⟩ = 2E)',
    body: 'วงโคจรปิดเสถียรจะมีค่าเฉลี่ย ⟨K⟩ = −½⟨U⟩ = −E เสมอ (2⟨K⟩ + ⟨U⟩ = 0)'
  },
  EffectivePotential: {
    term: 'หลุมศักย์ยังผล',
    title: 'หลุมศักย์ยังผล',
    formulaLatex: 'U_{\\text{eff}}(r) = -\\frac{\\mu}{r} + \\frac{h^2}{2r^2}',
    definition: 'รวมพลังงานศักย์โน้มถ่วงกับพจน์แรงเหวี่ยงเชิงมุม อนุภาคจะสั่นไปมาระหว่างจุดใกล้สุด (rp) และไกลสุด (ra) เมื่อพลังงานจำเพาะ ε ตัดโค้งศักย์สองจุด',
    body: 'จุดต่ำสุดของหลุมคือวงโคจรวงกลม (r = h²/μ) จุดตัดกับเส้นพลังงาน ε คือจุดเปลี่ยนทิศ rp และ ra'
  },
  Barycenter: {
    term: 'จุดศูนย์กลางมวลร่วม',
    title: 'จุดศูนย์กลางมวลร่วม (Barycenter)',
    formulaLatex: 'a_1 M_1 = a_2 M_2,\\quad a = a_1 + a_2',
    definition: 'วัตถุทั้งสองในระบบสองมวลต่างโคจรรอบจุดศูนย์กลางมวลร่วมกัน วัตถุที่มวลน้อยกว่าจะโคจรเป็นวงที่กว้างกว่าและเคลื่อนที่เร็วกว่า',
    body: 'ทั้งสองวัตถุโคจรรอบจุดศูนย์กลางมวลร่วมด้วยคาบเท่ากัน โดย a₁M₁ = a₂M₂ และ M₁r₁ + M₂r₂ = 0'
  },
  OrbitalElements: {
    term: 'องค์ประกอบวงโคจร 6 ตัว',
    title: 'องค์ประกอบวงโคจร 6 ตัว',
    formulaLatex: '(a,\\; e,\\; i,\\; \\Omega,\\; \\omega,\\; \\nu)',
    definition: 'กึ่งแกนเอก a และความรี e กำหนดขนาด–รูปร่างวงรี ส่วน i, Ω, ω กำหนดทิศทางระนาบในอวกาศ และ ν บอกตำแหน่งปัจจุบันของวัตถุบนวงโคจร',
    body: 'a, e กำหนดรูปวงรี • i (มุมเอียง), Ω (ลองจิจูดโหนดขึ้น), ω (มุมจุดใกล้สุด) กำหนดระนาบ • ν บอกตำแหน่งปัจจุบัน'
  },
  LagrangePoints: {
    term: 'จุดลากรองจ์ L1–L5',
    title: 'จุดลากรองจ์ (L1–L5)',
    formulaLatex: '\\nabla \\Phi_{\\text{eff}} = 0,\\quad \\frac{M_1}{M_2} > 24.96',
    definition: 'ตำแหน่งสมดุลทั้ง 5 จุดในกรอบอ้างอิงที่หมุนตามวัตถุใหญ่สองดวง L1–L3 ไม่เสถียร (เช่น JWST โคจร Halo รอบ L2) ส่วน L4–L5 เสถียรเมื่ออัตราส่วนมวล M₁/M₂ > 24.96',
    body: 'L1–L3 อยู่แนวเดียวกับดาวทั้งสอง (ไม่เสถียร) • L4, L5 ทำมุม ±60° และเสถียรเมื่อ M₁/M₂ > 24.96'
  },
  RocheLimit: {
    term: 'ขีดจำกัดโรช',
    title: 'ขีดจำกัดโรช (Roche Limit)',
    formulaLatex: 'd_{\\text{fluid}} = 2.44\\,R_M\\left(\\frac{\\rho_M}{\\rho_m}\\right)^{1/3}',
    definition: 'ระยะใกล้ที่สุดที่วัตถุบริวารจะคงตัวอยู่ได้โดยไม่ถูกแรงไทดัลของดาวหลักฉีกกระจายเป็นวงแหวน ดวงจันทร์ของเหลวแตกง่ายกว่าวัตถุแข็ง (dแข็ง ≈ 1.26 R)',
    body: 'หากบริวารเข้าใกล้กว่าระยะโรช แรงไทดัลจะชนะแรงโน้มถ่วงยึดตัวของบริวารเองแล้วฉีกกระจายเป็นวงแหวน'
  },
  Geostationary: {
    term: 'วงโคจรค้างฟ้า GEO',
    title: 'วงโคจรค้างฟ้า (GEO)',
    formulaLatex: 'r_{\\text{GEO}} = \\left(\\frac{\\mu}{\\omega_E^2}\\right)^{1/3} \\approx 42{,}164\\text{ km}',
    definition: 'ดาวเทียมโคจรเหนือเส้นศูนย์สูตร (i = 0°) ที่ความสูง 35,786 km มีคาบเท่ากับวันดาราคติของโลก (86,164 s) จึงปรากฏนิ่งเทียบตำแหน่งบนพื้นโลก',
    body: 'ความสูง 35,786 km เหนือเส้นศูนย์สูตร คาบเท่าวันดาราคติ 23 ชม. 56 นาที 4 วินาที (86,164 s)'
  },
  GravityAssist: {
    term: 'การเหวี่ยงตัวด้วยความโน้มถ่วง',
    title: 'การเหวี่ยงตัวด้วยความโน้มถ่วง',
    formulaLatex: '\\vec{V}_{\\text{out}} = \\vec{V}_p + \\vec{v}_{\\infty,\\text{out}}',
    definition: 'ยานอวกาศแลกเปลี่ยนพลังงานและโมเมนตัมกับดาวเคราะห์ (ระบบเปิดของยาน) การเฉียดด้านหลังช่วยเพิ่มความเร็วในกรอบดวงอาทิตย์ ส่วนเฉียดด้านหน้าช่วยชะลอความเร็ว',
    body: 'เป็นระบบเปิดของตัวยานที่แลกเปลี่ยนโมเมนตัมกับดาวเคราะห์ เฉียดด้านหลัง = เร่ง, เฉียดด้านหน้า = เบรก'
  }
});

export function computeDynamicMechanismSummary(state) {
  const sub = getActiveParamSubview(state);
  if (sub === '1A') {
    const c = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    return {
      title: `ปืนใหญ่นิวตัน & ภาคตัดกรวย — ${c.regimeTh}`,
      formulaLatex: '\\varepsilon = \\frac{v^2}{2} - \\frac{\\mu}{r},\\quad e = \\sqrt{1 + \\frac{2\\varepsilon h^2}{\\mu^2}}',
      body: `η = ${c.eta.toFixed(2)} • v₀ = ${c.v0Kms.toFixed(2)} km/s (หลุดพ้น ${c.vEscKms.toFixed(2)}) • e = ${c.e.toFixed(3)} • ε = ${c.specEnergyKm2S2.toFixed(1)} km²/s²`
    };
  }
  if (sub === '1B') {
    const c = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    return {
      title: 'หลุมศักย์ยังผล & ทฤษฎีบทวิเรียล',
      formulaLatex: 'U_{\\text{eff}}(r) = -\\frac{\\mu}{r} + \\frac{h^2}{2r^2},\\; 2⟨K⟩ + ⟨U⟩ = 0',
      body: c.isClosedBoundOrbit
        ? `⟨K⟩ = ${c.virialAvgK.toFixed(1)} • ⟨U⟩ = ${c.virialAvgU.toFixed(1)} • E = ${c.specEnergyKm2S2.toFixed(1)} km²/s² (2⟨K⟩ + ⟨U⟩ = 0)`
        : `ไม่ใช่วงโคจรปิดเสถียร (${c.regimeTh}): ε = ${c.specEnergyKm2S2.toFixed(1)} km²/s² • <i>v</i><sub>∞</sub> = ${c.vInfKms.toFixed(2)} km/s`
    };
  }
  if (sub === '2A') {
    const pr = TWO_BODY_PRESETS[state.twoBodyPresetId] || TWO_BODY_PRESETS['pluto-charon'];
    const tb = solveTwoBodySystem({ presetId: state.twoBodyPresetId, q: state.massRatioQ, e: state.twoBodyEcc, meanAnomalyDeg: state.twoBodyMeanDeg });
    return {
      title: `ระบบสองมวล & จุดศูนย์กลางมวล (${pr.nameTh})`,
      formulaLatex: 'a_1 M_1 = a_2 M_2,\\quad P^2 \\propto \\frac{a^3}{M_1 + M_2}',
      body: `q = ${tb.q.toFixed(3)} • P = ${tb.periodDisplay.toFixed(tb.unitSystem === 'planet-moon' ? 2 : 1)} ${tb.periodUnitTh} • v₂ = ${tb.v2Kms.toFixed(2)} km/s • ${tb.barycenterExternal ? 'จุดศูนย์กลางมวลอยู่นอกดาวหลัก' : 'จุดศูนย์กลางมวลอยู่ภายในดาวหลัก'}`
    };
  }
  if (sub === '2B') {
    const el = solveOrbitalElements3D({
      aAu: state.elemA,
      e: state.elemE,
      iDeg: state.elemIncDeg,
      omegaBigDeg: state.elemRaanDeg,
      omegaSmallDeg: state.elemArgpDeg,
      nuDeg: state.elemNuDeg
    });
    return {
      title: `องค์ประกอบวงโคจร 6 ตัว — ${el.motionLabelTh}`,
      formulaLatex: '\\vec{r} = R_z(\\Omega)R_x(i)R_z(\\omega)\\vec{r}_{\\text{pf}}',
      body: `r = ${el.rAu.toFixed(2)} AU • v = ${el.speedKms.toFixed(1)} km/s • i = ${el.iDeg.toFixed(0)}° • Ω = ${el.omegaBigDeg.toFixed(0)}° • ω = ${el.omegaSmallDeg.toFixed(0)}°`
    };
  }
  if (sub === '3A') {
    const pr = CR3BP_PRESETS[state.cr3bpPresetId] || CR3BP_PRESETS['earth-moon'];
    const lg = solveLagrangePoints(state.cr3bpMu);
    const disp = getCr3bpPresetDisplay(state.cr3bpPresetId, state.cr3bpMu);
    const ratioTxt = disp.trueMassRatio > 999 ? Math.round(disp.trueMassRatio).toLocaleString() : disp.trueMassRatio.toFixed(1);
    const magNote = disp.isMagnifiedVisual ? ' (ขยายภาพ μ)' : '';
    return {
      title: `จุดลากรองจ์ L1–L5 (${String(pr.nameTh).replace(/\([^)]*\)/g, '').trim()} • μ = ${lg.mu.toFixed(3)})`,
      formulaLatex: 'Φ_{\\text{eff}} = -\\frac{1-\\mu}{r_1} - \\frac{\\mu}{r_2} - \\frac{1}{2}(x^2 + y^2)',
      body: `M₁/M₂ = ${ratioTxt}${magNote} (เกณฑ์ > ${ROUTH_MASS_RATIO_CRIT.toFixed(2)}) • L4/L5: ${disp.isL45Stable ? 'เสถียร' : 'ไม่เสถียร'} • รัศมี Hill = ${lg.hillRadius.toFixed(3)} a`
    };
  }
  if (sub === '3B') {
    const pr = ROCHE_PRIMARY_PRESETS[state.rochePrimaryId] || ROCHE_PRIMARY_PRESETS.saturn;
    const rc = solveRocheLimit({
      primaryId: state.rochePrimaryId,
      rhoRatio: state.rocheRhoRatio,
      distanceRp: state.rocheDistanceRp,
      bodyType: state.rocheBodyType
    });
    return {
      title: `แรงไทดัล & ขีดจำกัดโรช (${pr.nameTh}) — ${rc.disruptionLabelTh}`,
      formulaLatex: rc.bodyType === 'fluid'
        ? 'd_{\\text{fluid}} = 2.44\\,R_M(\\rho_M/\\rho_m)^{1/3}'
        : 'd_{\\text{rigid}} = 1.26\\,R_M(\\rho_M/\\rho_m)^{1/3}',
      body: `d = ${rc.distanceRp.toFixed(2)} R • ระยะโรช (${rc.bodyType === 'fluid' ? 'ของเหลว' : 'แข็ง'}) = ${rc.dActiveRp.toFixed(2)} R • แรงไทดัล/ยึดตัว = ${rc.tidalRatio.toFixed(2)}×`
    };
  }
  if (sub === '4A') {
    const pr = SATELLITE_PRESETS[state.satPresetId] || SATELLITE_PRESETS.leo;
    const sat = solveSatelliteOrbit({
      presetId: state.satPresetId,
      altitudeKm: state.satAltitudeKm,
      ecc: state.satEcc,
      incDeg: state.satIncDeg,
      argPeriDeg: pr.argPeriDeg,
      deltaVKms: state.satDeltaVKms,
      planeChangeDeg: state.satPlaneChangeDeg
    });
    const reTag = sat.isReentry ? ' • ตกกลับสู่บรรยากาศ' : sat.isPostBurnEscape ? ' • หลุดพ้นวงโคจรโลก' : '';
    return {
      title: `ดาวเทียม & การจุดจรวด Δv (${pr.nameTh})`,
      formulaLatex: 'v = \\sqrt{\\mu\\left(\\frac{2}{r} - \\frac{1}{a}\\right)},\\quad \\Delta v_i = 2v\\sin\\frac{\\Delta i}{2}',
      body: `h = ${Math.round(sat.altitudeKm).toLocaleString()} km • P = ${sat.periodHr.toFixed(2)} ชม. • v = ${sat.vPeriKms.toFixed(2)} km/s • Δv รวม = ${sat.dvCombinedKms.toFixed(2)} km/s${reTag}`
    };
  }
  if (sub === '4B') {
    const ga = solveGravityAssist({
      planetId: state.gaPlanetId,
      vInfInKms: state.gaVInfKms,
      rpPlanetRadii: state.gaRpRadii,
      approachSide: state.gaApproachSide,
      progress: state.gaProgress
    });
    return {
      title: `การเหวี่ยงตัวผ่าน${ga.planet.nameTh} — ${ga.modeLabelTh}`,
      formulaLatex: '\\vec{V}_{\\text{out}} = \\vec{V}_p + \\vec{v}_{\\infty,\\text{out}},\\quad \\delta = 2\\arcsin\\frac{1}{e}',
      body: `ระบบเปิดของยาน: ΔV = ${ga.deltaVHelioKms >= 0 ? '+' : ''}${ga.deltaVHelioKms.toFixed(2)} km/s • มุมเบี่ยง δ = ${ga.deltaDeg.toFixed(1)}° • Vout = ${ga.vHelioOutKms.toFixed(1)} km/s`
    };
  }
  return {
    title: 'กราฟวิเคราะห์กลศาสตร์ท้องฟ้า',
    formulaLatex: '\\varepsilon = \\frac{v^2}{2} - \\frac{\\mu}{r},\\quad U_{\\text{eff}} = -\\frac{\\mu}{r} + \\frac{h^2}{2r^2}',
    body: 'เปรียบเทียบหลุมศักย์ยังผล ความเร็วแนวเล็งระบบสองมวล ศักย์จุดลากรองจ์ และคาบดาวเทียมรอบโลก'
  };
}
