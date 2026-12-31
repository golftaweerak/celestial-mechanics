/**
 * Celestial Mechanics Lab — Contextual Corner Mini-Chart Renderer (v2)
 * Exports pure computeMiniChartSeries(state) covering all 8 sub-views (1A–4B)
 * with Thai axis labels, units, and live marker dots.
 */

import { prepChartCanvas, getChartPalette, drawChartFrame, drawSeriesCurve } from '../../share/physics-charts-core.js?v=13';
import { solveConicFromLaunch, sampleEffectivePotentialCurve, computeRadialOscillationAtPhase } from '../core/physics-conics-energy.js?v=5';
import { sampleTwoBodyRadialVelocityCurve, solveTwoBodySystem, solveOrbitalElements3D } from '../core/physics-twobody-elements.js?v=5';
import { sampleCollinearPotentialProfile, solveLagrangePoints, solveRocheLimit } from '../core/physics-lagrange-roche.js?v=5';
import { solveSatelliteOrbit, solveGravityAssist, MU_EARTH_KM3_S2, R_EARTH_EQ_KM } from '../core/physics-maneuvers-satellites.js?v=5';
import { getActiveParamSubview } from '../core/scenarios.js?v=5';

export function computeMiniChartSeries(state) {
  const sub = getActiveParamSubview(state);

  if (sub === '1A' || sub === '1B') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const pot = sampleEffectivePotentialCurve({ hKm2S: conic.hKm2S, epsKm2S2: conic.specEnergyKm2S2, rMinRe: 0.7, rMaxRe: 4.5, steps: 60 });
    const osc = computeRadialOscillationAtPhase(conic, state.orbPhaseRad || 0);
    const yMin = Math.min(-70, pot.uMinKm2S2 * 1.2);
    const yMax = Math.max(25, conic.specEnergyKm2S2 + 12);
    const clampR = Math.max(0.7, Math.min(4.5, osc.rRe));
    return {
      sub,
      xMin: 0.7, xMax: 4.5, yMin, yMax,
      xLabel: 'r / Rₑ', yLabel: 'Ueff (km²/s²)',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => String(Math.round(v)),
      primary: pot.curve.map((p) => ({ x: p.rRe, y: Math.max(yMin, Math.min(yMax, p.uEffKm2S2)) })),
      secondary: [{ x: 0.7, y: conic.specEnergyKm2S2 }, { x: 4.5, y: conic.specEnergyKm2S2 }],
      markerPt: { x: clampR, y: Math.max(yMin, Math.min(yMax, conic.specEnergyKm2S2)) },
      secondaryDashed: true,
      useEnergyColor: conic.isClosedBoundOrbit ? 'ek' : 'ep'
    };
  }

  if (sub === '2A') {
    const p = { presetId: state.twoBodyPresetId, q: state.massRatioQ, e: state.twoBodyEcc, incDeg: 60 };
    const pts = sampleTwoBodyRadialVelocityCurve(p, 48);
    const cur = solveTwoBodySystem({ ...p, meanAnomalyDeg: state.twoBodyMeanDeg });
    const maxV = Math.max(0.5, ...pts.map((pt) => Math.max(Math.abs(pt.vr1Kms), Math.abs(pt.vr2Kms)))) * 1.18;
    return {
      sub,
      xMin: 0, xMax: 360, yMin: -maxV, yMax: maxV,
      xLabel: 'M (°)', yLabel: 'vr (km/s)',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => (maxV < 5 ? v.toFixed(1) : String(Math.round(v))),
      primary: pts.map((pt) => ({ x: pt.phaseDeg, y: pt.vr1Kms })),
      secondary: pts.map((pt) => ({ x: pt.phaseDeg, y: pt.vr2Kms })),
      markerPt: { x: ((state.twoBodyMeanDeg % 360) + 360) % 360, y: cur.vr1Kms },
      secondaryDashed: true
    };
  }

  if (sub === '2B') {
    const pts = [];
    for (let i = 0; i <= 48; i += 1) {
      const nu = (i / 48) * 360;
      const el = solveOrbitalElements3D({ aAu: state.elemA, e: state.elemE, iDeg: state.elemIncDeg, omegaBigDeg: state.elemRaanDeg, omegaSmallDeg: state.elemArgpDeg, nuDeg: nu });
      pts.push({ x: nu, y: el.rAu });
    }
    const cur = solveOrbitalElements3D({ aAu: state.elemA, e: state.elemE, iDeg: state.elemIncDeg, omegaBigDeg: state.elemRaanDeg, omegaSmallDeg: state.elemArgpDeg, nuDeg: state.elemNuDeg });
    const rMax = Math.max(...pts.map((pt) => pt.y)) * 1.12;
    const rMin = Math.max(0, Math.min(...pts.map((pt) => pt.y)) * 0.88);
    return {
      sub,
      xMin: 0, xMax: 360, yMin: rMin, yMax: rMax,
      xLabel: 'ν (°)', yLabel: 'r (AU)',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => v.toFixed(1),
      primary: pts,
      secondary: null,
      markerPt: { x: ((state.elemNuDeg % 360) + 360) % 360, y: cur.rAu }
    };
  }

  if (sub === '3A') {
    const prof = sampleCollinearPotentialProfile(state.cr3bpMu, 80);
    const lg = solveLagrangePoints(state.cr3bpMu);
    return {
      sub,
      xMin: -1.6, xMax: 1.6, yMin: -4.5, yMax: -1.2,
      xLabel: 'x/a', yLabel: 'Φeff',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => v.toFixed(1),
      primary: prof.map((p) => ({ x: p.x, y: p.phi })),
      secondary: null,
      markerPt: { x: lg.L1.x, y: Math.max(-4.5, lg.L1.phi) }
    };
  }

  if (sub === '3B') {
    const rc = solveRocheLimit({ rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
    const pts = [];
    for (let i = 0; i <= 40; i += 1) {
      const d = 1.2 + (i / 40) * 3.0;
      pts.push({ x: d, y: Math.min(4.0, Math.pow(rc.dActiveRp / d, 3)) });
    }
    return {
      sub,
      xMin: 1.2, xMax: 4.2, yMin: 0, yMax: 4.2,
      xLabel: 'd / R', yLabel: 'ไทดัล (×)',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => `${v.toFixed(0)}×`,
      primary: pts,
      secondary: [{ x: 1.2, y: 1.0 }, { x: 4.2, y: 1.0 }],
      secondaryDashed: true,
      markerPt: { x: Math.max(1.2, Math.min(4.2, rc.distanceRp)), y: Math.min(4.0, rc.tidalRatio) }
    };
  }

  if (sub === '4A') {
    const pts = [];
    for (let i = 0; i <= 40; i += 1) {
      const alt = 200 + (i / 40) * 40000;
      const v = Math.sqrt(MU_EARTH_KM3_S2 / (R_EARTH_EQ_KM + alt));
      pts.push({ x: alt / 1000, y: v });
    }
    const cur = solveSatelliteOrbit({ altitudeKm: state.satAltitudeKm, ecc: 0, incDeg: 0 });
    return {
      sub,
      xMin: 0, xMax: 42, yMin: 2.0, yMax: 8.8,
      xLabel: 'h (พัน km)', yLabel: 'v (km/s)',
      xTicks: 3, yTicks: 3,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => v.toFixed(1),
      primary: pts,
      secondary: null,
      markerPt: { x: state.satAltitudeKm / 1000, y: cur.vCircKms }
    };
  }

  // 4B: Gravity Assist ΔV vs rp
  const pts = [];
  for (let i = 0; i <= 32; i += 1) {
    const rp = 1.4 + (i / 32) * 6.6;
    const g = solveGravityAssist({ planetId: state.gaPlanetId, vInfInKms: state.gaVInfKms, rpPlanetRadii: rp, approachSide: state.gaApproachSide });
    pts.push({ x: rp, y: g.deltaVHelioKms });
  }
  const curGa = solveGravityAssist({ planetId: state.gaPlanetId, vInfInKms: state.gaVInfKms, rpPlanetRadii: state.gaRpRadii, approachSide: state.gaApproachSide });
  const vals = pts.map((p) => p.y);
  const lo = Math.min(-1, ...vals) * 1.15;
  const hi = Math.max(1, ...vals) * 1.15;
  return {
    sub: '4B',
    xMin: 1.4, xMax: 8.0, yMin: lo, yMax: hi,
    xLabel: 'rp (R)', yLabel: 'ΔV (km/s)',
    xTicks: 3, yTicks: 3,
    xFormat: (v) => v.toFixed(1),
    yFormat: (v) => v.toFixed(1),
    primary: pts,
    secondary: [{ x: 1.4, y: 0 }, { x: 8.0, y: 0 }],
    secondaryDashed: true,
    markerPt: { x: state.gaRpRadii, y: curGa.deltaVHelioKms }
  };
}

export function renderMiniChart(canvas, state, isDark = true) {
  if (!canvas) return;
  const targetId = canvas.id || 'cmMiniChartCanvas';
  const c = prepChartCanvas(targetId, 260, 128);
  if (!c) return;
  const { ctx, w, h } = c;
  const pal = getChartPalette(isDark);
  const pCol = isDark ? '#38bdf8' : '#0369a1';
  const sCol = isDark ? '#34d399' : '#047857';
  const eCol = isDark ? '#fbbf24' : '#b45309';
  const spec = computeMiniChartSeries(state);
  const frame = drawChartFrame(ctx, w, h, {
    pad: { l: 42, r: 12, t: 24, b: 28 },
    xMin: spec.xMin, xMax: spec.xMax, yMin: spec.yMin, yMax: spec.yMax,
    xLabel: spec.xLabel, yLabel: spec.yLabel,
    xTicks: spec.xTicks, yTicks: spec.yTicks,
    xFormat: spec.xFormat, yFormat: spec.yFormat,
    pal: { ...pal, ink: pCol }
  });
  drawSeriesCurve(ctx, frame, spec.primary, { color: pCol, lineWidth: 1.9, markerPt: spec.secondary ? null : spec.markerPt });
  if (spec.secondary) {
    const secCol = spec.useEnergyColor === 'ek' ? eCol : sCol;
    drawSeriesCurve(ctx, frame, spec.secondary, { color: secCol, lineWidth: 1.5, dashed: Boolean(spec.secondaryDashed), markerPt: spec.markerPt });
  }
}
