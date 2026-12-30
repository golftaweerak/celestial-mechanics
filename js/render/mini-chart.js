/**
 * Celestial Mechanics Lab — Corner Mini-Chart Renderer
 * Uses share/physics-charts-core.js with crisp numeric ticks and live marker dots.
 */

import { prepChartCanvas, getChartPalette, drawChartFrame, drawSeriesCurve } from '../../share/physics-charts-core.js?v=13';
import { solveConicFromLaunch, sampleEffectivePotentialCurve } from '../core/physics-conics-energy.js?v=1';
import { sampleTwoBodyRadialVelocityCurve, solveTwoBodySystem } from '../core/physics-twobody-elements.js?v=1';
import { sampleCollinearPotentialProfile, solveLagrangePoints } from '../core/physics-lagrange-roche.js?v=1';
import { solveSatelliteOrbit, MU_EARTH_KM3_S2, R_EARTH_EQ_KM } from '../core/physics-maneuvers-satellites.js?v=1';
import { getActiveParamSubview } from '../core/scenarios.js?v=1';

export function renderMiniChart(canvas, state, isDark = true) {
  if (!canvas) return;
  const targetId = canvas.id || 'cmMiniChartCanvas';
  const c = prepChartCanvas(targetId, 260, 128);
  if (!c) return;
  const { ctx, w, h } = c;
  const pal = getChartPalette(isDark);
  const sub = getActiveParamSubview(state);

  if (sub === '1A' || sub === '1B') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const pot = sampleEffectivePotentialCurve({ hKm2S: conic.hKm2S, epsKm2S2: conic.specEnergyKm2S2, rMinRe: 0.7, rMaxRe: 4.5, steps: 60 });
    const yMin = Math.min(-70, pot.uMinKm2S2 * 1.2);
    const yMax = Math.max(25, conic.specEnergyKm2S2 + 12);
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 34, r: 14, t: 14, b: 24 },
      xMin: 0.7, xMax: 4.5, yMin, yMax,
      xLabel: '', yLabel: 'U', xTicks: 3, yTicks: 3,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => String(Math.round(v)),
      pal
    });
    drawSeriesCurve(ctx, frame, pot.curve.map((p) => ({ x: p.rRe, y: Math.max(yMin, Math.min(yMax, p.uEffKm2S2)) })), { color: pal.es, lineWidth: 1.8 });
    drawSeriesCurve(ctx, frame, [{ x: 0.7, y: conic.specEnergyKm2S2 }, { x: 4.5, y: conic.specEnergyKm2S2 }], { color: conic.isBound ? pal.ek : pal.ep, lineWidth: 1.4, dashed: true });
    return;
  }

  if (sub === '2A' || sub === '2B') {
    const pts = sampleTwoBodyRadialVelocityCurve({ m1Solar: 1.0, m2Solar: state.massRatioQ, aAu: 2.0, e: state.twoBodyEcc, incDeg: 60 }, 48);
    const cur = solveTwoBodySystem({ m1Solar: 1.0, m2Solar: state.massRatioQ, aAu: 2.0, e: state.twoBodyEcc, meanAnomalyDeg: state.twoBodyMeanDeg, incDeg: 60 });
    const maxV = Math.max(12, ...pts.map((p) => Math.max(Math.abs(p.vr1Kms), Math.abs(p.vr2Kms)))) * 1.15;
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 34, r: 14, t: 14, b: 24 },
      xMin: 0, xMax: 360, yMin: -maxV, yMax: maxV,
      xLabel: '', yLabel: 'vr', xTicks: 3, yTicks: 3,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => String(Math.round(v)),
      pal
    });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr1Kms })), { color: pal.es, lineWidth: 1.7, markerPt: { x: state.twoBodyMeanDeg % 360, y: cur.vr1Kms } });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr2Kms })), { color: pal.ep, lineWidth: 1.5, dashed: true });
    return;
  }

  if (sub === '3A' || sub === '3B') {
    const prof = sampleCollinearPotentialProfile(state.cr3bpMu, 80);
    const lg = solveLagrangePoints(state.cr3bpMu);
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 34, r: 14, t: 14, b: 24 },
      xMin: -1.6, xMax: 1.6, yMin: -4.5, yMax: -1.2,
      xLabel: '', yLabel: 'Φ', xTicks: 3, yTicks: 3,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => v.toFixed(1),
      pal
    });
    drawSeriesCurve(ctx, frame, prof.map((p) => ({ x: p.x, y: p.phi })), { color: pal.es, lineWidth: 1.8, markerPt: { x: lg.L1.x, y: Math.max(-4.5, lg.L1.phi) } });
    return;
  }

  // Mode 4A/4B: Satellite orbital speed vs altitude
  const pts = [];
  for (let i = 0; i <= 40; i += 1) {
    const alt = 200 + (i / 40) * 40000;
    const v = Math.sqrt(MU_EARTH_KM3_S2 / (R_EARTH_EQ_KM + alt));
    pts.push({ x: alt / 1000, y: v });
  }
  const cur = solveSatelliteOrbit({ altitudeKm: state.satAltitudeKm, ecc: 0, incDeg: 0 });
  const frame = drawChartFrame(ctx, w, h, {
    pad: { l: 34, r: 14, t: 14, b: 24 },
    xMin: 0, xMax: 42, yMin: 2.0, yMax: 8.8,
    xLabel: '', yLabel: 'v', xTicks: 3, yTicks: 3,
    xFormat: (v) => String(Math.round(v)),
    yFormat: (v) => v.toFixed(1),
    pal
  });
  drawSeriesCurve(ctx, frame, pts, { color: pal.ek, lineWidth: 1.9, markerPt: { x: state.satAltitudeKm / 1000, y: cur.vCircKms } });
}
