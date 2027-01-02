/**
 * Celestial Mechanics Lab — 4 Dual-Axis Analytical Charts (v2)
 * Clean physically separated domains:
 *  - Chart 1: Effective Potential U_eff(r) & Specific Energy ε (h = const, r = 1 RE wall)
 *  - Chart 2: Two-Body Radial Velocities vr1, vr2 & Separation r (true preset physical scale)
 *  - Chart 3: Separated CR3BP Φ_eff(x/a) vs Roche Tidal Ratio (d_Roche/d)³ (never conflating X-axes!)
 *  - Chart 4: Circular Satellite Speed v(h) & Period P(h) (explicit e = 0 note + LEO/GPS/GEO markers)
 */

import { prepChartCanvas, getChartPalette, drawChartFrame, drawSeriesCurve } from '../../share/physics-charts-core.js?v=13';
import { solveConicFromLaunch, sampleEffectivePotentialCurve } from '../core/physics-conics-energy.js?v=6';
import { sampleTwoBodyRadialVelocityCurve, solveTwoBodySystem } from '../core/physics-twobody-elements.js?v=6';
import { sampleCollinearPotentialProfile, solveLagrangePoints, solveRocheLimit } from '../core/physics-lagrange-roche.js?v=6';
import { solveSatelliteOrbit, MU_EARTH_KM3_S2, R_EARTH_EQ_KM } from '../core/physics-maneuvers-satellites.js?v=6';

function getCmSeriesColors(isDark) {
  return isDark
    ? { cyan: '#38bdf8', emerald: '#34d399', amber: '#fbbf24', orange: '#fb923c', violet: '#c084fc', rose: '#fb7185' }
    : { cyan: '#0369a1', emerald: '#047857', amber: '#b45309', orange: '#c2410c', violet: '#6d28d9', rose: '#be123c' };
}

function drawRightYAxis(ctx, frame, { ticks = [], color = '#fbbf24', title = '' } = {}) {
  const x = frame.pad.l + frame.pw;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, frame.pad.t);
  ctx.lineTo(x, frame.pad.t + frame.ph);
  ctx.stroke();

  ctx.font = "700 10.5px 'Sarabun', 'Kanit', sans-serif";
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const tk of ticks) {
    const py = frame.toY(tk.yVal);
    ctx.beginPath();
    ctx.moveTo(x, py);
    ctx.lineTo(x + 4, py);
    ctx.stroke();
    ctx.fillText(tk.label, x + 6, py);
  }
  if (title) {
    ctx.font = "700 11px 'Sarabun', 'Kanit', sans-serif";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(title, x + frame.pad.r - 4, frame.pad.t - 6);
  }
  ctx.restore();
}

export function renderLiveCharts(state, isDark = true) {
  const pal = getChartPalette(isDark);
  const sc = getCmSeriesColors(isDark);

  // Chart 1: Effective Potential U_eff(r) & Specific Energy ε (h = const)
  const c1 = prepChartCanvas('cmChartPotential', 280, 195);
  if (c1) {
    const { ctx, w, h } = c1;
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const pot = sampleEffectivePotentialCurve({ hKm2S: conic.hKm2S, epsKm2S2: conic.specEnergyKm2S2, rMinRe: 0.65, rMaxRe: 5.0, steps: 90 });
    const yMin = Math.min(-75, pot.uMinKm2S2 * 1.25);
    const yMax = Math.max(30, conic.specEnergyKm2S2 + 16);
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 46, r: 16, t: 24, b: 34 },
      xMin: 0.65, xMax: 5.0, yMin, yMax,
      xLabel: 'r / Rₑ (h คงที่)', yLabel: 'km²/s²',
      xTicks: 5, yTicks: 4,
      xFormat: (v) => v.toFixed(1),
      yFormat: (v) => String(Math.round(v)),
      pal: { ...pal, ink: sc.cyan }
    });
    const x1 = frame.toX(1.0);
    ctx.save();
    ctx.strokeStyle = sc.orange;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(x1, frame.toY(yMax)); ctx.lineTo(x1, frame.toY(yMin)); ctx.stroke();
    ctx.restore();

    drawSeriesCurve(ctx, frame, pot.curve.map((p) => ({ x: p.rRe, y: Math.max(yMin, Math.min(yMax, p.uEffKm2S2)) })), { color: sc.cyan, lineWidth: 2.3 });
    const eCol = sc.amber;
    drawSeriesCurve(ctx, frame, [{ x: 0.65, y: conic.specEnergyKm2S2 }, { x: 5.0, y: conic.specEnergyKm2S2 }], {
      color: eCol, lineWidth: 2.0, dashed: true,
      markerPt: pot.rPeriRe && pot.rPeriRe >= 0.65 && pot.rPeriRe <= 5.0 ? { x: pot.rPeriRe, y: conic.specEnergyKm2S2 } : null
    });
    if (pot.rApoRe && pot.rApoRe >= 0.65 && pot.rApoRe <= 5.0) {
      ctx.fillStyle = eCol;
      ctx.beginPath(); ctx.arc(frame.toX(pot.rApoRe), frame.toY(conic.specEnergyKm2S2), 4.0, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Chart 2: Two-Body Radial Velocities vr1, vr2 & Separation r (true preset physical scale!)
  const c2 = prepChartCanvas('cmChartTwoBody', 280, 195);
  if (c2) {
    const { ctx, w, h } = c2;
    const tbParams = { presetId: state.twoBodyPresetId, q: state.massRatioQ, e: state.twoBodyEcc, incDeg: 60 };
    const pts = sampleTwoBodyRadialVelocityCurve(tbParams, 72);
    const cur = solveTwoBodySystem({ ...tbParams, meanAnomalyDeg: state.twoBodyMeanDeg });
    const maxV = Math.max(0.5, ...pts.map((p) => Math.max(Math.abs(p.vr1Kms), Math.abs(p.vr2Kms)))) * 1.18;
    const rMax = Math.max(0.5, ...pts.map((p) => p.rDisplay)) * 1.18;
    const rToY = (r) => -maxV + (r / rMax) * (2 * maxV);
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 46, r: 48, t: 24, b: 34 },
      xMin: 0, xMax: 360, yMin: -maxV, yMax: maxV,
      xLabel: 'มุมเฉลี่ย M (°)', yLabel: 'vᵣ (km/s)',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => (maxV < 5 ? v.toFixed(2) : v.toFixed(1)),
      pal: { ...pal, ink: sc.cyan }
    });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr1Kms })), { color: sc.cyan, lineWidth: 2.2, markerPt: { x: state.twoBodyMeanDeg % 360, y: cur.vr1Kms } });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: p.vr2Kms })), { color: sc.emerald, lineWidth: 2.0 });
    drawSeriesCurve(ctx, frame, pts.map((p) => ({ x: p.phaseDeg, y: rToY(p.rDisplay) })), { color: sc.amber, lineWidth: 1.7, dashed: true });
    drawRightYAxis(ctx, frame, {
      ticks: [
        { yVal: rToY(0), label: '0' },
        { yVal: rToY(rMax * 0.5), label: (rMax * 0.5).toFixed(rMax < 10 ? 1 : 0) },
        { yVal: rToY(rMax), label: rMax.toFixed(rMax < 10 ? 1 : 0) }
      ],
      color: sc.amber,
      title: `r (${cur.distanceUnitTh})`
    });
  }

  // Chart 3: Strictly separated physical X-axes ('3A' CR3BP vs '3B' Roche Tidal Ratio)
  const c3 = prepChartCanvas('cmChartLagrange', 280, 195);
  if (c3) {
    const { ctx, w, h } = c3;
    const isRoche = state.chart3Sub === '3B';
    if (!isRoche) {
      const prof = sampleCollinearPotentialProfile(state.cr3bpMu, 120);
      const lg = solveLagrangePoints(state.cr3bpMu);
      const frame = drawChartFrame(ctx, w, h, {
        pad: { l: 46, r: 18, t: 24, b: 34 },
        xMin: -1.6, xMax: 1.6, yMin: -4.5, yMax: -1.0,
        xLabel: 'แกน x/a (CR3BP)', yLabel: 'Φₑff',
        xTicks: 4, yTicks: 4,
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => v.toFixed(1),
        pal: { ...pal, ink: sc.cyan }
      });
      drawSeriesCurve(ctx, frame, prof.map((p) => ({ x: p.x, y: p.phi })), { color: sc.cyan, lineWidth: 2.3, markerPt: { x: lg.L1.x, y: Math.max(-4.5, lg.L1.phi) } });
      drawSeriesCurve(ctx, frame, [{ x: -1.6, y: lg.L1.phi }, { x: 1.6, y: lg.L1.phi }], { color: sc.violet, lineWidth: 1.6, dashed: true });
      [lg.L2, lg.L3].forEach((pt) => {
        ctx.fillStyle = sc.violet;
        ctx.beginPath(); ctx.arc(frame.toX(pt.x), frame.toY(Math.max(-4.5, pt.phi)), 4.0, 0, Math.PI * 2); ctx.fill();
      });
    } else {
      const rc = solveRocheLimit({ primaryId: state.rochePrimaryId, rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
      const pts = [];
      for (let i = 0; i <= 70; i += 1) {
        const d = 1.2 + (i / 70) * 3.2;
        pts.push({ x: d, y: Math.min(4.2, Math.pow(rc.dActiveRp / d, 3)) });
      }
      const frame = drawChartFrame(ctx, w, h, {
        pad: { l: 46, r: 18, t: 24, b: 34 },
        xMin: 1.2, xMax: 4.4, yMin: 0, yMax: 4.4,
        xLabel: 'ระยะห่าง d / R', yLabel: 'ไทดัล / ยึดตัว',
        xTicks: 4, yTicks: 4,
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => `${v.toFixed(1)}×`,
        pal: { ...pal, ink: sc.cyan }
      });
      drawSeriesCurve(ctx, frame, [{ x: 1.2, y: 1 }, { x: 4.4, y: 1 }], { color: sc.emerald, lineWidth: 1.4, dashed: true });
      drawSeriesCurve(ctx, frame, pts, { color: sc.cyan, lineWidth: 2.3, markerPt: { x: Math.min(4.4, Math.max(1.2, rc.distanceRp)), y: Math.min(4.2, rc.tidalRatio) } });
      for (const [val, col] of [[rc.dRigidRp, sc.emerald], [rc.dFluidRp, sc.violet]]) {
        if (val >= 1.2 && val <= 4.4) {
          ctx.save();
          ctx.strokeStyle = col;
          ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(frame.toX(val), frame.toY(0)); ctx.lineTo(frame.toX(val), frame.toY(4.4)); ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  // Chart 4: Circular Satellite Speed v(h) & Period P(h) (explicit e = 0 reference + LEO/GPS/GEO)
  const c4 = prepChartCanvas('cmChartSatellites', 280, 195);
  if (c4) {
    const { ctx, w, h } = c4;
    const ptsV = [];
    const ptsP = [];
    for (let i = 0; i <= 80; i += 1) {
      const alt = 200 + (i / 80) * 40000;
      const r = R_EARTH_EQ_KM + alt;
      const v = Math.sqrt(MU_EARTH_KM3_S2 / r);
      const pHr = (2 * Math.PI * Math.sqrt((r * r * r) / MU_EARTH_KM3_S2)) / 3600;
      ptsV.push({ x: alt / 1000, y: v });
      ptsP.push({ x: alt / 1000, y: pHr });
    }
    const pToY = (pHr) => 2.0 + Math.min(1, pHr / 30) * 6.8;
    const curCirc = solveSatelliteOrbit({ altitudeKm: state.satAltitudeKm, ecc: 0, incDeg: 0 });
    const frame = drawChartFrame(ctx, w, h, {
      pad: { l: 44, r: 46, t: 24, b: 34 },
      xMin: 0, xMax: 42, yMin: 2.0, yMax: 8.8,
      xLabel: 'ความสูง h (พัน km, e=0)', yLabel: 'v (km/s)',
      xTicks: 4, yTicks: 4,
      xFormat: (v) => String(Math.round(v)),
      yFormat: (v) => v.toFixed(1),
      pal: { ...pal, ink: sc.amber }
    });
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.34)' : 'rgba(71,85,105,0.34)';
    for (const [altK, lbl] of [[0.4, 'LEO'], [20.2, 'GPS'], [35.786, 'GEO']]) {
      const px = frame.toX(altK);
      ctx.beginPath(); ctx.moveTo(px, frame.toY(2.0)); ctx.lineTo(px, frame.toY(8.8)); ctx.stroke();
      ctx.font = "700 9px 'Sarabun', 'Kanit', sans-serif";
      ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
      ctx.textAlign = altK < 2 ? 'left' : 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(lbl, px + (altK < 2 ? 2 : 0), frame.toY(8.8) + 2);
    }
    ctx.restore();

    drawSeriesCurve(ctx, frame, ptsV, { color: sc.amber, lineWidth: 2.3, markerPt: { x: state.satAltitudeKm / 1000, y: curCirc.vCircKms } });
    drawSeriesCurve(ctx, frame, ptsP.map((p) => ({ x: p.x, y: pToY(p.y) })), { color: sc.violet, lineWidth: 1.9, dashed: true, markerPt: { x: state.satAltitudeKm / 1000, y: pToY(curCirc.periodHr) } });
    drawRightYAxis(ctx, frame, {
      ticks: [
        { yVal: pToY(0), label: '0' },
        { yVal: pToY(15), label: '15' },
        { yVal: pToY(23.93), label: '23.9' },
        { yVal: pToY(30), label: '30' }
      ],
      color: sc.violet,
      title: 'P (ชม.)'
    });
  }
}
