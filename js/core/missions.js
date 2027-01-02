/**
 * Celestial Mechanics Lab — 8 Interactive Missions (strict 0/8 initial completion!)
 * Pure DOM-free ES Module (zero forbidden curriculum tier labels, zero emojis).
 */

import { solveConicFromLaunch } from './physics-conics-energy.js?v=8';
import { solveTwoBodySystem } from './physics-twobody-elements.js?v=8';
import { solveLagrangePoints, solveRocheLimit } from './physics-lagrange-roche.js?v=8';
import { solveSatelliteOrbit, solveGravityAssist } from './physics-maneuvers-satellites.js?v=8';

export const DEFAULT_STATE = Object.freeze({
  activeMode: 'mode1',
  mode1SubView: '1A',
  mode2SubView: '2A',
  mode3SubView: '3A',
  mode4SubView: '4A',
  chartParamSub: '1A',
  chart3Sub: '3A',
  // Mode 1: Conics & Effective Potential
  r0Re: 1.25,
  eta: 0.92,
  gammaDeg: 0,
  orbPhaseRad: 0.35,
  // Mode 2: Two-Body & 6 Orbital Elements
  twoBodyPresetId: 'earth-moon',
  massRatioQ: 0.0123,
  twoBodyEcc: 0.0549,
  twoBodyMeanDeg: 40,
  elemA: 2.2,
  elemE: 0.18,
  elemIncDeg: 32,
  elemRaanDeg: 45,
  elemArgpDeg: 60,
  elemNuDeg: 35,
  // Mode 3: Lagrange Points & Roche Limit
  cr3bpPresetId: 'unstable-pair',
  cr3bpMu: 0.055,
  cr3bpFrame: 'corotating',
  cr3bpSurfaceMode: 'well',
  cr3bpShowEquipotential: true,
  cr3bpPhaseRad: 0,
  rochePrimaryId: 'saturn',
  rocheBodyType: 'rigid',
  rocheRhoRatio: 0.75,
  rocheDistanceRp: 2.6,
  // Mode 4: Satellites & Gravity Assist
  satPresetId: 'leo',
  satAltitudeKm: 400,
  satEcc: 0.0,
  satIncDeg: 51.6,
  satDeltaVKms: 0.0,
  satPlaneChangeDeg: 0.0,
  transferRatio: 12.5,
  satElapsedSec: 0,
  gaPlanetId: 'jupiter',
  gaApproachSide: 'leading',
  gaRpRadii: 3.0,
  gaVInfKms: 9.0,
  gaProgress: 0.45,
  // Controls & Display
  playing: false,
  speedIdx: 2,
  splitActive: false,
  viewMode: '3d',
  trueScale: false,
  layers: {
    showLabels: true,
    showVectors: true,
    showContours: true,
    showMechBar: true
  }
});

export function createInitialState() {
  return {
    ...DEFAULT_STATE,
    layers: { ...DEFAULT_STATE.layers }
  };
}

export function canUnlockMissionSolve({ attempts = 0, hintViewed = false } = {}) {
  return Boolean(hintViewed || (Number(attempts) || 0) >= 1);
}

export const LAB_MISSIONS = Object.freeze([
  {
    id: 'm1_escape_parabola',
    titleTh: '1. ยิงปืนใหญ่นิวตันให้หลุดพ้นแรงโน้มถ่วง',
    goalTh: 'ปรับอัตราส่วนความเร็ว η ให้ถึงหรือเกินความเร็วหลุดพ้น (η ≥ 1.414) เพื่อเปลี่ยนวงโคจรเป็นพาราโบลาหรือไฮเปอร์โบลา',
    hintTh: 'กดปุ่มลัด "หลุดพ้น" (√2 ≈ 1.4142) หรือเลื่อนสไลเดอร์ η ไปที่ 1.42 ในโหมด 1A',
    explainTh: 'เมื่ออัตราเร็วแตะ vesc = √2 · vcirc พลังงานจำเพาะ ε จะเปลี่ยนจากลบเป็นศูนย์ (พาราโบลา e = 1) และเป็นบวก (ไฮเปอร์โบลา e > 1)',
    solvePatch: { activeMode: 'mode1', mode1SubView: '1A', r0Re: 1.25, eta: 1.414214, gammaDeg: 0 },
    checks: [
      { label: 'อัตราส่วนความเร็ว η ≥ 1.414', test: (s) => s.eta >= 1.414 },
      { label: 'พลังงานจำเพาะ ε ≥ 0 (หลุดพ้น)', test: (s) => {
        const c = solveConicFromLaunch(s);
        return c.specEnergyKm2S2 >= -0.02 || c.regime === 'parabolic' || c.regime === 'hyperbolic';
      } }
    ]
  },
  {
    id: 'm2_virial_bound',
    titleTh: '2. ทฤษฎีบทวิเรียลในหลุมศักย์ยังผล',
    goalTh: 'เปิดโหมดหลุมศักย์ยังผล (1B) และสร้างวงโคจรรีแบบปิดที่ไม่ตกชนโลก (e ≥ 0.40)',
    hintTh: 'ไปที่ 1B แล้วปรับ η ให้อยู่ราว 1.18–1.30 เพื่อได้วงรีชัดเจนโดยไม่หลุดพ้นและไม่ชนพื้นโลก',
    explainTh: 'วงโคจรปิดเสถียร (e < 1 และ rp ≥ RE) จะมีพลังงานเฉลี่ยตามทฤษฎีบทวิเรียลคือ 2⟨K⟩ + ⟨U⟩ = 0 เสมอ',
    solvePatch: { activeMode: 'mode1', mode1SubView: '1B', r0Re: 1.25, eta: 1.22, gammaDeg: 0 },
    checks: [
      { label: 'อยู่ในโหมดหลุมศักย์ยังผล (1B)', test: (s) => s.mode1SubView === '1B' },
      { label: 'วงโคจรรีแบบปิดไม่ตกโลก (0.40 ≤ e < 1.0)', test: (s) => {
        const c = solveConicFromLaunch(s);
        return c.isClosedBoundOrbit && c.e >= 0.40;
      } }
    ]
  },
  {
    id: 'm3_barycenter_external',
    titleTh: '3. ย้ายจุดศูนย์กลางมวลออกนอกดาวหลัก',
    goalTh: 'ในโหมด 2A ปรับอัตราส่วนมวล q ≥ 0.12 (เช่น เลือกพลูโต–คารอน หรือดาวคู่มวลเท่ากัน)',
    hintTh: 'กดเลือกพรีเซ็ต "พลูโต–คารอน" หรือเลื่อนสไลเดอร์อัตราส่วนมวล q ≥ 0.12',
    explainTh: 'เมื่อมวลของบริวารมากพอ (a₁ = a·M₂/(M₁+M₂)) จุดศูนย์กลางมวลร่วมจะเลื่อนออกมานอกผิวของวัตถุหลัก',
    solvePatch: { activeMode: 'mode2', mode2SubView: '2A', twoBodyPresetId: 'pluto-charon', massRatioQ: 0.122 },
    checks: [
      { label: 'อยู่ในโหมดระบบสองมวล (2A)', test: (s) => s.mode2SubView === '2A' },
      { label: 'จุดศูนย์กลางมวลอยู่นอกดาวหลัก (q ≥ 0.12)', test: (s) => solveTwoBodySystem({ m1Solar: 1, m2Solar: s.massRatioQ, aAu: 2 }).q >= 0.12 }
    ]
  },
  {
    id: 'm4_retrograde_elements',
    titleTh: '4. จัดวงโคจรแบบย้อนทิศ (Retrograde)',
    goalTh: 'ในโหมดองค์ประกอบวงโคจร 6 ตัว (2B) ปรับมุมเอียงระนาบ i > 90° และความรี e ≥ 0.30',
    hintTh: 'สลับไป 2B แล้วเลื่อนมุมเอียง i เกิน 90° (เช่น 128°) และความรี e = 0.45',
    explainTh: 'มุมเอียง i ระหว่าง 90° ถึง 180° หมายถึงเวกเตอร์โมเมนตัมเชิงมุมชี้ลงใต้ระนาบอ้างอิง ทำให้วัตถุโคจรย้อนทิศ',
    solvePatch: { activeMode: 'mode2', mode2SubView: '2B', elemIncDeg: 128, elemE: 0.45 },
    checks: [
      { label: 'มุมเอียงระนาบ i > 90° (ย้อนทิศ)', test: (s) => s.elemIncDeg > 90 },
      { label: 'ความรีวงโคจร e ≥ 0.30', test: (s) => s.elemE >= 0.30 }
    ]
  },
  {
    id: 'm5_jwst_l2_trojans',
    titleTh: '5. สำรวจเงื่อนไขเสถียรภาพจุด L4 และ L5',
    goalTh: 'ในโหมด 3A ปรับอัตราส่วนมวลให้ผ่านเกณฑ์ Routh (M₁/M₂ > 25, μ < 0.0385) ในกรอบหมุนตาม',
    hintTh: 'เลือกพรีเซ็ต "ดวงอาทิตย์–โลก (JWST ที่ L2)" หรือ "ดวงอาทิตย์–ดาวพฤหัสบดี" และใช้กรอบหมุนตาม',
    explainTh: 'ตามเกณฑ์ของ Routh จุด L4 และ L5 จะเสถียรต่อแรงรบกวนขนาดเล็กเมื่อ M₁/M₂ > 24.96 (μ < 0.03852)',
    solvePatch: { activeMode: 'mode3', mode3SubView: '3A', cr3bpPresetId: 'sun-earth', cr3bpMu: 0.015, cr3bpFrame: 'corotating' },
    checks: [
      { label: 'ใช้กรอบอ้างอิงที่หมุนตาม', test: (s) => s.cr3bpFrame === 'corotating' },
      { label: 'จุด L4/L5 เสถียร (M₁/M₂ > 24.96)', test: (s) => solveLagrangePoints(s.cr3bpMu).isL45Stable }
    ]
  },
  {
    id: 'm6_roche_ring',
    titleTh: '6. ก่อกำเนิดวงแหวนภายในขีดจำกัดโรช',
    goalTh: 'ในโหมด 3B เลือกบริวารแบบ "ของเหลว" และเลื่อนเข้าใกล้ดาวหลักจนแตกกระจายเป็นวงแหวน',
    hintTh: 'ตั้งประเภทบริวารเป็น "ของเหลว" แล้วลดระยะห่าง d ให้ต่ำกว่าเส้นประสีส้ม (d < ระยะโรช)',
    explainTh: 'บริวารแบบของเหลวจะถูกแรงไทดัลฉีกแตกที่ระยะ 2.44 R(ρM/ρm)¹/³ ซึ่งไกลกว่าขีดจำกัดของวัตถุแข็ง (1.26 R)',
    solvePatch: { activeMode: 'mode3', mode3SubView: '3B', rocheBodyType: 'fluid', rocheRhoRatio: 0.75, rocheDistanceRp: 1.55 },
    checks: [
      { label: 'เลือกบริวารแบบของเหลว (Fluid)', test: (s) => s.rocheBodyType === 'fluid' },
      { label: 'แตกกระจายเป็นวงแหวน (d < ระยะโรช)', test: (s) => solveRocheLimit({ rhoRatio: s.rocheRhoRatio, distanceRp: s.rocheDistanceRp, bodyType: s.rocheBodyType }).disruptionState === 'disrupted' }
    ]
  },
  {
    id: 'm7_geo_stationary',
    titleTh: '7. ส่งดาวเทียมสู่วงโคจรค้างฟ้า GEO',
    goalTh: 'ในโหมด 4A ตั้งวงโคจรให้คาบใกล้เคียงวันดาราคติ (~23.93 ชม.) และมุมเอียง i ≤ 2°',
    hintTh: 'กดปุ่มลัด "ค้างฟ้า GEO" เพื่อตั้งความสูง 35,786 km และมุมเอียง 0°',
    explainTh: 'วงโคจรค้างฟ้าอยู่ที่ความสูง 35,786 km เหนือเส้นศูนย์สูตร ทำให้คาบโคจรตรงกับการหมุนรอบตัวเองของโลกเทียบดาวฤกษ์ (86,164 s)',
    solvePatch: { activeMode: 'mode4', mode4SubView: '4A', satPresetId: 'geo', satAltitudeKm: 35786, satEcc: 0, satIncDeg: 0 },
    checks: [
      { label: 'อยู่ในโหมดดาวเทียม (4A)', test: (s) => s.mode4SubView === '4A' },
      { label: 'คาบ ≈ 23.93 ชม. และ i ≤ 2°', test: (s) => solveSatelliteOrbit({ presetId: s.satPresetId, altitudeKm: s.satAltitudeKm, ecc: s.satEcc, incDeg: s.satIncDeg }).isGeo }
    ]
  },
  {
    id: 'm8_jupiter_slingshot',
    titleTh: '8. เหวี่ยงตัวผ่านดาวพฤหัสบดีเพิ่มความเร็ว',
    goalTh: 'ในโหมด 4B เลือกดาวพฤหัสบดีและเฉียดด้านหลัง (Trailing) ให้ได้ ΔV ≥ +5 km/s',
    hintTh: 'เลือก "ดาวพฤหัสบดี" กด "เฉียดด้านหลัง" และปรับระยะใกล้สุด rp ≤ 3.5 R',
    explainTh: 'การเฉียดด้านหลังดาวเคราะห์เบี่ยงเวกเตอร์ v∞ เข้าหาทิศการโคจรของดาวเคราะห์ ทำให้ยานได้รับความเร็วเพิ่มในกรอบดวงอาทิตย์ (ระบบเปิดของยาน)',
    solvePatch: { activeMode: 'mode4', mode4SubView: '4B', gaPlanetId: 'jupiter', gaApproachSide: 'trailing', gaRpRadii: 2.5, gaVInfKms: 10.0 },
    checks: [
      { label: 'เลือกดาวพฤหัสบดีแบบเฉียดด้านหลัง', test: (s) => s.gaPlanetId === 'jupiter' && s.gaApproachSide === 'trailing' },
      { label: 'เพิ่มความเร็ว ΔV ≥ +5.0 km/s', test: (s) => solveGravityAssist({ planetId: s.gaPlanetId, vInfInKms: s.gaVInfKms, rpPlanetRadii: s.gaRpRadii, approachSide: s.gaApproachSide }).deltaVHelioKms >= 5.0 }
    ]
  }
]);

export function evaluateMission(missionId, state) {
  const mission = LAB_MISSIONS.find((m) => m.id === missionId);
  if (!mission || !state) return { completed: false, results: [] };
  const results = mission.checks.map((c) => ({
    label: c.label,
    pass: Boolean(c.test(state))
  }));
  return {
    completed: results.every((r) => r.pass),
    results
  };
}
