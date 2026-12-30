/**
 * Celestial Mechanics Lab — Main App Controller
 * Strict On-Demand rAF (IdleRAF = 0 when paused), ?embed=1 boots in 2D Diagram (0 WebGL),
 * 8 Auto-Checked Missions (0/8 initial), 2-way MissionHud <-> MechBar exclusion,
 * Quiz Bridge & Offline PWA.
 */

import { solveConicFromLaunch, applyTurntableDrag } from './core/physics-conics-energy.js?v=1';
import { TWO_BODY_PRESETS, solveTwoBodySystem, solveOrbitalElements3D } from './core/physics-twobody-elements.js?v=1';
import { CR3BP_PRESETS, solveLagrangePoints, solveRocheLimit } from './core/physics-lagrange-roche.js?v=1';
import { SATELLITE_PRESETS, solveSatelliteOrbit, solveGravityAssist } from './core/physics-maneuvers-satellites.js?v=1';
import {
  CM_BRIDGE_SCHEMA,
  QUICK_SCENARIOS,
  GLOSSARY_TERMS,
  getActiveParamSubview,
  computeDynamicMechanismSummary
} from './core/scenarios.js?v=1';
import {
  createInitialState,
  LAB_MISSIONS,
  canUnlockMissionSolve,
  evaluateMission
} from './core/missions.js?v=1';
import { renderDiagram2D } from './render/diagram-2d.js?v=1';
import { renderCelestial3D, setCelestial3DRedrawCallback, disposeCelestial3D } from './render/diorama-celestial-3d.js?v=1';
import { renderMiniChart } from './render/mini-chart.js?v=1';
import { renderLiveCharts } from './render/charts.js?v=1';
import { renderStaticMath, texToHtml } from '../share/math-core.js?v=13';
import { parseSimBridgeParams } from '../share/sim-bridge.js?v=13';
import { attachSharedLabControls, initPhysicsGoldenUx, syncCameraHintTip } from '../share/physics-lab-shell.js?v=13';
import { applyExternalThemeSync } from '../share/aurora-sidebar.js?v=13';
import {
  registerLabMissions,
  recordMissionComplete,
  markMissionAssisted,
  clearMissionAssisted,
  isMissionAssisted,
  recordSimInteract,
  bindSimInteractListeners
} from '../share/sim-gamification.js?v=13';

const LAB_KEY = 'celestial-mechanics';
const STANDALONE_URL = 'https://golftaweerak.github.io/celestial-mechanics/';
const MISSIONS_DONE_KEY = 'cm_missions_done_v1';
const TIP_KEY = 'cm_tip_dismissed_v1';
const SPEEDS = [0.25, 0.5, 1, 2];

const SUB_VIEWS = {
  mode1: [
    { key: '1A', label: 'ปืนใหญ่นิวตัน & ภาคตัดกรวย' },
    { key: '1B', label: 'หลุมศักย์ & วิเรียล' }
  ],
  mode2: [
    { key: '2A', label: 'ระบบสองมวล' },
    { key: '2B', label: 'องค์ประกอบ 6 ตัว' }
  ],
  mode3: [
    { key: '3A', label: 'จุดลากรองจ์ L1–L5' },
    { key: '3B', label: 'แรงไทดัล & โรช' }
  ],
  mode4: [
    { key: '4A', label: 'ดาวเทียม & Δv' },
    { key: '4B', label: 'เหวี่ยงตัวความโน้มถ่วง' }
  ]
};

function isDarkMode() {
  const root = document.documentElement;
  return root.classList.contains('dark')
    || root.getAttribute('data-color-mode') === 'dark'
    || root.getAttribute('data-theme') === 'dark';
}

function syncThemeMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDarkMode() ? '#060b19' : '#eef2f9');
}

export function initCelestialMechanicsApp({ initAuroraSidebar, toggleColorMode }) {
  if (document.documentElement.getAttribute('data-theme') === 'night-vision') {
    document.documentElement.removeAttribute('data-theme');
  }

  const state = createInitialState();
  const parsedBridge = parseSimBridgeParams(window.location.search, { ...CM_BRIDGE_SCHEMA, speeds: SPEEDS });
  const isEmbed = parsedBridge.isEmbed;
  if (parsedBridge.meta.preset) {
    const sc = QUICK_SCENARIOS.find((x) => x.id === parsedBridge.meta.preset);
    if (sc?.patch) Object.assign(state, sc.patch);
  }
  Object.assign(state, parsedBridge.patch);
  if (isEmbed && !parsedBridge.meta.explicitView) {
    state.viewMode = 'diagram';
  }
  if (parsedBridge.meta.mechOverride !== null) {
    state.layers.showMechBar = parsedBridge.meta.mechOverride;
  }
  if (parsedBridge.meta.theme || parsedBridge.meta.shop) {
    applyExternalThemeSync({ colorMode: parsedBridge.meta.theme, shopTheme: parsedBridge.meta.shop });
  }
  syncThemeMeta();

  const cam = { yawDeg: 28, pitchDeg: 30, zoom: 1.0 };
  let activeMissionId = null;
  let missionAttempts = 0;
  let missionHintViewed = false;
  let completedMissions = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(MISSIONS_DONE_KEY) || '[]');
    if (Array.isArray(saved)) completedMissions = new Set(saved);
  } catch { /* ignore */ }
  const saveMissions = () => {
    try { localStorage.setItem(MISSIONS_DONE_KEY, JSON.stringify([...completedMissions])); } catch { /* ignore */ }
  };

  initAuroraSidebar?.({
    sidebarId: 'controlSidebar',
    toggleBtnId: 'ggSidebarToggleBtn',
    closeBtnId: 'ggSidebarCloseBtn',
    defaultOpenDesktop: !isEmbed,
    currentLab: LAB_KEY
  });

  registerLabMissions(LAB_KEY, LAB_MISSIONS.length);
  bindSimInteractListeners(LAB_KEY);

  const goldenUx = initPhysicsGoldenUx({
    storageKey: 'cm_show_all_params_v1',
    glossaryTerms: GLOSSARY_TERMS,
    sidebarId: 'controlSidebar',
    popoverId: 'cmTermPopover',
    showAllId: 'chkShowAllParams',
    chartsSheetBtnId: 'cmChartsSheetBtn',
    onBeforeOpenSheet: () => {
      if (quickBarOpen) setQuickBarOpen(false);
    }
  });

  const canvas = document.getElementById('cmCanvas');
  const ctx = canvas?.getContext('2d');
  const panelStage = document.getElementById('panelStage');
  const panelCharts = document.getElementById('panelCharts');
  const subViewBar = document.getElementById('cmSubViewBar');
  const mechBar = document.getElementById('cmMechanismBar');
  const tipEl = document.getElementById('cmFirstTimeTip');
  const displayPop = document.getElementById('cmDisplayPopover');
  const displayBtn = document.getElementById('cmDisplayBtn');
  const playBtn = document.getElementById('cmPlayBtn');
  const speedBtn = document.getElementById('cmSpeedBtn');
  const dockStatus = document.getElementById('cmDockStatus');
  const miniCard = document.getElementById('cmMiniChartCard');
  const miniCanvas = document.getElementById('cmMiniChartCanvas');
  const splitBtn = document.getElementById('cmSplitBtn');
  const quickWrap = document.getElementById('cmQuickWrap');
  const quickBar = document.getElementById('cmQuickBar');
  const quickToggleBtn = document.getElementById('cmQuickToggleBtn');

  let webglFellBack = false;
  let rafId = 0;
  let dampRafId = 0;
  let lastFrameMs = 0;
  let dampLastMs = 0;
  let velYaw = 0;
  let velPitch = 0;
  let quickBarOpen = false;
  let cachedW = 0;
  let cachedH = 0;
  let miniUserToggled = false;

  const syncMiniCollapseLabel = () => {
    const btn = document.getElementById('cmMiniCollapseBtn');
    if (btn && miniCard) {
      btn.textContent = miniCard.classList.contains('is-collapsed') ? 'กราฟ' : 'พับ';
    }
  };
  const syncMiniCollapseForViewport = () => {
    if (!miniCard || miniUserToggled) return;
    const sub = getActiveParamSubview(state);
    const hasInset = ['1B', '4A', '4B'].includes(sub);
    if (hasInset || window.innerWidth < 1024 || window.innerHeight < 760) {
      miniCard.classList.add('is-collapsed');
    } else {
      miniCard.classList.remove('is-collapsed');
    }
    syncMiniCollapseLabel();
  };
  syncMiniCollapseForViewport();

  const syncAllSliderFills = () => {
    document.querySelectorAll('#controlSidebar input[type="range"], #cmQuickBar input[type="range"]').forEach((el) => {
      const min = Number(el.min || 0);
      const max = Number(el.max || 100);
      const val = Number(el.value || 0);
      const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
      el.style.setProperty('--gg-slider-pct', `${pct.toFixed(1)}%`);
    });
  };

  const measureStageHudAvoidRects = () => {
    if (!canvas) return [];
    const cRect = canvas.getBoundingClientRect();
    const out = [];
    const sels = ['#cmMechanismBar', '#cmMissionHud', '#cmMiniChartCard', '#cmControlDock', '#cmQuickWrap', '.pl-stage-top', '#cmFirstTimeTip'];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el || el.hidden) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      out.push({ x: r.left - cRect.left, y: r.top - cRect.top, w: r.width, h: r.height });
    }
    return out;
  };

  const invalidateMetrics = () => { cachedW = 0; cachedH = 0; };

  function resizeCanvas() {
    if (!canvas) return { w: 0, h: 0 };
    const r = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(r.width || canvas.clientWidth || 800));
    const h = Math.max(200, Math.round(r.height || canvas.clientHeight || 500));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    cachedW = w;
    cachedH = h;
    return { w, h };
  }

  function apply2DFallbackUi() {
    webglFellBack = true;
    state.viewMode = 'diagram';
    document.documentElement.setAttribute('data-webgl-fallback', 'true');
    document.body.classList.add('is-2d-mode');
    document.body.setAttribute('data-view-mode', 'diagram');
    document.querySelectorAll('[data-view-mode]').forEach((btn) => {
      const m = btn.getAttribute('data-view-mode');
      if (m === '3d' || m === 'compare') {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
        btn.classList.remove('is-active');
        btn.setAttribute('aria-pressed', 'false');
      } else {
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
      }
    });
    document.querySelectorAll('[data-webgl-only], [id^="btnResetCam"]').forEach((b) => { b.hidden = true; });
    const span = document.querySelector('.pl-first-tip > span');
    if (span) span.textContent = 'โหมด Diagram 2 มิติ • ลากสไลเดอร์หรือกดเล่นเพื่อดูการเคลื่อนที่';
  }

  function syncViewModeUi() {
    const is2D = state.viewMode === 'diagram' || webglFellBack;
    document.body.classList.toggle('is-2d-mode', is2D);
    document.body.setAttribute('data-view-mode', state.viewMode);
    document.querySelectorAll('[data-view-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-view-mode') === state.viewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    syncCameraHintTip({ state, fellBack: webglFellBack });
    if (is2D) {
      const tipSpan = document.querySelector('.pl-first-tip > span');
      if (tipSpan) tipSpan.textContent = 'โหมด Diagram 2 มิติ • ลากสไลเดอร์หรือกดเล่นเพื่อดูการเคลื่อนที่';
    }
  }

  function renderFrame() {
    const dark = isDarkMode();
    if (state.activeMode === 'charts') {
      renderLiveCharts(state, dark);
      return;
    }
    const { w, h } = cachedW > 0 && cachedH > 0 ? { w: cachedW, h: cachedH } : resizeCanvas();
    if (!ctx || w < 100 || h < 80) return;

    window.__ggCanvasOverlayRects = [];
    state._hudAvoidRects = measureStageHudAvoidRects();

    if (state.viewMode === 'diagram' || webglFellBack) {
      renderDiagram2D(ctx, w, h, state, dark);
    } else if (state.viewMode === 'compare') {
      const half = Math.floor(w * 0.5);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, half, h); ctx.clip();
      const res = renderCelestial3D(ctx, half, h, state, cam, dark);
      ctx.restore();
      if (res?.fellBack) {
        apply2DFallbackUi();
        renderDiagram2D(ctx, w, h, state, dark);
      } else {
        ctx.save();
        ctx.translate(half, 0);
        ctx.beginPath(); ctx.rect(0, 0, w - half, h); ctx.clip();
        renderDiagram2D(ctx, w - half, h, state, dark);
        ctx.restore();
        ctx.strokeStyle = dark ? 'rgba(125,211,252,0.45)' : 'rgba(7,89,133,0.4)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(half, 0); ctx.lineTo(half, h); ctx.stroke();
      }
    } else {
      const res = renderCelestial3D(ctx, w, h, state, cam, dark);
      if (res?.fellBack) {
        apply2DFallbackUi();
        renderDiagram2D(ctx, w, h, state, dark);
      }
    }

    if (miniCard && !miniCard.hidden && miniCanvas) {
      renderMiniChart(miniCanvas, state, dark);
    }
  }

  function updateReadoutsAndHud() {
    const sub = getActiveParamSubview(state);
    const setVal = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    const setIn = (id, val) => { const el = document.getElementById(id); if (el) el.value = String(val); };

    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    setIn('slEta', state.eta); setVal('slEtaVal', state.eta.toFixed(2));
    setIn('slR0', state.r0Re); setVal('slR0Val', `${state.r0Re.toFixed(2)} R`);
    setIn('slGamma', state.gammaDeg); setVal('slGammaVal', `${state.gammaDeg}°`);
    setVal('cm1AReadout', `e = ${conic.e.toFixed(2)} • ${conic.regimeTh} • ε = ${conic.specEnergyKm2S2.toFixed(1)} km²/s²`);
    setIn('slEta1B', state.eta); setVal('slEta1BVal', state.eta.toFixed(2));
    setIn('slR01B', state.r0Re); setVal('slR01BVal', `${state.r0Re.toFixed(2)} R`);
    setVal('cm1BReadout', conic.isBound ? `⟨K⟩ = ${conic.virialAvgK.toFixed(1)} • ⟨U⟩ = ${conic.virialAvgU.toFixed(1)} km²/s²` : `วงโคจรเปิด v∞ = ${conic.vInfKms.toFixed(2)} km/s`);

    const tb = solveTwoBodySystem({ m1Solar: 1.0, m2Solar: state.massRatioQ, aAu: 2.0, e: state.twoBodyEcc, meanAnomalyDeg: state.twoBodyMeanDeg });
    setIn('slMassQ', state.massRatioQ); setVal('slMassQVal', state.massRatioQ.toFixed(3));
    setIn('slTbEcc', state.twoBodyEcc); setVal('slTbEccVal', state.twoBodyEcc.toFixed(2));
    setVal('cm2AReadout', `${tb.barycenterExternal ? 'จุดศูนย์กลางมวลอยู่นอกดาวหลัก' : 'จุดศูนย์กลางมวลอยู่ภายในดาวหลัก'} • a₁=${tb.a1Au.toFixed(2)}, a₂=${tb.a2Au.toFixed(2)} AU`);

    const el = solveOrbitalElements3D({ aAu: state.elemA, e: state.elemE, iDeg: state.elemIncDeg, omegaBigDeg: state.elemRaanDeg, omegaSmallDeg: state.elemArgpDeg, nuDeg: state.elemNuDeg });
    setIn('slElemInc', state.elemIncDeg); setVal('slElemIncVal', `${Math.round(state.elemIncDeg)}°`);
    setIn('slElemEcc', state.elemE); setVal('slElemEccVal', state.elemE.toFixed(2));
    setIn('slElemNu', state.elemNuDeg); setVal('slElemNuVal', `${Math.round(state.elemNuDeg)}°`);
    setIn('slElemA', state.elemA); setVal('slElemAVal', `${state.elemA.toFixed(2)} AU`);
    setIn('slElemRaan', state.elemRaanDeg); setVal('slElemRaanVal', `${Math.round(state.elemRaanDeg)}°`);
    setIn('slElemArgp', state.elemArgpDeg); setVal('slElemArgpVal', `${Math.round(state.elemArgpDeg)}°`);
    setVal('cm2BReadout', `${el.motionLabelTh} • v = ${el.speedKms.toFixed(1)} km/s`);

    const lg = solveLagrangePoints(state.cr3bpMu);
    setIn('slCrMu', state.cr3bpMu); setVal('slCrMuVal', state.cr3bpMu.toFixed(3));
    setVal('cm3AReadout', `M₁/M₂ = ${lg.massRatio.toFixed(1)} • L4/L5: ${lg.isL45Stable ? 'เสถียร' : 'ไม่เสถียร'}`);

    const rc = solveRocheLimit({ rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
    setIn('slRocheD', state.rocheDistanceRp); setVal('slRocheDVal', `${state.rocheDistanceRp.toFixed(2)} R`);
    setIn('slRocheRho', state.rocheRhoRatio); setVal('slRocheRhoVal', state.rocheRhoRatio.toFixed(2));
    setVal('cm3BReadout', `${rc.disruptionLabelTh} • dโรช = ${rc.dActiveRp.toFixed(2)} R`);

    const prSat = SATELLITE_PRESETS[state.satPresetId] || SATELLITE_PRESETS.leo;
    const sat = solveSatelliteOrbit({ presetId: state.satPresetId, altitudeKm: state.satAltitudeKm, ecc: state.satEcc, incDeg: state.satIncDeg, argPeriDeg: prSat.argPeriDeg, deltaVKms: state.satDeltaVKms, planeChangeDeg: state.satPlaneChangeDeg });
    setIn('slSatAlt', state.satAltitudeKm); setVal('slSatAltVal', `${Math.round(state.satAltitudeKm).toLocaleString()} km`);
    setIn('slSatDv', state.satDeltaVKms); setVal('slSatDvVal', `${state.satDeltaVKms >= 0 ? '+' : ''}${state.satDeltaVKms.toFixed(2)} km/s`);
    setIn('slSatEcc', state.satEcc); setVal('slSatEccVal', state.satEcc.toFixed(2));
    setIn('slSatInc', state.satIncDeg); setVal('slSatIncVal', `${state.satIncDeg.toFixed(1)}°`);
    setIn('slSatDi', state.satPlaneChangeDeg); setVal('slSatDiVal', `${Math.round(state.satPlaneChangeDeg)}°`);
    setVal('cm4AReadout', `P = ${sat.periodHr.toFixed(2)} ชม. • v = ${sat.vPeriKms.toFixed(2)} km/s${sat.isGeo ? ' • GEO' : ''}`);

    const ga = solveGravityAssist({ planetId: state.gaPlanetId, vInfInKms: state.gaVInfKms, rpPlanetRadii: state.gaRpRadii, approachSide: state.gaApproachSide, progress: state.gaProgress });
    const selGa = document.getElementById('selGaPlanet');
    if (selGa) selGa.value = state.gaPlanetId;
    setIn('slGaRp', state.gaRpRadii); setVal('slGaRpVal', `${state.gaRpRadii.toFixed(1)} R`);
    setIn('slGaVInf', state.gaVInfKms); setVal('slGaVInfVal', `${state.gaVInfKms.toFixed(1)} km/s`);
    setVal('cm4BReadout', `ΔV = ${ga.deltaVHelioKms >= 0 ? '+' : ''}${ga.deltaVHelioKms.toFixed(2)} km/s • δ = ${ga.deltaDeg.toFixed(1)}°`);

    // Active chip highlights
    document.querySelectorAll('[data-tb-preset]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-tb-preset') === state.twoBodyPresetId));
    document.querySelectorAll('[data-cr-preset]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-cr-preset') === state.cr3bpPresetId));
    document.querySelectorAll('[data-cr-frame]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-cr-frame') === state.cr3bpFrame));
    document.querySelectorAll('[data-roche-type]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-roche-type') === state.rocheBodyType));
    document.querySelectorAll('[data-sat-preset]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-sat-preset') === state.satPresetId));
    document.querySelectorAll('[data-ga-side]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-ga-side') === state.gaApproachSide));

    goldenUx.syncAdvancedBadges({
      '1A': Math.abs(state.gammaDeg) > 0.5 ? 1 : 0,
      '2A': Math.abs(state.twoBodyEcc - 0.055) > 0.02 ? 1 : 0,
      '2B': (Math.abs(state.elemA - 2.2) > 0.05 ? 1 : 0) + (Math.abs(state.elemRaanDeg - 45) > 1 ? 1 : 0) + (Math.abs(state.elemArgpDeg - 60) > 1 ? 1 : 0),
      '3B': Math.abs(state.rocheRhoRatio - 0.75) > 0.05 ? 1 : 0,
      '4A': (state.satEcc > 0.02 ? 1 : 0) + (Math.abs(state.satIncDeg - 51.6) > 1 ? 1 : 0) + (state.satPlaneChangeDeg > 0.5 ? 1 : 0),
      '4B': Math.abs(state.gaVInfKms - 9.0) > 0.2 ? 1 : 0
    });

    // Mechanism summary + 2-way mutual exclusion with Mission HUD
    const mech = computeDynamicMechanismSummary(state);
    setVal('cmMechTitle', mech.title);
    const fEl = document.getElementById('cmMechFormula');
    if (fEl) fEl.innerHTML = texToHtml(mech.formulaLatex, false);
    setVal('cmMechBody', mech.body);

    const missionHudEl = document.getElementById('cmMissionHud');
    const missionOpen = Boolean(activeMissionId && missionHudEl && !missionHudEl.hidden);
    if (mechBar) mechBar.hidden = missionOpen || !state.layers.showMechBar || state.activeMode === 'charts';

    syncAllSliderFills();

    if (dockStatus) {
      if (sub === '1A') dockStatus.textContent = `η ${conic.eta.toFixed(2)} • e ${conic.e.toFixed(2)}`;
      else if (sub === '1B') dockStatus.textContent = conic.isBound ? `⟨K⟩ ${conic.virialAvgK.toFixed(0)} • E ${conic.specEnergyKm2S2.toFixed(0)}` : `v∞ ${conic.vInfKms.toFixed(1)} km/s`;
      else if (sub === '2A') dockStatus.textContent = `q ${tb.q.toFixed(3)} • a₁ ${tb.a1Au.toFixed(2)} AU`;
      else if (sub === '2B') dockStatus.textContent = `i ${Math.round(el.iDeg)}° • e ${el.e.toFixed(2)}`;
      else if (sub === '3A') dockStatus.textContent = `μ ${lg.mu.toFixed(3)} • ${lg.isL45Stable ? 'เสถียร' : 'ไม่เสถียร'}`;
      else if (sub === '3B') dockStatus.textContent = `d ${rc.distanceRp.toFixed(2)} R • ${rc.disruptionLabelTh}`;
      else if (sub === '4A') dockStatus.textContent = `P ${sat.periodHr.toFixed(2)} ชม. • v ${sat.vPeriKms.toFixed(1)} km/s`;
      else dockStatus.textContent = `ΔV ${ga.deltaVHelioKms >= 0 ? '+' : ''}${ga.deltaVHelioKms.toFixed(1)} km/s`;
    }

    evaluateActiveMission();
  }

  function renderSubViewBar() {
    if (!subViewBar) return;
    const list = SUB_VIEWS[state.activeMode] || [];
    subViewBar.hidden = list.length === 0 || state.activeMode === 'charts';
    const cur = getActiveParamSubview(state);
    subViewBar.innerHTML = list.map((sv) =>
      `<button type="button" class="pl-chip-btn${sv.key === cur ? ' is-active' : ''}" data-sub-btn="${sv.key}" aria-pressed="${sv.key === cur}">${sv.label}</button>`
    ).join('');
    subViewBar.querySelectorAll('[data-sub-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-sub-btn');
        if (state.activeMode === 'mode1') state.mode1SubView = key;
        if (state.activeMode === 'mode2') state.mode2SubView = key;
        if (state.activeMode === 'mode3') state.mode3SubView = key;
        if (state.activeMode === 'mode4') state.mode4SubView = key;
        syncParamGroups();
        renderSubViewBar();
        miniUserToggled = false;
        syncMiniCollapseForViewport();
        if (quickBarOpen) renderQuickBar();
        updateReadoutsAndHud();
        renderFrame();
      });
    });
  }

  function syncParamGroups() {
    const isCharts = state.activeMode === 'charts';
    const wrap = document.getElementById('cmChartsParamWrap');
    const sw = document.getElementById('cmChartsParamSwitch');
    if (wrap) wrap.hidden = !isCharts;
    if (sw) sw.hidden = !isCharts;
    const activeSub = getActiveParamSubview(state);
    document.querySelectorAll('[data-param-subview]').forEach((el) => {
      el.hidden = el.getAttribute('data-param-subview') !== activeSub;
    });
    document.querySelectorAll('[data-chart-param]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-chart-param') === state.chartParamSub);
    });
  }

  function setMode(mode) {
    stopDamp();
    if (displayPop && !displayPop.hidden) {
      displayPop.hidden = true;
      displayBtn?.setAttribute('aria-expanded', 'false');
    }
    state.activeMode = mode;
    const isCharts = mode === 'charts';
    document.body.classList.toggle('is-charts-mode', isCharts);
    if (panelStage) panelStage.hidden = isCharts;
    if (panelCharts) panelCharts.hidden = !isCharts && !state.splitActive;
    if (isCharts && quickBarOpen) setQuickBarOpen(false);
    document.querySelectorAll('[data-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-mode') === mode;
      btn.setAttribute('aria-selected', String(active));
      btn.classList.toggle('is-active', active);
    });
    syncParamGroups();
    renderSubViewBar();
    miniUserToggled = false;
    syncMiniCollapseForViewport();
    if (quickBarOpen) renderQuickBar();
    updateReadoutsAndHud();
    invalidateMetrics();
    renderFrame();
  }

  function renderMissionsAndScenarios() {
    const mList = document.getElementById('cmMissionList');
    const prog = document.getElementById('cmMissionProgress');
    if (prog) prog.textContent = `ภารกิจสำเร็จ ${completedMissions.size}/${LAB_MISSIONS.length}`;
    if (mList) {
      mList.innerHTML = LAB_MISSIONS.map((m) => {
        const done = completedMissions.has(m.id);
        return `<button type="button" class="pl-mission-btn${done ? ' is-done' : ''}" data-mission-id="${m.id}"><strong>${done ? '✓ ' : ''}${m.titleTh}</strong><small>${m.goalTh}</small></button>`;
      }).join('');
      mList.querySelectorAll('[data-mission-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-mission-id');
          const m = LAB_MISSIONS.find((x) => x.id === id);
          if (!m) return;
          activeMissionId = id;
          missionAttempts = 0;
          missionHintViewed = false;
          if (tipEl) tipEl.hidden = true;
          if (window.innerWidth < 1100 && miniCard) {
            miniCard.classList.add('is-collapsed');
            syncMiniCollapseLabel();
          }
          if (m.solvePatch?.activeMode) {
            state.activeMode = m.solvePatch.activeMode;
            ['mode1SubView', 'mode2SubView', 'mode3SubView', 'mode4SubView'].forEach((k) => {
              if (k in m.solvePatch) state[k] = m.solvePatch[k];
            });
            setMode(state.activeMode);
          }
          const hud = document.getElementById('cmMissionHud');
          if (mechBar) {
            delete mechBar.dataset.hiddenByMission;
            mechBar.hidden = false;
          }
          if (hud) hud.hidden = false;
          document.getElementById('cmMissionHudHint')?.setAttribute('hidden', '');
          document.getElementById('cmMissionHudExplain')?.setAttribute('hidden', '');
          const sb = document.getElementById('cmMissionSolveBtn');
          if (sb) sb.disabled = true;
          updateReadoutsAndHud();
          renderFrame();
        });
      });
    }

    const sList = document.getElementById('cmScenarioList');
    if (sList) {
      sList.innerHTML = QUICK_SCENARIOS.map((sc) =>
        `<button type="button" class="pl-preset-btn" data-scenario-id="${sc.id}"><strong>${sc.titleTh}</strong><small>${sc.descTh}</small></button>`
      ).join('');
      sList.querySelectorAll('[data-scenario-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sc = QUICK_SCENARIOS.find((x) => x.id === btn.getAttribute('data-scenario-id'));
          if (!sc) return;
          Object.assign(state, sc.patch);
          setMode(state.activeMode);
          renderFrame();
        });
      });
    }
  }

  function evaluateActiveMission() {
    const hud = document.getElementById('cmMissionHud');
    if (!activeMissionId || !hud) return;
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (!m) return;
    const res = evaluateMission(m.id, state);
    const passCount = res.results.filter((r) => r.pass).length;
    const tEl = document.getElementById('cmMissionHudTitle');
    const bEl = document.getElementById('cmMissionHudBadge');
    const gEl = document.getElementById('cmMissionHudGoal');
    const cEl = document.getElementById('cmMissionHudChecks');
    const eEl = document.getElementById('cmMissionHudExplain');
    if (tEl) tEl.textContent = m.titleTh;
    if (bEl) bEl.textContent = `ขั้นตอนย่อย ${passCount}/${res.results.length}`;
    if (gEl) gEl.textContent = m.goalTh;
    if (cEl) {
      cEl.innerHTML = res.results.map((r) =>
        `<li class="${r.pass ? 'is-pass' : ''}">${r.pass ? '✓' : '○'} ${r.label}</li>`
      ).join('');
    }
    if (res.completed) {
      if (eEl) { eEl.textContent = m.explainTh; eEl.hidden = false; }
      if (!completedMissions.has(m.id)) {
        completedMissions.add(m.id);
        saveMissions();
        recordMissionComplete(LAB_KEY, m.id, { solvedBySelf: !isMissionAssisted(LAB_KEY, m.id) });
        renderMissionsAndScenarios();
      }
    }
  }

  const noteAttempt = () => {
    recordSimInteract(LAB_KEY, 'param');
    if (!activeMissionId) return;
    missionAttempts += 1;
    const sb = document.getElementById('cmMissionSolveBtn');
    if (sb) sb.disabled = !canUnlockMissionSolve({ attempts: missionAttempts, hintViewed: missionHintViewed });
  };

  function stepAnimation(nowMs) {
    if (!state.playing) {
      rafId = 0;
      lastFrameMs = 0;
      return;
    }
    const dtSec = lastFrameMs ? Math.min(0.08, (nowMs - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = nowMs;
    const mult = SPEEDS[state.speedIdx] ?? 1;
    const sub = getActiveParamSubview(state);

    if (sub === '1A' || sub === '1B') state.orbPhaseRad = (state.orbPhaseRad + dtSec * 1.45 * mult) % (Math.PI * 2);
    else if (sub === '2A') state.twoBodyMeanDeg = (state.twoBodyMeanDeg + dtSec * 42 * mult) % 360;
    else if (sub === '2B') state.elemNuDeg = (state.elemNuDeg + dtSec * 46 * mult) % 360;
    else if (sub === '3A') state.cr3bpPhaseRad = (state.cr3bpPhaseRad + dtSec * 0.75 * mult) % (Math.PI * 2);
    else if (sub === '3B') {
      state.rocheDistanceRp -= dtSec * 0.25 * mult;
      if (state.rocheDistanceRp < 1.25) state.rocheDistanceRp = 3.6;
    } else if (sub === '4A') {
      const sat = solveSatelliteOrbit({ presetId: state.satPresetId, altitudeKm: state.satAltitudeKm, ecc: state.satEcc, incDeg: state.satIncDeg });
      state.satElapsedSec += dtSec * (sat.periodSec / 14) * mult;
    } else {
      state.gaProgress = (state.gaProgress + dtSec * 0.28 * mult) % 1;
    }

    updateReadoutsAndHud();
    renderFrame();
    rafId = requestAnimationFrame(stepAnimation);
  }

  function setPlaying(on) {
    state.playing = Boolean(on);
    playBtn?.classList.toggle('is-playing', state.playing);
    playBtn?.setAttribute('aria-pressed', String(state.playing));
    if (state.playing) {
      if (!rafId) {
        lastFrameMs = 0;
        rafId = requestAnimationFrame(stepAnimation);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      lastFrameMs = 0;
    }
  }

  const bindRange = (id, key, onAfter) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      state[key] = Number(el.value);
      noteAttempt();
      onAfter?.();
      updateReadoutsAndHud();
      renderFrame();
    });
  };
  bindRange('slEta', 'eta');
  bindRange('slR0', 'r0Re');
  bindRange('slGamma', 'gammaDeg');
  bindRange('slEta1B', 'eta');
  bindRange('slR01B', 'r0Re');
  bindRange('slMassQ', 'massRatioQ');
  bindRange('slTbEcc', 'twoBodyEcc');
  bindRange('slElemInc', 'elemIncDeg');
  bindRange('slElemEcc', 'elemE');
  bindRange('slElemNu', 'elemNuDeg');
  bindRange('slElemA', 'elemA');
  bindRange('slElemRaan', 'elemRaanDeg');
  bindRange('slElemArgp', 'elemArgpDeg');
  bindRange('slCrMu', 'cr3bpMu');
  bindRange('slRocheD', 'rocheDistanceRp');
  bindRange('slRocheRho', 'rocheRhoRatio');
  bindRange('slSatAlt', 'satAltitudeKm');
  bindRange('slSatDv', 'satDeltaVKms');
  bindRange('slSatEcc', 'satEcc');
  bindRange('slSatInc', 'satIncDeg');
  bindRange('slSatDi', 'satPlaneChangeDeg');
  bindRange('slGaRp', 'gaRpRadii');
  bindRange('slGaVInf', 'gaVInfKms');

  document.getElementById('selGaPlanet')?.addEventListener('change', (e) => {
    state.gaPlanetId = e.target.value;
    noteAttempt(); updateReadoutsAndHud(); renderFrame();
  });

  document.querySelectorAll('[data-mode]').forEach((btn) => btn.addEventListener('click', () => setMode(btn.getAttribute('data-mode'))));
  document.querySelectorAll('[data-sb-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-sb-tab');
      document.querySelectorAll('[data-sb-tab]').forEach((b) => {
        const active = b.getAttribute('data-sb-tab') === t;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('[data-sb-pane]').forEach((p) => { p.hidden = p.getAttribute('data-sb-pane') !== t; });
    });
  });
  document.querySelectorAll('[data-chart-param]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chartParamSub = btn.getAttribute('data-chart-param');
      document.querySelectorAll('[data-chart-param]').forEach((b) => b.classList.toggle('is-active', b === btn));
      syncParamGroups();
      renderFrame();
    });
  });

  document.querySelectorAll('[data-eta-jump]').forEach((b) => b.addEventListener('click', () => {
    state.eta = Number(b.getAttribute('data-eta-jump')); state.gammaDeg = 0; noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-tb-preset]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-tb-preset');
    const pr = TWO_BODY_PRESETS[id];
    if (!pr) return;
    state.twoBodyPresetId = id; state.massRatioQ = pr.q; state.twoBodyEcc = pr.e;
    noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-cr-preset]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-cr-preset');
    const pr = CR3BP_PRESETS[id];
    if (!pr) return;
    state.cr3bpPresetId = id; state.cr3bpMu = pr.visualMu;
    noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-cr-frame]').forEach((b) => b.addEventListener('click', () => {
    state.cr3bpFrame = b.getAttribute('data-cr-frame'); noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-roche-type]').forEach((b) => b.addEventListener('click', () => {
    state.rocheBodyType = b.getAttribute('data-roche-type'); noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-sat-preset]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-sat-preset');
    const pr = SATELLITE_PRESETS[id];
    if (!pr) return;
    state.satPresetId = id; state.satAltitudeKm = pr.altitudeKm; state.satEcc = pr.ecc; state.satIncDeg = pr.incDeg;
    noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));
  document.querySelectorAll('[data-ga-side]').forEach((b) => b.addEventListener('click', () => {
    state.gaApproachSide = b.getAttribute('data-ga-side'); noteAttempt(); updateReadoutsAndHud(); renderFrame();
  }));

  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-view-mode');
      if (webglFellBack && m !== 'diagram') return;
      state.viewMode = m;
      syncViewModeUi();
      renderFrame();
    });
  });

  const bindDualCheck = (id1, id2, applyFn) => {
    const a = document.getElementById(id1);
    const b = document.getElementById(id2);
    const sync = (val) => {
      if (a) a.checked = val;
      if (b) b.checked = val;
      applyFn(val);
      updateReadoutsAndHud();
      renderFrame();
    };
    a?.addEventListener('change', () => sync(a.checked));
    b?.addEventListener('change', () => sync(b.checked));
  };
  const setMechBarVisible = (val) => {
    state.layers.showMechBar = Boolean(val);
    const c1 = document.getElementById('chkShowMechBar');
    const c2 = document.getElementById('popShowMechBar');
    const tb = document.getElementById('cmMechToggleBtn');
    if (c1) c1.checked = state.layers.showMechBar;
    if (c2) c2.checked = state.layers.showMechBar;
    if (tb) tb.setAttribute('aria-pressed', String(state.layers.showMechBar));
    updateReadoutsAndHud();
  };
  bindDualCheck('chkTrueScale', 'popTrueScale', (v) => { state.trueScale = v; });
  bindDualCheck('chkShowContours', 'popShowContours', (v) => { state.layers.showContours = v; });
  bindDualCheck('chkShowVectors', 'popShowVectors', (v) => { state.layers.showVectors = v; });
  bindDualCheck('chkShowLabels', 'popShowLabels', (v) => { state.layers.showLabels = v; });
  bindDualCheck('chkShowMechBar', 'popShowMechBar', setMechBarVisible);

  playBtn?.addEventListener('click', () => setPlaying(!state.playing));
  speedBtn?.addEventListener('click', () => {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    speedBtn.textContent = `${SPEEDS[state.speedIdx]}×`;
  });
  document.getElementById('cmResetBtn')?.addEventListener('click', () => {
    setPlaying(false);
    stopDamp();
    const keepMode = state.activeMode;
    const keepSub1 = state.mode1SubView;
    const keepSub2 = state.mode2SubView;
    const keepSub3 = state.mode3SubView;
    const keepSub4 = state.mode4SubView;
    const keepChartParam = state.chartParamSub;
    const keepView = state.viewMode;
    Object.assign(state, createInitialState(), {
      activeMode: keepMode,
      mode1SubView: keepSub1,
      mode2SubView: keepSub2,
      mode3SubView: keepSub3,
      mode4SubView: keepSub4,
      chartParamSub: keepChartParam,
      viewMode: keepView
    });
    if (speedBtn) speedBtn.textContent = `${SPEEDS[state.speedIdx]}×`;
    if (activeMissionId) clearMissionAssisted(LAB_KEY, activeMissionId);
    syncViewModeUi();
    syncParamGroups();
    renderSubViewBar();
    updateReadoutsAndHud();
    renderFrame();
  });

  document.getElementById('cmMechCloseBtn')?.addEventListener('click', () => setMechBarVisible(false));
  document.getElementById('cmMechToggleBtn')?.addEventListener('click', () => setMechBarVisible(!state.layers.showMechBar));
  document.getElementById('cmMissionHudCloseBtn')?.addEventListener('click', () => {
    activeMissionId = null;
    const h = document.getElementById('cmMissionHud');
    if (h) h.hidden = true;
    state.layers.showMechBar = true;
    const c1 = document.getElementById('chkShowMechBar');
    const c2 = document.getElementById('popShowMechBar');
    if (c1) c1.checked = true;
    if (c2) c2.checked = true;
    if (mechBar) {
      delete mechBar.dataset.hiddenByMission;
      mechBar.hidden = state.activeMode === 'charts';
    }
    updateReadoutsAndHud();
    queueMicrotask(() => {
      if (mechBar && !activeMissionId) {
        mechBar.hidden = !state.layers.showMechBar || state.activeMode === 'charts';
      }
    });
    renderFrame();
  });
  document.getElementById('cmMissionHintBtn')?.addEventListener('click', () => {
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    const el = document.getElementById('cmMissionHudHint');
    if (m && el) { el.textContent = m.hintTh; el.hidden = false; }
    missionHintViewed = true;
    const sb = document.getElementById('cmMissionSolveBtn');
    if (sb) sb.disabled = false;
  });
  document.getElementById('cmMissionSolveBtn')?.addEventListener('click', () => {
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (!m) return;
    markMissionAssisted(LAB_KEY, m.id);
    Object.assign(state, m.solvePatch);
    setMode(state.activeMode);
    renderFrame();
  });

  document.getElementById('cmMiniCollapseBtn')?.addEventListener('click', () => {
    miniUserToggled = true;
    miniCard?.classList.toggle('is-collapsed');
    syncMiniCollapseLabel();
  });
  const setSplitActive = (on) => {
    state.splitActive = Boolean(on && window.innerWidth >= 1100);
    document.body.classList.toggle('pl-split-active', state.splitActive);
    if (splitBtn) {
      splitBtn.setAttribute('aria-pressed', String(state.splitActive));
      splitBtn.textContent = state.splitActive ? 'ปิดคู่' : 'ขยาย';
    }
    if (panelCharts) panelCharts.hidden = !state.splitActive && state.activeMode !== 'charts';
    if (panelStage) panelStage.hidden = state.activeMode === 'charts' && !state.splitActive;
    invalidateMetrics();
    resizeCanvas();
    renderFrame();
    if (state.splitActive) renderLiveCharts(state, isDarkMode());
  };
  splitBtn?.addEventListener('click', () => setSplitActive(!state.splitActive));

  displayBtn?.addEventListener('click', () => {
    const open = displayPop.hidden;
    displayPop.hidden = !open;
    displayBtn.setAttribute('aria-expanded', String(open));
  });
  document.getElementById('cmDisplayCloseBtn')?.addEventListener('click', () => {
    displayPop.hidden = true;
    displayBtn?.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('pointerdown', (e) => {
    if (!displayPop || displayPop.hidden) return;
    if (displayPop.contains(e.target) || displayBtn?.contains(e.target)) return;
    displayPop.hidden = true;
    displayBtn?.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (displayPop && !displayPop.hidden) {
      displayPop.hidden = true;
      displayBtn?.setAttribute('aria-expanded', 'false');
      return;
    }
    if (state.splitActive) setSplitActive(false);
  });
  document.getElementById('openGuideBtn')?.addEventListener('click', () => document.getElementById('guideDialog')?.showModal?.());
  document.getElementById('closeGuideBtn')?.addEventListener('click', () => document.getElementById('guideDialog')?.close?.());
  document.getElementById('cmTipCloseBtn')?.addEventListener('click', () => {
    if (tipEl) tipEl.hidden = true;
    try { localStorage.setItem(TIP_KEY, '1'); } catch { /* ignore */ }
  });
  document.getElementById('ggColorModeBtn')?.addEventListener('click', () => {
    toggleColorMode?.();
    syncThemeMeta();
    renderFrame();
  });
  document.getElementById('btnResetCam')?.addEventListener('click', () => {
    cam.yawDeg = 28; cam.pitchDeg = 30; cam.zoom = 1.0;
    renderFrame();
  });

  function renderQuickBar() {
    if (!quickBar) return;
    const sub = getActiveParamSubview(state);
    let html = '';
    if (sub === '1A' || sub === '1B') {
      html = `<div class="pl-quick-item"><label for="qbEta">อัตราส่วน η <strong>${state.eta.toFixed(2)}</strong></label><input type="range" id="qbEta" min="0.4" max="2.0" step="0.01" value="${state.eta}"></div>`;
    } else if (sub === '2A') {
      html = `<div class="pl-quick-item"><label for="qbQ">อัตราส่วนมวล q <strong>${state.massRatioQ.toFixed(3)}</strong></label><input type="range" id="qbQ" min="0.01" max="1.0" step="0.005" value="${state.massRatioQ}"></div>`;
    } else if (sub === '2B') {
      html = `<div class="pl-quick-item"><label for="qbInc">มุมเอียง i <strong>${Math.round(state.elemIncDeg)}°</strong></label><input type="range" id="qbInc" min="0" max="180" step="1" value="${state.elemIncDeg}"></div>`;
    } else if (sub === '3A') {
      html = `<div class="pl-quick-item"><label for="qbMu">พารามิเตอร์ μ <strong>${state.cr3bpMu.toFixed(3)}</strong></label><input type="range" id="qbMu" min="0.005" max="0.08" step="0.001" value="${state.cr3bpMu}"></div>`;
    } else if (sub === '3B') {
      html = `<div class="pl-quick-item"><label for="qbRd">ระยะห่าง d <strong>${state.rocheDistanceRp.toFixed(2)} R</strong></label><input type="range" id="qbRd" min="1.2" max="4.2" step="0.05" value="${state.rocheDistanceRp}"></div>`;
    } else if (sub === '4A') {
      html = `<div class="pl-quick-item"><label for="qbAlt">ความสูง h <strong>${Math.round(state.satAltitudeKm)} km</strong></label><input type="range" id="qbAlt" min="250" max="40000" step="100" value="${state.satAltitudeKm}"></div>`;
    } else {
      html = `<div class="pl-quick-item"><label for="qbRp">ระยะเฉียด r<sub>p</sub> <strong>${state.gaRpRadii.toFixed(1)} R</strong></label><input type="range" id="qbRp" min="1.4" max="8.0" step="0.1" value="${state.gaRpRadii}"></div>`;
    }
    html += `<button type="button" class="pl-quick-sheet-btn" id="qbAllBtn">ปรับค่าทั้งหมด</button>`;
    quickBar.innerHTML = html;
    syncAllSliderFills();
    const bind = (id, fn) => document.getElementById(id)?.addEventListener('input', (e) => { fn(Number(e.target.value)); noteAttempt(); updateReadoutsAndHud(); renderFrame(); });
    bind('qbEta', (v) => { state.eta = v; });
    bind('qbQ', (v) => { state.massRatioQ = v; });
    bind('qbInc', (v) => { state.elemIncDeg = v; });
    bind('qbMu', (v) => { state.cr3bpMu = v; });
    bind('qbRd', (v) => { state.rocheDistanceRp = v; });
    bind('qbAlt', (v) => { state.satAltitudeKm = v; });
    bind('qbRp', (v) => { state.gaRpRadii = v; });
    document.getElementById('qbAllBtn')?.addEventListener('click', () => { setQuickBarOpen(false); goldenUx.openBottomSheet?.(); });
  }

  function setQuickBarOpen(show) {
    quickBarOpen = Boolean(show);
    if (quickWrap) quickWrap.hidden = !quickBarOpen;
    panelStage?.classList.toggle('pl-quick-open', quickBarOpen);
    quickToggleBtn?.setAttribute('aria-expanded', String(quickBarOpen));
    if (quickBarOpen) renderQuickBar();
    invalidateMetrics();
    renderFrame();
  }
  quickToggleBtn?.addEventListener('click', () => setQuickBarOpen(!quickBarOpen));

  // Natural 1:1 turntable drag + ~160ms settle
  let dragging = false; let lastX = 0; let lastY = 0; let lastMoveMs = 0;
  const stopDamp = () => { if (dampRafId) { cancelAnimationFrame(dampRafId); dampRafId = 0; dampLastMs = 0; } };
  const stepDamp = (nowMs) => {
    const dt = dampLastMs ? Math.min(0.05, (nowMs - dampLastMs) / 1000) : 0.016;
    dampLastMs = nowMs;
    const decay = Math.exp(-dt * 18);
    velYaw *= decay; velPitch *= decay;
    if (Math.abs(velYaw) < 0.01 && Math.abs(velPitch) < 0.01) { velYaw = 0; velPitch = 0; dampRafId = 0; dampLastMs = 0; return; }
    const next = applyTurntableDrag(cam, velYaw * dt * 60, velPitch * dt * 60);
    cam.yawDeg = next.yawDeg; cam.pitchDeg = next.pitchDeg;
    renderFrame();
    dampRafId = requestAnimationFrame(stepDamp);
  };
  canvas?.addEventListener('pointerdown', (e) => {
    if (state.viewMode === 'diagram' || webglFellBack) return;
    stopDamp(); velYaw = 0; velPitch = 0;
    dragging = true; lastX = e.clientX; lastY = e.clientY; lastMoveMs = performance.now();
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas?.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX; const dy = e.clientY - lastY;
    const now = performance.now(); const dt = Math.max(8, now - lastMoveMs);
    lastX = e.clientX; lastY = e.clientY; lastMoveMs = now;
    if (Math.abs(dx) + Math.abs(dy) > 4 && tipEl && !tipEl.hidden) { tipEl.hidden = true; try { localStorage.setItem(TIP_KEY, '1'); } catch { /* ignore */ } }
    const next = applyTurntableDrag(cam, dx, dy);
    cam.yawDeg = next.yawDeg; cam.pitchDeg = next.pitchDeg;
    velYaw = (dx / dt) * 16; velPitch = (dy / dt) * 16;
    renderFrame();
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && (Math.abs(velYaw) > 0.25 || Math.abs(velPitch) > 0.25)) {
      dampLastMs = 0; dampRafId = requestAnimationFrame(stepDamp);
    }
  };
  canvas?.addEventListener('pointerup', endDrag);
  canvas?.addEventListener('pointercancel', endDrag);
  canvas?.addEventListener('wheel', (e) => {
    if (state.viewMode === 'diagram' || webglFellBack) return;
    e.preventDefault();
    cam.zoom = Math.max(0.55, Math.min(2.6, cam.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
    renderFrame();
  }, { passive: false });

  if (typeof ResizeObserver !== 'undefined' && canvas?.parentElement) {
    let roRaf = 0;
    new ResizeObserver(() => {
      if (roRaf) return;
      roRaf = requestAnimationFrame(() => { roRaf = 0; invalidateMetrics(); resizeCanvas(); renderFrame(); });
    }).observe(canvas.parentElement);
  }
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => { syncThemeMeta(); renderFrame(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-color-mode'] });
  }

  // Desktop glossary popover positioning outside sidebar
  const repositionGlossaryPopover = (trigEl) => {
    const pop = document.getElementById('cmTermPopover');
    if (!pop || pop.hidden || !trigEl) return;
    const vw = window.innerWidth; const vh = window.innerHeight;
    const popW = Math.min(320, vw - 20); const popH = pop.offsetHeight || 140;
    const tRect = trigEl.getBoundingClientRect();
    const sb = document.getElementById('controlSidebar');
    if (vw >= 1024 && sb?.classList.contains('is-open') && sb.contains(trigEl)) {
      const sbRect = sb.getBoundingClientRect();
      pop.style.left = `${Math.round(Math.min(vw - popW - 10, sbRect.right + 12))}px`;
      pop.style.top = `${Math.round(Math.max(12, Math.min(vh - popH - 12, tRect.top - 12)))}px`;
    }
  };
  ['click', 'pointerover', 'focusin'].forEach((ev) => {
    document.addEventListener(ev, (e) => {
      const trig = e.target?.closest?.('[data-term]');
      if (trig) requestAnimationFrame(() => repositionGlossaryPopover(trig));
    });
  });

  setCelestial3DRedrawCallback(() => renderFrame());
  attachSharedLabControls({
    labSlug: LAB_KEY,
    standaloneUrl: STANDALONE_URL,
    state,
    bridgeSchema: CM_BRIDGE_SCHEMA,
    isEmbed,
    ids: { embedOpenBtn: 'cmEmbedOpenBtn' },
    getActiveSubView: () => getActiveParamSubview(state),
    renderDiagram2D: (c, w, h, s, opts) => renderDiagram2D(c, w, h, s, opts?.printWhite ? false : isDarkMode()),
    setPlaying,
    syncViewModeUi,
    updateHud: updateReadoutsAndHud,
    drawCurrent: renderFrame,
    invalidateMetrics,
    onResize: () => { syncMiniCollapseForViewport(); resizeCanvas(); renderFrame(); },
    syncThemeMetaFn: syncThemeMeta,
    dispose3D: () => { stopDamp(); disposeCelestial3D(); }
  });

  document.fonts?.ready?.then(() => renderFrame());
  window.addEventListener('gg-fonts-ready', () => renderFrame());

  try {
    if (!isEmbed && !localStorage.getItem(TIP_KEY) && tipEl) tipEl.hidden = false;
  } catch { /* ignore */ }

  renderStaticMath(document);
  renderMissionsAndScenarios();
  syncViewModeUi();
  setMode(state.activeMode);
}
