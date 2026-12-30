/**
 * Celestial Mechanics Lab — Exact 2D Diagram Renderer (0 WebGL contexts)
 * Strict 3D = 2D mathematical parity across sub-views 1A–4B.
 * Zero Pill-Badges (drawCleanLabel + labelCollisionGuard), opaque insets reported as kind:'hud'.
 */

import {
  solveConicFromLaunch,
  sampleConicTrajectory,
  evaluateConicAtTrueAnomaly,
  sampleEffectivePotentialCurve,
  computeRadialOscillationAtPhase,
  DEG2RAD
} from '../core/physics-conics-energy.js?v=1';
import {
  TWO_BODY_PRESETS,
  solveTwoBodySystem,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D,
  perifocalToInertial
} from '../core/physics-twobody-elements.js?v=1';
import {
  CR3BP_PRESETS,
  cr3bpPotential,
  solveLagrangePoints,
  solveRocheLimit
} from '../core/physics-lagrange-roche.js?v=1';
import {
  SATELLITE_PRESETS,
  solveSatelliteOrbit,
  computeGroundTrack,
  solveGravityAssist
} from '../core/physics-maneuvers-satellites.js?v=1';
import {
  drawCleanLabel,
  getCleanLabelColors,
  labelCollisionGuard,
  measureCleanLabel
} from '../../share/canvas-labels.js?v=13';
import { getActiveParamSubview } from '../core/scenarios.js?v=1';

const FONT_FAMILY = "'Sarabun', 'Kanit', 'Noto Sans Thai', sans-serif";

export function resetCmOverlayRects() {
  if (typeof window !== 'undefined') window.__ggCanvasOverlayRects = [];
}

export function recordCmOverlayRect(rect) {
  if (typeof window === 'undefined' || !rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return;
  if (!Array.isArray(window.__ggCanvasOverlayRects)) window.__ggCanvasOverlayRects = [];
  if (window.__ggCanvasOverlayRects.length >= 160) return;
  window.__ggCanvasOverlayRects.push({
    kind: rect.kind || 'label',
    text: String(rect.text || '').slice(0, 40),
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.round(rect.w || 0),
    h: Math.round(rect.h || 0),
    priority: rect.priority ?? 1,
    isVectorLabel: Boolean(rect.isVectorLabel),
    ownerBounds: rect.ownerBounds || null
  });
}

export function filterLabelsOutsideRects(items, avoidRects = []) {
  if (!avoidRects || avoidRects.length === 0) return items;
  return items.filter((it) => {
    const bw = it.w || 64;
    const bh = it.h || 18;
    const lx = it.x - bw * 0.5;
    const ly = it.y - bh * 0.5;
    for (const r of avoidRects) {
      if (lx < r.x + r.w + 4 && lx + bw > r.x - 4 && ly < r.y + r.h + 4 && ly + bh > r.y - 4) {
        return false;
      }
    }
    return true;
  });
}

export function getPalette(isDark) {
  return isDark
    ? {
        bgTop: '#040918',
        bgBot: '#09152d',
        ink: '#e2e8f0',
        muted: 'rgba(148, 163, 184, 0.85)',
        accent: '#7dd3fc',
        accentStrong: '#38bdf8',
        sun: '#fde047',
        orbit: 'rgba(148, 163, 184, 0.34)',
        orbitActive: '#38bdf8',
        green: '#34d399',
        amber: '#fbbf24',
        rose: '#fb7185',
        violet: '#a78bfa',
        earth: '#2563eb',
        cardBg: '#070e20',
        cardBorder: 'rgba(125, 211, 252, 0.34)',
        halo: '#050b1ad9',
        starAlpha: 0.52
      }
    : {
        bgTop: '#eef4fb',
        bgBot: '#dce8f6',
        ink: '#0f172a',
        muted: 'rgba(51, 65, 85, 0.86)',
        accent: '#075985',
        accentStrong: '#0369a1',
        sun: '#d97706',
        orbit: 'rgba(71, 85, 105, 0.32)',
        orbitActive: '#0369a1',
        green: '#047857',
        amber: '#b45309',
        rose: '#be123c',
        violet: '#6d28d9',
        earth: '#1d4ed8',
        cardBg: '#ffffff',
        cardBorder: 'rgba(7, 89, 133, 0.28)',
        halo: '#f8fafce6',
        starAlpha: 0
      };
}

export function drawBackdrop(ctx, w, h, isDark) {
  const pal = getPalette(isDark);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, pal.bgTop);
  g.addColorStop(1, pal.bgBot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  if (pal.starAlpha > 0) {
    ctx.save();
    for (let i = 0; i < 68; i += 1) {
      const sx = ((i * 197.3 + 41) % 997) / 997 * w;
      const sy = ((i * 313.7 + 19) % 991) / 991 * h;
      const sr = (i % 7 === 0) ? 1.55 : (i % 3 === 0 ? 1.15 : 0.78);
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.22 + (i % 5) * 0.11).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function drawArrow2D(ctx, x1, y1, x2, y2, color, lineWidth = 2.0, headLen = 8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(ang - 0.36), y2 - headLen * Math.sin(ang - 0.36));
  ctx.lineTo(x2 - headLen * Math.cos(ang + 0.36), y2 - headLen * Math.sin(ang + 0.36));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawLabeledList(ctx, items, w, h, state, isDark) {
  if (!state.layers?.showLabels || !items.length) return;
  const c = getCleanLabelColors(isDark);
  const avoid = state._hudAvoidRects || [];
  const measured = items.map((it) => {
    const m = measureCleanLabel(ctx, it.text, { fontSize: it.fontSize || 12, fontWeight: it.fontWeight || 600 });
    return {
      ...it,
      w: m.w,
      h: m.h,
      color: it.color || (it.tier === 'secondary' ? c.secondary : c.primary),
      font: `${it.fontWeight || 600} ${it.fontSize || 12}px ${FONT_FAMILY}`
    };
  });
  const outside = filterLabelsOutsideRects(measured, avoid);
  const safe = labelCollisionGuard(outside, {
    bounds: { x: 10, y: 58, w: Math.max(120, w - 20), h: Math.max(120, h - 122) },
    avoidRects: avoid
  });
  const labelBounds = { minX: 12, maxX: Math.max(132, w - 12), minY: 62, maxY: Math.max(132, h - 68) };
  for (const lb of safe) {
    if (lb.anchorX !== undefined && lb.anchorY !== undefined && Math.hypot(lb.x - lb.anchorX, lb.y - lb.anchorY) > 16) {
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.38)' : 'rgba(71,85,105,0.34)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lb.anchorX, lb.anchorY);
      ctx.lineTo(lb.x, lb.y);
      ctx.stroke();
      ctx.restore();
    }
    drawCleanLabel(ctx, lb.text, lb.x, lb.y, labelBounds, {
      isDark,
      color: lb.color,
      haloColor: isDark ? '#050b1ad9' : '#f8fafce6',
      fontSize: lb.fontSize || 12,
      weight: lb.fontWeight || 600,
      family: FONT_FAMILY,
      align: 'center'
    });
    recordCmOverlayRect({
      kind: 'label',
      text: lb.text,
      x: lb.x - lb.w * 0.5,
      y: lb.y - lb.h * 0.5,
      w: lb.w,
      h: lb.h,
      priority: lb.priority ?? 1
    });
  }
}

export function drawVirialInset(ctx, w, h, conic, isDark) {
  const pal = getPalette(isDark);
  const boxW = Math.min(200, Math.max(146, w * 0.24));
  const boxH = 112;
  const bx = w - boxW - 14;
  const by = 68;
  if (w < 430) return;

  ctx.save();
  ctx.fillStyle = pal.cardBg;
  ctx.strokeStyle = pal.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 11px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(conic.isBound ? 'ทฤษฎีบทวิเรียล (ค่าเฉลี่ย)' : 'พลังงานวงโคจรเปิด', bx + 10, by + 8);

  const zeroY = by + 56;
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx + 12, zeroY);
  ctx.lineTo(bx + boxW - 12, zeroY);
  ctx.stroke();

  const maxAbs = Math.max(10, Math.abs(conic.virialAvgU || 0), Math.abs(conic.virialAvgK || 0), Math.abs(conic.specEnergyKm2S2 || 0));
  const scale = 34 / maxAbs;
  const bars = [
    { lbl: '⟨K⟩', val: conic.virialAvgK, col: pal.green },
    { lbl: '⟨U⟩', val: conic.virialAvgU, col: pal.rose },
    { lbl: 'E', val: conic.specEnergyKm2S2, col: pal.accentStrong }
  ];
  const barW = Math.min(34, (boxW - 44) / 3);
  bars.forEach((b, idx) => {
    const cx = bx + 20 + idx * ((boxW - 40) / 3) + barW * 0.5;
    const bh = Math.min(34, Math.abs(b.val) * scale);
    ctx.fillStyle = b.col;
    if (b.val >= 0) ctx.fillRect(cx - barW * 0.38, zeroY - bh, barW * 0.76, bh);
    else ctx.fillRect(cx - barW * 0.38, zeroY, barW * 0.76, bh);
    ctx.font = `600 10px ${FONT_FAMILY}`;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(b.lbl, cx, by + boxH - 18);
  });
  ctx.restore();

  recordCmOverlayRect({ kind: 'hud', text: 'Virial', x: bx, y: by, w: boxW, h: boxH, priority: 10 });
}

export function drawGroundTrackInset(ctx, w, h, sat, trackPts, curFrac, isDark) {
  const pal = getPalette(isDark);
  const boxW = Math.min(224, Math.max(150, w * 0.25));
  const boxH = Math.round(boxW * 0.54) + 22;
  const bx = w - boxW - 14;
  const by = 68;
  if (w < 430) return;

  ctx.save();
  ctx.fillStyle = pal.cardBg;
  ctx.strokeStyle = pal.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 10.5px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(sat.isGeo ? 'รอยโคจรบนโลก (ค้างฟ้า GEO)' : 'รอยโคจรบนพื้นผิวโลก (Ground Track)', bx + 9, by + 6);

  const mx = bx + 8;
  const my = by + 22;
  const mw = boxW - 16;
  const mh = boxH - 30;
  ctx.fillStyle = isDark ? '#0b1e3b' : '#dbeafe';
  ctx.fillRect(mx, my, mw, mh);

  // Graticule lines
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.18)' : 'rgba(7,89,133,0.16)';
  ctx.lineWidth = 0.7;
  for (let lat = -60; lat <= 60; lat += 30) {
    const py = my + ((90 - lat) / 180) * mh;
    ctx.beginPath(); ctx.moveTo(mx, py); ctx.lineTo(mx + mw, py); ctx.stroke();
  }
  for (let lon = -120; lon <= 120; lon += 60) {
    const px = mx + ((lon + 180) / 360) * mw;
    ctx.beginPath(); ctx.moveTo(px, my); ctx.lineTo(px, my + mh); ctx.stroke();
  }
  // Equator
  ctx.strokeStyle = isDark ? 'rgba(125,211,252,0.45)' : 'rgba(7,89,133,0.45)';
  ctx.beginPath(); ctx.moveTo(mx, my + mh * 0.5); ctx.lineTo(mx + mw, my + mh * 0.5); ctx.stroke();

  // Track polyline (break on antimeridian wrap)
  ctx.strokeStyle = sat.isGeo ? pal.amber : pal.accentStrong;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < trackPts.length; i += 1) {
    const p = trackPts[i];
    const px = mx + ((p.lonDeg + 180) / 360) * mw;
    const py = my + ((90 - p.latDeg) / 180) * mh;
    if (i === 0 || Math.abs(p.lonDeg - trackPts[i - 1].lonDeg) > 160) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const curIdx = Math.min(trackPts.length - 1, Math.max(0, Math.round((curFrac % 1) * (trackPts.length - 1))));
  const cp = trackPts[curIdx];
  if (cp) {
    const cx = mx + ((cp.lonDeg + 180) / 360) * mw;
    const cy = my + ((90 - cp.latDeg) / 180) * mh;
    ctx.fillStyle = pal.rose;
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
  recordCmOverlayRect({ kind: 'hud', text: 'GroundTrack', x: bx, y: by, w: boxW, h: boxH, priority: 10 });
}

export function drawGravityAssistInset(ctx, w, h, ga, isDark) {
  const pal = getPalette(isDark);
  const boxW = Math.min(228, Math.max(156, w * 0.25));
  const boxH = 162;
  const bx = w - boxW - 14;
  const by = 68;
  if (w < 430) return;

  ctx.save();
  ctx.fillStyle = pal.cardBg;
  ctx.strokeStyle = pal.cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 10.5px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('สามเหลี่ยมความเร็ว (กรอบดวงอาทิตย์)', bx + 9, by + 7);

  ctx.font = `600 9.5px ${FONT_FAMILY}`;
  ctx.fillStyle = ga.deltaVHelioKms >= 0 ? pal.green : pal.rose;
  ctx.fillText(`ΔV = ${ga.deltaVHelioKms >= 0 ? '+' : ''}${ga.deltaVHelioKms.toFixed(2)} km/s`, bx + 10, by + 24);

  // Strict inner plot box preventing vectors from crossing title or footer
  const plotLeft = bx + 16;
  const plotRight = bx + boxW - 16;
  const plotTop = by + 44;
  const plotBot = by + boxH - 28;
  const pxMax = Math.max(ga.vPlanetVec.x, ga.vPlanetVec.x + ga.vInfInVec.x, ga.vPlanetVec.x + ga.vInfOutVec.x, 1);
  const pxMin = Math.min(0, ga.vPlanetVec.x + ga.vInfInVec.x, ga.vPlanetVec.x + ga.vInfOutVec.x);
  const pyMax = Math.max(0, ga.vInfInVec.y, ga.vInfOutVec.y);
  const pyMin = Math.min(0, ga.vInfInVec.y, ga.vInfOutVec.y);
  const spanX = Math.max(10, pxMax - pxMin);
  const spanY = Math.max(10, pyMax - pyMin);
  const scale = Math.min((plotRight - plotLeft) / spanX, (plotBot - plotTop) / spanY) * 0.90;
  const ox = plotLeft + (0 - pxMin) * scale + ((plotRight - plotLeft) - spanX * scale) * 0.5;
  const oy = plotBot - (0 - pyMin) * scale - ((plotBot - plotTop) - spanY * scale) * 0.5;

  const pxTip = ox + ga.vPlanetVec.x * scale;
  const pyTip = oy;
  const inEndX = pxTip + ga.vInfInVec.x * scale;
  const inEndY = pyTip - ga.vInfInVec.y * scale;
  const outEndX = pxTip + ga.vInfOutVec.x * scale;
  const outEndY = pyTip - ga.vInfOutVec.y * scale;

  drawArrow2D(ctx, ox, oy, pxTip, pyTip, pal.amber, 2.2, 6);
  drawArrow2D(ctx, pxTip, pyTip, inEndX, inEndY, pal.muted, 1.5, 5);
  drawArrow2D(ctx, pxTip, pyTip, outEndX, outEndY, pal.violet, 1.7, 5);
  drawArrow2D(ctx, ox, oy, outEndX, outEndY, ga.deltaVHelioKms >= 0 ? pal.green : pal.rose, 2.2, 6);

  ctx.font = `600 9.5px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.muted;
  ctx.textBaseline = 'bottom';
  ctx.fillText(`Vp ${ga.vPlanetKms.toFixed(1)} | Vout ${ga.vHelioOutKms.toFixed(1)} km/s`, bx + 10, by + boxH - 8);
  ctx.restore();

  recordCmOverlayRect({ kind: 'hud', text: 'FlybyTriangle', x: bx, y: by, w: boxW, h: boxH, priority: 10 });
}

function renderMode1A(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
  const { points, impacted } = sampleConicTrajectory(conic, { steps: 180, maxRe: 6.2 });
  const cx = w * 0.48;
  const cy = h * 0.54;
  const maxExtRe = conic.isBound && Number.isFinite(conic.rApoRe)
    ? Math.max(2.6, Math.min(5.2, conic.rApoRe * 1.15))
    : 4.5;
  const pxPerRe = Math.min(w * 0.36, h * 0.37) / maxExtRe;
  const toX = (xRe) => cx + xRe * pxPerRe;
  const toY = (yRe) => cy - yRe * pxPerRe;

  // Faint radial rings
  ctx.save();
  ctx.strokeStyle = pal.orbit;
  ctx.setLineDash([4, 4]);
  for (const rRing of [2, 3, 4]) {
    if (rRing * pxPerRe > Math.min(w, h) * 0.5) continue;
    ctx.beginPath(); ctx.arc(cx, cy, rRing * pxPerRe, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();

  // Earth disk
  const earthR = Math.max(20, pxPerRe);
  const eg = ctx.createRadialGradient(cx - earthR * 0.3, cy - earthR * 0.3, earthR * 0.1, cx, cy, earthR);
  eg.addColorStop(0, isDark ? '#38bdf8' : '#60a5fa');
  eg.addColorStop(0.65, isDark ? '#1d4ed8' : '#2563eb');
  eg.addColorStop(1, isDark ? '#0f172a' : '#1e3a8a');
  ctx.fillStyle = eg;
  ctx.beginPath(); ctx.arc(cx, cy, earthR, 0, Math.PI * 2); ctx.fill();

  // Launch peak marker
  const lx = toX(0);
  const ly = toY(conic.r0Re);
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy - earthR); ctx.lineTo(lx, ly); ctx.stroke();

  // Trajectory curve
  const trajColor = conic.regime === 'hyperbolic' ? pal.rose
    : conic.regime === 'parabolic' ? pal.amber
      : conic.regime === 'suborbital-impact' ? '#f97316'
        : pal.accentStrong;
  ctx.save();
  ctx.strokeStyle = trajColor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  points.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(toX(p.xRe), toY(p.yRe));
    else ctx.lineTo(toX(p.xRe), toY(p.yRe));
  });
  ctx.stroke();
  ctx.restore();

  // Moving projectile
  const pIdx = Math.min(points.length - 1, Math.floor(((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1 * (points.length - 1)));
  const cur = points[pIdx] || points[0];
  if (cur) {
    const px = toX(cur.xRe);
    const py = toY(cur.yRe);
    if (state.layers?.showVectors) {
      drawArrow2D(ctx, px, py, px + cur.vxUnit * 44, py - cur.vyUnit * 44, pal.green, 2.2, 8);
      const gr = Math.hypot(cur.xRe, cur.yRe) || 1;
      drawArrow2D(ctx, px, py, px - (cur.xRe / gr) * 32, py + (cur.yRe / gr) * 32, pal.rose, 2.0, 7);
    }
    ctx.fillStyle = pal.sun;
    ctx.beginPath(); ctx.arc(px, py, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  const labels = [
    { text: 'โลก', x: cx, y: cy + earthR + 14, anchorX: cx, anchorY: cy + earthR, priority: 2 },
    { text: 'จุดปล่อย', x: lx - 38, y: ly - 12, anchorX: lx, anchorY: ly, tier: 'secondary', fontSize: 11 },
    { text: `${conic.regimeTh} (e = ${conic.e.toFixed(2)})`, x: cx, y: Math.max(76, toY(conic.r0Re) - 36), color: trajColor, fontWeight: 700, priority: 3 }
  ];
  if (impacted && points.length > 0) {
    const last = points[points.length - 1];
    const rAng = Math.atan2(last.yRe, last.xRe);
    labels.push({
      text: 'จุดตก',
      x: toX(last.xRe) + Math.cos(rAng) * 28,
      y: toY(last.yRe) - Math.sin(rAng) * 22,
      anchorX: toX(last.xRe),
      anchorY: toY(last.yRe),
      color: '#ea580c',
      fontSize: 11
    });
  }
  drawLabeledList(ctx, labels, w, h, state, isDark);
}

function renderMode1B(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
  const pot = sampleEffectivePotentialCurve({
    hKm2S: conic.hKm2S,
    epsKm2S2: conic.specEnergyKm2S2,
    rMinRe: 0.65,
    rMaxRe: 5.0,
    steps: 140
  });
  const osc = computeRadialOscillationAtPhase(conic, state.orbPhaseRad);

  const left = Math.max(54, w * 0.12);
  const right = w - (w > 540 ? 236 : 24);
  const top = w < 520 ? 116 : 88;
  const bot = h - (w < 520 ? 128 : 102);
  const pw = Math.max(180, right - left);
  const ph = Math.max(140, bot - top);
  const yMin = Math.min(-75, pot.uMinKm2S2 * 1.25);
  const yMax = Math.max(30, conic.specEnergyKm2S2 + 18);
  const toX = (r) => left + ((r - 0.65) / (5.0 - 0.65)) * pw;
  const toY = (u) => top + ((yMax - Math.max(yMin, Math.min(yMax, u))) / (yMax - yMin)) * ph;

  // Axes
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(left, top); ctx.lineTo(left, bot); ctx.lineTo(right, bot);
  ctx.stroke();

  // Zero line
  const zY = toY(0);
  ctx.save();
  ctx.strokeStyle = pal.orbit;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(left, zY); ctx.lineTo(right, zY); ctx.stroke();
  ctx.restore();

  // Potential curve
  ctx.strokeStyle = pal.accentStrong;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  pot.curve.forEach((pt, idx) => {
    const px = toX(pt.rRe);
    const py = toY(pt.uEffKm2S2);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Energy line
  const eY = toY(conic.specEnergyKm2S2);
  ctx.save();
  ctx.strokeStyle = conic.isBound ? pal.green : pal.rose;
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 4]);
  ctx.beginPath(); ctx.moveTo(left, eY); ctx.lineTo(right, eY); ctx.stroke();
  ctx.restore();

  // Live bead oscillating on E line & corresponding U_eff point
  const bx = toX(Math.min(5.0, Math.max(0.65, osc.rRe)));
  const byU = toY(osc.uEffKm2S2);
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(bx, eY); ctx.lineTo(bx, byU); ctx.stroke();
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(bx, eY, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pal.accentStrong;
  ctx.beginPath(); ctx.arc(bx, byU, 4.5, 0, Math.PI * 2); ctx.fill();

  const labels = [
    { text: 'r / Rₑ', x: right - 24, y: bot + 18, tier: 'secondary', fontSize: 11 },
    { text: 'Ueff(r)', x: left + 36, y: top - 12, color: pal.accentStrong, fontSize: 11.5 },
    { text: `ε = ${conic.specEnergyKm2S2.toFixed(1)}`, x: right - 54, y: eY - 14, color: conic.isBound ? pal.green : pal.rose, fontSize: 11 }
  ];
  if (pot.rPeriRe && pot.rPeriRe >= 0.65 && pot.rPeriRe <= 4.9) {
    labels.push({ text: 'rp', x: toX(pot.rPeriRe) - 10, y: Math.min(bot - 14, eY + 18), color: pal.amber, fontSize: 11 });
  }
  if (pot.rApoRe && pot.rApoRe >= 0.65 && pot.rApoRe <= 4.9) {
    labels.push({ text: 'ra', x: toX(pot.rApoRe) + 12, y: Math.min(bot - 14, eY + 18), color: pal.amber, fontSize: 11 });
  }
  drawLabeledList(ctx, labels, w, h, state, isDark);
  drawVirialInset(ctx, w, h, conic, isDark);
}

function renderMode2A(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const pr = TWO_BODY_PRESETS[state.twoBodyPresetId] || TWO_BODY_PRESETS['pluto-charon'];
  const tb = solveTwoBodySystem({
    m1Solar: 1.0,
    m2Solar: state.massRatioQ,
    aAu: 2.0,
    e: state.twoBodyEcc,
    meanAnomalyDeg: state.twoBodyMeanDeg
  });
  const cx = w * 0.5;
  const cy = h * 0.54;
  const scale = Math.min(w * 0.36, h * 0.36) / (tb.a2Au * (1 + tb.e) + 0.35);

  // Draw conjugate ellipses
  const drawBodyOrbit = (aSemi, sign, color, dashed) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.0;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (let i = 0; i <= 100; i += 1) {
      const nu = (i / 100) * Math.PI * 2;
      const p = aSemi * (1 - tb.e * tb.e);
      const r = p / (1 + tb.e * Math.cos(nu));
      const x = cx + sign * r * Math.cos(nu) * scale;
      const y = cy - sign * r * Math.sin(nu) * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  };
  drawBodyOrbit(tb.a1Au, -1, pr.primaryColor, true);
  drawBodyOrbit(tb.a2Au, 1, pr.secondaryColor, false);

  // Connecting line through barycenter
  const x1 = cx + tb.r1.x * scale;
  const y1 = cy - tb.r1.y * scale;
  const x2 = cx + tb.r2.x * scale;
  const y2 = cy - tb.r2.y * scale;
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

  // Barycenter crosshair
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy);
  ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8);
  ctx.stroke();

  const r1Px = state.trueScale ? 5 : 15 + 10 * (1 - Math.min(0.8, tb.q));
  const r2Px = state.trueScale ? 3 : 8 + 10 * Math.min(1, tb.q);
  ctx.fillStyle = pr.primaryColor;
  ctx.beginPath(); ctx.arc(x1, y1, r1Px, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pr.secondaryColor;
  ctx.beginPath(); ctx.arc(x2, y2, r2Px, 0, Math.PI * 2); ctx.fill();

  drawLabeledList(ctx, [
    { text: 'จุดศูนย์กลางมวล', x: cx, y: cy + 20, color: pal.amber, fontSize: 11.5, priority: 3 },
    { text: `M₁ (${pr.m1Label})`, x: x1, y: y1 - r1Px - 12, anchorX: x1, anchorY: y1 - r1Px },
    { text: `M₂ (${pr.m2Label})`, x: x2, y: y2 - r2Px - 12, anchorX: x2, anchorY: y2 - r2Px }
  ], w, h, state, isDark);
}

function renderMode2B(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const params = {
    aAu: state.elemA,
    e: state.elemE,
    iDeg: state.elemIncDeg,
    omegaBigDeg: state.elemRaanDeg,
    omegaSmallDeg: state.elemArgpDeg,
    nuDeg: state.elemNuDeg
  };
  const el = solveOrbitalElements3D(params);
  const orbitPts = sampleOrbitalEllipse3D(params, 108);
  const cx = w * 0.5;
  const cy = h * 0.54;
  const scale = Math.min(w, h) * 0.34 / Math.max(1.8, el.aAu * (1 + el.e));

  // Simple isometric projection
  const proj = (pt) => {
    const yaw = -32 * DEG2RAD;
    const pitch = 28 * DEG2RAD;
    const x1 = pt.x * Math.cos(yaw) - pt.y * Math.sin(yaw);
    const y1 = pt.x * Math.sin(yaw) + pt.y * Math.cos(yaw);
    const z1 = pt.z;
    return {
      sx: cx + x1 * scale,
      sy: cy - (z1 * Math.cos(pitch) + y1 * Math.sin(pitch)) * scale,
      depth: y1 * Math.cos(pitch) - z1 * Math.sin(pitch)
    };
  };

  // Translucent reference plane (Z = 0)
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.10)' : 'rgba(7, 89, 133, 0.08)';
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.36)' : 'rgba(7, 89, 133, 0.32)';
  ctx.lineWidth = 1.2;
  const refR = el.aAu * 1.15;
  ctx.beginPath();
  for (let k = 0; k <= 64; k += 1) {
    const a = (k / 64) * Math.PI * 2;
    const p = proj({ x: refR * Math.cos(a), y: refR * Math.sin(a), z: 0 });
    if (k === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Vernal equinox reference axis (+X)
  const vx0 = proj({ x: 0, y: 0, z: 0 });
  const vx1 = proj({ x: refR, y: 0, z: 0 });
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(vx0.sx, vx0.sy); ctx.lineTo(vx1.sx, vx1.sy); ctx.stroke();
  ctx.setLineDash([]);

  // Line of Nodes
  const n1 = proj(el.ascNode);
  const n2 = proj(el.descNode);
  ctx.strokeStyle = pal.violet;
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(n1.sx, n1.sy); ctx.lineTo(n2.sx, n2.sy); ctx.stroke();

  // Orbital plane translucent fill + rim
  ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.08)' : 'rgba(4, 120, 87, 0.07)';
  ctx.strokeStyle = el.motionType === 'retrograde' ? pal.rose : pal.accentStrong;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  orbitPts.forEach((pt, idx) => {
    const p = proj(pt);
    if (idx === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Central focus & body
  const f = proj({ x: 0, y: 0, z: 0 });
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(f.sx, f.sy, 10, 0, Math.PI * 2); ctx.fill();

  const b = proj(el.rVec);
  ctx.fillStyle = el.motionType === 'retrograde' ? pal.rose : pal.accentStrong;
  ctx.beginPath(); ctx.arc(b.sx, b.sy, 6.5, 0, Math.PI * 2); ctx.fill();

  // Ascending & Descending node dots
  ctx.fillStyle = pal.green;
  ctx.beginPath(); ctx.arc(n1.sx, n1.sy, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pal.muted;
  ctx.beginPath(); ctx.arc(n2.sx, n2.sy, 4.0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  drawLabeledList(ctx, [
    { text: 'แกนอ้างอิง', x: vx1.sx + 10, y: vx1.sy + 14, color: pal.amber, fontSize: 11 },
    { text: 'โหนดขึ้น', x: n1.sx, y: n1.sy - 14, color: pal.green, fontSize: 11.5 },
    { text: 'โหนดลง', x: n2.sx, y: n2.sy + 16, tier: 'secondary', fontSize: 11 },
    { text: el.motionLabelTh, x: b.sx, y: b.sy - 16, color: el.motionType === 'retrograde' ? pal.rose : pal.accentStrong, priority: 3 }
  ], w, h, state, isDark);
}

function renderMode3A(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const lg = solveLagrangePoints(state.cr3bpMu);
  const pr = CR3BP_PRESETS[state.cr3bpPresetId] || CR3BP_PRESETS['earth-moon'];
  const cx = w * 0.5;
  const cy = h * 0.54;
  const scale = Math.min(w * 0.34, h * 0.35);
  const rot = state.cr3bpFrame === 'inertial' ? (state.cr3bpPhaseRad || 0) : 0;
  const cr = Math.cos(rot); const sr = Math.sin(rot);
  const toScreen = (x, y) => ({
    sx: cx + (x * cr - y * sr) * scale,
    sy: cy - (x * sr + y * cr) * scale
  });

  // Subtle contour rings (equipotential approximation)
  if (state.layers?.showContours) {
    ctx.save();
    const gridN = 32;
    const levels = [-1.52, -1.62, -1.78, -2.02];
    const step = 3.0 / gridN;
    for (let gy = 0; gy < gridN; gy += 1) {
      for (let gx = 0; gx < gridN; gx += 1) {
        const x = -1.5 + (gx + 0.5) * step;
        const y = -1.5 + (gy + 0.5) * step;
        const phi = cr3bpPotential(x, y, lg.mu);
        for (const lv of levels) {
          if (Math.abs(phi - lv) < 0.032) {
            const sp = toScreen(x, y);
            ctx.fillStyle = isDark ? 'rgba(56,189,248,0.19)' : 'rgba(7,89,133,0.15)';
            ctx.beginPath(); ctx.arc(sp.sx, sp.sy, 2.0, 0, Math.PI * 2); ctx.fill();
            break;
          }
        }
      }
    }
    ctx.restore();
  }

  // Secondary orbit circle
  ctx.save();
  ctx.strokeStyle = pal.orbit;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.arc(cx, cy, scale, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Hill sphere around M2
  const m2S = toScreen(lg.m2Pos.x, lg.m2Pos.y);
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(56,189,248,0.12)' : 'rgba(7,89,133,0.09)';
  ctx.strokeStyle = pal.accentStrong;
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(m2S.sx, m2S.sy, Math.max(12, lg.hillRadius * scale), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();

  // JWST Halo orbit around L2
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  lg.haloL2Path.forEach((p, idx) => {
    const sp = toScreen(p.x, p.y);
    if (idx === 0) ctx.moveTo(sp.sx, sp.sy); else ctx.lineTo(sp.sx, sp.sy);
  });
  ctx.stroke();

  // Trojan swarms at L4/L5
  const drawTrojan = (path, col) => {
    ctx.fillStyle = col;
    for (let i = 0; i < path.length; i += 4) {
      const sp = toScreen(path[i].x, path[i].y);
      ctx.beginPath(); ctx.arc(sp.sx, sp.sy, 2.3, 0, Math.PI * 2); ctx.fill();
    }
  };
  drawTrojan(lg.trojanL4Path, lg.isL45Stable ? pal.green : pal.rose);
  drawTrojan(lg.trojanL5Path, lg.isL45Stable ? pal.green : pal.rose);

  // Primaries M1 & M2
  const m1S = toScreen(lg.m1Pos.x, lg.m1Pos.y);
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(m1S.sx, m1S.sy, 17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pal.accentStrong;
  ctx.beginPath(); ctx.arc(m2S.sx, m2S.sy, 8.5, 0, Math.PI * 2); ctx.fill();

  const labels = [
    { text: pr.m1Label, x: m1S.sx, y: m1S.sy + 30, priority: 2 },
    { text: pr.m2Label, x: m2S.sx, y: m2S.sy + 24, priority: 2 }
  ];
  lg.points.forEach((pt) => {
    const sp = toScreen(pt.x, pt.y);
    ctx.fillStyle = pt.stable ? pal.green : pal.rose;
    ctx.beginPath(); ctx.arc(sp.sx, sp.sy, 4.2, 0, Math.PI * 2); ctx.fill();
    labels.push({
      text: pt.id,
      x: sp.sx + (pt.id === 'L2' ? 18 : pt.id === 'L1' ? -14 : 0),
      y: sp.sy + (pt.id === 'L4' ? -16 : pt.id === 'L5' ? 18 : -14),
      color: pt.stable ? pal.green : pal.rose,
      fontSize: 11.5,
      priority: 3
    });
  });
  drawLabeledList(ctx, labels, w, h, state, isDark);
}

function renderMode3B(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const rc = solveRocheLimit({
    rhoRatio: state.rocheRhoRatio,
    distanceRp: state.rocheDistanceRp,
    bodyType: state.rocheBodyType
  });
  const cx = w * 0.28;
  const cy = h * 0.54;
  const rPrimPx = Math.min(w * 0.12, h * 0.17);
  const pxPerR = Math.min((w * 0.62) / 4.2, h * 0.22);

  // Roche rings
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = pal.rose;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, rc.dRigidRp * pxPerR, -0.75, 0.75); ctx.stroke();
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(cx, cy, rc.dFluidRp * pxPerR, -0.75, 0.75); ctx.stroke();
  ctx.restore();

  // Primary planet
  const pg = ctx.createRadialGradient(cx - rPrimPx * 0.3, cy - rPrimPx * 0.3, 4, cx, cy, rPrimPx);
  pg.addColorStop(0, '#fde68a');
  pg.addColorStop(0.7, '#d97706');
  pg.addColorStop(1, '#78350f');
  ctx.fillStyle = pg;
  ctx.beginPath(); ctx.arc(cx, cy, rPrimPx, 0, Math.PI * 2); ctx.fill();

  const mx = cx + rc.distanceRp * pxPerR;
  const my = cy;
  const mRad = Math.max(18, rPrimPx * 0.36);

  if (rc.ringSpread > 0.05) {
    ctx.save();
    for (let i = 0; i < 64; i += 1) {
      const ang = ((i - 32) / 32) * rc.ringSpread * 0.55;
      const dr = ((i * 37) % 19 - 9) * 1.4;
      const rr = rc.distanceRp * pxPerR + dr;
      ctx.fillStyle = isDark ? 'rgba(253, 224, 71, 0.65)' : 'rgba(180, 83, 9, 0.55)';
      ctx.beginPath(); ctx.arc(cx + rr * Math.cos(ang), cy + rr * Math.sin(ang), 2.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(mx, my);
  ctx.fillStyle = rc.bodyType === 'fluid' ? '#38bdf8' : '#cbd5e1';
  ctx.strokeStyle = isDark ? '#e2e8f0' : '#334155';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, mRad * rc.stretchRatio, mRad / Math.sqrt(rc.stretchRatio), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (state.layers?.showVectors) {
    for (const v of rc.tidalVectors) {
      const ox = v.nx * mRad * rc.stretchRatio * 0.9;
      const oy = v.ny * mRad / Math.sqrt(rc.stretchRatio) * 0.9;
      drawArrow2D(ctx, ox, oy, ox + v.fx * 15, oy + v.fy * 15, pal.rose, 1.7, 6);
    }
  }
  ctx.restore();

  drawLabeledList(ctx, [
    { text: 'ดาวหลัก', x: cx, y: cy + rPrimPx + 18, priority: 2 },
    { text: `ขีดจำกัดแข็ง ${rc.dRigidRp.toFixed(2)} R`, x: cx + rc.dRigidRp * pxPerR, y: cy - rPrimPx - 28, color: pal.rose, fontSize: 11 },
    { text: `ขีดจำกัดของเหลว ${rc.dFluidRp.toFixed(2)} R`, x: cx + rc.dFluidRp * pxPerR, y: cy + rPrimPx + 30, color: pal.amber, fontSize: 11 },
    { text: rc.disruptionLabelTh, x: mx, y: my - mRad - 32, color: rc.disruptionState === 'disrupted' ? pal.rose : pal.accentStrong, fontWeight: 700, priority: 3 }
  ], w, h, state, isDark);
}

function renderMode4A(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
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
  const track = computeGroundTrack({ aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, orbits: 1.5, steps: 140 });
  const curFrac = (state.satElapsedSec / Math.max(1, sat.periodSec)) % 1;

  const cx = w * 0.42;
  const cy = h * 0.54;
  const maxKm = Math.max(46000, sat.raKm * 1.15);
  const earthR = Math.max(20, Math.min(w, h) * 0.085);
  const mapR = (rKm) => earthR + Math.sqrt(Math.max(0, rKm - 6378) / (maxKm - 6378)) * Math.min(w * 0.28, h * 0.34);

  // Reference LEO & GEO dashed rings
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = pal.orbit;
  ctx.beginPath(); ctx.arc(cx, cy, mapR(42164), 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Earth
  const eg = ctx.createRadialGradient(cx - earthR * 0.3, cy - earthR * 0.3, 3, cx, cy, earthR);
  eg.addColorStop(0, '#38bdf8');
  eg.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = eg;
  ctx.beginPath(); ctx.arc(cx, cy, earthR, 0, Math.PI * 2); ctx.fill();

  // Active satellite orbit
  const rSatA = mapR(sat.rpKm);
  const rSatB = mapR(sat.raKm);
  ctx.strokeStyle = sat.isGeo ? pal.amber : pal.accentStrong;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(cx + (rSatB - rSatA) * 0.5, cy, (rSatA + rSatB) * 0.5, Math.sqrt(rSatA * rSatB), 0, 0, Math.PI * 2);
  ctx.stroke();

  // Post-burn transfer preview if deltaV != 0
  if (Math.abs(sat.deltaVKms) > 0.05 && !sat.isPostBurnEscape) {
    const rAfterA = mapR(sat.rpAfterKm);
    const rAfterB = mapR(Math.min(maxKm, sat.raAfterKm));
    ctx.save();
    ctx.strokeStyle = pal.green;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx + (rAfterB - rAfterA) * 0.5, cy, (rAfterA + rAfterB) * 0.5, Math.sqrt(rAfterA * rAfterB), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Satellite marker
  const ang = curFrac * Math.PI * 2;
  const ex = (rSatA + rSatB) * 0.5;
  const ey = Math.sqrt(rSatA * rSatB);
  const sx = cx + (rSatB - rSatA) * 0.5 - Math.cos(ang) * ex;
  const sy = cy - Math.sin(ang) * ey;
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, Math.PI * 2); ctx.fill();

  drawLabeledList(ctx, [
    { text: 'โลก', x: cx, y: cy + earthR + 14, priority: 2 },
    { text: 'วงโคจร GEO', x: cx, y: cy - mapR(42164) - 10, tier: 'secondary', fontSize: 10.5 },
    { text: `${pr.nameTh} (${sat.periodHr.toFixed(1)} ชม.)`, x: sx, y: sy - 16, color: sat.isGeo ? pal.amber : pal.accentStrong, priority: 3 }
  ], w, h, state, isDark);

  drawGroundTrackInset(ctx, w, h, sat, track, curFrac, isDark);
}

function renderMode4B(ctx, w, h, state, isDark) {
  const pal = getPalette(isDark);
  const ga = solveGravityAssist({
    planetId: state.gaPlanetId,
    vInfInKms: state.gaVInfKms,
    rpPlanetRadii: state.gaRpRadii,
    approachSide: state.gaApproachSide,
    progress: state.gaProgress
  });
  const cx = w * 0.40;
  const cy = h * 0.54;
  const pR = 26;

  // Planet velocity arrow
  drawArrow2D(ctx, cx, cy, cx + 68, cy, pal.amber, 2.2, 8);

  // Hyperbolic flyby path
  const isTrailing = ga.approachSide === 'trailing';
  ctx.save();
  ctx.strokeStyle = isTrailing ? pal.green : pal.rose;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i <= 80; i += 1) {
    const t = -1 + (i / 80) * 2;
    const x = cx + (isTrailing ? -1 : 1) * (pR * 1.65 + t * t * 65);
    const y = cy + t * 115;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // Moving spacecraft
  const t = -1 + ga.progress * 2;
  const sx = cx + (isTrailing ? -1 : 1) * (pR * 1.65 + t * t * 65);
  const sy = cy + t * 115;
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, Math.PI * 2); ctx.fill();

  // Planet disk
  ctx.fillStyle = ga.planet.color;
  ctx.beginPath(); ctx.arc(cx, cy, pR, 0, Math.PI * 2); ctx.fill();

  drawLabeledList(ctx, [
    { text: ga.planet.nameTh, x: cx - 8, y: cy + pR + 20, priority: 2 },
    { text: 'ทิศการโคจรดาว Vp', x: cx + 44, y: cy + 20, color: pal.amber, fontSize: 11 },
    { text: isTrailing ? 'เฉียดด้านหลัง (+ความเร็ว)' : 'เฉียดด้านหน้า (−ความเร็ว)', x: sx + (isTrailing ? -30 : 30), y: Math.max(82, sy - 26), color: isTrailing ? pal.green : pal.rose, fontWeight: 700, priority: 3 }
  ], w, h, state, isDark);

  drawGravityAssistInset(ctx, w, h, ga, isDark);
}

export function renderDiagram2D(ctx, w, h, state, isDark = true) {
  resetCmOverlayRects();
  drawBackdrop(ctx, w, h, isDark);
  const sub = getActiveParamSubview(state);
  if (sub === '1A') renderMode1A(ctx, w, h, state, isDark);
  else if (sub === '1B') renderMode1B(ctx, w, h, state, isDark);
  else if (sub === '2A') renderMode2A(ctx, w, h, state, isDark);
  else if (sub === '2B') renderMode2B(ctx, w, h, state, isDark);
  else if (sub === '3A') renderMode3A(ctx, w, h, state, isDark);
  else if (sub === '3B') renderMode3B(ctx, w, h, state, isDark);
  else if (sub === '4A') renderMode4A(ctx, w, h, state, isDark);
  else renderMode4B(ctx, w, h, state, isDark);
}
