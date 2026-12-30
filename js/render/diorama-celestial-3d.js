/**
 * Celestial Mechanics Lab — Aurora Real-World Engine v3.6 WebGL2 Renderer
 * Shared single WebGL2 context composited onto the lab's 2D <canvas>.
 * Strict Engine v3.6 invariants:
 *  - withSceneEnvironment + DIORAMA_TONE_MAPPING restore inside finally
 *  - Two-Stage Earth texture boot (256x128 fast -> 1024x512 async IndexedDB)
 *  - SLIM_VECTOR_SPEC (shaftRadius <= 0.016, headLength/headRadius >= 3.4)
 *  - depthWrite: false on all translucent planes/funnels/Hill spheres/Roche arcs
 *  - THREE.NormalBlending in Light Mode (zero Additive washout)
 *  - onWebGLContextChange + registerDprSettleCallback
 *  - Zero internal rAF (strict On-Demand IdleRAF = 0)
 */

import * as THREE from '../../share/vendor/three.module.min.js';
import {
  getSharedWebGLRenderer,
  setSharedRendererSize,
  withSceneEnvironment,
  DIORAMA_TONE_MAPPING,
  DIORAMA_TONE_EXPOSURE,
  onWebGLContextChange,
  registerDprSettleCallback,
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
  computeRadialOscillationAtPhase,
  DEG2RAD
} from '../core/physics-conics-energy.js?v=1';
import {
  TWO_BODY_PRESETS,
  solveTwoBodySystem,
  solveOrbitalElements3D,
  sampleOrbitalEllipse3D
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
import {
  drawBackdrop,
  drawVirialInset,
  drawGroundTrackInset,
  drawGravityAssistInset,
  filterLabelsOutsideRects,
  resetCmOverlayRects,
  recordCmOverlayRect
} from './diagram-2d.js?v=1';

export const SLIM_VECTOR_SPEC = Object.freeze({
  shaftRadius: 0.016,
  headRadius: 0.036,
  headLength: 0.125
});

const FONT_FAMILY = "'Sarabun', 'Kanit', 'Noto Sans Thai', sans-serif";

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
    vec3 nightCol = baseCol * mix(0.20, 0.08, uIsDark) + nightCity * smoothstep(0.0, -0.2, ndl) * 0.45;
    vec3 dayCol = baseCol * (0.22 + 0.95 * diff);
    vec3 col = mix(nightCol, dayCol, dayF);
    col += mix(vec3(0.12, 0.46, 0.88), vec3(0.38, 0.78, 1.0), dayF) * fres * (0.22 + 0.40 * dayF);
    gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

let sceneState = null;
let earthTexStage = 0;
let earthTexLoading = false;
let redrawCb = null;
let hooksBound = false;

export function setCelestial3DRedrawCallback(cb) {
  redrawCb = typeof cb === 'function' ? cb : null;
}

function ensureHooks() {
  if (hooksBound || typeof document === 'undefined') return;
  hooksBound = true;
  onWebGLContextChange((ev) => {
    if (ev === 'lost') disposeCelestial3D();
    else if (ev === 'restored') { disposeCelestial3D(); redrawCb?.(); }
  });
  registerDprSettleCallback(() => redrawCb?.());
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

function ensureEarthTexturesAsync() {
  if (earthTexLoading || earthTexStage >= 2 || typeof document === 'undefined') return;
  earthTexLoading = true;
  loadWorldGeoData()
    .then(() => {
      if (sceneState && earthTexStage < 1) {
        const fast = bakePhysicalEarthTextures(256, 128);
        if (fast && sceneState) {
          const pair = makeEarthTexturePair(fast);
          sceneState.earthMat.uniforms.uAlbedo.value = pair.albedoTex;
          sceneState.earthMat.uniforms.uNightLights.value = pair.nightTex;
          sceneState.earthMat.uniforms.uHasTex.value = 1.0;
          sceneState.earthTextures = pair;
          earthTexStage = 1;
          redrawCb?.();
        }
      }
      return bakePhysicalEarthTexturesAsync(1024, 512, { sliceBudgetMs: 10, useCache: true });
    })
    .then((hi) => {
      if (hi && sceneState) {
        const old = sceneState.earthTextures;
        const pair = makeEarthTexturePair(hi);
        sceneState.earthMat.uniforms.uAlbedo.value = pair.albedoTex;
        sceneState.earthMat.uniforms.uNightLights.value = pair.nightTex;
        sceneState.earthMat.uniforms.uHasTex.value = 1.0;
        sceneState.earthTextures = pair;
        old?.albedoTex?.dispose?.();
        old?.nightTex?.dispose?.();
        earthTexStage = 2;
        redrawCb?.();
      }
    })
    .catch(() => { /* offline graceful fallback */ })
    .finally(() => { earthTexLoading = false; });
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

function setSlimArrow(grp, origin, dir, length, colorHex) {
  if (!grp || length < 0.08) {
    if (grp) grp.visible = false;
    return;
  }
  grp.visible = true;
  const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  grp.position.set(origin[0], origin[1], origin[2]);
  grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  const shaftLen = Math.max(0.02, length - SLIM_VECTOR_SPEC.headLength);
  grp.userData.shaft.scale.set(1, shaftLen, 1);
  grp.userData.head.position.set(0, shaftLen, 0);
  grp.userData.mat.color.setHex(colorHex);
}

function updateLinePoints(line, ptsArray) {
  if (!line || !ptsArray || ptsArray.length < 2) {
    if (line) line.visible = false;
    return;
  }
  line.visible = true;
  const pos = line.geometry.getAttribute('position');
  const cap = pos.count;
  const n = Math.min(cap, ptsArray.length);
  for (let i = 0; i < n; i += 1) {
    const p = ptsArray[i];
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  line.geometry.setDrawRange(0, n);
}

function createLinePool(maxPts, colorHex, dashed = false) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
  geo.setDrawRange(0, 0);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color: colorHex, dashSize: 0.14, gapSize: 0.10, transparent: true, opacity: 0.8 })
    : new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 });
  return new THREE.Line(geo, mat);
}

function ensureScene() {
  if (sceneState) return sceneState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1.6, 0.1, 120);
  const root = new THREE.Group();
  scene.add(root);

  const amb = new THREE.AmbientLight(0xdbeafe, 0.72);
  const key = new THREE.DirectionalLight(0xfff7ed, 1.9);
  key.position.set(6, 7, 5);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65);
  rim.position.set(-5, -2, -4);
  scene.add(amb, key, rim);

  const earthMat = new THREE.ShaderMaterial({
    uniforms: {
      uAlbedo: { value: null },
      uNightLights: { value: null },
      uSunDir: { value: new THREE.Vector3(0.8, 0.3, 0.5).normalize() },
      uHasTex: { value: 0.0 },
      uIsDark: { value: 1.0 }
    },
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG
  });

  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 24), earthMat);
  const body1Mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.35, metalness: 0.12 }));
  const body2Mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.42, metalness: 0.1 }));
  const probeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 0.45, roughness: 0.25 }));

  // Translucent reference plane (2B) & funnel / Roche surface (1B, 3A)
  const refPlaneGeo = new THREE.CircleGeometry(1, 64);
  refPlaneGeo.rotateX(-Math.PI * 0.5);
  const refPlaneMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false });
  const refPlane = new THREE.Mesh(refPlaneGeo, refPlaneMat);

  const orbPlaneGeo = new THREE.CircleGeometry(1, 64);
  const orbPlaneMat = new THREE.MeshStandardMaterial({ color: 0x34d399, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
  const orbPlane = new THREE.Mesh(orbPlaneGeo, orbPlaneMat);

  // Translucent potential surface (used by 1B funnel & 3A Roche surface)
  const surfGeo = new THREE.PlaneGeometry(5.6, 5.6, 36, 36);
  surfGeo.rotateX(-Math.PI * 0.5);
  const surfMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    wireframe: false,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexColors: true,
    roughness: 0.55
  });
  const surfMesh = new THREE.Mesh(surfGeo, surfMat);
  surfMesh.renderOrder = 1;

  // Translucent Hill sphere (3A) & Roche arcs (3B)
  const hillMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })
  );
  hillMesh.renderOrder = 2;

  const rocheRingFluid = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.015, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
  );
  const rocheRingRigid = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1.015, 64).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xfb7185, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
  );

  // Ring disruption particle stream (3B) & Trojan swarm (3A)
  const ptCap = 120;
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ptCap * 3), 3));
  ptGeo.setDrawRange(0, 0);
  const ptMat = new THREE.PointsMaterial({ color: 0xfde047, size: 0.11, transparent: true, opacity: 0.88, depthWrite: false, blending: THREE.NormalBlending });
  const particles = new THREE.Points(ptGeo, ptMat);

  // Lines
  const lineMain = createLinePool(260, 0x38bdf8);
  const lineAux1 = createLinePool(220, 0xfbbf24);
  const lineAux2 = createLinePool(220, 0x34d399);
  const lineRef = createLinePool(64, 0xa78bfa);

  // Lagrange / Node markers (pool of 5)
  const markers = [];
  for (let i = 0; i < 5; i += 1) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.35 }));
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

  root.add(
    earthMesh, body1Mesh, body2Mesh, probeMesh,
    refPlane, orbPlane, surfMesh, hillMesh,
    rocheRingFluid, rocheRingRigid, particles,
    lineMain, lineAux1, lineAux2, lineRef, cross
  );

  sceneState = {
    scene, camera, root, earthMesh, earthMat, earthTextures: null,
    body1Mesh, body2Mesh, probeMesh,
    refPlane, orbPlane, surfMesh, hillMesh,
    rocheRingFluid, rocheRingRigid, particles, ptMat,
    lineMain, lineAux1, lineAux2, lineRef,
    markers, arrows, cross
  };
  return sceneState;
}

function hideAll(s) {
  s.earthMesh.visible = false;
  s.body1Mesh.visible = false;
  s.body2Mesh.visible = false;
  s.probeMesh.visible = false;
  s.refPlane.visible = false;
  s.orbPlane.visible = false;
  s.surfMesh.visible = false;
  s.hillMesh.visible = false;
  s.rocheRingFluid.visible = false;
  s.rocheRingRigid.visible = false;
  s.particles.visible = false;
  s.lineMain.visible = false;
  s.lineAux1.visible = false;
  s.lineAux2.visible = false;
  s.lineRef.visible = false;
  s.cross.visible = false;
  s.markers.forEach((m) => { m.visible = false; });
  s.arrows.forEach((a) => { a.visible = false; });
}

function drawProjectedLabels(ctx, labels, w, h, state, isDark) {
  if (!state.layers?.showLabels || !labels.length) return;
  const c = getCleanLabelColors(isDark);
  const avoid = state._hudAvoidRects || [];
  const measured = labels.map((it) => {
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

export function renderCelestial3D(ctx, w, h, state, cam, isDark = true) {
  ensureHooks();
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { fellBack: true };

  const s = ensureScene();
  ensureEarthTexturesAsync();
  hideAll(s);
  resetCmOverlayRects();

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  setSharedRendererSize(w, h, dpr);
  s.camera.aspect = w / Math.max(1, h);
  s.camera.updateProjectionMatrix();

  const yaw = (cam.yawDeg ?? 28) * DEG2RAD;
  const pitch = (cam.pitchDeg ?? 32) * DEG2RAD;
  const zoom = Math.max(0.55, Math.min(3.5, cam.zoom ?? 1.0));
  const dist = 7.4 / zoom;
  s.camera.position.set(
    dist * Math.cos(pitch) * Math.sin(yaw),
    dist * Math.sin(pitch),
    dist * Math.cos(pitch) * Math.cos(yaw)
  );
  s.camera.lookAt(0, 0, 0);

  s.earthMat.uniforms.uIsDark.value = isDark ? 1.0 : 0.0;
  s.ptMat.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
  s.ptMat.needsUpdate = true;

  const sub = getActiveParamSubview(state);
  const rawLabels = [];
  let postDrawInset = null;

  if (sub === '1A') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const { points } = sampleConicTrajectory(conic, { steps: 180, maxRe: 5.5 });
    const maxExt = conic.isBound && Number.isFinite(conic.rApoRe) ? Math.max(2.6, Math.min(4.8, conic.rApoRe * 1.1)) : 4.2;
    const sc = 2.6 / maxExt;
    s.earthMesh.visible = true;
    s.earthMesh.scale.setScalar(sc);
    s.earthMesh.position.set(0, 0, 0);
    s.earthMesh.rotation.set(0, state.orbPhaseRad * 0.15, 0);

    const pts3 = points.map((p) => ({ x: p.xRe * sc, y: p.yRe * sc, z: 0 }));
    s.lineMain.material.color.setHex(conic.regime === 'hyperbolic' ? 0xfb7185 : conic.regime === 'parabolic' ? 0xfbbf24 : conic.regime === 'suborbital-impact' ? 0xf97316 : 0x38bdf8);
    updateLinePoints(s.lineMain, pts3);

    const idx = Math.min(pts3.length - 1, Math.floor(((state.orbPhaseRad / (Math.PI * 2)) % 1 + 1) % 1 * (pts3.length - 1)));
    const cur = points[idx] || points[0];
    const cp = pts3[idx] || pts3[0];
    if (cp && cur) {
      s.probeMesh.visible = true;
      s.probeMesh.position.set(cp.x, cp.y, cp.z);
      if (state.layers?.showVectors) {
        setSlimArrow(s.arrows[0], [cp.x, cp.y, 0], [cur.vxUnit, cur.vyUnit, 0], 0.95, 0x34d399);
        const rn = Math.hypot(cp.x, cp.y) || 1;
        setSlimArrow(s.arrows[1], [cp.x, cp.y, 0], [-cp.x / rn, -cp.y / rn, 0], 0.65, 0xfb7185);
      }
    }
    rawLabels.push({ pos: [0, -sc - 0.35, 0], text: 'โลก' });
    rawLabels.push({ pos: [0, conic.r0Re * sc + 0.38, 0], text: `${conic.regimeTh} (e=${conic.e.toFixed(2)})`, color: isDark ? '#7dd3fc' : '#075985' });
  } else if (sub === '1B') {
    const conic = solveConicFromLaunch({ r0Re: state.r0Re, eta: state.eta, gammaDeg: state.gammaDeg });
    const osc = computeRadialOscillationAtPhase(conic, state.orbPhaseRad);
    s.surfMesh.visible = true;
    const posAttr = s.surfMesh.geometry.getAttribute('position');
    const colArr = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i += 1) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const r = Math.max(0.55, Math.hypot(vx, vz));
      const y = Math.max(-1.65, Math.min(1.1, -1.6 / r + 0.55 / (r * r)));
      posAttr.setY(i, y);
      const t = Math.max(0, Math.min(1, (y + 1.4) / 2.2));
      colArr[i * 3] = 0.08 + t * 0.16;
      colArr[i * 3 + 1] = 0.42 + t * 0.34;
      colArr[i * 3 + 2] = 0.72 + t * 0.22;
    }
    posAttr.needsUpdate = true;
    s.surfMesh.geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    s.surfMesh.geometry.computeVertexNormals();

    const rVis = Math.max(0.7, Math.min(2.4, osc.rRe * 0.58));
    const yVis = Math.max(-1.55, Math.min(0.95, -1.6 / rVis + 0.55 / (rVis * rVis)));
    s.probeMesh.visible = true;
    s.probeMesh.position.set(rVis * Math.cos(state.orbPhaseRad), yVis + 0.09, rVis * Math.sin(state.orbPhaseRad));
    rawLabels.push({ pos: [0, -1.3, 0], text: 'หลุมศักย์ยังผล Ueff' });
    postDrawInset = () => drawVirialInset(ctx, w, h, conic, isDark);
  } else if (sub === '2A') {
    const pr = TWO_BODY_PRESETS[state.twoBodyPresetId] || TWO_BODY_PRESETS['pluto-charon'];
    const tb = solveTwoBodySystem({ m1Solar: 1.0, m2Solar: state.massRatioQ, aAu: 2.0, e: state.twoBodyEcc, meanAnomalyDeg: state.twoBodyMeanDeg });
    const sc = 1.65 / Math.max(0.8, tb.a2Au * (1 + tb.e));
    s.cross.visible = true;
    s.body1Mesh.visible = true;
    s.body2Mesh.visible = true;
    s.body1Mesh.material.color.set(pr.primaryColor);
    s.body2Mesh.material.color.set(pr.secondaryColor);
    const r1s = state.trueScale ? 0.11 : 0.36;
    const r2s = state.trueScale ? 0.07 : 0.22 + 0.14 * Math.min(1, tb.q);
    s.body1Mesh.scale.setScalar(r1s);
    s.body2Mesh.scale.setScalar(r2s);
    s.body1Mesh.position.set(tb.r1.x * sc, 0, tb.r1.y * sc);
    s.body2Mesh.position.set(tb.r2.x * sc, 0, tb.r2.y * sc);

    const orb1 = []; const orb2 = [];
    for (let i = 0; i <= 96; i += 1) {
      const nu = (i / 96) * Math.PI * 2;
      const p1 = tb.a1Au * (1 - tb.e * tb.e);
      const r1 = p1 / (1 + tb.e * Math.cos(nu));
      orb1.push({ x: -r1 * Math.cos(nu) * sc, y: 0, z: -r1 * Math.sin(nu) * sc });
      const p2 = tb.a2Au * (1 - tb.e * tb.e);
      const r2 = p2 / (1 + tb.e * Math.cos(nu));
      orb2.push({ x: r2 * Math.cos(nu) * sc, y: 0, z: r2 * Math.sin(nu) * sc });
    }
    s.lineAux1.material.color.set(pr.primaryColor);
    s.lineMain.material.color.set(pr.secondaryColor);
    updateLinePoints(s.lineAux1, orb1);
    updateLinePoints(s.lineMain, orb2);
    updateLinePoints(s.lineRef, [{ x: tb.r1.x * sc, y: 0, z: tb.r1.y * sc }, { x: tb.r2.x * sc, y: 0, z: tb.r2.y * sc }]);

    rawLabels.push({ pos: [0, 0.35, 0], text: 'จุดศูนย์กลางมวล', color: isDark ? '#fbbf24' : '#b45309' });
    rawLabels.push({ pos: [tb.r1.x * sc, r1s + 0.25, tb.r1.y * sc], text: pr.m1Label });
    rawLabels.push({ pos: [tb.r2.x * sc, r2s + 0.25, tb.r2.y * sc], text: pr.m2Label });
  } else if (sub === '2B') {
    const params = { aAu: state.elemA, e: state.elemE, iDeg: state.elemIncDeg, omegaBigDeg: state.elemRaanDeg, omegaSmallDeg: state.elemArgpDeg, nuDeg: state.elemNuDeg };
    const el = solveOrbitalElements3D(params);
    const sc = 2.0 / Math.max(1.8, el.aAu * (1 + el.e));
    s.refPlane.visible = true;
    s.refPlane.scale.setScalar(el.aAu * 1.15 * sc);
    s.body1Mesh.visible = true;
    s.body1Mesh.material.color.setHex(0xfde047);
    s.body1Mesh.scale.setScalar(0.24);
    s.body1Mesh.position.set(0, 0, 0);

    const pts3 = sampleOrbitalEllipse3D(params, 128).map((p) => ({ x: p.x * sc, y: p.z * sc, z: -p.y * sc }));
    s.lineMain.material.color.setHex(el.motionType === 'retrograde' ? 0xfb7185 : 0x38bdf8);
    updateLinePoints(s.lineMain, pts3);
    updateLinePoints(s.lineRef, [
      { x: el.ascNode.x * sc, y: el.ascNode.z * sc, z: -el.ascNode.y * sc },
      { x: el.descNode.x * sc, y: el.descNode.z * sc, z: -el.descNode.y * sc }
    ]);

    s.probeMesh.visible = true;
    s.probeMesh.position.set(el.rVec.x * sc, el.rVec.z * sc, -el.rVec.y * sc);
    s.markers[0].visible = true;
    s.markers[0].material.color.setHex(0x34d399);
    s.markers[0].position.set(el.ascNode.x * sc, el.ascNode.z * sc, -el.ascNode.y * sc);
    s.markers[1].visible = true;
    s.markers[1].material.color.setHex(0x94a3b8);
    s.markers[1].position.set(el.descNode.x * sc, el.descNode.z * sc, -el.descNode.y * sc);

    rawLabels.push({ pos: [el.ascNode.x * sc, 0.25, -el.ascNode.y * sc], text: 'โหนดขึ้น', color: isDark ? '#6ee7b7' : '#047857' });
    rawLabels.push({ pos: [el.rVec.x * sc, el.rVec.z * sc + 0.3, -el.rVec.y * sc], text: el.motionLabelTh });
  } else if (sub === '3A') {
    const lg = solveLagrangePoints(state.cr3bpMu);
    const pr = CR3BP_PRESETS[state.cr3bpPresetId] || CR3BP_PRESETS['earth-moon'];
    const sc = 1.95;
    const rot = state.cr3bpFrame === 'inertial' ? (state.cr3bpPhaseRad || 0) : 0;
    const cr = Math.cos(rot); const sr = Math.sin(rot);
    const xf = (x, y) => [((x * cr - y * sr) * sc), ((x * sr + y * cr) * sc)];

    s.surfMesh.visible = Boolean(state.layers?.showContours);
    if (s.surfMesh.visible) {
      const posAttr = s.surfMesh.geometry.getAttribute('position');
      const colArr = new Float32Array(posAttr.count * 3);
      for (let i = 0; i < posAttr.count; i += 1) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        const phi = cr3bpPotential(vx / sc, vz / sc, lg.mu);
        const y = Math.max(-1.4, Math.min(0.6, (phi + 1.8) * 0.65));
        posAttr.setY(i, y);
        const t = Math.max(0, Math.min(1, (y + 1.3) / 1.8));
        colArr[i * 3] = 0.08 + t * 0.22;
        colArr[i * 3 + 1] = 0.38 + t * 0.38;
        colArr[i * 3 + 2] = 0.68 + t * 0.25;
      }
      posAttr.needsUpdate = true;
      s.surfMesh.geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      s.surfMesh.geometry.computeVertexNormals();
    }

    const [m1x, m1z] = xf(lg.m1Pos.x, lg.m1Pos.y);
    const [m2x, m2z] = xf(lg.m2Pos.x, lg.m2Pos.y);
    s.body1Mesh.visible = true;
    s.body1Mesh.material.color.setHex(0xfde047);
    s.body1Mesh.scale.setScalar(0.32);
    s.body1Mesh.position.set(m1x, 0.05, m1z);

    s.body2Mesh.visible = true;
    s.body2Mesh.material.color.setHex(0x38bdf8);
    s.body2Mesh.scale.setScalar(0.18);
    s.body2Mesh.position.set(m2x, 0.05, m2z);

    s.hillMesh.visible = true;
    s.hillMesh.scale.setScalar(Math.max(0.24, lg.hillRadius * sc));
    s.hillMesh.position.set(m2x, 0.05, m2z);

    lg.points.forEach((pt, idx) => {
      const [px, pz] = xf(pt.x, pt.y);
      s.markers[idx].visible = true;
      s.markers[idx].position.set(px, 0.12, pz);
      s.markers[idx].material.color.setHex(pt.stable ? 0x34d399 : 0xfb7185);
      rawLabels.push({ pos: [px, 0.36, pz], text: pt.id, color: pt.stable ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fb7185' : '#be123c') });
    });

    rawLabels.push({ pos: [m1x, 0.56, m1z], text: pr.m1Label });
    rawLabels.push({ pos: [m2x, 0.42, m2z], text: pr.m2Label });
  } else if (sub === '3B') {
    const rc = solveRocheLimit({ rhoRatio: state.rocheRhoRatio, distanceRp: state.rocheDistanceRp, bodyType: state.rocheBodyType });
    s.body1Mesh.visible = true;
    s.body1Mesh.material.color.setHex(0xd97706);
    s.body1Mesh.scale.setScalar(0.75);
    s.body1Mesh.position.set(-1.35, 0, 0);

    s.rocheRingRigid.visible = true;
    s.rocheRingRigid.position.set(-1.35, 0.01, 0);
    s.rocheRingRigid.scale.setScalar(rc.dRigidRp * 0.85);

    s.rocheRingFluid.visible = true;
    s.rocheRingFluid.position.set(-1.35, 0.02, 0);
    s.rocheRingFluid.scale.setScalar(rc.dFluidRp * 0.85);

    const mx = -1.35 + rc.distanceRp * 0.85;
    s.body2Mesh.visible = true;
    s.body2Mesh.material.color.setHex(rc.bodyType === 'fluid' ? 0x38bdf8 : 0xcbd5e1);
    const baseR = 0.24;
    s.body2Mesh.scale.set(baseR * rc.stretchRatio, baseR / Math.sqrt(rc.stretchRatio), baseR / Math.sqrt(rc.stretchRatio));
    s.body2Mesh.position.set(mx, 0, 0);

    if (state.layers?.showVectors) {
      rc.tidalVectors.forEach((v, idx) => {
        setSlimArrow(
          s.arrows[idx],
          [mx + v.nx * baseR * rc.stretchRatio * 0.9, v.ny * baseR * 0.85, 0],
          [v.fx, v.fy, 0],
          0.35 + 0.14 * Math.min(1, v.mag / 2),
          0xfb7185
        );
      });
    }

    if (rc.ringSpread > 0.05) {
      s.particles.visible = true;
      const pos = s.particles.geometry.getAttribute('position');
      const count = 96;
      for (let i = 0; i < count; i += 1) {
        const ang = ((i - count * 0.5) / count) * rc.ringSpread * Math.PI * 1.4;
        const rr = rc.distanceRp * 0.85 + Math.sin(i * 5.7) * 0.16;
        pos.setXYZ(i, -1.35 + rr * Math.cos(ang), Math.sin(i * 3.1) * 0.04, rr * Math.sin(ang));
      }
      pos.needsUpdate = true;
      s.particles.geometry.setDrawRange(0, count);
    }

    rawLabels.push({ pos: [-1.35, 1.05, 0], text: 'ดาวหลัก' });
    rawLabels.push({ pos: [mx, 0.55, 0], text: rc.disruptionLabelTh });
  } else if (sub === '4A') {
    const pr = SATELLITE_PRESETS[state.satPresetId] || SATELLITE_PRESETS.leo;
    const sat = solveSatelliteOrbit({
      presetId: state.satPresetId, altitudeKm: state.satAltitudeKm, ecc: state.satEcc,
      incDeg: state.satIncDeg, argPeriDeg: pr.argPeriDeg, deltaVKms: state.satDeltaVKms, planeChangeDeg: state.satPlaneChangeDeg
    });
    const track = computeGroundTrack({ aKm: sat.aKm, e: sat.e, incDeg: sat.incDeg, argPeriDeg: pr.argPeriDeg, orbits: 1.5, steps: 140 });
    const curFrac = (state.satElapsedSec / Math.max(1, sat.periodSec)) % 1;

    s.earthMesh.visible = true;
    s.earthMesh.scale.setScalar(0.85);
    s.earthMesh.position.set(0, 0, 0);
    s.earthMesh.rotation.set(0, curFrac * Math.PI * 2, 0);

    const maxKm = Math.max(46000, sat.raKm * 1.1);
    const mapR = (rKm) => 0.85 + Math.sqrt(Math.max(0, rKm - 6378) / (maxKm - 6378)) * 2.15;
    const rA = mapR(sat.rpKm);
    const rB = mapR(sat.raKm);
    const iRad = sat.incDeg * DEG2RAD;
    const orbPts = [];
    for (let k = 0; k <= 108; k += 1) {
      const a = (k / 108) * Math.PI * 2;
      const ox = (rB - rA) * 0.5 - Math.cos(a) * ((rA + rB) * 0.5);
      const oy = Math.sin(a) * Math.sqrt(rA * rB);
      orbPts.push({ x: ox, y: oy * Math.sin(iRad), z: oy * Math.cos(iRad) });
    }
    s.lineMain.material.color.setHex(sat.isGeo ? 0xfbbf24 : 0x38bdf8);
    updateLinePoints(s.lineMain, orbPts);

    const idx = Math.min(orbPts.length - 1, Math.floor(curFrac * (orbPts.length - 1)));
    const sp = orbPts[idx];
    if (sp) {
      s.probeMesh.visible = true;
      s.probeMesh.position.set(sp.x, sp.y, sp.z);
    }
    rawLabels.push({ pos: [0, -1.18, 0], text: 'โลก' });
    rawLabels.push({ pos: [sp?.x || 0, (sp?.y || 0) + 0.34, sp?.z || 0], text: pr.nameTh });
    postDrawInset = () => drawGroundTrackInset(ctx, w, h, sat, track, curFrac, isDark);
  } else {
    const ga = solveGravityAssist({ planetId: state.gaPlanetId, vInfInKms: state.gaVInfKms, rpPlanetRadii: state.gaRpRadii, approachSide: state.gaApproachSide, progress: state.gaProgress });
    s.body1Mesh.visible = true;
    s.body1Mesh.material.color.set(ga.planet.color);
    s.body1Mesh.scale.setScalar(0.55);
    s.body1Mesh.position.set(0, 0, 0);
    setSlimArrow(s.arrows[0], [0, 0, 0], [1, 0, 0], 1.5, 0xfbbf24);

    const isTrailing = ga.approachSide === 'trailing';
    const path = [];
    for (let i = 0; i <= 80; i += 1) {
      const t = -1 + (i / 80) * 2;
      path.push({ x: (isTrailing ? -1 : 1) * (0.95 + t * t * 1.45), y: 0, z: t * 2.5 });
    }
    s.lineMain.material.color.setHex(isTrailing ? 0x34d399 : 0xfb7185);
    updateLinePoints(s.lineMain, path);
    const pt = path[Math.min(path.length - 1, Math.floor(ga.progress * (path.length - 1)))];
    if (pt) {
      s.probeMesh.visible = true;
      s.probeMesh.position.set(pt.x, pt.y, pt.z);
    }
    rawLabels.push({ pos: [0, 0.82, 0], text: ga.planet.nameTh });
    rawLabels.push({ pos: [1.55, 0.25, 0], text: 'Vp', color: isDark ? '#fbbf24' : '#b45309' });
    postDrawInset = () => drawGravityAssistInset(ctx, w, h, ga, isDark);
  }

  // Render via shared WebGL2 renderer with correct withSceneEnvironment signature
  setSharedRendererSize(w, h, dpr);
  withSceneEnvironment(s.scene, renderer, () => {
    renderer.clear();
    renderer.render(s.scene, s.camera);
  }, { isDark, preset: 'studio', toneMapping: DIORAMA_TONE_MAPPING, toneExposure: DIORAMA_TONE_EXPOSURE });

  drawBackdrop(ctx, w, h, isDark);
  ctx.drawImage(renderer.domElement, 0, 0, w, h);

  const viewRect = { x: 0, y: 0, w, h };
  const tmpVec = new THREE.Vector3();
  const projected = rawLabels
    .map((lb) => {
      const p = projectWorldPt(lb.pos[0], lb.pos[1], lb.pos[2], s.camera, viewRect, tmpVec);
      return p && p.visible ? { ...lb, x: p.sx, y: p.sy } : null;
    })
    .filter(Boolean);
  drawProjectedLabels(ctx, projected, w, h, state, isDark);
  postDrawInset?.();

  return { fellBack: false };
}

export function disposeCelestial3D() {
  if (!sceneState) return;
  sceneState.earthTextures?.albedoTex?.dispose?.();
  sceneState.earthTextures?.nightTex?.dispose?.();
  sceneState.scene.traverse((obj) => {
    obj.geometry?.dispose?.();
    if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose?.());
    else obj.material?.dispose?.();
  });
  sceneState = null;
  earthTexStage = 0;
}
