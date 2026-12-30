import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MU_EARTH_KM3_S2,
  R_EARTH_KM,
  SQRT2,
  solveConicFromLaunch,
  sampleConicTrajectory,
  solveEffectivePotential,
  sampleEffectivePotentialCurve,
  applyTurntableDrag
} from '../js/core/physics-conics-energy.js';
import {
  TWO_BODY_PRESETS,
  solveTwoBodySystem,
  sampleTwoBodyRadialVelocityCurve,
  perifocalToInertial,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D
} from '../js/core/physics-twobody-elements.js';
import {
  ROUTH_MU_CRIT,
  ROUTH_MASS_RATIO_CRIT,
  cr3bpPotential,
  cr3bpDPotDx,
  solveLagrangePoints,
  sampleCollinearPotentialProfile,
  solveRocheLimit
} from '../js/core/physics-lagrange-roche.js';
import {
  SIDEREAL_DAY_SEC,
  GEO_RADIUS_KM,
  GEO_ALTITUDE_KM,
  solveSatelliteOrbit,
  compareHohmannVsBiElliptic,
  computeGroundTrack,
  solveGravityAssist
} from '../js/core/physics-maneuvers-satellites.js';
import {
  QUICK_SCENARIOS,
  GLOSSARY_TERMS,
  computeDynamicMechanismSummary
} from '../js/core/scenarios.js';
import {
  createInitialState,
  LAB_MISSIONS,
  canUnlockMissionSolve,
  evaluateMission
} from '../js/core/missions.js';
import { texToHtml } from '../share/math-core.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LAB_ROOT = path.resolve(__dirname, '..');

test('1A: Newton cannonball conic regimes span suborbital -> circular -> elliptical -> parabolic -> hyperbolic', () => {
  const sub = solveConicFromLaunch({ r0Re: 1.2, eta: 0.72, gammaDeg: 0 });
  assert.equal(sub.regime, 'suborbital-impact');
  assert.ok(sub.rPeriRe < 1.0);
  const subSample = sampleConicTrajectory(sub, { steps: 120 });
  assert.equal(subSample.impacted, true);

  const circ = solveConicFromLaunch({ r0Re: 1.2, eta: 1.0, gammaDeg: 0 });
  assert.equal(circ.regime, 'circular');
  assert.ok(circ.e < 1e-4);
  assert.ok(Math.abs(circ.vEscKms / circ.vCircKms - SQRT2) < 1e-6);

  const ell = solveConicFromLaunch({ r0Re: 1.2, eta: 1.2, gammaDeg: 0 });
  assert.equal(ell.regime, 'elliptical');
  assert.ok(ell.e > 0.3 && ell.e < 1.0 && ell.isBound);

  const para = solveConicFromLaunch({ r0Re: 1.2, eta: SQRT2, gammaDeg: 0 });
  assert.equal(para.regime, 'parabolic');
  assert.ok(Math.abs(para.e - 1.0) < 0.005);
  assert.ok(Math.abs(para.specEnergyKm2S2) < 0.01);

  const hyp = solveConicFromLaunch({ r0Re: 1.2, eta: 1.7, gammaDeg: 0 });
  assert.equal(hyp.regime, 'hyperbolic');
  assert.ok(hyp.e > 1.5 && hyp.vInfKms > 0 && hyp.deflectionDeg > 0 && hyp.impactParamRe > 0);
});

test('1B: Effective potential minimum & Virial Theorem 2<K> + <U> = 0 for bound orbits', () => {
  for (const eta of [1.0, 1.15, 1.28, 1.35]) {
    const c = solveConicFromLaunch({ r0Re: 1.3, eta, gammaDeg: 0 });
    assert.equal(c.isBound, true);
    assert.ok(c.virialAvgK > 0);
    assert.ok(c.virialAvgU < 0);
    assert.ok(Math.abs(2 * c.virialAvgK + c.virialAvgU) < 1e-9);
    assert.ok(Math.abs(c.virialAvgK + c.virialAvgU - c.specEnergyKm2S2) < 1e-9);
  }
  const cEll = solveConicFromLaunch({ r0Re: 1.25, eta: 1.2, gammaDeg: 0 });
  const pot = sampleEffectivePotentialCurve({ hKm2S: cEll.hKm2S, epsKm2S2: cEll.specEnergyKm2S2 });
  assert.ok(pot.rPeriRe !== null && pot.rApoRe !== null && pot.rPeriRe < pot.rApoRe);
  const atMin = solveEffectivePotential({ rRe: pot.rCircRe, hKm2S: cEll.hKm2S });
  assert.ok(Math.abs(atMin.uEffKm2S2 - pot.uMinKm2S2) < 1e-6);
});

test('1A: Natural 1:1 turntable drag rotates front right on dx > 0 and clamps pitch [8, 82]', () => {
  const c1 = applyTurntableDrag({ yawDeg: 28, pitchDeg: 30 }, 10, 0);
  assert.ok(c1.yawDeg < 28);
  const c2 = applyTurntableDrag({ yawDeg: 28, pitchDeg: 80 }, 0, 200);
  assert.equal(c2.pitchDeg, 82);
  const c3 = applyTurntableDrag({ yawDeg: 28, pitchDeg: 10 }, 0, -200);
  assert.equal(c3.pitchDeg, 8);
});

test('2A: Two-body barycenter obeys a1*M1 = a2*M2 and M1*r1 + M2*r2 = 0 across all presets', () => {
  for (const pr of Object.values(TWO_BODY_PRESETS)) {
    const tb = solveTwoBodySystem({ m1Solar: pr.m1Solar, m2Solar: pr.m2Solar, aAu: pr.aAu, e: pr.e, meanAnomalyDeg: 75 });
    assert.ok(Math.abs(tb.a1Au * tb.m1Solar - tb.a2Au * tb.m2Solar) < 1e-9);
    assert.ok(Math.abs(tb.a1Au + tb.a2Au - tb.aAu) < 1e-9);
    assert.ok(Math.abs(tb.m1Solar * tb.r1.x + tb.m2Solar * tb.r2.x) < 1e-9);
    assert.ok(Math.abs(tb.m1Solar * tb.r1.y + tb.m2Solar * tb.r2.y) < 1e-9);
    assert.ok(Math.abs(tb.vr1Kms * tb.m1Solar + tb.vr2Kms * tb.m2Solar) < 1e-9);
  }
  const curve = sampleTwoBodyRadialVelocityCurve({ m1Solar: 1.0, m2Solar: 0.5, aAu: 2.0, e: 0.3, incDeg: 60 }, 48);
  assert.equal(curve.length, 49);
});

test('2B: Classical 3-1-3 Euler transform strictly preserves |r_eci| === r and classifies prograde/polar/retrograde', () => {
  const cases = [
    { aAu: 2.0, e: 0.35, iDeg: 25, omegaBigDeg: 40, omegaSmallDeg: 55, nuDeg: 110, expected: 'prograde' },
    { aAu: 2.4, e: 0.2, iDeg: 90, omegaBigDeg: 120, omegaSmallDeg: 15, nuDeg: 240, expected: 'polar' },
    { aAu: 1.8, e: 0.5, iDeg: 132, omegaBigDeg: 300, omegaSmallDeg: 210, nuDeg: 35, expected: 'retrograde' }
  ];
  for (const c of cases) {
    const el = solveOrbitalElements3D(c);
    assert.ok(Math.abs(el.rNorm - el.rAu) < 1e-9);
    assert.equal(el.motionType, c.expected);
    assert.ok(Math.abs(el.ascNode.z) < 1e-9);
    assert.ok(Math.abs(el.descNode.z) < 1e-9);
    const ell = sampleOrbitalEllipse3D(c, 32);
    assert.equal(ell.length, 33);
  }
  const p = perifocalToInertial(1.5, 2.5, { omegaBigDeg: 63, iDeg: 41, omegaSmallDeg: 127 });
  assert.ok(Math.abs(Math.hypot(p.x, p.y, p.z) - Math.hypot(1.5, 2.5)) < 1e-9);
});

test('3A: CR3BP Newton-Raphson solves L1, L2, L3 with |dPhi/dx| < 1e-10 and enforces Routh stability criterion', () => {
  for (const mu of [3.0e-6, 9.5e-4, 0.01215, 0.03, 0.055]) {
    const lg = solveLagrangePoints(mu);
    assert.ok(lg.L3.x < lg.m1Pos.x);
    assert.ok(lg.L1.x > lg.m1Pos.x && lg.L1.x < lg.m2Pos.x);
    assert.ok(lg.L2.x > lg.m2Pos.x);
    for (const pt of [lg.L1, lg.L2, lg.L3]) {
      assert.ok(Math.abs(cr3bpDPotDx(pt.x, mu)) < 1e-10, `Gradient residual too large at ${pt.id} for mu=${mu}`);
    }
    assert.equal(lg.isL45Stable, mu < ROUTH_MU_CRIT);
    assert.ok(Number.isFinite(cr3bpPotential(lg.L4.x, lg.L4.y, mu)));
  }
  assert.ok(ROUTH_MASS_RATIO_CRIT > 24.9 && ROUTH_MASS_RATIO_CRIT < 25.0);
  const prof = sampleCollinearPotentialProfile(0.01215, 60);
  assert.equal(prof.length, 61);
});

test('3B: Rigid vs Fluid Roche limit ratios and tidal disruption state transitions', () => {
  const sameRho = solveRocheLimit({ rhoRatio: 1.0, distanceRp: 2.0, bodyType: 'fluid' });
  assert.ok(Math.abs(sameRho.dRigidRp - 1.26) < 1e-6);
  assert.ok(Math.abs(sameRho.dFluidRp - 2.44) < 1e-6);
  assert.equal(sameRho.disruptionState, 'disrupted');
  assert.ok(sameRho.tidalRatio > 1.0);
  assert.equal(sameRho.tidalVectors.length, 8);

  const rigidSafe = solveRocheLimit({ rhoRatio: 1.0, distanceRp: 2.0, bodyType: 'rigid' });
  assert.equal(rigidSafe.disruptionState, 'intact');
});

test('4A: GEO altitude (~35,786 km), sidereal period (~86,164 s), Bi-elliptic > 11.94 & Ground Track', () => {
  assert.ok(Math.abs(GEO_RADIUS_KM - 42164.17) < 0.2);
  assert.ok(Math.abs(GEO_ALTITUDE_KM - 35786.0) < 0.2);
  const geo = solveSatelliteOrbit({ presetId: 'geo', altitudeKm: 35786, ecc: 0, incDeg: 0 });
  assert.ok(Math.abs(geo.periodSec - SIDEREAL_DAY_SEC) < 5);
  assert.equal(geo.isGeo, true);

  const lowRatio = compareHohmannVsBiElliptic(7000, 7000 * 5, 30);
  assert.equal(lowRatio.biEllipticBetter, false);
  const highRatio = compareHohmannVsBiElliptic(7000, 7000 * 16, 40);
  assert.equal(highRatio.biEllipticBetter, true);

  const gt = computeGroundTrack({ aKm: GEO_RADIUS_KM, e: 0, incDeg: 0, orbits: 1, steps: 24 });
  assert.equal(gt.length, 25);
  assert.ok(gt.every((p) => Math.abs(p.latDeg) < 0.01));
});

test('4B: Gravity assist trailing boosts speed and leading brakes speed', () => {
  const trail = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 10.0, rpPlanetRadii: 2.5, approachSide: 'trailing' });
  const lead = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 10.0, rpPlanetRadii: 2.5, approachSide: 'leading' });
  assert.ok(trail.deltaVHelioKms > 5.0);
  assert.ok(lead.deltaVHelioKms < -3.0);
  assert.ok(trail.vHelioOutKms > trail.vHelioInKms);
  assert.ok(lead.vHelioOutKms < lead.vHelioInKms);
  assert.ok(trail.deltaDeg > 15);
});

test('Missions: Initial DEFAULT_STATE scores 0/8, solve lock works, and solvePatch passes every mission', () => {
  const init = createInitialState();
  assert.equal(LAB_MISSIONS.length, 8);
  for (const m of LAB_MISSIONS) {
    const res = evaluateMission(m.id, init);
    assert.equal(res.completed, false, `Mission ${m.id} must NOT auto-pass at initial state`);
    const solved = { ...init, ...m.solvePatch };
    const after = evaluateMission(m.id, solved);
    assert.equal(after.completed, true, `Mission ${m.id} solvePatch must complete mission`);
  }
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: false }), false);
  assert.equal(canUnlockMissionSolve({ attempts: 1, hintViewed: false }), true);
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: true }), true);
});

test('Scenarios & Glossary: 10 scenarios, zero LaTeX leaks in texToHtml()', () => {
  assert.equal(QUICK_SCENARIOS.length, 10);
  const leakRe = /\\(?:frac|sqrt|sin|cos|arcsin|vec|nabla|mu|varepsilon|Omega|omega|Phi)\b/;
  for (const [key, g] of Object.entries(GLOSSARY_TERMS)) {
    const plain = texToHtml(g.formulaLatex, false).replace(/<[^>]*>/g, '');
    assert.equal(leakRe.test(plain), false, `LaTeX leak in glossary ${key}: ${g.formulaLatex} -> ${plain}`);
  }
  const init = createInitialState();
  for (const sub of ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B']) {
    const mode = `mode${sub[0]}`;
    const s = { ...init, activeMode: mode, [`${mode}SubView`]: sub };
    const sum = computeDynamicMechanismSummary(s);
    assert.ok(sum.title.length > 4 && sum.formulaLatex.length > 4 && sum.body.length > 6);
  }
});

test('Hygiene & Engine v3.6 / SW invariants: zero emojis, CDN, forbidden copy, raw glyphs', () => {
  const emojiRe = /\p{Extended_Pictographic}/gu;
  const cdnRe = /(?:googleapis\.com|gstatic\.com|unpkg|cdnjs|jsdelivr)/i;
  const badGlyphRe = /[\u2609\u263E]/;
  const forbiddenTierRe = /พื้นฐาน|สอวน|โอลิมปิก|ระดับขั้นสูง|ขั้นสูง|ม\.ปลาย|ระดับแข่งขัน/;
  const standaloneAddRe = /(?<!ปัจจัย)เพิ่มเติม/;
  const forbidden3DRe = /3\s*มิติ/;

  const walk = (d, out = []) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name === 'tests' || ent.name === 'node_modules') continue;
      const fp = path.join(d, ent.name);
      if (ent.isDirectory()) walk(fp, out);
      else if (/\.(html|js|css|webmanifest)$/i.test(ent.name)) out.push(fp);
    }
    return out;
  };
  for (const fp of walk(LAB_ROOT)) {
    const rel = path.relative(LAB_ROOT, fp);
    const txt = fs.readFileSync(fp, 'utf8');
    assert.equal(emojiRe.test(txt), false, `Emoji in ${rel}`);
    assert.equal(cdnRe.test(txt), false, `CDN in ${rel}`);
    assert.equal(badGlyphRe.test(txt), false, `Raw sun/moon glyph in ${rel}`);
    assert.equal(forbiddenTierRe.test(txt), false, `Forbidden tier label in ${rel}`);
    assert.equal(standaloneAddRe.test(txt), false, `Standalone เพิ่มเติม in ${rel}`);
    assert.equal(forbidden3DRe.test(txt), false, `Forbidden "3 มิติ" in ${rel}`);
  }

  const d3 = fs.readFileSync(path.join(LAB_ROOT, 'js', 'render', 'diorama-celestial-3d.js'), 'utf8');
  assert.ok(d3.includes('withSceneEnvironment'));
  assert.ok(d3.includes('DIORAMA_TONE_MAPPING'));
  assert.ok(d3.includes('THREE.NormalBlending'));
  assert.ok(d3.includes('depthWrite: false'));
  assert.ok(d3.includes('bakePhysicalEarthTexturesAsync'));
  assert.ok(d3.includes('registerDprSettleCallback'));
  assert.ok(d3.includes('onWebGLContextChange'));

  const sw = fs.readFileSync(path.join(LAB_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_NAME = 'celestial-mechanics-v1'"));
  assert.ok(sw.includes('skipWaiting()') && sw.includes('clients.claim()'));
  assert.ok(sw.includes("mode === 'navigate'") && sw.includes("cache: 'no-cache'"));
  for (const f of ['kanit-500-thai.woff2', 'kanit-600-thai.woff2', 'kanit-700-thai.woff2', 'sarabun-400-thai.woff2', 'sarabun-500-thai.woff2', 'sarabun-600-thai.woff2', 'sarabun-700-thai.woff2']) {
    assert.ok(sw.includes(f), `sw.js missing font ${f}`);
  }
  assert.ok(MU_EARTH_KM3_S2 > 398600 && R_EARTH_KM === 6371);
});
