/**
 * Celestial Mechanics Lab — Exact 2D Diagram Renderer (v2, 0 WebGL contexts)
 * Strict 3D = 2D mathematical parity across sub-views 1A–4B.
 * Zero fake curves, Natural Earth Ground Track, Marching Squares contours,
 * Zero Pill-Badges (drawCleanLabel + fixed { sx, sy } labelCollisionGuard).
 */

import {
  solveConicFromLaunch,
  sampleConicTrajectory,
  evaluateConicAtPhaseFrac,
  solveEffectivePotential,
  computeRadialOscillationAtPhase,
  DEG2RAD
} from '../core/physics-conics-energy.js?v=4';
import {
  TWO_BODY_PRESETS,
  solveTwoBodySystem,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D,
  sampleOrbitalElementArcs
} from '../core/physics-twobody-elements.js?v=4';
import {
  CR3BP_PRESETS,
  ROCHE_PRIMARY_PRESETS,
  solveLagrangePoints,
  extractCr3bpContours,
  solveRocheLimit
} from '../core/physics-lagrange-roche.js?v=4';
import {
  R_EARTH_EQ_KM,
  GEO_RADIUS_KM,
  SATELLITE_PRESETS,
  solveSatelliteOrbit,
  computeGroundTrack,
  evaluateSatelliteAtTime,
  solveGravityAssist,
  sampleGravityAssistHyperbola
} from '../core/physics-maneuvers-satellites.js?v=4';
import {
  loadWorldGeoData,
  getGeoData,
  d3Geo
} from '../../share/realworld/cartography-engine.js?v=13';
import {
  drawCleanLabel,
  getCleanLabelColors,
  labelCollisionGuard,
  measureCleanLabel
} from '../../share/canvas-labels.js?v=13';
import { getActiveParamSubview } from '../core/scenarios.js?v=4';
import {
  drawDeepSpaceBackdrop2D,
  drawTexturedPlanet2D,
  drawSun2D
} from '../../share/realworld/astro-canvas-2d.js';

const FONT_FAMILY = "'Sarabun', 'Kanit', 'Noto Sans Thai', sans-serif";

let diagramRedrawCb = null;
let geoLoadStarted = false;
let gtMapCache = { key: '', canvas: null };

export function setDiagram2DRedrawCallback(cb) {
  diagramRedrawCb = typeof cb === 'function' ? cb : null;
}

function ensureWorldGeoLoaded() {
  if (geoLoadStarted || typeof fetch === 'undefined') return;
  const g = getGeoData();
  if (g?.ready && g.worldLand) return;
  geoLoadStarted = true;
  loadWorldGeoData()
    .then(() => {
      gtMapCache.key = '';
      diagramRedrawCb?.();
    })
    .catch(() => { /* graceful fallback to graticule */ });
}

export function resetCmOverlayRects() {
  if (typeof window !== 'undefined') window.__ggCanvasOverlayRects = [];
}

export function recordCmOverlayRect(rect, xOffset = 0) {
  if (typeof window === 'undefined' || !rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return;
  if (!Array.isArray(window.__ggCanvasOverlayRects)) window.__ggCanvasOverlayRects = [];
  if (window.__ggCanvasOverlayRects.length >= 160) return;
  window.__ggCanvasOverlayRects.push({
    kind: rect.kind || 'label',
    text: String(rect.text || '').slice(0, 40),
    x: Math.round(rect.x + xOffset),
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
    const cx = it.sx ?? it.x ?? 0;
    const cy = it.sy ?? it.y ?? 0;
    const lx = cx - bw * 0.5;
    const ly = cy - bh * 0.5;
    for (const r of avoidRects) {
      if (lx < r.x + r.w + 4 && lx + bw > r.x - 4 && ly < r.y + r.h + 4 && ly + bh > r.y - 4) {
        return false;
      }
    }
    return true;
  });
}

export function getPalette(_isDark = true, opts = {}) {
  const isSpace = !opts?.printWhite;
  return isSpace
    ? {
        bgTop: '#040918',
        bgBot: '#09152d',
        ink: '#e2e8f0',
        muted: 'rgba(148, 163, 184, 0.88)',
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
        starAlpha: 0.55
      }
    : {
        bgTop: '#ffffff',
        bgBot: '#f8fafc',
        ink: '#0f172a',
        muted: 'rgba(51, 65, 85, 0.88)',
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
        halo: '#ffffffeb',
        starAlpha: 0
      };
}

export function drawBackdrop(ctx, w, h, _isDark = true, opts = {}) {
  drawDeepSpaceBackdrop2D(ctx, w, h, {
    printWhite: Boolean(opts?.printWhite),
    starCount: 95,
    nebula: true
  });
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

function drawLabeledList(ctx, items, w, h, state, isDark, xOffset = 0) {
  if (!state.layers?.showLabels || !items.length) return;
  const c = getCleanLabelColors(isDark);
  const avoid = state._hudAvoidRects || [];
  const measured = items.map((it) => {
    const m = measureCleanLabel(ctx, it.text, { fontSize: it.fontSize || 11.5, weight: String(it.fontWeight || 600) });
    return {
      ...it,
      sx: it.sx ?? it.x ?? 0,
      sy: it.sy ?? it.y ?? 0,
      w: m.w,
      h: m.h,
      color: it.color || (it.tier === 'secondary' ? c.secondary : c.primary),
      opts: { align: it.align || 'center' }
    };
  });
  const labelBounds = { minX: 12, maxX: Math.max(132, w - 12), minY: 60, maxY: Math.max(132, h - 66) };
  const safe = labelCollisionGuard(measured, labelBounds, {
    minGap: 4,
    avoidRects: avoid,
    dropSecondaryOnOverlap: true
  });
  for (const lb of safe) {
    const lx = lb.sx;
    const ly = lb.sy;
    if (lb.anchorX !== undefined && lb.anchorY !== undefined && Math.hypot(lx - lb.anchorX, ly - lb.anchorY) > 16) {
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.38)' : 'rgba(71,85,105,0.34)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lb.anchorX, lb.anchorY);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.restore();
    }
    drawCleanLabel(ctx, lb.text, lx, ly, labelBounds, {
      isDark,
      color: lb.color,
      haloColor: isDark ? '#050b1ad9' : '#f8fafce6',
      fontSize: lb.fontSize || 11.5,
      weight: lb.fontWeight || 600,
      family: FONT_FAMILY,
      align: 'center'
    });
    recordCmOverlayRect({
      kind: 'label',
      text: lb.text,
      x: lx - lb.w * 0.5,
      y: ly - lb.h * 0.5,
      w: lb.w,
      h: lb.h,
      priority: lb.priority ?? 1
    }, xOffset);
  }
}

function drawSaturnRing2D(ctx, cx, cy, rPx, isDark, alpha = 0.72) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.28);
  const rg = ctx.createRadialGradient(0, 0, rPx * 1.18, 0, 0, rPx * 2.18);
  rg.addColorStop(0, 'rgba(217, 179, 130, 0)');
  rg.addColorStop(0.22, isDark ? `rgba(253, 230, 138, ${alpha * 0.68})` : `rgba(180, 130, 70, ${alpha * 0.55})`);
  rg.addColorStop(0.55, isDark ? `rgba(217, 179, 130, ${alpha * 0.25})` : `rgba(160, 110, 55, ${alpha * 0.22})`);
  rg.addColorStop(0.82, isDark ? `rgba(253, 230, 138, ${alpha * 0.55})` : `rgba(180, 130, 70, ${alpha * 0.45})`);
  rg.addColorStop(1, 'rgba(217, 179, 130, 0)');
  ctx.scale(1, 0.34);
  ctx.strokeStyle = rg;
  ctx.lineWidth = rPx * 0.95;
  ctx.beginPath();
  ctx.arc(0, 0, rPx * 1.65, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawVirialInset(ctx, w, h, conic, isDark, liveOsc = null, xOffset = 0) {
  const pal = getPalette(isDark);
  const boxW = Math.min(216, Math.max(154, w * 0.26));
  const boxH = 142;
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
  ctx.fillText(conic.isClosedBoundOrbit ? 'ทฤษฎีบทวิเรียล (km²/s²)' : 'พลังงานวงโคจร (km²/s²)', bx + 10, by + 7);

  const zeroY = by + 62;
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx + 12, zeroY);
  ctx.lineTo(bx + boxW - 12, zeroY);
  ctx.stroke();

  const avgK = conic.isClosedBoundOrbit ? conic.virialAvgK : (liveOsc?.keKm2S2 ?? liveOsc?.kKm2S2 ?? Math.max(0, conic.specEnergyKm2S2));
  const avgU = conic.isClosedBoundOrbit ? conic.virialAvgU : (liveOsc?.peKm2S2 ?? liveOsc?.uEffKm2S2 ?? -20);
  const eVal = conic.specEnergyKm2S2;
  const maxAbs = Math.max(10, Math.abs(avgU), Math.abs(avgK), Math.abs(eVal));
  const scale = 28 / maxAbs;
  const bars = [
    { lbl: conic.isClosedBoundOrbit ? '⟨K⟩' : 'K(r)', val: avgK, col: pal.green },
    { lbl: conic.isClosedBoundOrbit ? '⟨U⟩' : 'U(r)', val: avgU, col: pal.rose },
    { lbl: 'E', val: eVal, col: pal.accentStrong }
  ];
  const barW = Math.min(36, (boxW - 44) / 3);
  bars.forEach((b, idx) => {
    const cx = bx + 20 + idx * ((boxW - 40) / 3) + barW * 0.5;
    const bh = Math.min(28, Math.abs(b.val) * scale);
    ctx.fillStyle = b.col;
    if (b.val >= 0) ctx.fillRect(cx - barW * 0.38, zeroY - bh, barW * 0.76, bh);
    else ctx.fillRect(cx - barW * 0.38, zeroY, barW * 0.76, bh);
    ctx.font = `600 9px ${FONT_FAMILY}`;
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'center';
    // Always place numeric value cleanly above zeroY for negative bars so it never hits bottom labels
    if (b.val >= 0) {
      ctx.textBaseline = 'bottom';
      ctx.fillText(b.val.toFixed(0), cx, Math.max(by + 24, zeroY - bh - 2));
    } else {
      ctx.textBaseline = 'bottom';
      ctx.fillText(b.val.toFixed(0), cx, zeroY - 3);
    }
    ctx.fillStyle = pal.muted;
    ctx.textBaseline = 'top';
    ctx.fillText(b.lbl, cx, by + boxH - 34);
  });

  ctx.font = `600 9px ${FONT_FAMILY}`;
  ctx.fillStyle = conic.isClosedBoundOrbit ? pal.green : pal.amber;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    conic.isClosedBoundOrbit ? '2⟨K⟩ + ⟨U⟩ = 0 (เสถียร)' : 'ไม่ใช่วงโคจรปิดเสถียร',
    bx + boxW * 0.5,
    by + boxH - 6
  );
  ctx.restore();

  recordCmOverlayRect({ kind: 'hud', text: 'Virial', x: bx, y: by, w: boxW, h: boxH, priority: 10 }, xOffset);
}

function getGroundTrackBasemap(mw, mh, isDark) {
  const geo = getGeoData();
  if (!geo?.ready || !geo.worldLand || typeof document === 'undefined') return null;
  const key = `${mw}x${mh}:${isDark ? 'd' : 'l'}`;
  if (gtMapCache.key === key && gtMapCache.canvas) return gtMapCache.canvas;
  const off = document.createElement('canvas');
  off.width = mw;
  off.height = mh;
  const octx = off.getContext('2d');
  if (!octx) return null;

  octx.fillStyle = isDark ? '#071933' : '#cfe6f9';
  octx.fillRect(0, 0, mw, mh);

  // Graticule
  octx.strokeStyle = isDark ? 'rgba(148,163,184,0.16)' : 'rgba(7,89,133,0.14)';
  octx.lineWidth = 0.7;
  for (let lat = -60; lat <= 60; lat += 30) {
    const py = ((90 - lat) / 180) * mh;
    octx.beginPath(); octx.moveTo(0, py); octx.lineTo(mw, py); octx.stroke();
  }
  for (let lon = -120; lon <= 120; lon += 60) {
    const px = ((lon + 180) / 360) * mw;
    octx.beginPath(); octx.moveTo(px, 0); octx.lineTo(px, mh); octx.stroke();
  }

  // Natural Earth continents via offline d3-geo equirectangular
  const proj = d3Geo.geoEquirectangular().fitExtent([[0, 0], [mw, mh]], { type: 'Sphere' });
  const gp = d3Geo.geoPath(proj, octx);
  octx.beginPath();
  gp(geo.worldLand);
  octx.fillStyle = isDark ? '#1e3a4c' : '#86b898';
  octx.fill();
  octx.strokeStyle = isDark ? 'rgba(125,211,252,0.42)' : 'rgba(15,81,50,0.42)';
  octx.lineWidth = 0.75;
  octx.stroke();

  // Equator highlight
  octx.strokeStyle = isDark ? 'rgba(125,211,252,0.48)' : 'rgba(7,89,133,0.46)';
  octx.lineWidth = 0.9;
  octx.beginPath(); octx.moveTo(0, mh * 0.5); octx.lineTo(mw, mh * 0.5); octx.stroke();

  // Thailand reference dot (13.75°N, 100.5°E)
  const thX = ((100.5 + 180) / 360) * mw;
  const thY = ((90 - 13.75) / 180) * mh;
  octx.fillStyle = isDark ? '#fbbf24' : '#b45309';
  octx.beginPath(); octx.arc(thX, thY, 2.2, 0, Math.PI * 2); octx.fill();

  gtMapCache = { key, canvas: off };
  return off;
}

export function drawGroundTrackInset(ctx, w, h, sat, trackPts, curPt, isDark, xOffset = 0) {
  ensureWorldGeoLoaded();
  const pal = getPalette(isDark);
  const boxW = Math.min(234, Math.max(162, w * 0.27));
  const mapH = Math.round((boxW - 16) * 0.5);
  const boxH = mapH + 40;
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

  ctx.font = `700 10px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(sat.isGeo ? 'รอยโคจรบนโลก (ค้างฟ้า GEO)' : 'รอยโคจรบนพื้นผิวโลก (Natural Earth)', bx + 9, by + 6);

  const mx = bx + 8;
  const my = by + 22;
  const mw = boxW - 16;
  const mh = mapH;
  const baseCanvas = getGroundTrackBasemap(Math.round(mw), Math.round(mh), isDark);
  if (baseCanvas) {
    ctx.drawImage(baseCanvas, mx, my, mw, mh);
  } else {
    ctx.fillStyle = isDark ? '#0b1e3b' : '#dbeafe';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.18)' : 'rgba(7,89,133,0.16)';
    ctx.lineWidth = 0.7;
    for (let lat = -60; lat <= 60; lat += 30) {
      const py = my + ((90 - lat) / 180) * mh;
      ctx.beginPath(); ctx.moveTo(mx, py); ctx.lineTo(mx + mw, py); ctx.stroke();
    }
    ctx.strokeStyle = isDark ? 'rgba(125,211,252,0.45)' : 'rgba(7,89,133,0.45)';
    ctx.beginPath(); ctx.moveTo(mx, my + mh * 0.5); ctx.lineTo(mx + mw, my + mh * 0.5); ctx.stroke();
  }

  // Track polyline (break on antimeridian wrap)
  ctx.strokeStyle = sat.isGeo ? pal.amber : (isDark ? '#38bdf8' : '#0369a1');
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  for (let i = 0; i < trackPts.length; i += 1) {
    const p = trackPts[i];
    const px = mx + ((p.lonDeg + 180) / 360) * mw;
    const py = my + ((90 - p.latDeg) / 180) * mh;
    if (i === 0 || Math.abs(p.lonDeg - trackPts[i - 1].lonDeg) > 160) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  if (curPt) {
    const cx = mx + ((curPt.lonDeg + 180) / 360) * mw;
    const cy = my + ((90 - curPt.latDeg) / 180) * mh;
    ctx.fillStyle = pal.rose;
    ctx.beginPath(); ctx.arc(cx, cy, 4.0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const latStr = `${Math.abs(curPt.latDeg).toFixed(1)}°${curPt.latDeg >= 0 ? 'N' : 'S'}`;
    const lonStr = `${Math.abs(curPt.lonDeg).toFixed(1)}°${curPt.lonDeg >= 0 ? 'E' : 'W'}`;
    ctx.font = `600 9px ${FONT_FAMILY}`;
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`ตำแหน่ง: ${latStr}, ${lonStr}`, bx + boxW * 0.5, by + boxH - 4);
  }

  ctx.restore();
  recordCmOverlayRect({ kind: 'hud', text: 'GroundTrack', x: bx, y: by, w: boxW, h: boxH, priority: 10 }, xOffset);
}

export function drawGravityAssistInset(ctx, w, h, ga, isDark, xOffset = 0) {
  const pal = getPalette(isDark);
  const boxW = Math.min(248, Math.max(176, w * 0.28));
  const boxH = 188;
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
  ctx.fillText('สามเหลี่ยมความเร็ว (กรอบดวงอาทิตย์)', bx + 9, by + 6);

  ctx.font = `600 9.5px ${FONT_FAMILY}`;
  ctx.fillStyle = ga.deltaVHelioKms >= 0 ? pal.green : pal.rose;
  ctx.fillText(`ΔV = ${ga.deltaVHelioKms >= 0 ? '+' : ''}${ga.deltaVHelioKms.toFixed(2)} km/s • δ = ${ga.deltaDeg.toFixed(1)}°`, bx + 10, by + 23);

  const plotLeft = bx + 18;
  const plotRight = bx + boxW - 18;
  const plotTop = by + 44;
  const plotBot = by + boxH - 34;
  const pxMax = Math.max(ga.vPlanetVec.x, ga.vPlanetVec.x + ga.vInfInVec.x, ga.vPlanetVec.x + ga.vInfOutVec.x, 1);
  const pxMin = Math.min(0, ga.vPlanetVec.x + ga.vInfInVec.x, ga.vPlanetVec.x + ga.vInfOutVec.x);
  const pyMax = Math.max(0, ga.vInfInVec.y, ga.vInfOutVec.y);
  const pyMin = Math.min(0, ga.vInfInVec.y, ga.vInfOutVec.y);
  const spanX = Math.max(10, pxMax - pxMin);
  const spanY = Math.max(10, pyMax - pyMin);
  const scale = Math.min((plotRight - plotLeft) / spanX, (plotBot - plotTop) / spanY) * 0.74;
  const ox = plotLeft + (0 - pxMin) * scale + ((plotRight - plotLeft) - spanX * scale) * 0.5;
  const oy = plotBot - (0 - pyMin) * scale - ((plotBot - plotTop) - spanY * scale) * 0.5;

  const pxTip = ox + ga.vPlanetVec.x * scale;
  const pyTip = oy;
  const inEndX = pxTip + ga.vInfInVec.x * scale;
  const inEndY = pyTip - ga.vInfInVec.y * scale;
  const outEndX = pxTip + ga.vInfOutVec.x * scale;
  const outEndY = pyTip - ga.vInfOutVec.y * scale;

  // Draw all 5 vectors: Vp, v∞,in, v∞,out, Vin, Vout
  drawArrow2D(ctx, ox, oy, pxTip, pyTip, pal.amber, 2.2, 6);
  drawArrow2D(ctx, ox, oy, inEndX, inEndY, pal.accentStrong, 1.5, 5);
  drawArrow2D(ctx, pxTip, pyTip, inEndX, inEndY, pal.muted, 1.4, 5);
  drawArrow2D(ctx, pxTip, pyTip, outEndX, outEndY, pal.violet, 1.7, 5);
  drawArrow2D(ctx, ox, oy, outEndX, outEndY, ga.deltaVHelioKms >= 0 ? pal.green : pal.rose, 2.2, 6);

  ctx.font = `700 8.8px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = pal.amber;
  ctx.fillText('Vp', (ox + pxTip) * 0.5, Math.min(plotBot - 2, oy + 14));
  ctx.fillStyle = pal.accentStrong;
  ctx.textAlign = 'right';
  ctx.fillText('Vin', Math.max(bx + 26, (ox + inEndX) * 0.5 - 10), (oy + inEndY) * 0.5 - 6);
  ctx.fillStyle = pal.violet;
  if (ga.deltaDeg < 18) {
    ctx.textAlign = 'left';
    ctx.fillText('v∞,in / v∞,out', Math.min(plotRight - 56, (pxTip + outEndX) * 0.5 + 12), (pyTip + outEndY) * 0.5 - 6);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText('v∞,out', Math.min(plotRight - 36, Math.max(pxTip + 14, (pxTip + outEndX) * 0.5 + 12)), Math.max(plotTop + 10, (pyTip + outEndY) * 0.5 - 10));
    ctx.fillStyle = pal.muted;
    ctx.fillText('v∞,in', Math.min(plotRight - 32, Math.max(pxTip + 14, (pxTip + inEndX) * 0.5 + 12)), Math.min(plotBot - 16, (pyTip + inEndY) * 0.5 + 12));
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = ga.deltaVHelioKms >= 0 ? pal.green : pal.rose;
  const voDx = outEndX - ox;
  const voDy = outEndY - oy;
  const voLen = Math.hypot(voDx, voDy) || 1;
  // Normal pointing away from Vp/horizontal axis (upward when outEndY < oy, else downward)
  const nSign = outEndY <= oy ? -1 : 1;
  const nx = (-voDy / voLen) * nSign;
  const ny = (voDx / voLen) * nSign;
  const vOutX = Math.max(bx + 28, Math.min(plotRight - 14, (ox + outEndX) * 0.5 + nx * 16));
  const vOutY = Math.max(plotTop + 10, Math.min(plotBot - 10, (oy + outEndY) * 0.5 + ny * 16));
  ctx.fillText('Vout', vOutX, vOutY);

  ctx.font = `600 8.8px ${FONT_FAMILY}`;
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`Vp ${ga.vPlanetKms.toFixed(1)} | Vin ${ga.vHelioInKms.toFixed(1)} | Vout ${ga.vHelioOutKms.toFixed(1)} km/s`, bx + boxW * 0.5, by + boxH - 6);
  ctx.restore();

  recordCmOverlayRect({ kind: 'hud', text: 'FlybyTriangle', x: bx, y: by, w: boxW, h: boxH, priority: 10 }, xOffset);
}

function renderMode1A(ctx, w, h, state, isDark, xOffset) {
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

  // Real NASA Earth Blue Marble + golden night city lights (Engine v4.0, 0 WebGL)
  const earthR = Math.max(20, pxPerRe);
  drawTexturedPlanet2D(ctx, {
    bodyId: 'earth',
    x: cx,
    y: cy,
    r: earthR,
    sunAngleRad: -Math.PI * 0.25,
    showNightLights: true,
    spinRad: (state.simTimeSec || 0) * 0.04,
    onReady: () => diagramRedrawCb?.()
  });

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

  // Kepler's 2nd Law time-paced projectile position
  const frac = ((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1;
  const paced = evaluateConicAtPhaseFrac(conic, points, frac);
  const cur = paced?.point || points[0];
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
    { text: 'จุดปล่อย', x: lx - 40, y: ly - 12, anchorX: lx, anchorY: ly, tier: 'secondary', fontSize: 11 },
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
  drawLabeledList(ctx, labels, w, h, state, isDark, xOffset);
}

function renderMode1B(ctx, w, h, state, isDark, xOffset) {
  const pal = getPalette(isDark);
  const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
  const osc = computeRadialOscillationAtPhase(conic, state.orbPhaseRad);

  // Layout centered to leave clean space for the top-right Virial/Energy card
  const cx = w > 860 ? w * 0.44 : w * 0.48;
  const topY = w < 520 ? 104 : 84;
  const botY = h - (w < 920 ? 168 : 148);
  const maxSpanX = Math.min(w * 0.39, (w > 860 ? (w - 240) : w) * 0.44);
  const rInnerPx = Math.max(24, Math.min(34, maxSpanX * 0.16));
  const rOuterPx = Math.max(rInnerPx + 68, maxSpanX);
  const rToDx = (rRe) => rInnerPx + Math.max(0, Math.min(1, (rRe - 1.0) / 4.0)) * (rOuterPx - rInnerPx);

  // Pure gravitational potential well U(r) = -μ/r (matching 3D Mode 1B exactly)
  const uSurface = solveEffectivePotential({ rRe: 1.0, hKm2S: conic.hKm2S }).gravKm2S2;
  const yZero = topY + (botY - topY) * 0.24;
  const yBottom = botY - 12;
  const uToY = (u) => Math.max(topY + 12, Math.min(yBottom, yZero + (u / uSurface) * (yBottom - yZero)));
  const eY = uToY(conic.specEnergyKm2S2);
  const tiltY = 0.24;
  const earthR = Math.max(20, Math.min(30, rInnerPx * 0.88));

  // Sample symmetric 2D cross-section profile of U(r) for r ∈ [1.0, 5.0] RE
  const steps = 60;
  const wallPts = [];
  for (let i = 0; i <= steps; i += 1) {
    const rRe = 1.0 + (i / steps) * 4.0;
    const uGrav = solveEffectivePotential({ rRe, hKm2S: conic.hKm2S }).gravKm2S2;
    wallPts.push({ rRe, dx: rToDx(rRe), y: uToY(uGrav) });
  }

  // Translucent cyan-indigo funnel cross-section fill
  const wellGrad = ctx.createLinearGradient(cx, yZero, cx, yBottom);
  wellGrad.addColorStop(0, isDark ? 'rgba(14, 165, 233, 0.08)' : 'rgba(2, 132, 199, 0.10)');
  wellGrad.addColorStop(0.55, isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 116, 144, 0.14)');
  wellGrad.addColorStop(1, isDark ? 'rgba(30, 58, 138, 0.28)' : 'rgba(30, 64, 175, 0.22)');

  ctx.save();
  ctx.fillStyle = wellGrad;
  ctx.beginPath();
  // Outer left -> inner left throat -> across throat bottom -> inner right throat -> outer right
  for (let i = wallPts.length - 1; i >= 0; i -= 1) {
    const p = wallPts[i];
    if (i === wallPts.length - 1) ctx.moveTo(cx - p.dx, p.y);
    else ctx.lineTo(cx - p.dx, p.y);
  }
  ctx.lineTo(cx + wallPts[0].dx, wallPts[0].y);
  for (let i = 1; i < wallPts.length; i += 1) {
    const p = wallPts[i];
    ctx.lineTo(cx + p.dx, p.y);
  }
  ctx.closePath();
  ctx.fill();

  // Concentric elliptical depth rings so it reads clearly as a sliced 3D potential funnel
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.28)' : 'rgba(56, 189, 248, 0.34)';
  ctx.lineWidth = 1.0;
  for (const rRing of [1.25, 2.0, 3.2, 5.0]) {
    const dxRing = rToDx(rRing);
    const yRing = uToY(solveEffectivePotential({ rRe: rRing, hKm2S: conic.hKm2S }).gravKm2S2);
    ctx.beginPath();
    ctx.ellipse(cx, yRing, dxRing, Math.max(4, dxRing * 0.13), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Left & right funnel wall profiles
  ctx.strokeStyle = pal.accentStrong;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = wallPts.length - 1; i >= 0; i -= 1) {
    const p = wallPts[i];
    if (i === wallPts.length - 1) ctx.moveTo(cx - p.dx, p.y);
    else ctx.lineTo(cx - p.dx, p.y);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < wallPts.length; i += 1) {
    const p = wallPts[i];
    if (i === 0) ctx.moveTo(cx + p.dx, p.y);
    else ctx.lineTo(cx + p.dx, p.y);
  }
  ctx.stroke();

  // Escape threshold line E = 0
  ctx.strokeStyle = pal.orbit;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(cx - rOuterPx, yZero);
  ctx.lineTo(cx + rOuterPx, yZero);
  ctx.stroke();

  // Dashed vertical symmetry axis from Earth bottom to funnel throat
  if (eY + earthR < yBottom) {
    ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.45)' : 'rgba(5, 150, 105, 0.42)';
    ctx.beginPath();
    ctx.moveTo(cx, eY + earthR);
    ctx.lineTo(cx, yBottom);
    ctx.stroke();
  }

  // Horizontal energy-level dashed line E = ε
  const eColor = conic.isClosedBoundOrbit ? pal.green : pal.rose;
  ctx.strokeStyle = eColor;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([7, 4]);
  ctx.beginPath();
  ctx.moveTo(cx - rOuterPx * 0.96, eY);
  ctx.lineTo(cx + rOuterPx * 0.96, eY);
  ctx.stroke();
  ctx.restore();

  // Turning-radius ellipses (rp, ra) on closed bound orbits
  if (conic.isClosedBoundOrbit && Number.isFinite(conic.rApoRe)) {
    const rpPx = rToDx(Math.max(1.0, conic.rPeriRe));
    const raPx = rToDx(Math.min(5.0, conic.rApoRe));
    ctx.save();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
    ctx.beginPath();
    ctx.ellipse(cx, eY, rpPx, Math.max(4, rpPx * tiltY), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.55)';
    ctx.beginPath();
    ctx.ellipse(cx, eY, raPx, Math.max(4, raPx * tiltY), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Real solved trajectory projected onto foreshortened orbital plane y = eY
  const traj = sampleConicTrajectory(conic, { steps: 140, maxRe: 5.0 });
  const trajColor = conic.regime === 'hyperbolic' ? pal.rose
    : conic.regime === 'parabolic' ? pal.amber
      : conic.regime === 'suborbital-impact' ? '#f97316'
        : pal.accentStrong;
  ctx.save();
  ctx.strokeStyle = trajColor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  traj.points.forEach((p, idx) => {
    const rPx = rToDx(Math.max(1.0, p.rRe));
    const ang = Math.atan2(p.yRe, p.xRe);
    const px = cx + rPx * Math.cos(ang);
    const py = eY - rPx * Math.sin(ang) * tiltY;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  if (conic.isClosedBoundOrbit && traj.points.length > 2) ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Real textured Earth centered on the E = ε orbital plane
  drawTexturedPlanet2D(ctx, {
    bodyId: 'earth',
    x: cx,
    y: eY,
    r: earthR,
    sunAngleRad: -Math.PI * 0.25,
    showNightLights: true,
    spinRad: (state.simTimeSec || 0) * 0.04,
    onReady: () => diagramRedrawCb?.()
  });

  // Live spacecraft moving along real conic + vertical K(r) drop-line onto funnel wall
  const frac = ((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1;
  const paced = evaluateConicAtPhaseFrac(conic, traj.points, frac);
  const cur = paced?.point || traj.points[0] || osc;
  const curR = Math.max(1.0, cur.rRe ?? osc.rRe);
  const curAng = (cur.xRe != null && cur.yRe != null) ? Math.atan2(cur.yRe, cur.xRe) : (state.orbPhaseRad || 0);
  const rPx = rToDx(curR);
  const sx = cx + rPx * Math.cos(curAng);
  const sy = eY - rPx * Math.sin(curAng) * tiltY;
  const potCur = solveEffectivePotential({ rRe: curR, hKm2S: conic.hKm2S });
  const yWall = uToY(potCur.gravKm2S2);

  // Vertical amber drop-line from spacecraft to funnel wall (kinetic energy K(r) = E - U(r))
  ctx.save();
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, yWall);
  ctx.stroke();
  ctx.restore();

  // Glowing cyan bead sitting on the potential well wall
  ctx.fillStyle = pal.accentStrong;
  ctx.beginPath();
  ctx.arc(sx, yWall, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Slim emerald velocity arrow along projected tangent
  if (state.layers?.showVectors && cur.vxUnit != null && cur.vyUnit != null) {
    drawArrow2D(ctx, sx, sy, sx + cur.vxUnit * 34, sy - cur.vyUnit * 34 * tiltY, pal.green, 2.0, 7);
  }

  // Golden spacecraft marker
  ctx.fillStyle = pal.sun;
  ctx.beginPath();
  ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const nearZero = Math.abs(eY - yZero) < 18;
  const yZeroLabelY = (nearZero && eY <= yZero) ? yZero + 13 : yZero - 12;
  const eLabelY = (nearZero && eY > yZero) ? eY + 14 : eY - 12;
  const labels = [
    {
      text: `${conic.regimeTh} (e = ${conic.e.toFixed(2)})`,
      x: cx,
      y: Math.max(topY + 14, Math.min(yZero, eY) - 24),
      color: trajColor,
      fontSize: 12,
      fontWeight: 700,
      priority: 3
    },
    { text: 'โลก', x: cx, y: eY + earthR + 13, anchorX: cx, anchorY: eY + earthR, priority: 2 },
    { text: 'หลุมศักย์โน้มถ่วง U(r) = −μ/r', x: cx, y: yBottom + 14, color: pal.accentStrong, fontSize: 11, priority: 3 },
    { text: 'E = 0 (หลุดพ้น)', x: Math.max(60, cx - rOuterPx + 42), y: yZeroLabelY, tier: 'secondary', fontSize: 9.5 },
    { text: `ระดับพลังงาน E = ε`, x: Math.max(70, cx - rOuterPx + 58), y: eLabelY, color: eColor, fontSize: 10, priority: 2 }
  ];
  if (Math.abs(yWall - sy) >= 24) {
    const kSide = sx >= cx ? 18 : -18;
    labels.push({ text: 'K(r)', x: sx + kSide, y: (sy + yWall) * 0.5, color: pal.amber, fontSize: 10 });
  }
  if (conic.isClosedBoundOrbit && Number.isFinite(conic.rApoRe)) {
    const rpPx = rToDx(Math.max(1.0, conic.rPeriRe));
    const raPx = rToDx(Math.min(5.0, conic.rApoRe));
    labels.push({ text: 'rₚ', x: cx - rpPx - 10, y: eY + 13, color: pal.rose, fontSize: 10 });
    labels.push({ text: 'rₐ', x: cx + raPx + 10, y: eY + 13, color: pal.amber, fontSize: 10 });
  }

  drawLabeledList(ctx, labels, w, h, state, isDark, xOffset);

  const keLive = cur.keKm2S2 ?? Math.max(0, conic.specEnergyKm2S2 - potCur.gravKm2S2);
  const peLive = cur.peKm2S2 ?? potCur.gravKm2S2;
  drawVirialInset(ctx, w, h, conic, isDark, {
    rRe: curR,
    keKm2S2: keLive,
    peKm2S2: peLive,
    kKm2S2: keLive,
    uEffKm2S2: potCur.uEffKm2S2
  }, xOffset);
}

function renderMode2A(ctx, w, h, state, isDark, xOffset) {
  const pal = getPalette(isDark);
  const pr = TWO_BODY_PRESETS[state.twoBodyPresetId] || TWO_BODY_PRESETS['pluto-charon'];
  const tb = solveTwoBodySystem({
    presetId: state.twoBodyPresetId,
    q: state.massRatioQ,
    e: state.twoBodyEcc,
    meanAnomalyDeg: state.twoBodyMeanDeg
  });
  const cx = w * 0.5;
  const cy = h * 0.54;
  const a2Norm = 1 / (1 + tb.q);
  const a1Norm = tb.q / (1 + tb.q);
  const scale = Math.min(w * 0.36, h * 0.36) / (a2Norm * (1 + tb.e) + 0.16);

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
  drawBodyOrbit(a1Norm, -1, pr.primaryColor, true);
  drawBodyOrbit(a2Norm, 1, pr.secondaryColor, false);

  const x1 = cx + tb.r1Norm.x * scale;
  const y1 = cy - tb.r1Norm.y * scale;
  const x2 = cx + tb.r2Norm.x * scale;
  const y2 = cy - tb.r2Norm.y * scale;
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

  const r1Px = state.trueScale ? Math.max(3, tb.primaryRadiusFrac * scale) : 15 + 10 * (1 - Math.min(0.8, tb.q));
  const r2Px = state.trueScale ? Math.max(2, r1Px * Math.min(0.6, Math.cbrt(tb.q))) : 8 + 10 * Math.min(1, tb.q);
  if (pr.id === 'earth-moon') {
    drawTexturedPlanet2D(ctx, { bodyId: 'earth', x: x1, y: y1, r: r1Px, showNightLights: true, onReady: () => diagramRedrawCb?.() });
    drawTexturedPlanet2D(ctx, { bodyId: 'moon', x: x2, y: y2, r: r2Px, onReady: () => diagramRedrawCb?.() });
  } else if (pr.id === 'pluto-charon') {
    drawTexturedPlanet2D(ctx, { bodyId: 'pluto', x: x1, y: y1, r: r1Px, onReady: () => diagramRedrawCb?.() });
    drawTexturedPlanet2D(ctx, { bodyId: 'charon', x: x2, y: y2, r: r2Px, onReady: () => diagramRedrawCb?.() });
  } else {
    drawSun2D(ctx, x1, y1, r1Px);
    ctx.fillStyle = pr.secondaryColor;
    ctx.beginPath(); ctx.arc(x2, y2, r2Px, 0, Math.PI * 2); ctx.fill();
  }

  drawLabeledList(ctx, [
    { text: `จุดศูนย์กลางมวล (${tb.barycenterExternal ? 'นอกดาว' : 'ในดาว'})`, x: cx, y: cy + 22, color: pal.amber, fontSize: 11, priority: 3 },
    { text: `${pr.m1Label} (v₁=${tb.v1Kms.toFixed(2)} km/s)`, x: x1, y: y1 - r1Px - 14, anchorX: x1, anchorY: y1 - r1Px, fontSize: 11 },
    { text: `${pr.m2Label} (v₂=${tb.v2Kms.toFixed(2)} km/s)`, x: x2, y: y2 - r2Px - 14, anchorX: x2, anchorY: y2 - r2Px, fontSize: 11 }
  ], w, h, state, isDark, xOffset);
}

function renderMode2B(ctx, w, h, state, isDark, xOffset) {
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
  const scale = Math.min(w, h) * 0.33 / Math.max(1.8, el.aAu * (1 + el.e));

  const proj = (pt) => {
    const yaw = -32 * DEG2RAD;
    const pitch = 28 * DEG2RAD;
    const x1 = pt.x * Math.cos(yaw) - pt.y * Math.sin(yaw);
    const y1 = pt.x * Math.sin(yaw) + pt.y * Math.cos(yaw);
    const z1 = pt.z;
    return {
      sx: cx + x1 * scale,
      sy: cy - (z1 * Math.cos(pitch) + y1 * Math.sin(pitch)) * scale
    };
  };

  // Translucent reference plane (Z = 0)
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.09)' : 'rgba(7, 89, 133, 0.07)';
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.35)' : 'rgba(7, 89, 133, 0.30)';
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
  ctx.lineWidth = 1.6;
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

  // Exact parametric [0..angle] arcs matching 3D (Ω, i, ω, ν — zero acos flip!)
  const arcR = el.aAu * 0.42;
  const labels = [];
  const arcs = sampleOrbitalElementArcs(params, {
    rOmega: arcR, rInc: arcR * 0.96, rArgp: arcR * 1.20, rNu: arcR * 0.72, steps: 28
  });
  const drawParamArc = (arr, col, labelTxt, dy = -8) => {
    if (!arr || arr.length < 2) return null;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    arr.forEach((p3, idx) => {
      const p = proj(p3);
      if (idx === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.stroke();
    const mid = proj(arr[Math.floor(arr.length * 0.5)]);
    return { text: labelTxt, x: mid.sx, y: mid.sy + dy, color: col, fontSize: 10.5 };
  };

  const lO = drawParamArc(arcs.omegaBigArc, pal.amber, `Ω=${el.omegaBigDeg.toFixed(0)}°`, -8);
  const lI = drawParamArc(arcs.incArc, pal.violet, `i=${el.iDeg.toFixed(0)}°`, -16);
  const lW = drawParamArc(arcs.omegaSmallArc, pal.green, `ω=${el.omegaSmallDeg.toFixed(0)}°`, -8);
  const lNu = drawParamArc(arcs.nuArc, pal.rose, `ν=${el.nuDeg.toFixed(0)}°`, 12);
  [lO, lI, lW, lNu].filter(Boolean).forEach((lb) => labels.push(lb));

  // Angular momentum normal ĥ & Z axis
  const zTip = proj({ x: 0, y: 0, z: el.aAu * 0.72 });
  const hTip = proj({ x: el.normalVec.x * el.aAu * 0.72, y: el.normalVec.y * el.aAu * 0.72, z: el.normalVec.z * el.aAu * 0.72 });
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(vx0.sx, vx0.sy); ctx.lineTo(zTip.sx, zTip.sy); ctx.stroke();
  ctx.setLineDash([]);
  drawArrow2D(ctx, vx0.sx, vx0.sy, hTip.sx, hTip.sy, pal.violet, 1.9, 7);

  // Periapsis vector & dot
  const pDot = proj(el.periVec);
  ctx.strokeStyle = pal.green;
  ctx.lineWidth = 1.3;
  ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(vx0.sx, vx0.sy); ctx.lineTo(pDot.sx, pDot.sy); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = pal.green;
  ctx.beginPath(); ctx.arc(pDot.sx, pDot.sy, 4.0, 0, Math.PI * 2); ctx.fill();

  // Central focus & body
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(vx0.sx, vx0.sy, 9.5, 0, Math.PI * 2); ctx.fill();

  const b = proj(el.rVec);
  if (state.layers?.showVectors) {
    const vTip = proj({ x: el.rVec.x + el.vVec.x * 0.02, y: el.rVec.y + el.vVec.y * 0.02, z: el.rVec.z + el.vVec.z * 0.02 });
    drawArrow2D(ctx, b.sx, b.sy, vTip.sx, vTip.sy, pal.green, 2.0, 7);
  }
  ctx.fillStyle = el.motionType === 'retrograde' ? pal.rose : pal.accentStrong;
  ctx.beginPath(); ctx.arc(b.sx, b.sy, 6.2, 0, Math.PI * 2); ctx.fill();

  // Ascending & Descending node dots
  ctx.fillStyle = pal.green;
  ctx.beginPath(); ctx.arc(n1.sx, n1.sy, 4.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pal.muted;
  ctx.beginPath(); ctx.arc(n2.sx, n2.sy, 3.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  labels.push(
    { text: 'แกน +X (ϒ)', x: vx1.sx + 10, y: vx1.sy + 14, color: pal.amber, fontSize: 10.5 },
    { text: 'ĥ', x: hTip.sx + 10, y: hTip.sy - 6, color: pal.violet, fontSize: 11.5 },
    { text: 'จุดใกล้สุด P', x: pDot.sx + 10, y: pDot.sy + 12, color: pal.green, fontSize: 10.5 },
    { text: 'โหนดขึ้น', x: n1.sx, y: n1.sy - 14, color: pal.green, fontSize: 11 },
    { text: el.motionLabelTh, x: b.sx, y: b.sy - 16, color: el.motionType === 'retrograde' ? pal.rose : pal.accentStrong, priority: 3 }
  );
  drawLabeledList(ctx, labels, w, h, state, isDark, xOffset);
}

function renderMode3A(ctx, w, h, state, isDark, xOffset) {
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

  // Subtle potential-well depth glow under M1/M2 when in 'well' mode
  if (state.cr3bpSurfaceMode !== 'flat' && state.layers?.showContours) {
    const g1 = toScreen(lg.m1Pos.x, lg.m1Pos.y);
    const rg = ctx.createRadialGradient(g1.sx, g1.sy, 8, g1.sx, g1.sy, scale * 1.15);
    rg.addColorStop(0, isDark ? 'rgba(56,189,248,0.28)' : 'rgba(7,89,133,0.18)');
    rg.addColorStop(1, 'rgba(15,23,42,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(g1.sx, g1.sy, scale * 1.15, 0, Math.PI * 2); ctx.fill();
  }

  // Marching-Squares equipotential contour polylines (8 levels, L1–L3 critical amber)
  if (state.cr3bpShowEquipotential !== false) {
    const contours = extractCr3bpContours(lg.mu, null, { gridN: 56 });
    ctx.save();
    contours.forEach((iso) => {
      ctx.strokeStyle = iso.isCritical
        ? (isDark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(180, 83, 9, 0.62)')
        : (isDark ? 'rgba(125, 211, 252, 0.42)' : 'rgba(7, 89, 133, 0.36)');
      ctx.lineWidth = iso.isCritical ? 1.5 : 1.0;
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of iso.segments) {
        const p1 = toScreen(x1, y1);
        const p2 = toScreen(x2, y2);
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
      }
      ctx.stroke();
    });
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
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  lg.haloL2Path.forEach((p, idx) => {
    const sp = toScreen(p.x, p.y);
    if (idx === 0) ctx.moveTo(sp.sx, sp.sy); else ctx.lineTo(sp.sx, sp.sy);
  });
  ctx.stroke();

  // Trojan swarms at L4/L5
  const drawTrojan = (path, col) => {
    ctx.fillStyle = col;
    for (let i = 0; i < path.length; i += 3) {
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
  drawLabeledList(ctx, labels, w, h, state, isDark, xOffset);
}

function renderMode3B(ctx, w, h, state, isDark, xOffset) {
  const pal = getPalette(isDark);
  const pId = ROCHE_PRIMARY_PRESETS[state.rochePrimaryId] ? state.rochePrimaryId : 'saturn';
  const rc = solveRocheLimit({
    primaryId: pId,
    rhoRatio: state.rocheRhoRatio,
    distanceRp: state.rocheDistanceRp,
    bodyType: state.rocheBodyType
  });
  const cx = w * 0.30;
  const cy = h * 0.54;
  // Lock primary radius strictly to 1.0 * pxPerR and keep full Saturn left ring inside embed viewport!
  const pxPerR = Math.min((w * 0.50) / 4.2, h * 0.185);
  const rPrimPx = 1.0 * pxPerR;

  // Roche threshold arcs
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = pal.rose;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, rc.dRigidRp * pxPerR, -0.78, 0.78); ctx.stroke();
  ctx.strokeStyle = pal.amber;
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(cx, cy, rc.dFluidRp * pxPerR, -0.78, 0.78); ctx.stroke();
  ctx.restore();

  // Switchable primary body (Saturn + rings, Jupiter, Earth, Neptune)
  if (pId === 'neptune') {
    const ng = ctx.createRadialGradient(cx - rPrimPx * 0.3, cy - rPrimPx * 0.3, rPrimPx * 0.1, cx, cy, rPrimPx * 0.92);
    ng.addColorStop(0, '#60a5fa');
    ng.addColorStop(0.55, '#2563eb');
    ng.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = ng;
    ctx.beginPath(); ctx.arc(cx, cy, rPrimPx * 0.92, 0, Math.PI * 2); ctx.fill();
  } else {
    drawTexturedPlanet2D(ctx, {
      bodyId: pId,
      x: cx,
      y: cy,
      r: rc.hasRings ? rPrimPx * 0.82 : rPrimPx * 0.92,
      axialTiltRad: rc.hasRings ? -0.22 : 0,
      showRings: rc.hasRings,
      showNightLights: pId === 'earth',
      onReady: () => diagramRedrawCb?.()
    });
  }

  const mx = cx + rc.distanceRp * pxPerR;
  const my = cy;
  const mRad = state.trueScale ? Math.max(8, rPrimPx * 0.14) : Math.max(16, rPrimPx * 0.34);

  // Disrupted ring debris stream
  if (rc.ringSpread > 0.05) {
    ctx.save();
    for (let i = 0; i < 84; i += 1) {
      const ang = ((i - 42) / 42) * rc.ringSpread * 0.62;
      const dr = ((i * 37) % 21 - 10) * 1.45;
      const rr = rc.distanceRp * pxPerR + dr;
      ctx.fillStyle = isDark ? 'rgba(253, 224, 71, 0.68)' : 'rgba(180, 83, 9, 0.55)';
      ctx.beginPath(); ctx.arc(cx + rr * Math.cos(ang), cy + rr * Math.sin(ang), 2.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // Smoothly fade intact NASA LRO textured Moon core as ring disruption deepens
  const coreAlpha = Math.max(0.28, 1 - rc.ringSpread * 0.72);
  ctx.save();
  ctx.globalAlpha = coreAlpha;
  ctx.translate(mx, my);
  ctx.save();
  ctx.scale(rc.stretchRatio, 1 / Math.sqrt(rc.stretchRatio));
  drawTexturedPlanet2D(ctx, {
    bodyId: 'moon',
    x: 0,
    y: 0,
    r: mRad,
    sunAngleRad: Math.PI,
    onReady: () => diagramRedrawCb?.()
  });
  ctx.restore();

  if (state.layers?.showVectors) {
    ctx.globalAlpha = 1;
    for (const v of rc.tidalVectors) {
      const ox = v.nx * mRad * rc.stretchRatio * 0.9;
      const oy = v.ny * mRad / Math.sqrt(rc.stretchRatio) * 0.9;
      drawArrow2D(ctx, ox, oy, ox + v.fx * 14, oy + v.fy * 14, pal.rose, 1.7, 6);
    }
  }
  ctx.restore();

  drawLabeledList(ctx, [
    { text: `${rc.primaryNameTh} (1.0 R)`, x: cx, y: cy + rPrimPx + 18, priority: 2 },
    { text: `ขีดจำกัดแข็ง ${rc.dRigidRp.toFixed(2)} R`, x: cx + rc.dRigidRp * pxPerR, y: cy - rPrimPx - 28, color: pal.rose, fontSize: 10.5 },
    { text: `ขีดจำกัดของเหลว ${rc.dFluidRp.toFixed(2)} R`, x: cx + rc.dFluidRp * pxPerR, y: cy + rPrimPx + 30, color: pal.amber, fontSize: 10.5 },
    { text: rc.disruptionLabelTh, x: mx, y: my - mRad - 32, color: rc.disruptionState === 'disrupted' ? pal.rose : pal.accentStrong, fontWeight: 700, priority: 3 }
  ], w, h, state, isDark, xOffset);
}

function renderMode4A(ctx, w, h, state, isDark, xOffset) {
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
  const satNow = evaluateSatelliteAtTime({
    aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, elapsedSec: state.satElapsedSec
  });

  const cx = w * 0.40;
  const cy = h * 0.54;
  const maxKm = Math.max(46000, sat.raKm * 1.15);
  const earthR = Math.max(18, Math.min(w, h) * 0.082);
  const mapR = (rKm) => {
    const t = Math.max(0, (rKm - R_EARTH_EQ_KM) / (maxKm - R_EARTH_EQ_KM));
    const scaleSpan = Math.min(w * 0.28, h * 0.34);
    return state.trueScale ? earthR + t * scaleSpan : earthR + Math.sqrt(t) * scaleSpan;
  };

  // Reference GEO dashed ring
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = pal.orbit;
  ctx.beginPath(); ctx.arc(cx, cy, mapR(GEO_RADIUS_KM), 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Real NASA Earth + golden night city lights (Engine v4.0, 0 WebGL)
  drawTexturedPlanet2D(ctx, {
    bodyId: 'earth',
    x: cx,
    y: cy,
    r: earthR,
    showNightLights: true,
    spinRad: (state.simTimeSec || 0) * 0.05,
    onReady: () => diagramRedrawCb?.()
  });

  // Active orbit rotated by argPeriDeg so Molniya (270°) shows true geometry
  const wRad = (pr.argPeriDeg || 0) * DEG2RAD;
  const sampleMappedOrbit = (pKm, ecc, rotRad) => {
    const pts = [];
    for (let k = 0; k <= 108; k += 1) {
      const nu = (k / 108) * Math.PI * 2;
      const denom = 1 + ecc * Math.cos(nu);
      if (denom <= 0.02) continue;
      const rKm = Math.min(maxKm * 1.15, pKm / denom);
      if (rKm < R_EARTH_EQ_KM) continue;
      const rPx = mapR(rKm);
      const ang = nu + rotRad;
      pts.push({ x: cx + rPx * Math.cos(ang), y: cy - rPx * Math.sin(ang) });
    }
    return pts;
  };
  const pKm = sat.aKm * (1 - sat.e * sat.e);
  const orbPts = sampleMappedOrbit(pKm, sat.e, wRad);
  ctx.strokeStyle = sat.isGeo ? pal.amber : pal.accentStrong;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  orbPts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();

  // Post-burn transfer preview (deltaV != 0)
  const labels = [
    { text: 'โลก', x: cx - earthR - 18, y: cy + 4, anchorX: cx - earthR, anchorY: cy, priority: 2 },
    { text: 'วงโคจร GEO', x: cx, y: cy - mapR(GEO_RADIUS_KM) - 10, tier: 'secondary', fontSize: 10.5 }
  ];
  if (Math.abs(sat.deltaVKms) > 0.05) {
    const pAfter = sat.rpKm * (1 + sat.eAfter * (sat.postBurnBurnAtApoapsis ? -1 : 1));
    ctx.save();
    ctx.strokeStyle = sat.isReentry ? '#f97316' : sat.isPostBurnEscape ? pal.rose : pal.green;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (sat.isPostBurnEscape) {
      const nuMax = Math.acos(Math.max(-1, Math.min(1, -1 / Math.max(1.01, sat.eAfter)))) - 0.12;
      for (let k = 0; k <= 64; k += 1) {
        const nu = -nuMax + (k / 64) * 2 * nuMax;
        const rKm = (sat.rpKm * (1 + sat.eAfter)) / Math.max(0.05, 1 + sat.eAfter * Math.cos(nu));
        if (rKm > maxKm * 1.18) continue;
        const rPx = mapR(rKm);
        const px = cx + rPx * Math.cos(nu + wRad);
        const py = cy - rPx * Math.sin(nu + wRad);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      labels.push({ text: 'หลุดพ้นหลังจุดจรวด', x: cx + mapR(sat.rpKm) + 34, y: cy - 32, color: pal.rose, fontSize: 10.5 });
    } else {
      const pAfterKm = sat.aAfterKm * (1 - sat.eAfter * sat.eAfter);
      const afterPts = sampleMappedOrbit(Math.abs(pAfterKm || pAfter), sat.eAfter, sat.postBurnBurnAtApoapsis ? wRad + Math.PI : wRad);
      afterPts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      if (sat.isReentry) {
        labels.push({ text: 'ตกกลับสู่บรรยากาศ', x: cx - earthR - 36, y: cy - 10, color: '#f97316', fontSize: 10.5 });
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Inclined plane-change cue (Δi > 0)
  if (sat.planeChangeDeg > 0.5) {
    ctx.save();
    ctx.strokeStyle = pal.violet;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.6;
    const rRef = mapR(sat.rpKm);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rRef, Math.max(6, rRef * Math.cos(sat.planeChangeDeg * DEG2RAD)), -0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Satellite marker locked to Keplerian true anomaly + argPeriDeg
  const curRpx = mapR(satNow.rKm);
  const satAng = satNow.nuRad + wRad;
  const sx = cx + curRpx * Math.cos(satAng);
  const sy = cy - curRpx * Math.sin(satAng);
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  labels.push({ text: `${pr.nameTh} (${sat.periodHr.toFixed(1)} ชม.)`, x: sx, y: sy - 16, color: sat.isGeo ? pal.amber : pal.accentStrong, priority: 3 });
  drawLabeledList(ctx, labels, w, h, state, isDark, xOffset);

  drawGroundTrackInset(ctx, w, h, sat, track, satNow, isDark, xOffset);
}

function renderMode4B(ctx, w, h, state, isDark, xOffset) {
  const pal = getPalette(isDark);
  const ga = solveGravityAssist({
    planetId: state.gaPlanetId,
    vInfInKms: state.gaVInfKms,
    rpPlanetRadii: state.gaRpRadii,
    approachSide: state.gaApproachSide,
    progress: state.gaProgress
  });
  const hyp = sampleGravityAssistHyperbola(ga, { steps: 100, maxRMult: 8.5 });
  const cx = w * 0.39;
  const cy = h * 0.54;
  const pxPerR = Math.min(w * 0.28, h * 0.32) / Math.max(4.5, ga.rpPlanetRadii * 1.45 + 1.5);
  const pR = Math.max(12, pxPerR);
  const toX = (xR) => cx + xR * pxPerR;
  const toY = (yR) => cy - yR * pxPerR;

  // Dashed incoming & outgoing asymptotes
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.42)' : 'rgba(71,85,105,0.38)';
  ctx.lineWidth = 1.2;
  const asLen = Math.min(w, h) * 0.38;
  ctx.beginPath();
  ctx.moveTo(cx - hyp.asymptoteIn.ux * asLen, cy + hyp.asymptoteIn.uy * asLen);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx + hyp.asymptoteOut.ux * asLen, cy - hyp.asymptoteOut.uy * asLen);
  ctx.stroke();
  ctx.restore();

  // Planet velocity arrow Vp (+X)
  drawArrow2D(ctx, cx, cy, cx + 68, cy, pal.amber, 2.3, 8);

  // Exact planetocentric hyperbolic trajectory r(ν) = p / (1 + e cos ν)
  const isTrailing = ga.approachSide === 'trailing';
  ctx.save();
  ctx.strokeStyle = isTrailing ? pal.green : pal.rose;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  hyp.points.forEach((pt, idx) => {
    const px = toX(pt.xR);
    const py = toY(pt.yR);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();

  // Periapsis marker rp
  const periX = toX(hyp.periPt.xR);
  const periY = toY(hyp.periPt.yR);
  ctx.fillStyle = pal.accentStrong;
  ctx.beginPath(); ctx.arc(periX, periY, 3.6, 0, Math.PI * 2); ctx.fill();

  // Deflection angle arc δ around planet
  if (ga.deltaDeg > 2) {
    ctx.save();
    ctx.strokeStyle = pal.violet;
    ctx.lineWidth = 1.6;
    const a1 = -ga.inAngRad;
    const a2 = -ga.outAngRad;
    const rArc = Math.max(pR + 12, 34);
    ctx.beginPath();
    ctx.arc(cx, cy, rArc, a1, a2, !isTrailing);
    ctx.stroke();
    ctx.restore();
  }

  // Moving spacecraft on exact hyperbola
  const cp = hyp.craftAtProgress;
  const sx = toX(cp.xR);
  const sy = toY(cp.yR);
  if (state.layers?.showVectors) {
    drawArrow2D(ctx, sx, sy, sx + cp.vxUnit * 34, sy - cp.vyUnit * 34, isTrailing ? pal.green : pal.rose, 1.9, 7);
  }
  ctx.fillStyle = pal.sun;
  ctx.beginPath(); ctx.arc(sx, sy, 5.5, 0, Math.PI * 2); ctx.fill();

  // Real NASA planet disc (+ Saturn rings when Saturn selected — Engine v4.0, 0 WebGL)
  drawTexturedPlanet2D(ctx, {
    bodyId: ga.planet.id || 'jupiter',
    x: cx,
    y: cy,
    r: pR,
    axialTiltRad: ga.planet.id === 'saturn' ? -0.24 : 0,
    showRings: ga.planet.id === 'saturn',
    showNightLights: ga.planet.id === 'earth',
    onReady: () => diagramRedrawCb?.()
  });

  drawLabeledList(ctx, [
    { text: ga.planet.nameTh, x: cx - 6, y: cy + pR + 18, priority: 2 },
    { text: 'Vp', x: cx + 76, y: cy + 12, color: pal.amber, fontSize: 11 },
    { text: `δ = ${ga.deltaDeg.toFixed(1)}°`, x: cx + 18, y: cy - pR - 30, color: pal.violet, fontSize: 10.5 },
    { text: `rp ${ga.rpPlanetRadii.toFixed(1)} R`, x: periX + (isTrailing ? -24 : 24), y: periY + 14, color: pal.accentStrong, fontSize: 10 },
    { text: isTrailing ? 'เฉียดด้านหลัง (+ความเร็ว)' : 'เฉียดด้านหน้า (−ความเร็ว)', x: sx + (isTrailing ? -28 : 28), y: Math.max(80, sy - 24), color: isTrailing ? pal.green : pal.rose, fontWeight: 700, priority: 3 }
  ], w, h, state, isDark, xOffset);

  drawGravityAssistInset(ctx, w, h, ga, isDark, xOffset);
}

export function renderDiagram2D(ctx, w, h, state, isDark = true, opts = {}) {
  const resetOverlays = opts?.resetOverlays !== false;
  const xOffset = opts?.xOffset || 0;
  if (resetOverlays) resetCmOverlayRects();
  drawBackdrop(ctx, w, h, isDark, opts);
  const effDark = opts?.printWhite ? false : true;
  const sub = getActiveParamSubview(state);
  if (sub === '1A') renderMode1A(ctx, w, h, state, effDark, xOffset);
  else if (sub === '1B') renderMode1B(ctx, w, h, state, effDark, xOffset);
  else if (sub === '2A') renderMode2A(ctx, w, h, state, effDark, xOffset);
  else if (sub === '2B') renderMode2B(ctx, w, h, state, effDark, xOffset);
  else if (sub === '3A') renderMode3A(ctx, w, h, state, effDark, xOffset);
  else if (sub === '3B') renderMode3B(ctx, w, h, state, effDark, xOffset);
  else if (sub === '4A') renderMode4A(ctx, w, h, state, effDark, xOffset);
  else renderMode4B(ctx, w, h, state, effDark, xOffset);
}
