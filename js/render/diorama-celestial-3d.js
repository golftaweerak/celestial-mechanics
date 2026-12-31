/**
 * Celestial Mechanics Lab — Aurora Real-World Engine v3.6 WebGL2 Renderer (v2 Flagship)
 * Strict 3D = 2D mathematical parity, ZERO fake curves, ZERO per-frame GPU allocation.
 * Includes:
 *  - Convective GLSL solar photosphere shader + soft corona halo
 *  - Two-Stage Earth texture boot + Rayleigh BackSide atmospheric halo
 *  - Procedural banded textures for Jupiter, Saturn (+ tilted rings), Mars, Venus & Moon
 *  - Tangent-aligned 3D spacecraft model (gold bus + solar arrays)
 *  - Circular glowing particle sprite (getGlowDotTexture) for Roche rings & Trojan swarms
 *  - Cached pre-allocated surface geometry (1B real solveEffectivePotential funnel, 3A CR3BP rotating surface)
 *  - Mode 2B tilted orbital plane, +X vernal equinox, periapsis ray, ĥ normal & Ω, i, ω, ν angle arcs
 *  - Mode 4A Keplerian sync + GEO ring + post-burn Δv / Δi / escape / re-entry preview
 *  - Mode 4B exact planetocentric hyperbola r(ν) = p / (1 + e cos ν) + asymptotes + δ arc
 *  - Fixed { sx, sy } labelCollisionGuard & responsive camera aspectFactor
 */

import * as THREE from '../../share/vendor/three.module.min.js';
import {
  getSharedWebGLRenderer,
  setSharedRendererSize,
  withSceneEnvironment,
  DIORAMA_TONE_MAPPING,
  DIORAMA_TONE_EXPOSURE,
  getGlowDotTexture,
  projectWorldPt
} from '../../share/realworld/diorama-core.js?v=13';
import {
  loadWorldGeoData,
  bakePhysicalEarthTextures,
  bakePhysicalEarthTexturesAsync
} from '../../share/realworld/cartography-engine.js?v=13';
import {
  solveConicFromLaunch,
  sampleConicTrajectory,
  evaluateConicAtPhaseFrac,
  solveEffectivePotential,
  computeRadialOscillationAtPhase,
  DEG2RAD
} from '../core/physics-conics-energy.js?v=5';
import {
  TWO_BODY_PRESETS,
  solveTwoBodySystem,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D,
  perifocalToInertial,
  sampleOrbitalElementArcs
} from '../core/physics-twobody-elements.js?v=5';
import {
  CR3BP_PRESETS,
  ROCHE_PRIMARY_PRESETS,
  cr3bpPotential,
  solveLagrangePoints,
  extractCr3bpContours,
  solveRocheLimit
} from '../core/physics-lagrange-roche.js?v=5';
import {
  R_EARTH_EQ_KM,
  GEO_RADIUS_KM,
  SATELLITE_PRESETS,
  solveSatelliteOrbit,
  computeGroundTrack,
  evaluateSatelliteAtTime,
  solveGravityAssist,
  sampleGravityAssistHyperbola
} from '../core/physics-maneuvers-satellites.js?v=5';
import {
  drawCleanLabel,
  getCleanLabelColors,
  labelCollisionGuard,
  measureCleanLabel
} from '../../share/canvas-labels.js?v=13';
import { getActiveParamSubview } from '../core/scenarios.js?v=5';
import {
  drawBackdrop,
  drawVirialInset,
  drawGroundTrackInset,
  drawGravityAssistInset,
  filterLabelsOutsideRects,
  resetCmOverlayRects,
  recordCmOverlayRect
} from './diagram-2d.js?v=5';
import {
  createEarthDayNightMaterial,
  createSaturnRingMesh,
  getPlanetTexture,
  disposePlanetAtlas
} from '../../share/realworld/solar-system-atlas.js';
import {
  createOrbitRibbon3D,
  updateOrbitRibbon3D
} from '../../share/realworld/trajectory-ribbons-3d.js';
import {
  createCoronaBillboard,
  updateCoronaTheme,
  createThrusterPlumeMesh
} from '../../share/realworld/luminous-corona-kit.js';

export const SLIM_VECTOR_SPEC = Object.freeze({
  shaftRadius: 0.016,
  headRadius: 0.036,
  headLength: 0.125
});

const FONT_FAMILY = "'Sarabun', 'Kanit', 'Noto Sans Thai', sans-serif";

// Pre-allocated scratch vectors to eliminate per-frame allocations
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vProj = new THREE.Vector3();
const _vLook = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vNorm = new THREE.Vector3();
const _vP = new THREE.Vector3();
const _vQ = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();
const _mTmp = new THREE.Matrix4();

const SUN_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vLocal;
  void main() {
    vLocal = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SUN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIsDark;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vLocal;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float mu = clamp(dot(N, V), 0.0, 1.0);
    float n1 = vnoise(vLocal * 7.5 + vec3(uTime * 0.22, -uTime * 0.16, uTime * 0.10));
    float n2 = vnoise(vLocal * 16.0 - vec3(uTime * 0.30, uTime * 0.12, -uTime * 0.18));
    float gran = n1 * 0.60 + n2 * 0.40;
    float cell = smoothstep(0.25, 0.78, gran);
    float limb = pow(mu, 0.44);
    vec3 seam = vec3(0.72, 0.22, 0.02);
    vec3 mid = vec3(1.0, 0.58, 0.08);
    vec3 core = vec3(1.0, 0.92, 0.56);
    vec3 photosphere = mix(seam, mix(mid, core, cell), smoothstep(0.08, 0.95, cell));
    vec3 col = mix(vec3(0.68, 0.16, 0.01), photosphere, smoothstep(0.0, 0.72, limb));
    col *= mix(0.95, 1.06, uIsDark);
    gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

const EARTH_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uNightLights;
  uniform vec3 uSunDir;
  uniform float uHasTex;
  uniform float uIsDark;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 L = normalize(uSunDir);
    float ndl = dot(N, L);
    float ndv = max(dot(N, V), 0.0);
    float fres = pow(1.0 - ndv, 3.0);
    float dayF = smoothstep(-0.14, 0.18, ndl);
    float diff = max(ndl, 0.0);
    vec3 baseCol = uHasTex > 0.5
      ? texture2D(uAlbedo, vUv).rgb
      : mix(vec3(0.06, 0.28, 0.62), vec3(0.18, 0.54, 0.34), smoothstep(0.35, 0.65, sin(vUv.x * 16.0) * cos(vUv.y * 10.0) * 0.5 + 0.5));
    vec3 nightCity = uHasTex > 0.5 ? texture2D(uNightLights, vUv).rgb : vec3(0.0);
    vec3 nightCol = baseCol * mix(0.22, 0.09, uIsDark) + nightCity * smoothstep(0.0, -0.2, ndl) * 0.45;
    vec3 dayCol = baseCol * (0.24 + 0.94 * diff);
    vec3 col = mix(nightCol, dayCol, dayF);
    col += mix(vec3(0.12, 0.46, 0.88), vec3(0.38, 0.78, 1.0), dayF) * fres * (0.24 + 0.40 * dayF);
    gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

const ATMO_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform float uIsDark;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float rim = pow(clamp(1.0 - max(dot(-N, V), 0.0), 0.0, 1.0), 4.6);
    vec3 col = mix(vec3(0.20, 0.56, 0.94), vec3(0.36, 0.78, 1.0), uIsDark);
    gl_FragColor = vec4(col, rim * mix(0.08, 0.14, uIsDark));
  }
`;

let sceneState = null;
let earthTexStage = 0;
let earthTexLoading = false;
let redrawCb = null;
const planetTexCache = new Map();

export function setCelestial3DRedrawCallback(cb) {
  redrawCb = typeof cb === 'function' ? cb : null;
}

function makeEarthTexturePair(baked) {
  const albedoTex = new THREE.CanvasTexture(baked.albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.needsUpdate = true;
  const nightTex = new THREE.CanvasTexture(baked.nightLightsCanvas);
  nightTex.colorSpace = THREE.SRGBColorSpace;
  nightTex.needsUpdate = true;
  return { albedoTex, nightTex };
}

function getProceduralPlanetTexture(kind) {
  if (typeof document === 'undefined') return null;
  if (planetTexCache.has(kind)) return planetTexCache.get(kind);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  if (kind === 'jupiter') {
    g.addColorStop(0.0, '#7c6552');
    g.addColorStop(0.18, '#c8a986');
    g.addColorStop(0.30, '#9f6d4c');
    g.addColorStop(0.45, '#e8d7be');
    g.addColorStop(0.58, '#b56e45');
    g.addColorStop(0.72, '#d8be9e');
    g.addColorStop(0.86, '#8d6e58');
    g.addColorStop(1.0, '#6a584a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    // Subtle turbulence bands & Great Red Spot
    ctx.fillStyle = 'rgba(180, 72, 48, 0.72)';
    ctx.beginPath(); ctx.ellipse(154, 78, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'saturn') {
    g.addColorStop(0.0, '#8f7d5d');
    g.addColorStop(0.25, '#e4cf9c');
    g.addColorStop(0.48, '#cbb079');
    g.addColorStop(0.65, '#f0dfb4');
    g.addColorStop(0.85, '#b69c6d');
    g.addColorStop(1.0, '#7d6d52');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
  } else if (kind === 'mars') {
    g.addColorStop(0.0, '#e2e8f0');
    g.addColorStop(0.08, '#b45334');
    g.addColorStop(0.5, '#c2593a');
    g.addColorStop(0.92, '#8b3a28');
    g.addColorStop(1.0, '#e2e8f0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(92, 34, 24, 0.42)';
    ctx.beginPath(); ctx.ellipse(90, 62, 36, 18, 0.2, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'venus') {
    g.addColorStop(0.0, '#d8c290');
    g.addColorStop(0.35, '#eed9a5');
    g.addColorStop(0.65, '#c9ab6c');
    g.addColorStop(1.0, '#b59457');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
  } else if (kind === 'neptune') {
    const gr = ctx.createLinearGradient(0, 0, 0, c.height);
    gr.addColorStop(0.00, '#172554');
    gr.addColorStop(0.14, '#1d4ed8');
    gr.addColorStop(0.26, '#3b82f6');
    gr.addColorStop(0.36, '#1e40af');
    gr.addColorStop(0.50, '#2563eb');
    gr.addColorStop(0.62, '#1d4ed8');
    gr.addColorStop(0.75, '#3b82f6');
    gr.addColorStop(0.88, '#1e3a8a');
    gr.addColorStop(1.00, '#172554');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, c.width, c.height);
    // Wispy high-altitude methane cirrus bands & storms
    for (let b = 0; b < 9; b += 1) {
      const y = 14 + b * 12;
      ctx.fillStyle = b % 2 === 0 ? 'rgba(147, 197, 253, 0.22)' : 'rgba(15, 23, 66, 0.24)';
      ctx.fillRect(0, y, c.width, 3 + (b % 3));
    }
    ctx.fillStyle = 'rgba(224, 242, 254, 0.58)';
    ctx.beginPath(); ctx.ellipse(78, 52, 34, 3.2, -0.04, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(186, 84, 28, 2.6, 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(12, 22, 68, 0.68)';
    ctx.beginPath(); ctx.ellipse(138, 70, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(138, 63, 18, 2.6, -0.06, 0, Math.PI * 2); ctx.stroke();
  } else {
    // moon / rocky
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 42; i += 1) {
      const cx = (i * 73.1) % c.width;
      const cy = (i * 41.7) % c.height;
      const r = 3 + (i % 7) * 1.4;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(71,85,105,0.42)' : 'rgba(203,213,225,0.34)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  planetTexCache.set(kind, tex);
  return tex;
}

function ensureEarthTexturesAsync() {
  // Engine v4.0: solar-system-atlas.js handles instant fallback + async NASA Blue/Black Marble WebP + IndexedDB caching!
  if (earthTexStage >= 2 || typeof document === 'undefined') return;
  earthTexStage = 2;
}

function createSlimArrow(colorHex) {
  const grp = new THREE.Group();
  const shaftGeo = new THREE.CylinderGeometry(SLIM_VECTOR_SPEC.shaftRadius, SLIM_VECTOR_SPEC.shaftRadius, 1, 8);
  shaftGeo.translate(0, 0.5, 0);
  const headGeo = new THREE.ConeGeometry(SLIM_VECTOR_SPEC.headRadius, SLIM_VECTOR_SPEC.headLength, 10);
  headGeo.translate(0, SLIM_VECTOR_SPEC.headLength * 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4, metalness: 0.15 });
  const shaft = new THREE.Mesh(shaftGeo, mat);
  const head = new THREE.Mesh(headGeo, mat);
  grp.add(shaft, head);
  grp.userData = { shaft, head, mat };
  return grp;
}

function setSlimArrow(grp, ox, oy, oz, dx, dy, dz, length, colorHex) {
  if (!grp || length < 0.08) {
    if (grp) grp.visible = false;
    return;
  }
  grp.visible = true;
  _vDir.set(dx, dy, dz);
  if (_vDir.lengthSq() < 1e-8) { grp.visible = false; return; }
  _vDir.normalize();
  grp.position.set(ox, oy, oz);
  grp.quaternion.setFromUnitVectors(_vUp, _vDir);
  const shaftLen = Math.max(0.02, length - SLIM_VECTOR_SPEC.headLength);
  grp.userData.shaft.scale.set(1, shaftLen, 1);
  grp.userData.head.position.set(0, shaftLen, 0);
  grp.userData.mat.color.setHex(colorHex);
}

let solarPanelTexCache = null;
function createSolarPanelTexture() {
  if (typeof document === 'undefined') return null;
  if (solarPanelTexCache) return solarPanelTexCache;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#0b286b';
  ctx.fillRect(0, 0, c.width, c.height);
  const g = ctx.createLinearGradient(0, 0, c.width, c.height);
  g.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
  g.addColorStop(0.5, 'rgba(14, 165, 233, 0.04)');
  g.addColorStop(1, 'rgba(30, 64, 175, 0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= c.width; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.height); ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  solarPanelTexCache = tex;
  return tex;
}

function createSpacecraftGroup() {
  const grp = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe5a93c, metalness: 0.88, roughness: 0.26 });
  const alumMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.72, roughness: 0.34 });
  const solarTex = createSolarPanelTexture();
  const solarMat = new THREE.MeshStandardMaterial({
    color: solarTex ? 0xffffff : 0x1d4ed8,
    map: solarTex || null,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.22,
    metalness: 0.52,
    roughness: 0.24
  });

  // Octagonal MLI gold foil bus
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 8), goldMat);
  bus.rotation.x = Math.PI * 0.5;
  grp.add(bus);

  // Parabolic LatheGeometry high-gain antenna dish + feed horn
  const dishPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.032, 0.005),
    new THREE.Vector2(0.072, 0.020),
    new THREE.Vector2(0.105, 0.042)
  ];
  const dishGeo = new THREE.LatheGeometry(dishPts, 18);
  dishGeo.rotateX(Math.PI * 0.5);
  const dish = new THREE.Mesh(dishGeo, alumMat);
  dish.position.set(0, 0, 0.075);
  grp.add(dish);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.068, 8), alumMat);
  mast.rotation.x = Math.PI * 0.5;
  mast.position.set(0, 0, 0.115);
  grp.add(mast);

  // Twin gridded solar wings with aluminum truss struts
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.11, 8), alumMat);
    strut.rotation.z = Math.PI * 0.5;
    strut.position.set(side * 0.125, 0, 0);
    grp.add(strut);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.008, 0.115), solarMat);
    wing.position.set(side * 0.275, 0, 0);
    grp.add(wing);
  }

  // Thruster nozzle bell
  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.072, 12, 1, true), alumMat);
  nozzle.rotation.x = -Math.PI * 0.5;
  nozzle.position.set(0, 0, -0.095);
  grp.add(nozzle);

  grp.scale.setScalar(0.95);
  return grp;
}

function createNewtonsCannonGroup() {
  const grp = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, metalness: 0.06 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd99b38, roughness: 0.28, metalness: 0.86 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 });

  const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.17, 0.16, 12), stoneMat);
  mound.position.y = 0.06;
  const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.12), ironMat);
  carriage.position.y = 0.15;

  const profile = [
    new THREE.Vector2(0.001, -0.08),
    new THREE.Vector2(0.040, -0.068),
    new THREE.Vector2(0.036, -0.015),
    new THREE.Vector2(0.028, 0.085),
    new THREE.Vector2(0.034, 0.105),
    new THREE.Vector2(0.024, 0.115),
    new THREE.Vector2(0.001, 0.115)
  ];
  const barrelGeo = new THREE.LatheGeometry(profile, 16);
  barrelGeo.rotateZ(-Math.PI * 0.5); // point along +X
  const barrel = new THREE.Mesh(barrelGeo, brassMat);
  barrel.position.set(0, 0.19, 0);

  const breech = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), brassMat);
  breech.position.set(-0.088, 0.19, 0);

  grp.add(mound, carriage, barrel, breech);
  grp.userData = { barrel, breech };
  grp.visible = false;
  return grp;
}

function createJwstProbeGroup() {
  const grp = new THREE.Group();
  const shieldMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.68, roughness: 0.32, side: THREE.DoubleSide });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.32, metalness: 0.90, roughness: 0.22 });
  // Diamond 5-layer sunshield (represented cleanly by 3 thin diamond layers)
  for (let i = 0; i < 3; i += 1) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.12).rotateX(-Math.PI * 0.5), shieldMat);
    sh.position.y = -0.02 + i * 0.014;
    sh.scale.set(1 - i * 0.06, 1, 1 - i * 0.06);
    grp.add(sh);
  }
  // Golden hexagonal honeycomb primary mirror
  const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.014, 6), goldMat);
  mirror.rotation.z = Math.PI * 0.5;
  mirror.position.set(0.02, 0.075, 0);
  grp.add(mirror);
  grp.scale.setScalar(1.05);
  grp.visible = false;
  return grp;
}

function orientProbeAlong(grp, vx, vy, vz) {
  _vDir.set(vx, vy, vz);
  if (_vDir.lengthSq() < 1e-8) return;
  _vDir.normalize();
  _vLook.copy(grp.position).add(_vDir);
  _mTmp.lookAt(_vLook, grp.position, _vUp);
  grp.quaternion.setFromRotationMatrix(_mTmp);
}

function createLinePool(maxPts, colorHex, dashed = false) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
  geo.setDrawRange(0, 0);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color: colorHex, dashSize: 0.14, gapSize: 0.10, transparent: true, opacity: 0.78 })
    : new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 });
  return new THREE.Line(geo, mat);
}

function updateLinePoints(line, ptsArray, isDashed = false) {
  if (!line || !ptsArray || ptsArray.length < 2) {
    if (line) line.visible = false;
    return;
  }
  line.visible = true;
  const pos = line.geometry.getAttribute('position');
  const n = Math.min(pos.count, ptsArray.length);
  for (let i = 0; i < n; i += 1) {
    const p = ptsArray[i];
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  line.geometry.setDrawRange(0, n);
  if (isDashed && typeof line.computeLineDistances === 'function') line.computeLineDistances();
}

function buildArcPoints3D(uA, uB, radius, steps = 20) {
  const dot = Math.max(-1, Math.min(1, uA.x * uB.x + uA.y * uB.y + uA.z * uB.z));
  const total = Math.acos(dot);
  if (total < 0.05) return [];
  const sinT = Math.sin(total) || 1;
  const out = [];
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const wA = Math.sin((1 - t) * total) / sinT;
    const wB = Math.sin(t * total) / sinT;
    const ex = (uA.x * wA + uB.x * wB) * radius;
    const ey = (uA.y * wA + uB.y * wB) * radius;
    const ez = (uA.z * wA + uB.z * wB) * radius;
    // Map ECI (X, Y, Z) -> Three.js (x, z, -y)
    out.push({ x: ex, y: ez, z: -ey });
  }
  return out;
}

function ensureScene() {
  if (sceneState) return sceneState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1.6, 0.1, 140);
  const root = new THREE.Group();
  scene.add(root);

  const amb = new THREE.AmbientLight(0xdbeafe, 0.72);
  const key = new THREE.DirectionalLight(0xfff7ed, 1.85);
  key.position.set(6, 7, 5);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65);
  rim.position.set(-5, -2, -4);
  scene.add(amb, key, rim);

  const earthMat = createEarthDayNightMaterial(THREE, {
    onReady: () => redrawCb?.(),
    sunDir: new THREE.Vector3(0.8, 0.3, 0.5).normalize(),
    isDark: true
  });
  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 44, 30), earthMat);
  const atmoMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.06, 28, 18),
    new THREE.ShaderMaterial({
      uniforms: { uIsDark: { value: 1.0 } },
      vertexShader: ATMO_VERT,
      fragmentShader: ATMO_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  earthMesh.add(atmoMesh);

  const sunMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIsDark: { value: 1.0 } },
    vertexShader: SUN_VERT,
    fragmentShader: SUN_FRAG
  });
  const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), sunMat);
  const coronaMesh = createCoronaBillboard(THREE, {
    color: 0xfef08a, outerColor: 0xf97316, scale: 2.35, opacity: 0.86, warm: true
  });
  sunMesh.add(coronaMesh);

  const body1Mat = new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.42, metalness: 0.08 });
  const body2Mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.48, metalness: 0.06, transparent: true, opacity: 1.0 });
  const body1Mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), body1Mat);
  const body2Mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), body2Mat);

  // Authentic NASA Cassini radial-UV Saturn ring (Cassini Division + Encke Gap!)
  const saturnRing = createSaturnRingMesh(THREE, 1.24, 2.32, {
    onReady: () => redrawCb?.(),
    opacity: 0.92
  });

  const probeMesh = createSpacecraftGroup();
  const thrusterPlume = createThrusterPlumeMesh(THREE, { color: 0x38bdf8, coreColor: 0xfef08a });
  thrusterPlume.position.set(0, 0, -0.11);
  thrusterPlume.rotation.y = Math.PI * 0.5;
  probeMesh.add(thrusterPlume);

  const cannonMesh = createNewtonsCannonGroup();
  const jwstProbe = createJwstProbeGroup();

  // Translucent reference plane (2B) & tilted orbital plane (2B)
  const refPlane = new THREE.Mesh(
    new THREE.CircleGeometry(1, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })
  );
  const orbPlane = new THREE.Mesh(
    new THREE.CircleGeometry(1, 64),
    new THREE.MeshStandardMaterial({ color: 0x34d399, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false })
  );

  // Pre-allocated polar radial gravity-well funnel (Mode 1B — sculpted deep trumpet, compact 6.1 diam!)
  const funnelGeo = new THREE.RingGeometry(0.56, 3.05, 48, 20);
  funnelGeo.rotateX(-Math.PI * 0.5);
  const funnelColorArr = new Float32Array(funnelGeo.getAttribute('position').count * 3);
  funnelGeo.setAttribute('color', new THREE.BufferAttribute(funnelColorArr, 3));
  const funnelMesh = new THREE.Mesh(funnelGeo, new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.12
  }));
  funnelMesh.renderOrder = 1;
  const funnelWire = new THREE.Mesh(funnelGeo, new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    wireframe: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false
  }));
  funnelWire.renderOrder = 2;
  const keDropLine1B = createLinePool(2, 0x38bdf8);
  const wallBead1B = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  wallBead1B.visible = false;

  // Pre-allocated translucent CR3BP Roche potential surface (Mode 3A — ZERO per-frame allocation!)
  const surfGeo = new THREE.PlaneGeometry(5.6, 5.6, 40, 40);
  surfGeo.rotateX(-Math.PI * 0.5);
  const surfColorArr = new Float32Array(surfGeo.getAttribute('position').count * 3);
  surfGeo.setAttribute('color', new THREE.BufferAttribute(surfColorArr, 3));
  const surfMesh = new THREE.Mesh(surfGeo, new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexColors: true,
    roughness: 0.48
  }));
  surfMesh.renderOrder = 1;
  const rocheWire = new THREE.Mesh(surfGeo, new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    wireframe: true,
    transparent: true,
    opacity: 0.18,
    depthWrite: false
  }));
  rocheWire.renderOrder = 2;

  // Pre-allocated CR3BP equipotential contour LineSegments pools (Mode 3A — ZERO per-frame alloc!)
  const isoCritGeo = new THREE.BufferGeometry();
  isoCritGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2400 * 3), 3));
  isoCritGeo.setDrawRange(0, 0);
  const cr3bpIsoCrit = new THREE.LineSegments(isoCritGeo, new THREE.LineBasicMaterial({
    color: 0xfbbf24, transparent: true, opacity: 0.96, depthWrite: false
  }));
  cr3bpIsoCrit.renderOrder = 4;

  const isoSubGeo = new THREE.BufferGeometry();
  isoSubGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4800 * 3), 3));
  isoSubGeo.setDrawRange(0, 0);
  const cr3bpIsoSub = new THREE.LineSegments(isoSubGeo, new THREE.LineBasicMaterial({
    color: 0x7dd3fc, transparent: true, opacity: 0.72, depthWrite: false
  }));
  cr3bpIsoSub.renderOrder = 3;

  // Mode 1B energy plane disk
  const energyDisk = new THREE.Mesh(
    new THREE.CircleGeometry(3.05, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
  );

  // Hill sphere (3A), Roche rings (3B) & GEO dashed reference ring (4A)
  const hillMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })
  );
  hillMesh.renderOrder = 2;

  const rocheRingFluid = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.015, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false })
  );
  const rocheRingRigid = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.015, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfb7185, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false })
  );

  // Circular glowing particle pool (3B ring debris & 3A Trojans)
  const ptCap = 140;
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ptCap * 3), 3));
  ptGeo.setDrawRange(0, 0);
  const ptMat = new THREE.PointsMaterial({
    color: 0xfde047,
    size: 0.14,
    map: getGlowDotTexture() || null,
    alphaTest: 0.02,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.NormalBlending
  });
  const particles = new THREE.Points(ptGeo, ptMat);

  // Pooled line objects (every one actively used!)
  const lineMain = createLinePool(260, 0x38bdf8);
  const lineAux1 = createLinePool(220, 0xfbbf24);
  const lineAux2 = createLinePool(220, 0x34d399, true);
  const lineRef = createLinePool(120, 0xa78bfa);
  const lineArcO = createLinePool(36, 0xfbbf24);
  const lineArcI = createLinePool(36, 0xa78bfa);
  const lineArcW = createLinePool(36, 0x34d399);
  const lineArcNu = createLinePool(36, 0xfb7185);
  const lineAsym = createLinePool(8, 0x94a3b8, true);
  const geoRingLine = createLinePool(96, 0x94a3b8, true);

  // Lagrange / Node markers (pool of 6 with subtle additive glow halos)
  const glowTex = getGlowDotTexture();
  const markers = [];
  for (let i = 0; i < 6; i += 1) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.35 }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex || null,
      color: 0x34d399,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    halo.scale.setScalar(0.32);
    m.add(halo);
    m.userData = { halo };
    m.visible = false;
    root.add(m);
    markers.push(m);
  }

  // Vector arrow pool (max 8 for Roche tidal forces)
  const arrows = [];
  for (let i = 0; i < 8; i += 1) {
    const a = createSlimArrow(0xfb7185);
    a.visible = false;
    root.add(a);
    arrows.push(a);
  }

  // Barycenter crosshair (2A)
  const cross = new THREE.Group();
  const cMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  cross.add(
    new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.025), cMat),
    new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.32), cMat)
  );

  // Luminous tapered 3D orbit ribbons (Engine v4.0 — replaces thin 1px primary lines!)
  const ribbonMain = createOrbitRibbon3D(THREE, {
    maxPoints: 260, width: 0.052, color: 0x38bdf8, tailColor: 0x0ea5e9, opacity: 0.88, renderOrder: 3
  });
  const ribbonAux = createOrbitRibbon3D(THREE, {
    maxPoints: 220, width: 0.042, color: 0xfbbf24, tailColor: 0xf59e0b, opacity: 0.82, renderOrder: 3
  });

  root.add(
    earthMesh, sunMesh, body1Mesh, body2Mesh, saturnRing, probeMesh, cannonMesh, jwstProbe,
    refPlane, orbPlane, funnelMesh, funnelWire, keDropLine1B, wallBead1B,
    surfMesh, rocheWire, cr3bpIsoCrit, cr3bpIsoSub, energyDisk, hillMesh,
    rocheRingFluid, rocheRingRigid, particles,
    lineMain, lineAux1, lineAux2, lineRef,
    ribbonMain, ribbonAux,
    lineArcO, lineArcI, lineArcW, lineArcNu, lineAsym, geoRingLine,
    cross
  );

  sceneState = {
    scene, camera, root, earthMesh, earthMat, atmoMesh, earthTextures: null,
    sunMesh, sunMat, coronaMesh,
    body1Mesh, body1Mat, body2Mesh, body2Mat, saturnRing, probeMesh, thrusterPlume, cannonMesh, jwstProbe,
    refPlane, orbPlane,
    funnelMesh, funnelWire, funnelGeo, funnelColorArr, funnelCacheKey: '', keDropLine1B, wallBead1B,
    surfMesh, rocheWire, surfColorArr, surfCacheKey: '',
    cr3bpIsoCrit, cr3bpIsoSub, cr3bpIsoCacheKey: '',
    energyDisk, hillMesh,
    rocheRingFluid, rocheRingRigid, particles, ptMat, lastIsDark: null,
    lineMain, lineAux1, lineAux2, lineRef,
    ribbonMain, ribbonAux,
    lineArcO, lineArcI, lineArcW, lineArcNu, lineAsym, geoRingLine,
    markers, arrows, cross
  };
  return sceneState;
}

function hideAll(s) {
  s.earthMesh.visible = false;
  s.sunMesh.visible = false;
  s.body1Mesh.visible = false;
  s.body2Mesh.visible = false;
  s.body2Mat.opacity = 1.0;
  s.body1Mat.map = null;
  s.body2Mat.map = null;
  s.saturnRing.visible = false;
  s.probeMesh.visible = false;
  s.probeMesh.rotation.set(0, 0, 0);
  s.cannonMesh.visible = false;
  s.jwstProbe.visible = false;
  s.refPlane.visible = false;
  s.orbPlane.visible = false;
  s.funnelMesh.visible = false;
  s.funnelWire.visible = false;
  s.keDropLine1B.visible = false;
  s.wallBead1B.visible = false;
  s.surfMesh.visible = false;
  s.surfMesh.rotation.set(0, 0, 0); // P0 fix: never leak 3A inertial rotation into 1B
  s.rocheWire.visible = false;
  s.rocheWire.rotation.set(0, 0, 0);
  s.cr3bpIsoCrit.visible = false;
  s.cr3bpIsoCrit.rotation.set(0, 0, 0);
  s.cr3bpIsoSub.visible = false;
  s.cr3bpIsoSub.rotation.set(0, 0, 0);
  s.energyDisk.visible = false;
  s.hillMesh.visible = false;
  s.rocheRingFluid.visible = false;
  s.rocheRingRigid.visible = false;
  s.particles.visible = false;
  s.lineMain.visible = false;
  s.lineAux1.visible = false;
  s.lineAux2.visible = false;
  s.lineRef.visible = false;
  s.ribbonMain.visible = false;
  s.ribbonAux.visible = false;
  if (s.thrusterPlume) s.thrusterPlume.visible = false;
  s.lineArcO.visible = false;
  s.lineArcI.visible = false;
  s.lineArcW.visible = false;
  s.lineArcNu.visible = false;
  s.lineAsym.visible = false;
  s.geoRingLine.visible = false;
  s.cross.visible = false;
  s.markers.forEach((m) => { m.visible = false; });
  s.arrows.forEach((a) => { a.visible = false; });
}

function drawProjectedLabels(ctx, labels, w, h, state, isDark) {
  if (!state.layers?.showLabels || !labels.length) return;
  const c = getCleanLabelColors(isDark);
  const avoid = state._hudAvoidRects || [];
  const measured = labels.map((it) => {
    const m = measureCleanLabel(ctx, it.text, { fontSize: it.fontSize || 11.5, weight: String(it.fontWeight || 600) });
    return {
      ...it,
      sx: it.x,
      sy: it.y,
      w: m.w,
      h: m.h,
      color: it.color || (it.tier === 'secondary' ? c.secondary : c.primary),
      opts: { align: 'center' }
    };
  });
  const labelBounds = { minX: 12, maxX: Math.max(132, w - 12), minY: 60, maxY: Math.max(132, h - 66) };
  const safe = labelCollisionGuard(measured, labelBounds, {
    minGap: 4,
    avoidRects: avoid,
    dropSecondaryOnOverlap: true
  });
  for (const lb of safe) {
    drawCleanLabel(ctx, lb.text, lb.sx, lb.sy, labelBounds, {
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
      x: lb.sx - lb.w * 0.5,
      y: lb.sy - lb.h * 0.5,
      w: lb.w,
      h: lb.h,
      priority: lb.priority ?? 1
    });
  }
}

export function renderCelestial3D(ctx, w, h, state, cam, isDark = true) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { fellBack: true };

  const s = ensureScene();
  ensureEarthTexturesAsync();
  hideAll(s);
  resetCmOverlayRects();

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  setSharedRendererSize(w, h, dpr);
  const aspect = w / Math.max(1, h);
  s.camera.aspect = aspect;
  s.camera.updateProjectionMatrix();

  const yaw = (cam.yawDeg ?? 28) * DEG2RAD;
  const pitch = (cam.pitchDeg ?? 32) * DEG2RAD;
  const zoom = Math.max(0.55, Math.min(3.5, cam.zoom ?? 1.0));
  const aspectFactor = aspect < 0.85 ? 1.32 : aspect < 1.15 ? 1.12 : 1.0;
  const dist = (7.4 / zoom) * aspectFactor;
  s.camera.position.set(
    dist * Math.cos(pitch) * Math.sin(yaw),
    dist * Math.sin(pitch),
    dist * Math.cos(pitch) * Math.cos(yaw)
  );
  s.camera.lookAt(0, 0, 0);

  s.earthMat.uniforms.uIsDark.value = isDark ? 1.0 : 0.0;
  s.atmoMesh.material.uniforms.uIsDark.value = isDark ? 1.0 : 0.0;
  s.sunMat.uniforms.uIsDark.value = isDark ? 1.0 : 0.0;
  s.sunMat.uniforms.uTime.value = (state.orbPhaseRad || 0) * 0.6 + (state.cr3bpPhaseRad || 0) * 0.5;
  if (s.lastIsDark !== isDark) {
    s.ptMat.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    s.ptMat.needsUpdate = true;
    s.lastIsDark = isDark;
  }

  const sub = getActiveParamSubview(state);
  const rawLabels = [];
  let postDrawInset = null;

  if (sub === '1A') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const { points } = sampleConicTrajectory(conic, { steps: 180, maxRe: 6.2 });
    const maxExt = conic.isBound && Number.isFinite(conic.rApoRe) ? Math.max(2.6, Math.min(4.8, conic.rApoRe * 1.1)) : 4.2;
    const sc = 2.55 / maxExt;
    s.earthMesh.visible = true;
    s.earthMesh.scale.setScalar(sc);
    s.earthMesh.position.set(0, 0, 0);
    s.earthMesh.rotation.set(0, state.orbPhaseRad * 0.15, 0);
    s.earthMat.uniforms.uSunDir.value.set(Math.cos(state.orbPhaseRad * 0.05), 0.32, Math.sin(state.orbPhaseRad * 0.05)).normalize();

    const pts3 = points.map((p) => ({ x: p.xRe * sc, y: p.yRe * sc, z: 0 }));
    const regCol = conic.regime === 'hyperbolic' ? 0xfb7185 : conic.regime === 'parabolic' ? 0xfbbf24 : conic.regime === 'suborbital-impact' ? 0xf97316 : 0x38bdf8;
    updateOrbitRibbon3D(s.ribbonMain, pts3, {
      width: 0.056, color: regCol, tailColor: 0x0ea5e9, opacity: 0.90, closed: conic.isClosedBoundOrbit, taperHead: !conic.isClosedBoundOrbit, cameraPos: s.camera.position
    });

    const frac = ((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1;
    const paced = evaluateConicAtPhaseFrac(conic, points, frac);
    const cur = paced?.point || points[0];
    if (cur) {
      s.probeMesh.visible = true;
      s.probeMesh.position.set(cur.xRe * sc, cur.yRe * sc, 0);
      orientProbeAlong(s.probeMesh, cur.vxUnit, cur.vyUnit, 0);
      if (state.layers?.showVectors) {
        setSlimArrow(s.arrows[0], cur.xRe * sc, cur.yRe * sc, 0, cur.vxUnit, cur.vyUnit, 0, 0.92, 0x34d399);
        const rn = Math.hypot(cur.xRe, cur.yRe) || 1;
        setSlimArrow(s.arrows[1], cur.xRe * sc, cur.yRe * sc, 0, -cur.xRe / rn, -cur.yRe / rn, 0, 0.65, 0xfb7185);
      }
    }
    // Brass Newton's cannon mounted at 12 o'clock launch peak pointing along (-cos γ, +sin γ, 0)
    s.cannonMesh.visible = true;
    s.cannonMesh.position.set(0, conic.r0Re * sc, 0);
    s.cannonMesh.rotation.set(0, Math.PI, -(state.gammaDeg || 0) * DEG2RAD);
    s.cannonMesh.scale.setScalar(Math.max(0.75, Math.min(1.25, sc * 1.15)));

    rawLabels.push({ pos: [0, -sc - 0.35, 0], text: 'โลก' });
    rawLabels.push({ pos: [0, conic.r0Re * sc + 0.48, 0], text: `${conic.regimeTh} (e=${conic.e.toFixed(2)})`, color: isDark ? '#7dd3fc' : '#075985' });
  } else if (sub === '1B') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const osc = computeRadialOscillationAtPhase(conic, state.orbPhaseRad);

    // Map physical rRe ∈ [1.0, 5.0] <-> polar funnel mesh radius ∈ [0.56, 3.05]
    const rMeshMin = 0.56;
    const rMeshMax = 3.05;
    const rReMin = 1.0;
    const rReMax = 5.0;
    const rReToMesh = (rRe) => rMeshMin + Math.max(0, Math.min(1, (rRe - rReMin) / (rReMax - rReMin))) * (rMeshMax - rMeshMin);
    const meshToRRe = (rm) => rReMin + ((rm - rMeshMin) / (rMeshMax - rMeshMin)) * (rReMax - rReMin);

    // Pure gravitational potential well U(r) = -μ/r (always smooth downward funnel, zero volcano dome!)
    const uSurface = solveEffectivePotential({ rRe: 1.0, hKm2S: conic.hKm2S }).gravKm2S2;
    const wellY = (uKm2S2) => Math.max(-1.72, Math.min(1.15, 0.70 + (uKm2S2 / Math.abs(uSurface)) * 2.40));
    const eY = wellY(conic.specEnergyKm2S2);

    // Respect live user camera pitch & keep both Earth plane and deep funnel throat framed
    const dist1B = dist * (aspect < 1.0 ? 1.38 : 1.18);
    s.camera.position.set(
      dist1B * Math.cos(pitch) * Math.sin(yaw),
      dist1B * Math.sin(pitch),
      dist1B * Math.cos(pitch) * Math.cos(yaw)
    );
    s.camera.lookAt(0, Math.min(0.1, eY * 0.45 - 0.35), 0);

    s.funnelMesh.visible = true;
    s.funnelWire.visible = true;
    const cacheKey = '1B:grav-well-v2';
    if (s.funnelCacheKey !== cacheKey) {
      const posAttr = s.funnelGeo.getAttribute('position');
      const colAttr = s.funnelGeo.getAttribute('color');
      const colArr = s.funnelColorArr;
      for (let i = 0; i < posAttr.count; i += 1) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        const rm = Math.hypot(vx, vz);
        const rRe = Math.max(rReMin, meshToRRe(rm));
        const uGrav = solveEffectivePotential({ rRe, hKm2S: conic.hKm2S }).gravKm2S2;
        const y = wellY(uGrav);
        posAttr.setY(i, y);
        // Depth vertex color ramp: midnight outer lip -> luminous cyan deep throat
        const rimT = Math.max(0, Math.min(1, (y + 1.72) / 2.05));
        colArr[i * 3] = 0.03 + (1 - rimT) * 0.14;
        colArr[i * 3 + 1] = 0.18 + (1 - rimT) * 0.62;
        colArr[i * 3 + 2] = 0.38 + (1 - rimT) * 0.58;
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      s.funnelGeo.computeVertexNormals();
      s.funnelCacheKey = cacheKey;
    }

    // Horizontal energy plane E = ε for bound orbits
    s.energyDisk.visible = Boolean(conic.isClosedBoundOrbit);
    if (s.energyDisk.visible) {
      s.energyDisk.position.set(0, eY, 0);
      const dScale = Number.isFinite(conic.rApoRe) ? Math.min(1.0, rReToMesh(conic.rApoRe) / 3.05) : 0.72;
      s.energyDisk.scale.setScalar(dScale);
      s.energyDisk.material.color.setHex(0x34d399);
      s.energyDisk.material.opacity = 0.13;
    }

    // Compact NASA Earth globe always centered on the E = ε orbital plane
    s.earthMesh.visible = true;
    s.earthMesh.scale.setScalar(0.54);
    s.earthMesh.position.set(0, eY, 0);
    s.earthMesh.rotation.set(0, (state.orbPhaseRad || 0) * 0.15, 0);
    s.earthMat.uniforms.uSunDir.value.set(Math.cos(state.orbPhaseRad * 0.05), 0.32, Math.sin(state.orbPhaseRad * 0.05)).normalize();

    // Dashed vertical center axis dropping from Earth down to the funnel throat
    if (eY - 0.54 > -1.72) {
      updateLinePoints(s.lineAux2, [
        { x: 0, y: eY - 0.54, z: 0 },
        { x: 0, y: -1.72, z: 0 }
      ], true);
    }

    // Turning rings at rp, ra on energy plane
    if (conic.isClosedBoundOrbit && Number.isFinite(conic.rApoRe)) {
      const rpVis = rReToMesh(conic.rPeriRe);
      const raVis = rReToMesh(conic.rApoRe);
      s.rocheRingRigid.visible = true;
      s.rocheRingRigid.position.set(0, eY + 0.015, 0);
      s.rocheRingRigid.scale.setScalar(rpVis);
      s.rocheRingFluid.visible = true;
      s.rocheRingFluid.position.set(0, eY + 0.015, 0);
      s.rocheRingFluid.scale.setScalar(raVis);
    }

    // Real solved trajectory ribbon lying on the orbital plane y = eY + 0.035
    const traj1B = sampleConicTrajectory(conic, { steps: 140, maxRe: 5.0 });
    const pts1B = traj1B.points.map((p) => {
      const rM = rReToMesh(Math.max(1.0, p.rRe));
      const ang = Math.atan2(p.yRe, p.xRe);
      return { x: rM * Math.cos(ang), y: eY + 0.035, z: -rM * Math.sin(ang) };
    });
    const regCol1B = conic.regime === 'hyperbolic' ? 0xfb7185 : conic.regime === 'parabolic' ? 0xfbbf24 : conic.regime === 'suborbital-impact' ? 0xf97316 : 0x38bdf8;
    updateOrbitRibbon3D(s.ribbonMain, pts1B, {
      width: 0.052, color: regCol1B, tailColor: 0x0ea5e9, opacity: 0.90,
      closed: conic.isClosedBoundOrbit, taperHead: !conic.isClosedBoundOrbit, cameraPos: s.camera.position
    });

    // Spacecraft follows the true solved conic trajectory + slim velocity arrow + bead dropping to funnel wall
    const frac1B = ((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1;
    const paced1B = evaluateConicAtPhaseFrac(conic, traj1B.points, frac1B);
    const cur1B = paced1B?.point || traj1B.points[0] || osc;
    const rCurRe = Math.max(1.0, cur1B.rRe ?? osc.rRe);
    const rVis = rReToMesh(rCurRe);
    const curAng = (cur1B.xRe != null && cur1B.yRe != null) ? Math.atan2(cur1B.yRe, cur1B.xRe) : state.orbPhaseRad;
    const sx = rVis * Math.cos(curAng);
    const sz = -rVis * Math.sin(curAng);
    s.probeMesh.visible = true;
    s.probeMesh.position.set(sx, eY + 0.09, sz);
    orientProbeAlong(s.probeMesh, cur1B.vxUnit ?? -Math.sin(curAng), 0, -(cur1B.vyUnit ?? Math.cos(curAng)));
    if (state.layers?.showVectors && cur1B.vxUnit != null) {
      setSlimArrow(s.arrows[0], sx, eY + 0.09, sz, cur1B.vxUnit, 0, -cur1B.vyUnit, 0.58, 0x34d399);
    }

    const potCur = solveEffectivePotential({ rRe: rCurRe, hKm2S: conic.hKm2S });
    const yWall = wellY(potCur.gravKm2S2);
    s.wallBead1B.visible = true;
    s.wallBead1B.position.set(sx, yWall + 0.03, sz);
    updateLinePoints(s.keDropLine1B, [
      { x: sx, y: eY + 0.04, z: sz },
      { x: sx, y: yWall + 0.03, z: sz }
    ]);

    const regLabelCol1B = conic.regime === 'hyperbolic' ? (isDark ? '#fb7185' : '#be123c')
      : conic.regime === 'parabolic' ? (isDark ? '#fbbf24' : '#b45309')
        : conic.regime === 'suborbital-impact' ? '#f97316'
          : (isDark ? '#7dd3fc' : '#075985');
    rawLabels.push({
      pos: [0, Math.min(1.55, eY + 0.92), 0],
      text: `${conic.regimeTh} (e = ${conic.e.toFixed(2)})`,
      color: regLabelCol1B,
      fontSize: 12,
      fontWeight: 700,
      priority: 3
    });
    rawLabels.push({ pos: [0, -1.85, 0], text: 'หลุมศักย์โน้มถ่วง U(r)', color: isDark ? '#7dd3fc' : '#075985' });
    const lRad1B = Math.hypot(sx, sz) || 1;
    rawLabels.push({
      pos: [sx + (sx / lRad1B) * 1.05, eY + 0.34, sz + (sz / lRad1B) * 1.05],
      text: 'K(r) + U(r) = ε',
      color: conic.isClosedBoundOrbit ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fb7185' : '#be123c'),
      fontSize: 10.5
    });
    const keLive = cur1B.keKm2S2 ?? Math.max(0, conic.specEnergyKm2S2 - potCur.gravKm2S2);
    const peLive = cur1B.peKm2S2 ?? potCur.gravKm2S2;
    postDrawInset = () => {
      if (!state?._suppressRightInsets) {
        drawVirialInset(ctx, w, h, conic, isDark, {
          rRe: rCurRe,
          keKm2S2: keLive,
          peKm2S2: peLive,
          kKm2S2: keLive,
          uEffKm2S2: potCur.uEffKm2S2
        });
      }
    };
  } else if (sub === '2A') {
    const pr = TWO_BODY_PRESETS[state.twoBodyPresetId] || TWO_BODY_PRESETS['pluto-charon'];
    const tb = solveTwoBodySystem({ presetId: state.twoBodyPresetId, q: state.massRatioQ, e: state.twoBodyEcc, meanAnomalyDeg: state.twoBodyMeanDeg });
    const a2Norm = 1 / (1 + tb.q);
    const a1Norm = tb.q / (1 + tb.q);
    const sc = 1.65 / Math.max(0.65, a2Norm * (1 + tb.e));
    s.cross.visible = true;

    const r1s = state.trueScale ? Math.max(0.06, tb.primaryRadiusFrac * sc) : 0.34;
    const r2s = state.trueScale ? Math.max(0.04, r1s * Math.min(0.6, Math.cbrt(tb.q))) : 0.20 + 0.14 * Math.min(1, tb.q);
    const isStar1 = pr.unitSystem === 'binary-star';
    if (isStar1) {
      s.sunMesh.visible = true;
      s.sunMesh.scale.setScalar(r1s);
      s.sunMesh.position.set(tb.r1Norm.x * sc, 0, tb.r1Norm.y * sc);
    } else if (pr.id === 'earth-moon') {
      s.earthMesh.visible = true;
      s.earthMesh.scale.setScalar(r1s);
      s.earthMesh.position.set(tb.r1Norm.x * sc, 0, tb.r1Norm.y * sc);
    } else {
      s.body1Mesh.visible = true;
      s.body1Mat.color.set(pr.primaryColor);
      s.body1Mesh.scale.setScalar(r1s);
      s.body1Mesh.position.set(tb.r1Norm.x * sc, 0, tb.r1Norm.y * sc);
    }
    s.body2Mesh.visible = true;
    const moonTex = getPlanetTexture('moon', THREE, () => redrawCb?.()) || getProceduralPlanetTexture('moon');
    if (s.body2Mat.map !== moonTex) { s.body2Mat.map = moonTex; s.body2Mat.needsUpdate = true; }
    s.body2Mat.color.set(pr.id === 'earth-moon' ? '#ffffff' : pr.secondaryColor);
    s.body2Mesh.scale.setScalar(r2s);
    s.body2Mesh.position.set(tb.r2Norm.x * sc, 0, tb.r2Norm.y * sc);

    const orb1 = []; const orb2 = [];
    for (let i = 0; i <= 96; i += 1) {
      const nu = (i / 96) * Math.PI * 2;
      const p1 = a1Norm * (1 - tb.e * tb.e);
      const r1 = p1 / (1 + tb.e * Math.cos(nu));
      orb1.push({ x: -r1 * Math.cos(nu) * sc, y: 0, z: -r1 * Math.sin(nu) * sc });
      const p2 = a2Norm * (1 - tb.e * tb.e);
      const r2 = p2 / (1 + tb.e * Math.cos(nu));
      orb2.push({ x: r2 * Math.cos(nu) * sc, y: 0, z: r2 * Math.sin(nu) * sc });
    }
    const c1Hex = new THREE.Color(pr.primaryColor).getHex();
    const c2Hex = new THREE.Color(pr.secondaryColor).getHex();
    updateOrbitRibbon3D(s.ribbonAux, orb1, { width: 0.044, color: c1Hex, tailColor: c1Hex, opacity: 0.80, closed: true, cameraPos: s.camera.position });
    updateOrbitRibbon3D(s.ribbonMain, orb2, { width: 0.050, color: c2Hex, tailColor: 0x0ea5e9, opacity: 0.88, closed: true, cameraPos: s.camera.position });
    updateLinePoints(s.lineRef, [{ x: tb.r1Norm.x * sc, y: 0, z: tb.r1Norm.y * sc }, { x: tb.r2Norm.x * sc, y: 0, z: tb.r2Norm.y * sc }]);

    rawLabels.push({ pos: [0, -0.52, 0], text: 'จุดศูนย์กลางมวล', color: isDark ? '#fbbf24' : '#b45309' });
    rawLabels.push({ pos: [tb.r1Norm.x * sc, r1s + 0.42, tb.r1Norm.y * sc], text: `${pr.m1Label} (${tb.v1Kms.toFixed(2)} km/s)` });
    rawLabels.push({ pos: [tb.r2Norm.x * sc, r2s + 0.48, tb.r2Norm.y * sc], text: `${pr.m2Label} (${tb.v2Kms.toFixed(2)} km/s)` });
  } else if (sub === '2B') {
    const params = { aAu: state.elemA, e: state.elemE, iDeg: state.elemIncDeg, omegaBigDeg: state.elemRaanDeg, omegaSmallDeg: state.elemArgpDeg, nuDeg: state.elemNuDeg };
    const el = solveOrbitalElements3D(params);
    const sc = 2.0 / Math.max(1.8, el.aAu * (1 + el.e));
    s.refPlane.visible = true;
    s.refPlane.scale.setScalar(el.aAu * 1.15 * sc);

    // Exact tilted & offset orbital plane ellipse using orthonormal perifocal basis (p̂, q̂, ĥ)
    const centerEci = perifocalToInertial(-el.aAu * el.e, 0, params);
    s.orbPlane.visible = true;
    s.orbPlane.scale.set(el.aAu * sc, el.bAu * sc, 1);
    _vP.set(el.pHat.x, el.pHat.z, -el.pHat.y).normalize();
    _vQ.set(el.qHat.x, el.qHat.z, -el.qHat.y).normalize();
    _vNorm.set(el.normalVec.x, el.normalVec.z, -el.normalVec.y).normalize();
    _mTmp.makeBasis(_vP, _vQ, _vNorm);
    s.orbPlane.quaternion.setFromRotationMatrix(_mTmp);
    s.orbPlane.position.set(centerEci.x * sc, centerEci.z * sc, -centerEci.y * sc);

    s.sunMesh.visible = true;
    s.sunMesh.scale.setScalar(0.24);
    s.sunMesh.position.set(0, 0, 0);

    const pts3 = sampleOrbitalEllipse3D(params, 128).map((p) => ({ x: p.x * sc, y: p.z * sc, z: -p.y * sc }));
    const elCol = el.motionType === 'retrograde' ? 0xfb7185 : 0x38bdf8;
    updateOrbitRibbon3D(s.ribbonMain, pts3, { width: 0.052, color: elCol, tailColor: elCol, opacity: 0.90, closed: true, cameraPos: s.camera.position });
    updateLinePoints(s.lineRef, [
      { x: el.ascNode.x * sc, y: el.ascNode.z * sc, z: -el.ascNode.y * sc },
      { x: el.descNode.x * sc, y: el.descNode.z * sc, z: -el.descNode.y * sc }
    ]);
    // +X vernal equinox ray, +Z north ecliptic pole & Periapsis ray
    updateLinePoints(s.lineAux1, [{ x: 0, y: 0, z: 0 }, { x: el.aAu * 1.15 * sc, y: 0, z: 0 }]);
    updateLinePoints(s.lineAux2, [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1.45, z: 0 }], true);
    updateLinePoints(s.lineAsym, [
      { x: 0, y: 0, z: 0 },
      { x: el.periVec.x * sc, y: el.periVec.z * sc, z: -el.periVec.y * sc }
    ], true);

    // Exact parametric [0..angle] arcs for Ω, i, ω, ν (ZERO acos shortest-path flips!)
    const arcR = el.aAu * 0.44 * sc;
    const arcs = sampleOrbitalElementArcs(params, {
      rOmega: arcR / sc, rInc: (arcR * 0.92) / sc, rArgp: (arcR * 1.14) / sc, rNu: (arcR * 0.72) / sc, steps: 32
    });
    const toThree = (arr) => arr.map((p) => ({ x: p.x * sc, y: p.z * sc, z: -p.y * sc }));
    const arcO = toThree(arcs.omegaBigArc);
    const arcI = toThree(arcs.incArc);
    const arcW = toThree(arcs.omegaSmallArc);
    const arcNu = toThree(arcs.nuArc);
    updateLinePoints(s.lineArcO, arcO);
    updateLinePoints(s.lineArcI, arcI);
    updateLinePoints(s.lineArcW, arcW);
    updateLinePoints(s.lineArcNu, arcNu);
    if (arcO.length > 4) { const m = arcO[Math.floor(arcO.length * 0.5)]; rawLabels.push({ pos: [m.x, m.y + 0.14, m.z], text: `Ω=${el.omegaBigDeg.toFixed(0)}°`, color: isDark ? '#fbbf24' : '#b45309', fontSize: 10.5 }); }
    if (arcI.length > 4) { const m = arcI[Math.floor(arcI.length * 0.5)]; rawLabels.push({ pos: [m.x, m.y + 0.16, m.z], text: `i=${el.iDeg.toFixed(0)}°`, color: isDark ? '#c4b5fd' : '#6d28d9', fontSize: 10.5 }); }
    if (arcW.length > 4) { const m = arcW[Math.floor(arcW.length * 0.5)]; rawLabels.push({ pos: [m.x, m.y + 0.14, m.z], text: `ω=${el.omegaSmallDeg.toFixed(0)}°`, color: isDark ? '#6ee7b7' : '#047857', fontSize: 10.5 }); }
    if (arcNu.length > 4) { const m = arcNu[Math.floor(arcNu.length * 0.5)]; rawLabels.push({ pos: [m.x, m.y - 0.14, m.z], text: `ν=${el.nuDeg.toFixed(0)}°`, color: isDark ? '#fb7185' : '#be123c', fontSize: 10.5 }); }

    // ĥ normal arrow & live velocity vector on spacecraft
    setSlimArrow(s.arrows[0], 0, 0, 0, el.normalVec.x, el.normalVec.z, -el.normalVec.y, 1.35, 0xa78bfa);

    s.probeMesh.visible = true;
    s.probeMesh.position.set(el.rVec.x * sc, el.rVec.z * sc, -el.rVec.y * sc);
    orientProbeAlong(s.probeMesh, el.vVec.x, el.vVec.z, -el.vVec.y);
    if (state.layers?.showVectors) {
      setSlimArrow(s.arrows[1], el.rVec.x * sc, el.rVec.z * sc, -el.rVec.y * sc, el.vVec.x, el.vVec.z, -el.vVec.y, 0.78, 0x34d399);
    }
    s.markers[0].visible = true;
    s.markers[0].material.color.setHex(0x34d399);
    s.markers[0].position.set(el.ascNode.x * sc, el.ascNode.z * sc, -el.ascNode.y * sc);
    s.markers[1].visible = true;
    s.markers[1].material.color.setHex(0x94a3b8);
    s.markers[1].position.set(el.descNode.x * sc, el.descNode.z * sc, -el.descNode.y * sc);
    s.markers[2].visible = true;
    s.markers[2].material.color.setHex(0x34d399);
    s.markers[2].position.set(el.periVec.x * sc, el.periVec.z * sc, -el.periVec.y * sc);

    rawLabels.push({ pos: [el.aAu * 1.15 * sc, 0.2, 0], text: '+X (ϒ)', color: isDark ? '#fbbf24' : '#b45309' });
    rawLabels.push({ pos: [0, 1.58, 0], text: '+Z', color: isDark ? '#cbd5e1' : '#334155', fontSize: 10 });
    rawLabels.push({ pos: [el.normalVec.x * 1.55, el.normalVec.z * 1.55 + 0.28, -el.normalVec.y * 1.55], text: 'ĥ', color: isDark ? '#c4b5fd' : '#6d28d9' });
    rawLabels.push({ pos: [el.periVec.x * sc, el.periVec.z * sc + 0.26, -el.periVec.y * sc], text: 'จุดใกล้สุด P', color: isDark ? '#6ee7b7' : '#047857', fontSize: 10 });
    rawLabels.push({ pos: [el.ascNode.x * sc, 0.25, -el.ascNode.y * sc], text: 'โหนดขึ้น', color: isDark ? '#6ee7b7' : '#047857' });
    rawLabels.push({ pos: [el.rVec.x * sc, el.rVec.z * sc + 0.34, -el.rVec.y * sc], text: el.motionLabelTh });
  } else if (sub === '3A') {
    const lg = solveLagrangePoints(state.cr3bpMu);
    const pr = CR3BP_PRESETS[state.cr3bpPresetId] || CR3BP_PRESETS['earth-moon'];
    const sc = 1.95;
    const rot = state.cr3bpFrame === 'inertial' ? (state.cr3bpPhaseRad || 0) : 0;
    const cr = Math.cos(rot); const sr = Math.sin(rot);
    const xf = (x, y) => [((x * cr - y * sr) * sc), ((x * sr + y * cr) * sc)];

    const dist3A = dist * 1.34;
    s.camera.position.set(
      dist3A * Math.cos(pitch) * Math.sin(yaw),
      dist3A * Math.sin(pitch),
      dist3A * Math.cos(pitch) * Math.cos(yaw)
    );
    s.camera.lookAt(0, -0.45, 0);

    const surfMode = state.cr3bpSurfaceMode === 'flat' ? 'flat' : 'well';
    s.surfMesh.visible = Boolean(state.layers?.showContours);
    s.rocheWire.visible = s.surfMesh.visible;
    if (s.surfMesh.visible) {
      const cacheKey = `3A:${lg.mu.toFixed(4)}:${surfMode}`;
      if (s.surfCacheKey !== cacheKey) {
        const posAttr = s.surfMesh.geometry.getAttribute('position');
        const colAttr = s.surfMesh.geometry.getAttribute('color');
        const colArr = s.surfColorArr;
        for (let i = 0; i < posAttr.count; i += 1) {
          const vx = posAttr.getX(i);
          const vz = posAttr.getZ(i);
          const phi = cr3bpPotential(vx / sc, vz / sc, lg.mu);
          // Smooth tanh compression — ZERO flat bucket bottom & ZERO sharp paper-cone spike!
          const yDepth = -0.62 + Math.tanh((phi + 1.85) * 0.62) * 0.88;
          posAttr.setY(i, surfMode === 'well' ? yDepth : -0.02);
          // Deep obsidian -> cobalt -> cyan -> emerald saddle ramp (AI Studio style!)
          const t = Math.max(0, Math.min(1, (yDepth + 1.35) / 1.9));
          if (t < 0.45) {
            const u = t / 0.45;
            colArr[i * 3] = 0.03 + u * 0.07;
            colArr[i * 3 + 1] = 0.12 + u * 0.28;
            colArr[i * 3 + 2] = 0.30 + u * 0.46;
          } else {
            const u = (t - 0.45) / 0.55;
            colArr[i * 3] = 0.10 + u * 0.12;
            colArr[i * 3 + 1] = 0.40 + u * 0.44;
            colArr[i * 3 + 2] = 0.76 - u * 0.18;
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        s.surfMesh.geometry.computeVertexNormals();
        s.surfCacheKey = cacheKey;
      }
      // P0 FIX: rotate equipotential surface & wireframe identically with primaries in inertial frame!
      s.surfMesh.rotation.y = -rot;
      s.rocheWire.rotation.y = -rot;
    }

    // Equipotential contour lines (Marching Squares) draped on well or projected flat!
    if (state.cr3bpShowEquipotential !== false) {
      const isoKey = `3A-iso:${lg.mu.toFixed(4)}:${surfMode}`;
      if (s.cr3bpIsoCacheKey !== isoKey) {
        const contours = extractCr3bpContours(lg.mu, null, { gridN: 60 });
        const critPos = s.cr3bpIsoCrit.geometry.getAttribute('position');
        const subPos = s.cr3bpIsoSub.geometry.getAttribute('position');
        let cIdx = 0;
        let sIdx = 0;
        for (const iso of contours) {
          const yIso = surfMode === 'well' ? (-0.62 + Math.tanh((iso.level + 1.85) * 0.62) * 0.88 + 0.025) : 0.02;
          const attr = iso.isCritical ? critPos : subPos;
          for (const [x1, y1, x2, y2] of iso.segments) {
            if (iso.isCritical) {
              if (cIdx + 2 > attr.count) break;
              attr.setXYZ(cIdx++, x1 * sc, yIso, y1 * sc);
              attr.setXYZ(cIdx++, x2 * sc, yIso, y2 * sc);
            } else {
              if (sIdx + 2 > attr.count) break;
              attr.setXYZ(sIdx++, x1 * sc, yIso, y1 * sc);
              attr.setXYZ(sIdx++, x2 * sc, yIso, y2 * sc);
            }
          }
        }
        critPos.needsUpdate = true;
        subPos.needsUpdate = true;
        s.cr3bpIsoCrit.geometry.setDrawRange(0, cIdx);
        s.cr3bpIsoSub.geometry.setDrawRange(0, sIdx);
        s.cr3bpIsoCacheKey = isoKey;
      }
      s.cr3bpIsoCrit.visible = true;
      s.cr3bpIsoSub.visible = true;
      s.cr3bpIsoCrit.rotation.y = -rot;
      s.cr3bpIsoSub.rotation.y = -rot;
    }

    const [m1x, m1z] = xf(lg.m1Pos.x, lg.m1Pos.y);
    const [m2x, m2z] = xf(lg.m2Pos.x, lg.m2Pos.y);
    s.sunMesh.visible = true;
    s.sunMesh.scale.setScalar(0.32);
    s.sunMesh.position.set(m1x, 0.05, m1z);

    s.body2Mesh.visible = true;
    s.body2Mat.color.setHex(0x38bdf8);
    s.body2Mesh.scale.setScalar(0.18);
    s.body2Mesh.position.set(m2x, 0.05, m2z);

    s.hillMesh.visible = true;
    s.hillMesh.scale.setScalar(Math.max(0.24, lg.hillRadius * sc));
    s.hillMesh.position.set(m2x, 0.05, m2z);

    // 3D JWST Halo orbit around L2 & Trojan swarms at L4/L5 (strict 3D = 2D parity!)
    const halo3 = lg.haloL2Path.map((p) => {
      const [hx, hz] = xf(p.x, p.y);
      return { x: hx, y: 0.14 + (p.z || 0) * sc * 0.6, z: hz };
    });
    updateOrbitRibbon3D(s.ribbonAux, halo3, { width: 0.036, color: 0xfbbf24, tailColor: 0xf59e0b, opacity: 0.88, closed: true, cameraPos: s.camera.position });
    if (halo3.length > 0) {
      const jIdx = Math.floor(((((state.cr3bpPhaseRad || 0) / (Math.PI * 2)) % 1) + 1) % 1 * halo3.length) % halo3.length;
      const jp = halo3[jIdx];
      s.jwstProbe.visible = true;
      s.jwstProbe.position.set(jp.x + 0.28, jp.y + 0.14, jp.z + 0.08);
      s.jwstProbe.rotation.y = -(state.cr3bpPhaseRad || 0) * 0.5;
    }

    s.particles.visible = true;
    s.ptMat.color.setHex(lg.isL45Stable ? 0x34d399 : 0xfb7185);
    const pPos = s.particles.geometry.getAttribute('position');
    let pCount = 0;
    for (const path of [lg.trojanL4Path, lg.trojanL5Path]) {
      for (let i = 0; i < path.length && pCount < pPos.count; i += 2) {
        const [tx, tz] = xf(path[i].x, path[i].y);
        pPos.setXYZ(pCount, tx, 0.14 + Math.sin(i * 1.9) * 0.04, tz);
        pCount += 1;
      }
    }
    pPos.needsUpdate = true;
    s.particles.geometry.setDrawRange(0, pCount);

    lg.points.forEach((pt, idx) => {
      const [px, pz] = xf(pt.x, pt.y);
      s.markers[idx].visible = true;
      s.markers[idx].position.set(px, 0.12, pz);
      const mCol = pt.stable ? 0x34d399 : 0xfb7185;
      s.markers[idx].material.color.setHex(mCol);
      if (s.markers[idx].userData?.halo) s.markers[idx].userData.halo.material.color.setHex(mCol);
      rawLabels.push({ pos: [px, 0.36, pz], text: pt.id, color: pt.stable ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fb7185' : '#be123c') });
    });

    rawLabels.push({ pos: [m1x, 0.56, m1z], text: pr.m1Label });
    rawLabels.push({ pos: [m2x, 0.42, m2z], text: pr.m2Label });
  } else if (sub === '3B') {
    const pId = ROCHE_PRIMARY_PRESETS[state.rochePrimaryId] ? state.rochePrimaryId : 'saturn';
    const rc = solveRocheLimit({ primaryId: pId, rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
    const unitR = 0.78;
    // Lock primary radius strictly to 1.0 * unitR (0% scale mismatch!)
    if (pId === 'earth') {
      s.earthMesh.visible = true;
      s.earthMesh.scale.setScalar(unitR);
      s.earthMesh.position.set(-1.35, 0, 0);
      s.earthMesh.rotation.set(0, 0.4, 0);
    } else {
      s.body1Mesh.visible = true;
      const pTex = pId === 'neptune'
        ? getProceduralPlanetTexture('neptune')
        : (getPlanetTexture(pId, THREE, () => redrawCb?.()) || getProceduralPlanetTexture(pId));
      if (s.body1Mat.map !== pTex) { s.body1Mat.map = pTex; s.body1Mat.needsUpdate = true; }
      s.body1Mat.roughness = pId === 'neptune' ? 0.88 : 0.56;
      s.body1Mat.metalness = 0.02;
      s.body1Mat.color.setHex(0xffffff);
      s.body1Mesh.scale.setScalar(unitR);
      s.body1Mesh.position.set(-1.35, 0, 0);
    }

    if (rc.hasRings) {
      s.saturnRing.visible = true;
      s.saturnRing.scale.setScalar(unitR * 0.92);
      s.saturnRing.position.set(-1.35, 0, 0);
    }

    s.rocheRingRigid.visible = true;
    s.rocheRingRigid.position.set(-1.35, 0.01, 0);
    s.rocheRingRigid.scale.setScalar(rc.dRigidRp * unitR);

    s.rocheRingFluid.visible = true;
    s.rocheRingFluid.position.set(-1.35, 0.02, 0);
    s.rocheRingFluid.scale.setScalar(rc.dFluidRp * unitR);

    const mx = -1.35 + rc.distanceRp * unitR;
    s.body2Mesh.visible = true;
    const moonTex3B = getPlanetTexture('moon', THREE, () => redrawCb?.()) || getProceduralPlanetTexture('moon');
    if (s.body2Mat.map !== moonTex3B) { s.body2Mat.map = moonTex3B; s.body2Mat.needsUpdate = true; }
    s.body2Mat.color.setHex(rc.bodyType === 'fluid' ? 0x38bdf8 : 0xcbd5e1);
    s.body2Mat.opacity = Math.max(0.28, 1 - rc.ringSpread * 0.7);
    const baseR = state.trueScale ? unitR * 0.14 : 0.24;
    s.body2Mesh.scale.set(baseR * rc.stretchRatio, baseR / Math.sqrt(rc.stretchRatio), baseR / Math.sqrt(rc.stretchRatio));
    s.body2Mesh.position.set(mx, 0, 0);

    if (state.layers?.showVectors) {
      rc.tidalVectors.forEach((v, idx) => {
        // Show 4 clean cardinal vectors (0, 2, 4, 6) so zero bowtie X overlap on Moon rim
        if (idx % 2 !== 0) return;
        setSlimArrow(
          s.arrows[idx],
          mx + v.nx * baseR * rc.stretchRatio * 1.05, v.ny * baseR * 1.05, 0,
          v.fx, v.fy, 0,
          0.26 + 0.12 * Math.min(1, v.mag / 2),
          0xfb7185
        );
      });
    }

    if (rc.ringSpread > 0.05) {
      s.particles.visible = true;
      s.ptMat.color.setHex(0xfde047);
      const pos = s.particles.geometry.getAttribute('position');
      const count = 112;
      for (let i = 0; i < count; i += 1) {
        const ang = ((i - count * 0.5) / count) * rc.ringSpread * Math.PI * 1.4;
        const rr = rc.distanceRp * unitR + Math.sin(i * 5.7) * 0.15;
        pos.setXYZ(i, -1.35 + rr * Math.cos(ang), Math.sin(i * 3.1) * 0.04, rr * Math.sin(ang));
      }
      pos.needsUpdate = true;
      s.particles.geometry.setDrawRange(0, count);
    }

    rawLabels.push({ pos: [-1.35, 1.05, 0], text: `${rc.primaryNameTh} (1.0 R)` });
    rawLabels.push({ pos: [mx, 0.55, 0], text: rc.disruptionLabelTh });
  } else if (sub === '4A') {
    const pr = SATELLITE_PRESETS[state.satPresetId] || SATELLITE_PRESETS.leo;
    const sat = solveSatelliteOrbit({
      presetId: state.satPresetId, altitudeKm: state.satAltitudeKm, ecc: state.satEcc,
      incDeg: state.satIncDeg, argPeriDeg: pr.argPeriDeg, deltaVKms: state.satDeltaVKms, planeChangeDeg: state.satPlaneChangeDeg
    });
    const track = computeGroundTrack({ aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, orbits: 1.5, steps: 140 });
    const satNow = evaluateSatelliteAtTime({
      aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, elapsedSec: state.satElapsedSec
    });

    s.earthMesh.visible = true;
    s.earthMesh.scale.setScalar(0.85);
    s.earthMesh.position.set(0, 0, 0);
    s.earthMesh.rotation.set(0, satNow.earthRotRad, 0);

    const dist4A = dist * 1.16;
    s.camera.position.set(
      dist4A * Math.cos(pitch) * Math.sin(yaw),
      dist4A * Math.sin(pitch),
      dist4A * Math.cos(pitch) * Math.cos(yaw)
    );
    s.camera.lookAt(0.28, 0, 0);

    const maxKm = Math.max(46000, sat.raKm * 1.1);
    const mapR = (rKm) => {
      const t = Math.max(0, (rKm - R_EARTH_EQ_KM) / (maxKm - R_EARTH_EQ_KM));
      return state.trueScale ? 0.82 + t * 1.48 : 0.82 + Math.sqrt(t) * 1.48;
    };

    // GEO dashed reference ring
    const geoR = mapR(GEO_RADIUS_KM);
    const geoPts = [];
    for (let k = 0; k <= 72; k += 1) {
      const a = (k / 72) * Math.PI * 2;
      geoPts.push({ x: geoR * Math.cos(a), y: 0, z: -geoR * Math.sin(a) });
    }
    updateLinePoints(s.geoRingLine, geoPts, true);

    const iRad = sat.incDeg * DEG2RAD;
    const wRad = (pr.argPeriDeg || 0) * DEG2RAD;
    const pKm = sat.aKm * (1 - sat.e * sat.e);
    const orbPts = [];
    for (let k = 0; k <= 108; k += 1) {
      const nu = (k / 108) * Math.PI * 2;
      const rKm = pKm / Math.max(0.05, 1 + sat.e * Math.cos(nu));
      const rV = mapR(rKm);
      const u = wRad + nu;
      orbPts.push({ x: rV * Math.cos(u), y: rV * Math.sin(iRad) * Math.sin(u), z: -rV * Math.cos(iRad) * Math.sin(u) });
    }
    updateOrbitRibbon3D(s.ribbonMain, orbPts, {
      width: 0.050, color: sat.isGeo ? 0xfbbf24 : 0x38bdf8, tailColor: 0x0ea5e9, opacity: 0.90, closed: true, cameraPos: s.camera.position
    });
    if (s.thrusterPlume) {
      s.thrusterPlume.visible = Math.abs(state.satDeltaVKms || 0) > 0.05 || Math.abs(state.satDeltaIncDeg || 0) > 0.5;
    }

    // Post-burn transfer preview (Δv != 0)
    if (Math.abs(sat.deltaVKms) > 0.05) {
      const afterPts = [];
      if (sat.isPostBurnEscape) {
        const nuMax = Math.acos(Math.max(-1, Math.min(1, -1 / Math.max(1.01, sat.eAfter)))) - 0.14;
        for (let k = 0; k <= 64; k += 1) {
          const nu = -nuMax + (k / 64) * 2 * nuMax;
          const rKm = (sat.rpKm * (1 + sat.eAfter)) / Math.max(0.05, 1 + sat.eAfter * Math.cos(nu));
          if (rKm > maxKm * 1.2) continue;
          const rV = mapR(rKm);
          const u = wRad + nu;
          afterPts.push({ x: rV * Math.cos(u), y: rV * Math.sin(iRad) * Math.sin(u), z: -rV * Math.cos(iRad) * Math.sin(u) });
        }
        s.lineAux2.material.color.setHex(0xfb7185);
      } else {
        const pAfter = sat.aAfterKm * (1 - sat.eAfter * sat.eAfter);
        const wOff = sat.postBurnBurnAtApoapsis ? wRad + Math.PI : wRad;
        for (let k = 0; k <= 96; k += 1) {
          const nu = (k / 96) * Math.PI * 2;
          const rKm = Math.max(R_EARTH_EQ_KM, pAfter / Math.max(0.05, 1 + sat.eAfter * Math.cos(nu)));
          const rV = mapR(rKm);
          const u = wOff + nu;
          afterPts.push({ x: rV * Math.cos(u), y: rV * Math.sin(iRad) * Math.sin(u), z: -rV * Math.cos(iRad) * Math.sin(u) });
        }
        s.lineAux2.material.color.setHex(sat.isReentry ? 0xf97316 : 0x34d399);
      }
      updateLinePoints(s.lineAux2, afterPts, true);
    }

    // Plane-change Δi orbit ring
    if (sat.planeChangeDeg > 0.5) {
      const i2Rad = (sat.incDeg + sat.planeChangeDeg) * DEG2RAD;
      const rRef = mapR(sat.rpKm);
      const diPts = [];
      for (let k = 0; k <= 72; k += 1) {
        const u = (k / 72) * Math.PI * 2;
        diPts.push({ x: rRef * Math.cos(u), y: rRef * Math.sin(i2Rad) * Math.sin(u), z: -rRef * Math.cos(i2Rad) * Math.sin(u) });
      }
      s.lineRef.material.color.setHex(0xa78bfa);
      updateLinePoints(s.lineRef, diPts);
    }

    // Keplerian satellite position locked to Ground Track dot!
    const rVNow = mapR(satNow.rKm);
    const uNow = wRad + satNow.nuRad;
    const sx = rVNow * Math.cos(uNow);
    const sy = rVNow * Math.sin(iRad) * Math.sin(uNow);
    const sz = -rVNow * Math.cos(iRad) * Math.sin(uNow);
    s.probeMesh.visible = true;
    s.probeMesh.position.set(sx, sy, sz);
    orientProbeAlong(s.probeMesh, -Math.sin(uNow), Math.sin(iRad) * Math.cos(uNow), -Math.cos(iRad) * Math.cos(uNow));

    rawLabels.push({ pos: [0, -1.24, 0], text: 'โลก' });
    rawLabels.push({ pos: [sx * 1.32, sy + 0.44, sz * 1.32], text: pr.nameTh });
    postDrawInset = () => { if (!state?._suppressRightInsets) drawGroundTrackInset(ctx, w, h, sat, track, satNow, isDark); };
  } else {
    const ga = solveGravityAssist({ planetId: state.gaPlanetId, vInfInKms: state.gaVInfKms, rpPlanetRadii: state.gaRpRadii, approachSide: state.gaApproachSide, progress: state.gaProgress });
    const hyp = sampleGravityAssistHyperbola(ga, { steps: 100, maxRMult: 8.5 });
    const sc = 2.6 / Math.max(4.5, ga.rpPlanetRadii * 1.45 + 1.5);

    const pR = Math.max(0.28, sc);
    if (ga.planet.id === 'earth') {
      // Use real Natural Earth textured globe with Rayleigh atmosphere (never Venus texture!)
      s.earthMesh.visible = true;
      s.earthMesh.scale.setScalar(pR);
      s.earthMesh.position.set(0, 0, 0);
      s.earthMesh.rotation.set(0, state.gaProgress * 0.4, 0);
    } else {
      s.body1Mesh.visible = true;
      const tex = getPlanetTexture(ga.planet.id, THREE, () => redrawCb?.()) || getProceduralPlanetTexture(ga.planet.id);
      if (s.body1Mat.map !== tex) {
        s.body1Mat.map = tex;
        s.body1Mat.needsUpdate = true;
      }
      s.body1Mat.color.setHex(0xffffff);
      s.body1Mesh.scale.setScalar(pR);
      s.body1Mesh.position.set(0, 0, 0);
    }
    if (ga.planet.id === 'saturn') {
      s.saturnRing.visible = true;
      s.saturnRing.scale.setScalar(pR * 0.92);
      s.saturnRing.position.set(0, 0, 0);
    }

    // Planet velocity arrow Vp (+X)
    setSlimArrow(s.arrows[0], 0, 0, 0, 1, 0, 0, 1.55, 0xfbbf24);

    // Exact hyperbolic flyby trajectory r(ν) = p / (1 + e cos ν) as glowing Engine v4.0 ribbon
    const isTrailing = ga.approachSide === 'trailing';
    const path = hyp.points.map((pt) => ({ x: pt.xR * sc, y: 0, z: -pt.yR * sc }));
    s.lineMain.visible = false;
    updateOrbitRibbon3D(s.ribbonMain, path, {
      width: 0.056,
      color: isTrailing ? 0x34d399 : 0xfb7185,
      tailColor: isTrailing ? 0x0ea5e9 : 0xf97316,
      opacity: 0.92,
      taperHead: true,
      cameraPos: s.camera.position
    });

    // Incoming & outgoing asymptotes
    const aLen = 2.7;
    updateLinePoints(s.lineAsym, [
      { x: -hyp.asymptoteIn.ux * aLen, y: 0, z: hyp.asymptoteIn.uy * aLen },
      { x: 0, y: 0, z: 0 },
      { x: hyp.asymptoteOut.ux * aLen, y: 0, z: -hyp.asymptoteOut.uy * aLen }
    ], true);

    // Deflection arc δ
    updateLinePoints(s.lineArcO, buildArcPoints3D(
      { x: hyp.asymptoteIn.ux, y: hyp.asymptoteIn.uy, z: 0 },
      { x: hyp.asymptoteOut.ux, y: hyp.asymptoteOut.uy, z: 0 },
      Math.max(0.75, pR + 0.35)
    ));

    const cp = hyp.craftAtProgress;
    s.probeMesh.visible = true;
    s.probeMesh.position.set(cp.xR * sc, 0, -cp.yR * sc);
    orientProbeAlong(s.probeMesh, cp.vxUnit, 0, -cp.vyUnit);

    if (s.thrusterPlume) s.thrusterPlume.visible = true;
    rawLabels.push({ pos: [0, pR + 0.36, 0], text: ga.planet.nameTh });
    rawLabels.push({ pos: [1.65, 0.25, 0], text: 'Vp', color: isDark ? '#fbbf24' : '#b45309' });
    rawLabels.push({ pos: [-0.62, 0.32, 0.58], text: `δ=${ga.deltaDeg.toFixed(1)}°`, color: isTrailing ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fb7185' : '#be123c') });
    postDrawInset = () => { if (!state?._suppressRightInsets) drawGravityAssistInset(ctx, w, h, ga, isDark); };
  }

  updateCoronaTheme(s.coronaMesh, { isDark });
  withSceneEnvironment(s.scene, renderer, () => {
    renderer.clear();
    renderer.render(s.scene, s.camera);
  }, { isDark, preset: 'studio', toneMapping: DIORAMA_TONE_MAPPING, toneExposure: DIORAMA_TONE_EXPOSURE });

  drawBackdrop(ctx, w, h, isDark);
  ctx.drawImage(renderer.domElement, 0, 0, w, h);

  const viewRect = { x: 0, y: 0, w, h };
  const projected = rawLabels
    .map((lb) => {
      const p = projectWorldPt(lb.pos[0], lb.pos[1], lb.pos[2], s.camera, viewRect, _vProj);
      return p && p.visible ? { ...lb, x: p.sx, y: p.sy } : null;
    })
    .filter(Boolean);
  drawProjectedLabels(ctx, projected, w, h, state, isDark);
  postDrawInset?.();

  return { fellBack: false };
}

export function disposeCelestial3D() {
  if (!sceneState) return;
  try {
    disposePlanetAtlas();
    sceneState.earthTextures?.albedoTex?.dispose?.();
    sceneState.earthTextures?.nightTex?.dispose?.();
    sceneState.scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material?.dispose?.();
    });
  } catch { /* ignore */ }
  sceneState = null;
  earthTexStage = 0;
}
