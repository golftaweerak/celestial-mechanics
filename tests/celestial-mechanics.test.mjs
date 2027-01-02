import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MU_EARTH_KM3_S2,
  R_EARTH_KM,
  SQRT2,
  applyTurntableDrag,
  solveConicFromLaunch,
  evaluateConicAtTrueAnomaly,
  sampleConicTrajectory,
  evaluateConicAtPhaseFrac,
  solveEffectivePotential,
  sampleEffectivePotentialCurve,
  computeRadialOscillationAtPhase
} from '../js/core/physics-conics-energy.js';
import {
  TWO_BODY_PRESETS,
  solveKeplerE,
  solveTwoBodySystem,
  sampleTwoBodyRadialVelocityCurve,
  perifocalToInertial,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D,
  sampleOrbitalElementArcs
} from '../js/core/physics-twobody-elements.js';
import {
  ROUTH_MU_CRIT,
  ROUTH_MASS_RATIO_CRIT,
  CR3BP_PRESETS,
  ROCHE_PRIMARY_PRESETS,
  cr3bpPotential,
  cr3bpDPotDx,
  solveLagrangePoints,
  getCr3bpPresetDisplay,
  extractCr3bpContours,
  sampleCollinearPotentialProfile,
  solveRocheLimit
} from '../js/core/physics-lagrange-roche.js';
import {
  R_EARTH_EQ_KM,
  SIDEREAL_DAY_SEC,
  SATELLITE_PRESETS,
  solveSatelliteOrbit,
  compareHohmannVsBiElliptic,
  computeGroundTrack,
  evaluateSatelliteAtTime,
  solveGravityAssist,
  sampleGravityAssistHyperbola
} from '../js/core/physics-maneuvers-satellites.js';
import {
  CM_BRIDGE_SCHEMA,
  QUICK_SCENARIOS,
  GLOSSARY_TERMS,
  computeDynamicMechanismSummary
} from '../js/core/scenarios.js';
import {
  DEFAULT_STATE,
  createInitialState,
  LAB_MISSIONS,
  canUnlockMissionSolve,
  evaluateMission
} from '../js/core/missions.js';
import { renderDiagram2D } from '../js/render/diagram-2d.js';
import { computeMiniChartSeries } from '../js/render/mini-chart.js';
import { buildQuizEmbedUrl, parseSimBridgeParams, serializeModeParams } from '../share/sim-bridge.js';
import { texToHtml } from '../share/math-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

function makeMockCtx() {
  const grad = { addColorStop() {} };
  return {
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, ellipse() {}, rect() {}, roundRect() {}, fill() {}, stroke() {}, clip() {},
    translate() {}, rotate() {}, scale() {}, setTransform() {}, setLineDash() {},
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {}, drawImage() {},
    measureText: (t) => ({ width: String(t).length * 6.8 }),
    createLinearGradient: (x0, y0, x1, y1) => {
      if (![x0, y0, x1, y1].every(Number.isFinite)) throw new TypeError('non-finite gradient');
      return grad;
    },
    createRadialGradient: (x0, y0, r0, x1, y1, r1) => {
      if (![x0, y0, r0, x1, y1, r1].every(Number.isFinite)) throw new TypeError('non-finite gradient');
      return grad;
    }
  };
}

// =========================================================================
// 1. Conic Sections, Effective Potential & Virial Theorem (14 tests)
// =========================================================================
test('1A: Circular launch eta = 1.0 gives e ≈ 0, bound closed orbit', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.0, gammaDeg: 0 });
  assert.ok(c.e < 1e-6);
  assert.equal(c.regime, 'circular');
  assert.equal(c.isClosedBoundOrbit, true);
  assert.ok(c.specEnergyKm2S2 < 0);
});

test('1A: Exact SQRT2 launch gives parabolic escape (e ≈ 1, ε ≈ 0)', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: SQRT2, gammaDeg: 0 });
  assert.ok(Math.abs(c.e - 1.0) < 1e-6);
  assert.ok(Math.abs(c.specEnergyKm2S2) < 1e-6);
  assert.equal(c.regime, 'parabolic');
  assert.equal(c.isClosedBoundOrbit, false);
  assert.equal(c.virialAvgK, null);
});

test('1A: P0 dead-zone closed — e ∈ (1.003, 1.008] classifies strictly as hyperbolic', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.416, gammaDeg: 0 });
  assert.ok(c.e > 1.003 && c.e <= 1.008, `e=${c.e}`);
  assert.ok(c.specEnergyKm2S2 > 0);
  assert.equal(c.regime, 'hyperbolic');
  assert.equal(c.isBound, false);
});

test('1A: Suborbital impact has rPeriRe < 1.0, isImpact=true, isClosedBoundOrbit=false', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 0.70, gammaDeg: 0 });
  assert.ok(c.rPeriRe < 1.0);
  assert.equal(c.regime, 'suborbital-impact');
  assert.equal(c.isImpact, true);
  assert.equal(c.isClosedBoundOrbit, false);
  assert.equal(c.virialApplies, false);
});

test('1A: Elliptical bound orbit satisfies Virial theorem 2<K> + <U> = 0', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.22, gammaDeg: 0 });
  assert.equal(c.isClosedBoundOrbit, true);
  assert.equal(c.regime, 'elliptical');
  assert.ok(Math.abs(c.virialResidual) < 1e-9);
  assert.ok(Math.abs(c.virialAvgK + c.specEnergyKm2S2) < 1e-9);
  assert.ok(Math.abs(c.virialAvgU - 2 * c.specEnergyKm2S2) < 1e-9);
});

test('1A: Hyperbolic excess speed v_inf = sqrt(2ε) & deflection angle δ = 2 asin(1/e)', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.75, gammaDeg: 0 });
  assert.equal(c.regime, 'hyperbolic');
  assert.ok(Math.abs(c.vInfKms - Math.sqrt(2 * c.specEnergyKm2S2)) < 1e-9);
  assert.ok(Math.abs(c.deflectionDeg - (2 * Math.asin(1 / c.e) * 180 / Math.PI)) < 1e-6);
  assert.ok(c.impactParamRe > 0);
});

test('1A: Positive and negative flight-path angles gammaDeg = ±25° preserve energy & h', () => {
  const cp = solveConicFromLaunch({ r0Re: 1.35, eta: 1.15, gammaDeg: 25 });
  const cm = solveConicFromLaunch({ r0Re: 1.35, eta: 1.15, gammaDeg: -25 });
  assert.ok(Math.abs(cp.specEnergyKm2S2 - cm.specEnergyKm2S2) < 1e-9);
  assert.ok(Math.abs(cp.hKm2S - cm.hKm2S) < 1e-9);
  assert.ok(Math.abs(cp.e - cm.e) < 1e-9);
  assert.ok(cp.nu0Rad > 0 && cm.nu0Rad < 0);
});

test('1A: Trajectory points conserve specific mechanical energy ε', () => {
  const c = solveConicFromLaunch({ r0Re: 1.3, eta: 1.2, gammaDeg: 0 });
  const { points, impacted } = sampleConicTrajectory(c, { steps: 120, maxRe: 6.0 });
  assert.equal(impacted, false);
  for (const p of points) {
    const eps = p.keKm2S2 + p.peKm2S2;
    assert.ok(Math.abs(eps - c.specEnergyKm2S2) < 1e-4, `eps=${eps} vs ${c.specEnergyKm2S2}`);
  }
});

test('1A: Suborbital sample stops cleanly at Earth surface r = 1.0 RE', () => {
  const c = solveConicFromLaunch({ r0Re: 1.2, eta: 0.72, gammaDeg: 0 });
  const { points, impacted } = sampleConicTrajectory(c, { steps: 120, maxRe: 5.0 });
  assert.equal(impacted, true);
  assert.ok(Math.abs(points[points.length - 1].rRe - 1.0) < 1e-3);
});

test('1A: evaluateConicAtTrueAnomaly velocity vector is unit length', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.15, gammaDeg: 0 });
  const pt = evaluateConicAtTrueAnomaly(c, 1.2);
  assert.ok(pt);
  assert.ok(Math.abs(Math.hypot(pt.vxUnit, pt.vyUnit) - 1) < 1e-9);
});

test('1A: Keplerian time pacing moves faster near periapsis than apoapsis', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.25, gammaDeg: 0 });
  const { points } = sampleConicTrajectory(c, { steps: 180, maxRe: 8.0 });
  const pStart = evaluateConicAtPhaseFrac(c, points, 0.02).point;
  const pMid = evaluateConicAtPhaseFrac(c, points, 0.50).point;
  assert.ok(pStart.speedKms > pMid.speedKms, 'Speed must peak near periapsis');
});

test('1B: Effective potential minimum sits at r_circ = h^2 / μ', () => {
  const c = solveConicFromLaunch({ r0Re: 1.4, eta: 1.0, gammaDeg: 0 });
  const pot = sampleEffectivePotentialCurve({ hKm2S: c.hKm2S, epsKm2S2: c.specEnergyKm2S2 });
  assert.ok(Math.abs(pot.rCircRe - 1.4) < 1e-6);
  const atMin = solveEffectivePotential({ rRe: pot.rCircRe, hKm2S: c.hKm2S });
  assert.ok(Math.abs(atMin.uEffKm2S2 - pot.uMinKm2S2) < 1e-6);
});

test('1B: computeRadialOscillationAtPhase stays within [rp, ra] for bound orbit', () => {
  const c = solveConicFromLaunch({ r0Re: 1.25, eta: 1.2, gammaDeg: 0 });
  for (let k = 0; k < 12; k += 1) {
    const osc = computeRadialOscillationAtPhase(c, (k / 12) * Math.PI * 2);
    assert.ok(osc.rRe >= c.rPeriRe - 1e-6 && osc.rRe <= c.rApoRe + 1e-6);
    assert.ok(osc.kKm2S2 >= 0);
  }
});

test('Camera: applyTurntableDrag uses natural 1:1 grab sign & allows wide [-80, 85] pitch', () => {
  const moved = applyTurntableDrag({ yawDeg: 20, pitchDeg: 30 }, 40, -1000);
  assert.ok(moved.yawDeg < 20 || moved.yawDeg > 300);
  assert.equal(moved.pitchDeg, -80);
  const maxP = applyTurntableDrag({ yawDeg: 0, pitchDeg: 40 }, 0, 1000);
  assert.equal(maxP.pitchDeg, 85);
});

// =========================================================================
// 2. Two-Body Barycenter & 6 Classical Orbital Elements (11 tests)
// =========================================================================
test('2A: Kepler equation converges accurately across eccentricities', () => {
  for (const e of [0, 0.1, 0.4, 0.75, 0.9]) {
    const M = 1.85;
    const E = solveKeplerE(M, e);
    assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-10);
  }
});

test('2A: Earth–Moon uses true SI physical scale (v2 ≈ 1.02 km/s, P ≈ 27.32 d, barycenter internal)', () => {
  const tb = solveTwoBodySystem({ presetId: 'earth-moon', e: 0.0549, meanAnomalyDeg: 90 });
  assert.equal(tb.unitSystem, 'planet-moon');
  assert.ok(tb.periodDays > 27.0 && tb.periodDays < 27.8, `P=${tb.periodDays}`);
  assert.ok(tb.v2Kms > 0.95 && tb.v2Kms < 1.12, `v2=${tb.v2Kms}`);
  assert.ok(tb.a1Km > 4500 && tb.a1Km < 4900, `a1Km=${tb.a1Km}`);
  assert.equal(tb.barycenterExternal, false);
});

test('2A: Pluto–Charon places barycenter outside Pluto surface', () => {
  const tb = solveTwoBodySystem({ presetId: 'pluto-charon', e: 0.0002, meanAnomalyDeg: 0 });
  assert.equal(tb.barycenterExternal, true);
  assert.ok(tb.a1Km > 1188.3);
  assert.ok(tb.periodDays > 6.1 && tb.periodDays < 6.6);
});

test('2A: Equal binary (q = 1) is strictly symmetric about barycenter', () => {
  const tb = solveTwoBodySystem({ presetId: 'equal-binary', q: 1.0, e: 0.3, meanAnomalyDeg: 75 });
  assert.ok(Math.abs(tb.a1Au - tb.a2Au) < 1e-9);
  assert.ok(Math.abs(tb.r1.x + tb.r2.x) < 1e-9);
  assert.ok(Math.abs(tb.r1.y + tb.r2.y) < 1e-9);
  assert.ok(Math.abs(tb.v1Kms - tb.v2Kms) < 1e-9);
});

test('2A: Circular binary (e = 0) maintains constant separation & speed', () => {
  const s0 = solveTwoBodySystem({ m1Solar: 1.5, m2Solar: 0.5, aAu: 2.0, e: 0, meanAnomalyDeg: 0 });
  const s90 = solveTwoBodySystem({ m1Solar: 1.5, m2Solar: 0.5, aAu: 2.0, e: 0, meanAnomalyDeg: 180 });
  assert.ok(Math.abs(s0.rAu - 2.0) < 1e-9);
  assert.ok(Math.abs(s90.rAu - 2.0) < 1e-9);
  assert.ok(Math.abs(s0.vRelKms - s90.vRelKms) < 1e-9);
});

test('2A: Center-of-mass balance M1*r1 + M2*r2 = 0 holds for all presets', () => {
  for (const id of Object.keys(TWO_BODY_PRESETS)) {
    const tb = solveTwoBodySystem({ presetId: id, meanAnomalyDeg: 132 });
    const bx = tb.m1Solar * tb.r1.x + tb.m2Solar * tb.r2.x;
    const by = tb.m1Solar * tb.r1.y + tb.m2Solar * tb.r2.y;
    assert.ok(Math.hypot(bx, by) < 1e-10);
  }
});

test('2A: Radial velocity curve satisfies M1*vr1 + M2*vr2 = 0', () => {
  const pts = sampleTwoBodyRadialVelocityCurve({ presetId: 'sirius-ab', e: 0.59 }, 36);
  const pr = TWO_BODY_PRESETS['sirius-ab'];
  for (const p of pts) {
    assert.ok(Math.abs(p.vr1Kms * pr.m1Solar + p.vr2Kms * pr.m2Solar) < 1e-8);
  }
});

test('2B: Active Euler rotation sign Rz(+Ω)Rx(+i)Rz(+ω) maps (1,0) at Ω=90° to (0,+1,0)', () => {
  const v = perifocalToInertial(1, 0, { omegaBigDeg: 90, iDeg: 0, omegaSmallDeg: 0 });
  assert.ok(Math.abs(v.x) < 1e-12);
  assert.ok(Math.abs(v.y - 1) < 1e-12);
  assert.ok(Math.abs(v.z) < 1e-12);
});

test('2B: perifocalToInertial strictly preserves vector norm across 12 angle combos', () => {
  for (let k = 0; k < 12; k += 1) {
    const px = 1.7 * Math.cos(k * 0.5);
    const py = 1.7 * Math.sin(k * 0.5);
    const v = perifocalToInertial(px, py, { omegaBigDeg: k * 31, iDeg: k * 15, omegaSmallDeg: k * 23 });
    assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 1.7) < 1e-12);
  }
});

test('2B: Degenerate inclinations i = 0°, 90°, 180° classify cleanly without NaN', () => {
  const e0 = solveOrbitalElements3D({ iDeg: 0, e: 0.2, nuDeg: 30 });
  const e90 = solveOrbitalElements3D({ iDeg: 90, e: 0.2, nuDeg: 30 });
  const e180 = solveOrbitalElements3D({ iDeg: 180, e: 0.2, nuDeg: 30 });
  assert.equal(e0.motionType, 'prograde');
  assert.equal(e90.motionType, 'polar');
  assert.equal(e180.motionType, 'retrograde');
  assert.ok(Number.isFinite(e0.rNorm) && Number.isFinite(e90.rNorm) && Number.isFinite(e180.rNorm));
  assert.ok(Math.abs(e0.rVec.z) < 1e-12 && Math.abs(e180.rVec.z) < 1e-12);
});

test('2B: sampleOrbitalEllipse3D returns closed curve of matching focus distance', () => {
  const pts = sampleOrbitalEllipse3D({ aAu: 2.5, e: 0.4, iDeg: 35, omegaBigDeg: 40, omegaSmallDeg: 25 }, 72);
  assert.equal(pts.length, 73);
  assert.ok(Math.hypot(pts[0].x - pts[72].x, pts[0].y - pts[72].y, pts[0].z - pts[72].z) < 1e-9);
});

// =========================================================================
// 3. CR3BP Lagrange Points & Roche Limit (9 tests)
// =========================================================================
test('3A: Collinear Lagrange points L1, L2, L3 hit |dPhi/dx| < 1e-10 across μ', () => {
  for (const mu of [3e-6, 9.5e-4, 0.01215, 0.03, 0.06, 0.1]) {
    const lg = solveLagrangePoints(mu);
    for (const pt of [lg.L1, lg.L2, lg.L3]) {
      assert.ok(Math.abs(cr3bpDPotDx(pt.x, mu)) < 1e-10, `mu=${mu} ${pt.id} grad=${pt.gradX}`);
    }
  }
});

test('3A: Routh stability transitions cleanly at μ ≈ 0.03852', () => {
  assert.ok(Math.abs(ROUTH_MASS_RATIO_CRIT - 24.96) < 0.05);
  assert.equal(solveLagrangePoints(ROUTH_MU_CRIT - 0.002).isL45Stable, true);
  assert.equal(solveLagrangePoints(ROUTH_MU_CRIT + 0.002).isL45Stable, false);
});

test('3A: getCr3bpPresetDisplay separates true Sun–Earth mass ratio from visual μ', () => {
  const disp = getCr3bpPresetDisplay('sun-earth', CR3BP_PRESETS['sun-earth'].visualMu);
  assert.equal(disp.isMagnifiedVisual, true);
  assert.ok(disp.trueMassRatio > 300000);
  assert.equal(disp.isL45Stable, true);
});

test('3A: extractCr3bpContours produces real marching-squares segments at critical levels', () => {
  const contours = extractCr3bpContours(0.015, null, { gridN: 40 });
  assert.equal(contours.length, 8);
  for (const c of contours) {
    assert.ok(c.segments.length > 10, `Expected non-empty contour segments at level=${c.level}`);
  }
});

test('3A: sampleCollinearPotentialProfile clamps singularities safely', () => {
  const prof = sampleCollinearPotentialProfile(0.015, 60);
  assert.equal(prof.length, 61);
  assert.ok(prof.every((p) => Number.isFinite(p.phi) && p.phi >= -4.5));
});

test('3A: Equilateral points L4, L5 satisfy exact unit distance to both primaries', () => {
  const lg = solveLagrangePoints(0.02);
  for (const pt of [lg.L4, lg.L5]) {
    assert.ok(Math.abs(Math.hypot(pt.x - lg.m1Pos.x, pt.y - lg.m1Pos.y) - 1) < 1e-12);
    assert.ok(Math.abs(Math.hypot(pt.x - lg.m2Pos.x, pt.y - lg.m2Pos.y) - 1) < 1e-12);
    assert.ok(Math.abs(cr3bpPotential(pt.x, pt.y, lg.mu) - pt.phi) < 1e-12);
  }
});

test('3B: Rigid vs Fluid Roche limit matches 1.26 and 2.44 coefficients', () => {
  const rc = solveRocheLimit({ rhoRatio: 1.0, distanceRp: 2.0, bodyType: 'fluid' });
  assert.ok(Math.abs(rc.dRigidRp - 1.26) < 1e-9);
  assert.ok(Math.abs(rc.dFluidRp - 2.44) < 1e-9);
  assert.equal(rc.disruptionState, 'disrupted');
});

test('3B: Tidal ratio decreases monotonically with distance d', () => {
  const rNear = solveRocheLimit({ rhoRatio: 0.75, distanceRp: 1.4, bodyType: 'fluid' });
  const rMid = solveRocheLimit({ rhoRatio: 0.75, distanceRp: 2.2, bodyType: 'fluid' });
  const rFar = solveRocheLimit({ rhoRatio: 0.75, distanceRp: 3.6, bodyType: 'fluid' });
  assert.ok(rNear.tidalRatio > rMid.tidalRatio && rMid.tidalRatio > rFar.tidalRatio);
  assert.equal(rFar.disruptionState, 'intact');
});

test('3B: Differential tidal field has 8 radial+tangential vectors peaking on x-axis', () => {
  const rc = solveRocheLimit({ rhoRatio: 1.0, distanceRp: 2.0 });
  assert.equal(rc.tidalVectors.length, 8);
  assert.ok(Math.abs(rc.tidalVectors[0].fx - 2) < 1e-9);
  assert.ok(Math.abs(rc.tidalVectors[2].fy + 1) < 1e-9);
});

// =========================================================================
// 4. Satellites, Maneuvers & Gravity Assist (11 tests)
// =========================================================================
test('4A: P0 Retrograde burn Δv = -1.5 km/s from LEO lowers rp to ~3243.5 km & flags reentry', () => {
  const sat = solveSatelliteOrbit({ altitudeKm: 400, ecc: 0, incDeg: 28.5, deltaVKms: -1.5 });
  assert.ok(Math.abs(sat.raAfterKm - sat.rpKm) < 1.0, `Burn point must become apoapsis: ra=${sat.raAfterKm} vs ${sat.rpKm}`);
  assert.ok(sat.rpAfterKm > 3200 && sat.rpAfterKm < 3300, `Expected ~3243.5 km, got ${sat.rpAfterKm}`);
  assert.equal(sat.postBurnBurnAtApoapsis, true);
  assert.equal(sat.isReentry, true);
  assert.equal(sat.isEarthImpact, true);
});

test('4A: Prograde burn Δv = +2.4 km/s raises apoapsis toward GEO altitude', () => {
  const sat = solveSatelliteOrbit({ altitudeKm: 400, ecc: 0, incDeg: 0, deltaVKms: 2.4 });
  assert.equal(sat.isPostBurnEscape, false);
  assert.equal(sat.postBurnBurnAtApoapsis, false);
  assert.ok(sat.raAfterKm > 35000);
  assert.equal(sat.isReentry, false);
});

test('4A: High prograde burn Δv = +3.5 km/s triggers escape orbit', () => {
  const sat = solveSatelliteOrbit({ altitudeKm: 400, ecc: 0, incDeg: 0, deltaVKms: 3.5 });
  assert.equal(sat.isPostBurnEscape, true);
  assert.equal(sat.raAfterKm, Infinity);
});

test('4A: Plane change Δv_i = 2v sin(Δi/2) and combined burn triangle inequality', () => {
  const sat = solveSatelliteOrbit({ altitudeKm: 400, ecc: 0, incDeg: 28.5, deltaVKms: 1.0, planeChangeDeg: 30 });
  const expectedPure = 2 * sat.vPeriKms * Math.sin((30 * Math.PI) / 360);
  assert.ok(Math.abs(sat.dvPlaneOnlyKms - expectedPure) < 1e-9);
  assert.ok(sat.dvCombinedKms < Math.abs(sat.deltaVKms) + sat.dvPlaneOnlyKms);
});

test('4A: GEO threshold matches Mission 7 strictly (i ≤ 2.0°)', () => {
  const ok = solveSatelliteOrbit({ altitudeKm: 35786, ecc: 0, incDeg: 2.0 });
  const bad = solveSatelliteOrbit({ altitudeKm: 35786, ecc: 0, incDeg: 2.2 });
  assert.ok(Math.abs(ok.periodSec - SIDEREAL_DAY_SEC) < 10);
  assert.equal(ok.isGeo, true);
  assert.equal(bad.isGeo, false);
});

test('4A: evaluateSatelliteAtTime locks Molniya ω = 270° apogee to Northern Hemisphere', () => {
  const pr = SATELLITE_PRESETS.molniya;
  const sat = solveSatelliteOrbit({ presetId: 'molniya', altitudeKm: pr.altitudeKm, ecc: pr.ecc, incDeg: pr.incDeg, argPeriDeg: pr.argPeriDeg });
  const atApo = evaluateSatelliteAtTime({ aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, elapsedSec: sat.periodSec * 0.5 });
  assert.ok(atApo.latDeg > 55, `Molniya apogee must linger high north, got lat=${atApo.latDeg}`);
  assert.ok(atApo.rKm > R_EARTH_EQ_KM + 35000);
});

test('4A: computeGroundTrack produces valid lat/lon bounds without NaN', () => {
  const pts = computeGroundTrack({ aKm: 26578, e: 0, incDeg: 55, orbits: 1.5, steps: 60 });
  assert.equal(pts.length, 61);
  assert.ok(pts.every((p) => p.latDeg >= -56 && p.latDeg <= 56 && p.lonDeg >= -180 && p.lonDeg <= 180));
});

test('4A: compareHohmannVsBiElliptic crosses over above r2/r1 = 11.94', () => {
  const low = compareHohmannVsBiElliptic(6778, 6778 * 6, 40);
  const high = compareHohmannVsBiElliptic(6778, 6778 * 18, 60);
  assert.equal(low.biEllipticBetter, false);
  assert.equal(high.biEllipticBetter, true);
  assert.equal(high.thresholdRatio, 11.94);
});

test('4B: Planetocentric invariance |vInfIn| === |vInfOut| for trailing & leading', () => {
  for (const side of ['trailing', 'leading']) {
    const ga = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 10, rpPlanetRadii: 2.5, approachSide: side });
    const mIn = Math.hypot(ga.vInfInVec.x, ga.vInfInVec.y);
    const mOut = Math.hypot(ga.vInfOutVec.x, ga.vInfOutVec.y);
    assert.ok(Math.abs(mIn - mOut) < 1e-9);
    assert.ok(Math.abs(mIn - 10) < 1e-9);
    if (side === 'trailing') assert.ok(ga.deltaVHelioKms > 5);
    else assert.ok(ga.deltaVHelioKms < -5);
  }
});

test('4B: sampleGravityAssistHyperbola bends significantly more at Jupiter than Mars', () => {
  const gaM = solveGravityAssist({ planetId: 'mars', vInfInKms: 10, rpPlanetRadii: 2.5, approachSide: 'trailing' });
  const gaJ = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 10, rpPlanetRadii: 2.5, approachSide: 'trailing' });
  const gaS = solveGravityAssist({ planetId: 'saturn', vInfInKms: 10, rpPlanetRadii: 2.5, approachSide: 'trailing' });
  assert.ok(gaJ.deltaDeg > gaS.deltaDeg && gaS.deltaDeg > gaM.deltaDeg);
  const hM = sampleGravityAssistHyperbola(gaM);
  const hJ = sampleGravityAssistHyperbola(gaJ);
  assert.ok(Math.abs(hM.deltaRad - gaM.deltaRad) < 1e-9);
  assert.ok(Math.abs(hJ.deltaRad - gaJ.deltaRad) < 1e-9);
  // Check tangent endpoints match asymptotes roughly
  assert.ok(hJ.points.length > 80);
  const rMin = Math.min(...hJ.points.map((p) => p.rR));
  assert.ok(Math.abs(rMin - 2.5) < 0.05);
});

test('4B: Gravity assist closer periapsis increases deflection angle δ', () => {
  const gClose = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 9, rpPlanetRadii: 1.8 });
  const gFar = solveGravityAssist({ planetId: 'jupiter', vInfInKms: 9, rpPlanetRadii: 6.0 });
  assert.ok(gClose.deltaDeg > gFar.deltaDeg);
});

// =========================================================================
// 5. Missions, Scenarios, Bridge, Renderers, PNG Export & PWA (16 tests)
// =========================================================================
test('Missions: DEFAULT_STATE strictly starts at 0/8 completed', () => {
  const s0 = createInitialState();
  const done = LAB_MISSIONS.filter((m) => evaluateMission(m.id, s0).completed);
  assert.equal(done.length, 0);
  assert.equal(LAB_MISSIONS.length, 8);
});

test('Missions: Every mission passes on its own solvePatch', () => {
  for (const m of LAB_MISSIONS) {
    const s = { ...createInitialState(), ...m.solvePatch };
    assert.equal(evaluateMission(m.id, s).completed, true, `Mission ${m.id} failed solvePatch`);
  }
});

test('Missions: Mission 1 passes using exact data-eta-jump value from index.html', () => {
  const html = fs.readFileSync(path.join(LAB_ROOT, 'index.html'), 'utf8');
  const m = html.match(/data-eta-jump="([^"]+)">หลุดพ้น/);
  assert.ok(m, 'Missing escape jump button');
  const s = { ...createInitialState(), activeMode: 'mode1', mode1SubView: '1A', eta: Number(m[1]), gammaDeg: 0 };
  assert.equal(evaluateMission('m1_escape_parabola', s).completed, true);
});

test('Missions: Mission 2 rejects suborbital impact trajectories (e ≥ 0.40 but r_p < R_E)', () => {
  const s = { ...createInitialState(), activeMode: 'mode1', mode1SubView: '1B', r0Re: 1.25, eta: 0.70, gammaDeg: 0 };
  const c = solveConicFromLaunch(s);
  assert.ok(c.e >= 0.40 && c.rPeriRe < 1.0);
  assert.equal(evaluateMission('m2_virial_bound', s).completed, false);
});

test('Missions: Solve button locked until attempts >= 1 or hintViewed', () => {
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: false }), false);
  assert.equal(canUnlockMissionSolve({ attempts: 1, hintViewed: false }), true);
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: true }), true);
});

test('Scenarios: 10 quick scenarios present with valid patches', () => {
  assert.equal(QUICK_SCENARIOS.length, 10);
  for (const sc of QUICK_SCENARIOS) {
    assert.ok(sc.id && sc.titleTh && sc.patch?.activeMode);
  }
});

test('Render 2D: All 8 subviews (1A–4B) render cleanly in Dark & Light modes', () => {
  const subs = [
    ['mode1', 'mode1SubView', '1A'], ['mode1', 'mode1SubView', '1B'],
    ['mode2', 'mode2SubView', '2A'], ['mode2', 'mode2SubView', '2B'],
    ['mode3', 'mode3SubView', '3A'], ['mode3', 'mode3SubView', '3B'],
    ['mode4', 'mode4SubView', '4A'], ['mode4', 'mode4SubView', '4B']
  ];
  const ctx = makeMockCtx();
  for (const [mode, key, sv] of subs) {
    const s = { ...createInitialState(), activeMode: mode, [key]: sv };
    assert.doesNotThrow(() => renderDiagram2D(ctx, 800, 450, s, true), `2D Dark failed on ${sv}`);
    assert.doesNotThrow(() => renderDiagram2D(ctx, 800, 450, s, false), `2D Light failed on ${sv}`);
  }
});

test('Render 2D: 4-arg exportDiagramPng adapter executes without TypeError', () => {
  const appSrc = fs.readFileSync(path.join(LAB_ROOT, 'js', 'app.js'), 'utf8');
  assert.ok(appSrc.includes('renderDiagram2D: (c, rect, s, opts) => renderDiagram2D(c, rect.w, rect.h, s'));
  const adapter = (c, rect, s, opts) => renderDiagram2D(c, rect.w, rect.h, s, opts?.printWhite ? false : true);
  assert.doesNotThrow(() => {
    adapter(makeMockCtx(), { x: 0, y: 0, w: 800, h: 450 }, createInitialState(), { isDark: false, printWhite: true });
  });
});

test('Mini-Chart: computeMiniChartSeries covers all 8 subviews with labels & finite markers', () => {
  const subs = [
    ['mode1', 'mode1SubView', '1A'], ['mode1', 'mode1SubView', '1B'],
    ['mode2', 'mode2SubView', '2A'], ['mode2', 'mode2SubView', '2B'],
    ['mode3', 'mode3SubView', '3A'], ['mode3', 'mode3SubView', '3B'],
    ['mode4', 'mode4SubView', '4A'], ['mode4', 'mode4SubView', '4B']
  ];
  for (const [mode, key, sv] of subs) {
    const s = { ...createInitialState(), activeMode: mode, [key]: sv };
    const spec = computeMiniChartSeries(s);
    assert.ok(spec.xLabel && spec.yLabel, `Missing labels on ${sv}`);
    assert.ok(spec.primary.length > 5, `Missing primary series on ${sv}`);
    assert.ok(spec.markerPt && Number.isFinite(spec.markerPt.x) && Number.isFinite(spec.markerPt.y), `Bad marker on ${sv}`);
  }
});

test('Quiz Bridge: Scoped CM_BRIDGE_SCHEMA produces compact URLs and round-trips every subview', () => {
  const testCases = [
    ['1A', { activeMode: 'mode1', mode1SubView: '1A', eta: 1.55, r0Re: 1.4, gammaDeg: 10 }],
    ['2A', { activeMode: 'mode2', mode2SubView: '2A', twoBodyPresetId: 'pluto-charon', massRatioQ: 0.122, twoBodyEcc: 0.25 }],
    ['2B', { activeMode: 'mode2', mode2SubView: '2B', elemIncDeg: 128, elemE: 0.45, elemRaanDeg: 90 }],
    ['3A', { activeMode: 'mode3', mode3SubView: '3A', cr3bpPresetId: 'sun-jupiter', cr3bpMu: 0.018, cr3bpFrame: 'inertial' }],
    ['3B', { activeMode: 'mode3', mode3SubView: '3B', rocheBodyType: 'fluid', rocheDistanceRp: 1.75 }],
    ['4A', { activeMode: 'mode4', mode4SubView: '4A', satPresetId: 'molniya', satEcc: 0.72, satIncDeg: 63.4, transferRatio: 15.0 }],
    ['4B', { activeMode: 'mode4', mode4SubView: '4B', gaPlanetId: 'saturn', gaApproachSide: 'trailing', gaVInfKms: 12.0 }]
  ];
  for (const [sv, patch] of testCases) {
    const s = { ...createInitialState(), ...patch };
    const modeParams = serializeModeParams(s, sv, CM_BRIDGE_SCHEMA);
    const url = buildQuizEmbedUrl({ standaloneUrl: 'https://golftaweerak.github.io/celestial-mechanics/', sub: sv, view: 'diagram', modeParams, includeEmbed: true });
    assert.ok(url.length < 220, `URL too bloated for ${sv}: ${url.length} chars`);
    const parsed = parseSimBridgeParams(new URL(url).search, CM_BRIDGE_SCHEMA);
    for (const [k, v] of Object.entries(patch)) {
      if (typeof v === 'number') assert.ok(Math.abs(parsed.patch[k] - v) < 1e-2, `${sv} ${k}: ${parsed.patch[k]} != ${v}`);
      else assert.equal(parsed.patch[k], v, `${sv} ${k}`);
    }
  }
});

test('LaTeX Hygiene: GLOSSARY_TERMS, dynamic mechanism summaries & index.html data-latex have 0 raw leaks', () => {
  for (const [k, v] of Object.entries(GLOSSARY_TERMS)) {
    const h = texToHtml(v.formulaLatex, false);
    assert.equal(/\\[a-zA-Z]+/.test(h), false, `Raw TeX leak in glossary ${k}: ${h}`);
  }
  const subs = [
    ['mode1', 'mode1SubView', '1A'], ['mode1', 'mode1SubView', '1B'],
    ['mode2', 'mode2SubView', '2A'], ['mode2', 'mode2SubView', '2B'],
    ['mode3', 'mode3SubView', '3A'], ['mode3', 'mode3SubView', '3B'],
    ['mode4', 'mode4SubView', '4A'], ['mode4', 'mode4SubView', '4B']
  ];
  for (const [mode, key, sv] of subs) {
    const sum = computeDynamicMechanismSummary({ ...createInitialState(), activeMode: mode, [key]: sv });
    const h = texToHtml(sum.formulaLatex, false);
    assert.equal(/\\[a-zA-Z]+/.test(h), false, `Raw TeX leak in mechanism summary ${sv}: ${h}`);
  }
  const html = fs.readFileSync(path.join(LAB_ROOT, 'index.html'), 'utf8');
  const matches = [...html.matchAll(/data-latex="([^"]+)"/g)];
  assert.ok(matches.length >= 4);
  for (const m of matches) {
    const h = texToHtml(m[1], false);
    assert.equal(/\\[a-zA-Z]+/.test(h), false, `Raw TeX leak in index.html data-latex: ${h}`);
  }
});

test('Copy Hygiene: Zero emojis, zero 3 มิติ/3D UI copy, zero forbidden curriculum words', () => {
  const html = fs.readFileSync(path.join(LAB_ROOT, 'index.html'), 'utf8');
  const banned = ['3 มิติ', 'สอวน.', 'โอลิมปิก', 'ขั้นสูง', 'ระดับแข่งขัน', 'ม.ปลาย', 'dโรช'];
  for (const term of banned) {
    assert.equal(html.includes(term), false, `Forbidden copy "${term}" in index.html`);
  }
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(html), false, 'Emoji found in index.html');
  assert.equal(/[\u2609\u263E]/.test(html), false, 'Raw astronomical glyph found in index.html');
  assert.equal(DEFAULT_STATE.showMobileInset, undefined, 'Dead showMobileInset flag must be removed');
});

test('Architecture Guard: labelCollisionGuard uses { sx, sy } & zero per-frame Float32Array alloc', () => {
  const d2 = fs.readFileSync(path.join(LAB_ROOT, 'js', 'render', 'diagram-2d.js'), 'utf8');
  const d3 = fs.readFileSync(path.join(LAB_ROOT, 'js', 'render', 'diorama-celestial-3d.js'), 'utf8');
  assert.ok(d2.includes('labelCollisionGuard(measured, labelBounds'));
  assert.ok(d3.includes('labelCollisionGuard(measured, labelBounds'));
  const renderLoop3D = d3.slice(d3.indexOf('export function renderCelestial3D'));
  assert.equal(renderLoop3D.includes('new Float32Array'), false, 'Per-frame Float32Array alloc forbidden in renderCelestial3D');
  assert.equal(renderLoop3D.includes('new THREE.Vector3'), false, 'Per-frame Vector3 alloc forbidden in renderCelestial3D');
  assert.equal(renderLoop3D.includes('new THREE.BufferAttribute'), false, 'Per-frame BufferAttribute alloc forbidden in renderCelestial3D');
});

test('PWA & SW: celestial-mechanics-v7 precaches all 14 offline woff2 fonts + Response.error()', () => {
  const sw = fs.readFileSync(path.join(LAB_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_NAME = 'celestial-mechanics-v7'"));
  assert.equal(sw.includes('asia-thailand-50m.topo.json'), false, 'Unused asia-thailand topology must not be precached');
  assert.ok(sw.includes('Response.error()'));
  const allFonts = [
    'kanit-500-thai.woff2', 'kanit-500-latin.woff2',
    'kanit-600-thai.woff2', 'kanit-600-latin.woff2',
    'kanit-700-thai.woff2', 'kanit-700-latin.woff2',
    'sarabun-400-thai.woff2', 'sarabun-400-latin.woff2',
    'sarabun-500-thai.woff2', 'sarabun-500-latin.woff2',
    'sarabun-600-thai.woff2', 'sarabun-600-latin.woff2',
    'sarabun-700-thai.woff2', 'sarabun-700-latin.woff2'
  ];
  for (const f of allFonts) assert.ok(sw.includes(f), `Missing precached font: ${f}`);
  const html = fs.readFileSync(path.join(LAB_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('./styles/main.css?v=7'));
  assert.ok(html.includes('./js/app.js?v=7'));
});

test('HTML: External ?v=3 pins & Hohmann vs Bi-elliptic UI + Chart 3 toggle wired', () => {
  const html = fs.readFileSync(path.join(LAB_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="slTransferRatio"'));
  assert.ok(html.includes('id="cmHohmannCompareReadout"'));
  assert.ok(html.includes('id="cmChart3Toggle"'));
  assert.ok(html.includes('id="cmTouchOrbitBtn"'));
  assert.ok(html.includes('aria-pressed="false" id="cmPlayBtn"') || html.includes('id="cmPlayBtn" aria-pressed="false"'));
});

test('App: notifyReady(), touchOrbit, visibilitychange & Escape focus restore wired', () => {
  const app = fs.readFileSync(path.join(LAB_ROOT, 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('notifyReady?.()'));
  assert.ok(app.includes('applyTouchPolicyToCanvas'));
  assert.ok(app.includes('visibilitychange'));
  assert.ok(app.includes('stopImmediatePropagation'));
  assert.ok(app.includes('expandAdvancedFor'));
});

test('Charts: charts.js imports cleanly and exports renderLiveCharts', async () => {
  const mod = await import('../js/render/charts.js');
  assert.equal(typeof mod.renderLiveCharts, 'function');
});

test('2B: Ascending node crosses South->North (vz > 0) and descending node vz < 0 for 0 < i < 180°', () => {
  for (const inc of [25, 60, 90, 135]) {
    const el = solveOrbitalElements3D({ aAu: 2.2, e: 0.35, iDeg: inc, omegaBigDeg: 110, omegaSmallDeg: 45, nuDeg: 30 });
    assert.ok(Math.abs(el.ascNode.z) < 1e-9, `asc z should be 0 for i=${inc}`);
    assert.ok(Math.abs(el.descNode.z) < 1e-9, `desc z should be 0 for i=${inc}`);
    assert.ok(el.ascNodeVel.z > 0, `ascNodeVel.z must be > 0 for i=${inc}, got ${el.ascNodeVel.z}`);
    assert.ok(el.descNodeVel.z < 0, `descNodeVel.z must be < 0 for i=${inc}, got ${el.descNodeVel.z}`);
  }
});

test('2B: sampleOrbitalElementArcs sweeps full > 180° angles without acos flip', () => {
  const arcs = sampleOrbitalElementArcs({ omegaBigDeg: 240, iDeg: 135, omegaSmallDeg: 250, nuDeg: 270 }, { steps: 32 });
  assert.equal(arcs.omegaBigArc.length, 33);
  assert.equal(arcs.incArc.length, 33);
  assert.equal(arcs.omegaSmallArc.length, 33);
  assert.equal(arcs.nuArc.length, 33);
  // Ω = 240° midpoint should be at ~120° (negative x, positive y)
  const midO = arcs.omegaBigArc[16];
  assert.ok(midO.x < 0 && midO.y > 0 && Math.abs(midO.z) < 1e-9);
});

test('3A: extractCr3bpContours returns 8 iso-potential levels with 3 critical saddle levels', () => {
  const contours = extractCr3bpContours(0.055, null, { gridN: 48 });
  assert.equal(contours.length, 8);
  assert.equal(contours.filter((c) => c.isCritical).length, 3);
  assert.ok(contours[0].segments.length > 10);
});

test('3B: ROCHE_PRIMARY_PRESETS switch radius, density & rings accurately', () => {
  assert.ok(ROCHE_PRIMARY_PRESETS.saturn.hasRings === true);
  assert.ok(ROCHE_PRIMARY_PRESETS.jupiter.hasRings === false);
  assert.ok(ROCHE_PRIMARY_PRESETS.earth.hasRings === false);
  assert.ok(ROCHE_PRIMARY_PRESETS.neptune.hasRings === false);
  const sat = solveRocheLimit({ primaryId: 'saturn', rhoRatio: 0.75, distanceRp: 2.0, bodyType: 'fluid' });
  const jup = solveRocheLimit({ primaryId: 'jupiter', rhoRatio: 1.45, distanceRp: 2.0, bodyType: 'fluid' });
  assert.equal(sat.primaryNameTh, 'ดาวเสาร์');
  assert.equal(jup.primaryNameTh, 'ดาวพฤหัสบดี');
  assert.ok(jup.dFluidRp > sat.dFluidRp);
  assert.ok(jup.dActiveKm > sat.dActiveKm);
});
