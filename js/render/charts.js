/**
 * Celestial Mechanics Lab — Mode 5 Synchronized Analytical Charts (4 Dual-Axis Charts)
 * Uses share/physics-charts-core.js with numeric ticks, >= 10% headroom & live marker dots.
 */

import { prepChartCanvas, getChartPalette, drawChartFrame, drawSeriesCurve } from '../../share/physics-charts-core.js?v=13';
import { solveConicFromLaunch, sampleEffectivePotentialCurve } from '../core/physics-conics-energy.js?v=1';
import { solveTwoBodySystem, sampleTwoBodyRadialVelocityCurve } from '../core/physics-twobody-elements.js?v=1';
import { solveLagrangePoints, sampleCollinearPotentialProfile, solveRocheLimit } from '../core/physics-lagrange-roche.js?v=1';
import { MU_EARTH_KM3_S2, R_EARTH_EQ_KM, solveSatelliteOrbit } from '../core/physics-maneuvers-satellites.js?v=1';

const THAI_FONT = "'Sarabun', 'Kanit', 'Noto Sans Thai', sans-serif";

function drawRightYAxis(ctx, frame, { ticks, color, title }) {
  ctx.save();
  ctx.font = `600 9.5px ${THAI_FONT}`;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const rx = frame.pad.l + frame.pw;
  for (const t of ticks) {
    const py = frame.toY(t.yVal);
    ctx.beginPath(); ctx.moveTo(rx, py); ctx.lineTo(rx + 4, py); ctx.stroke();
    ctx.fillText(t.label, rx + 6, py);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(title, rx + 40, frame.pad.t - 4);
  ctx.restore();
}

export function renderLiveCharts(state, isDark = true) {
  const pal = getChartPalette(isDark);

  // Chart 1: Effective Potential U_eff(r) & Specific Energy ε
  const c1 = prepChartCanvas('cmChartPotential', 280, 195);
  if (c1) {
    const { ctx, w, h } = c1;
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const pot = sampleEffectivePotentialCurve({
      hKm2S: conic.hKm2S,
      epsKm2S2: conic.specEnergyKm2S2,
      rMinRe: 0.65,
      rMaxRe: 5.0,
      steps: 110
    });
    const yMin = Math.min(-75, pot.uMinKm2S2 * 1.25);
    const yMax = Math.max(30, conic.specEnergyKm2S2 + 20);
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 44, r: 22, t: 22, b: 32 },
      xMin: 0.65, xMax: 5.0, yMin, yMax,
      xLabel: 'ระยะ r (Rₑ)', yLabel: 'km²/s²',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => String(Math.round(v)),
      pal
    });
    drawSeriesCurve(
      ctx,
      frame,
      pot.curve.map((p) => ({ x: p.rRe, y: Math.max(yMin, Math.min(yMax, p.uEffKm2S2)) })),
      { color: pal.es, lineWidth: 2.3 }
    );
    drawSeriesCurve(
      ctx,
      frame,
      [{ x: 0.65, y: conic.specEnergyKm2S2 }, { x: 5.0, y: conic.specEnergyKm2S2 }],
      { color: conic.isBound ? pal.ek : pal.ep, lineWidth: 1.8, dashed: true, markerPt: pot.rPeriRe ? { x: Math.min(5.0, Math.max(0.65, pot.rPeriRe)), y: conic.specEnergyKm2S2 } : undefined }
    );
    if (pot.rApoRe && pot.rApoRe <= 5.0) {
      const rx = frame.toX(pot.rApoRe);
      const ry = frame.toY(conic.specEnergyKm2S2);
      ctx.fillStyle = pal.ek;
      ctx.beginPath(); ctx.arc(rx, ry, 4.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Chart 2: Two-Body Radial Velocities v_r1(t), v_r2(t) & Separation r(t) (right Y-axis)
  const c2 = prepChartCanvas('cmChartTwoBody', 280, 195);
  if (c2) {
    const { ctx, w, h } = c2;
    const pts = sampleTwoBodyRadialVelocityCurve({
      m1Solar: 1.0,
      m2Solar: state.massRatioQ,
      aAu: 2.0,
      e: state.twoBodyEcc,
      incDeg: 60
    }, 80);
    const cur = solveTwoBodySystem({
      m1Solar: 1.0,
      m2Solar: state.massRatioQ,
      aAu: 2.0,
      e: state.twoBodyEcc,
      meanAnomalyDeg: state.twoBodyMeanDeg,
      incDeg: 60
    });
    const maxV = Math.max(12, ...pts.map((p) => Math.max(Math.abs(p.vr1Kms), Math.abs(p.vr2Kms)))) * 1.18;
    const rMax = Math.max(3.0, ...pts.map((p) => p.rAu)) * 1.12;
    const rToY = (r) => -maxV + (r / rMax) * (2 * maxV);
    const phaseNow = ((state.twoBodyMeanDeg % 360) + 360) % 360;

    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 42, r: 44, t: 22, b: 32 },
      xMin: 0, xMax: 360, yMin: -maxV, yMax: maxV,
      xLabel: 'เฟสวงโคจร (°)', yLabel: 'vr (km/s)',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => `${Math.round(v)}°`,
      yFormat: (v) => String(Math.round(v)),
      pal
    });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr1Kms })), { color: pal.es, lineWidth: 2.2, markerPt: { x: phaseNow, y: cur.vr1Kms } });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr2Kms })), { color: pal.ep, lineWidth: 1.8, markerPt: { x: phaseNow, y: cur.vr2Kms } });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: rToY(p.rAu) })), { color: pal.ek, lineWidth: 1.5, dashed: true });
    drawRightYAxis(ctx, frame, {
      ticks: [
        { yVal: rToY(0), label: '0' },
        { yVal: rToY(rMax * 0.5), label: (rMax * 0.5).toFixed(1) },
        { yVal: rToY(rMax), label: rMax.toFixed(1) }
      ],
      color: pal.ek,
      title: 'r (AU)'
    });
  }

  // Chart 3: Collinear Roche Potential Phi_eff(x) & Tidal-to-Self-Gravity Ratio (right Y-axis)
  const c3 = prepChartCanvas('cmChartLagrange', 280, 195);
  if (c3) {
    const { ctx, w, h } = c3;
    const prof = sampleCollinearPotentialProfile(state.cr3bpMu, 120);
    const lg = solveLagrangePoints(state.cr3bpMu);
    const rc = solveRocheLimit({ rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
    const tidalToY = (ratio) => -4.5 + Math.min(1, ratio / 4.0) * 3.3;
    const tPts = [];
    for (let i = 0; i <= 60; i += 1) {
      const x = -1.6 + (i / 60) * 3.2;
      // Map x in [-1.6, 1.6] linearly onto Roche distance d in [1.2, 4.4] R_M
      const dMap = 1.2 + ((x + 1.6) / 3.2) * 3.2;
      const tRatio = Math.pow(rc.dActiveRp / dMap, 3);
      tPts.push({ x, y: tidalToY(tRatio) });
    }
    const curX = Math.max(-1.6, Math.min(1.6, -1.6 + ((rc.distanceRp - 1.2) / 3.2) * 3.2));
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 42, r: 44, t: 22, b: 32 },
      xMin: -1.6, xMax: 1.6, yMin: -4.5, yMax: -1.0,
      xLabel: 'แกน x/a', yLabel: 'Φeff',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => v.toFixed(1),
      pal
    });
    drawSeriesCurve(ctx, frame, prof.map((p) => ({ x: p.x, y: p.phi })), { color: pal.es, lineWidth: 2.2, markerPt: { x: lg.L1.x, y: Math.max(-4.5, lg.L1.phi) } });
    drawSeriesCurve(ctx, frame, tPts, { color: pal.ep, lineWidth: 1.6, dashed: true, markerPt: { x: curX, y: tidalToY(rc.tidalRatio) } });
    // Mark L2 & L3
    [lg.L2, lg.L3].forEach((pt) => {
      const px = frame.toX(pt.x);
      const py = frame.toY(Math.max(-4.5, pt.phi));
      ctx.fillStyle = pal.p;
      ctx.beginPath(); ctx.arc(px, py, 3.8, 0, Math.PI * 2); ctx.fill();
    });
    drawRightYAxis(ctx, frame, {
      ticks: [
        { yVal: tidalToY(0), label: '0×' },
        { yVal: tidalToY(1.0), label: '1×' },
        { yVal: tidalToY(4.0), label: '4×' }
      ],
      color: pal.ep,
      title: 'ไทดัล'
    });
  }

  // Chart 4: Satellite Orbital Speed v(h) (left Y) & Period P(h) (right Y, marking LEO/GPS/GEO)
  const c4 = prepChartCanvas('cmChartSatellites', 280, 195);
  if (c4) {
    const { ctx, w, h } = c4;
    const ptsV = [];
    const ptsP = [];
    const maxP = 32;
    const pToY = (pHr) => (pHr / maxP) * 9.0;
    for (let i = 0; i <= 64; i += 1) {
      const altKm = 200 + (i / 64) * 41800;
      const rKm = R_EARTH_EQ_KM + altKm;
      const vKms = Math.sqrt(MU_EARTH_KM3_S2 / rKm);
      const pHr = (2 * Math.PI * Math.sqrt((rKm * rKm * rKm) / MU_EARTH_KM3_S2)) / 3600;
      ptsV.push({ x: altKm / 1000, y: vKms });
      ptsP.push({ x: altKm / 1000, y: pToY(pHr) });
    }
    const cur = solveSatelliteOrbit({ altitudeKm: state.satAltitudeKm, ecc: 0, incDeg: 0 });
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 42, r: 44, t: 22, b: 32 },
      xMin: 0, xMax: 42, yMin: 0, yMax: 9.2,
      xLabel: 'ความสูง h (พัน km)', yLabel: 'v (km/s)',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => v.toFixed(1),
      pal
    });
    drawSeriesCurve(ctx, frame, ptsV, { color: pal.ek, lineWidth: 2.3, markerPt: { x: state.satAltitudeKm / 1000, y: cur.vCircKms } });
    drawSeriesCurve(ctx, frame, ptsP, { color: pal.ep, lineWidth: 1.8, dashed: true, markerPt: { x: state.satAltitudeKm / 1000, y: pToY(Math.min(maxP, cur.periodHr)) } });
    drawRightYAxis(ctx, frame, {
      ticks: [
        { yVal: pToY(0), label: '0' },
        { yVal: pToY(12), label: '12' },
        { yVal: pToY(23.93), label: 'GEO' }
      ],
      color: pal.ep,
      title: 'P (ชม.)'
    });
  }
}
