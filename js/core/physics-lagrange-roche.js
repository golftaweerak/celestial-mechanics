/**
 * Celestial Mechanics Lab — Mode 3: CR3BP Lagrange Points (L1–L5) & Roche Limit / Tidal Forces
 * Pure, deterministic, DOM-free ES Module.
 */

export const ROUTH_MU_CRIT = (1 - Math.sqrt(23 / 27)) / 2; // ≈ 0.0385208965
export const ROUTH_MASS_RATIO_CRIT = (1 - ROUTH_MU_CRIT) / ROUTH_MU_CRIT; // ≈ 24.9599

export const CR3BP_PRESETS = Object.freeze({
  'sun-earth': {
    id: 'sun-earth',
    nameTh: 'ดวงอาทิตย์–โลก (JWST ที่ L2)',
    m1Label: 'ดวงอาทิตย์',
    m2Label: 'โลก',
    mu: 3.003e-6,
    visualMu: 0.015, // slightly enhanced for legible contour geometry while reporting true mu
    noteTh: 'กล้องเจมส์เวบบ์โคจรแบบ Halo รอบ L2 (ห่างโลก ~1.5 ล้าน km)'
  },
  'earth-moon': {
    id: 'earth-moon',
    nameTh: 'โลก–ดวงจันทร์',
    m1Label: 'โลก',
    m2Label: 'ดวงจันทร์',
    mu: 0.01215,
    visualMu: 0.01215,
    noteTh: 'อัตราส่วนมวล M₁/M₂ ≈ 81.3 (> 24.96) จุด L4, L5 เสถียร'
  },
  'sun-jupiter': {
    id: 'sun-jupiter',
    nameTh: 'ดวงอาทิตย์–ดาวพฤหัสบดี (Trojans)',
    m1Label: 'ดวงอาทิตย์',
    m2Label: 'พฤหัสบดี',
    mu: 9.537e-4,
    visualMu: 0.018,
    noteTh: 'ดาวเคราะห์น้อยโทรจันรวมตัวหนาแน่นบริเวณจุด L4 และ L5'
  },
  'demo-binary': {
    id: 'demo-binary',
    nameTh: 'ระบบสองมวลสาธิต (μ = 0.03)',
    m1Label: 'ดาวหลัก',
    m2Label: 'ดาวรอง',
    mu: 0.03,
    visualMu: 0.03,
    noteTh: 'ต่ำกว่าเกณฑ์ Routh (μ < 0.0385) จุด L4, L5 จึงยังคงเสถียร'
  },
  'unstable-pair': {
    id: 'unstable-pair',
    nameTh: 'ระบบมวลใกล้กัน (ไม่เสถียร μ = 0.06)',
    m1Label: 'ดาวหลัก',
    m2Label: 'ดาวรอง',
    mu: 0.06,
    visualMu: 0.06,
    noteTh: 'อัตราส่วนมวล M₁/M₂ ≈ 15.7 (< 24.96) จุด L4, L5 สูญเสียเสถียรภาพ'
  }
});

/**
 * Co-rotating effective potential Phi_eff(x, y) in CR3BP dimensionless units.
 * Primary M1 at (-mu, 0), secondary M2 at (1 - mu, 0).
 */
export function cr3bpPotential(x, y, mu) {
  const m = Math.max(1e-6, Math.min(0.4, Number(mu) || 0.01215));
  const r1 = Math.max(1e-4, Math.hypot(x + m, y));
  const r2 = Math.max(1e-4, Math.hypot(x - (1 - m), y));
  return -((1 - m) / r1) - (m / r2) - 0.5 * (x * x + y * y);
}

/**
 * Partial derivative dPhi_eff/dx along the collinear y = 0 axis.
 * Sign convention: Phi = -(1-mu)/|x+mu| - mu/|x-(1-mu)| - 0.5*x^2
 */
export function cr3bpDPotDx(x, mu) {
  const m = Math.max(1e-6, Math.min(0.4, Number(mu) || 0.01215));
  const d1 = x + m;
  const d2 = x - (1 - m);
  const s1 = d1 >= 0 ? 1 : -1;
  const s2 = d2 >= 0 ? 1 : -1;
  return (1 - m) * s1 / Math.max(1e-12, d1 * d1) + m * s2 / Math.max(1e-12, d2 * d2) - x;
}

function cr3bpD2PotDx2(x, mu) {
  const m = Math.max(1e-6, Math.min(0.4, Number(mu) || 0.01215));
  const d1 = Math.abs(x + m);
  const d2 = Math.abs(x - (1 - m));
  return -2 * (1 - m) / Math.max(1e-15, d1 * d1 * d1) - 2 * m / Math.max(1e-15, d2 * d2 * d2) - 1;
}

function solveCollinearRoot(xInit, xLo, xHi, mu) {
  let x = xInit;
  for (let i = 0; i < 40; i += 1) {
    const f = cr3bpDPotDx(x, mu);
    if (Math.abs(f) < 1e-12) break;
    const fp = cr3bpD2PotDx2(x, mu);
    let next = x - f / fp;
    if (!Number.isFinite(next) || next <= xLo || next >= xHi) {
      // Safe bisection step fallback
      const fLo = cr3bpDPotDx(xLo, mu);
      if (fLo * f <= 0) {
        xHi = x;
      } else {
        xLo = x;
      }
      next = 0.5 * (xLo + xHi);
    }
    x = next;
  }
  return x;
}

function bisectCollinear(xLo, xHi, mu) {
  let a = xLo;
  let b = xHi;
  let fa = cr3bpDPotDx(a, mu);
  for (let i = 0; i < 70; i += 1) {
    const mid = 0.5 * (a + b);
    const fm = cr3bpDPotDx(mid, mu);
    if (Math.abs(fm) < 1e-13 || (b - a) < 1e-13) return mid;
    if (fa * fm <= 0) {
      b = mid;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return 0.5 * (a + b);
}

/**
 * Exact solver for all 5 Lagrange points (L1..L5), Hill sphere radius & Routh stability.
 */
export function solveLagrangePoints(muInput = 0.01215) {
  const mu = Math.max(1e-6, Math.min(0.25, Number(muInput) || 0.01215));
  const m1 = 1 - mu;
  const x1 = -mu;
  const x2 = 1 - mu;
  const hillR = Math.pow(mu / (3 * m1), 1 / 3);

  // Use safeguarded bisection + Newton polish for guaranteed |dPhi/dx| < 1e-11
  const l1Rough = bisectCollinear(x1 + 1e-4, x2 - 1e-4, mu);
  const l2Rough = bisectCollinear(x2 + 1e-4, 2.2, mu);
  const l3Rough = bisectCollinear(-2.0, x1 - 1e-4, mu);

  const l1X = solveCollinearRoot(l1Rough, x1 + 1e-5, x2 - 1e-5, mu);
  const l2X = solveCollinearRoot(l2Rough, x2 + 1e-5, 2.5, mu);
  const l3X = solveCollinearRoot(l3Rough, -2.5, x1 - 1e-5, mu);

  const l4X = 0.5 - mu;
  const l4Y = Math.sqrt(3) / 2;

  const massRatio = m1 / mu;
  const isL45Stable = mu < ROUTH_MU_CRIT;

  const points = [
    { id: 'L1', x: l1X, y: 0, phi: cr3bpPotential(l1X, 0, mu), gradX: Math.abs(cr3bpDPotDx(l1X, mu)), stable: false, noteTh: 'ไม่เสถียร (จุดอานม้าระหว่างดาว)' },
    { id: 'L2', x: l2X, y: 0, phi: cr3bpPotential(l2X, 0, mu), gradX: Math.abs(cr3bpDPotDx(l2X, mu)), stable: false, noteTh: 'ไม่เสถียร (ตำแหน่ง JWST)' },
    { id: 'L3', x: l3X, y: 0, phi: cr3bpPotential(l3X, 0, mu), gradX: Math.abs(cr3bpDPotDx(l3X, mu)), stable: false, noteTh: 'ไม่เสถียร (ฝั่งตรงข้ามดาวหลัก)' },
    { id: 'L4', x: l4X, y: l4Y, phi: cr3bpPotential(l4X, l4Y, mu), gradX: 0, stable: isL45Stable, noteTh: isL45Stable ? 'เสถียร (นำหน้า +60°)' : 'ไม่เสถียร (μ ≥ 0.0385)' },
    { id: 'L5', x: l4X, y: -l4Y, phi: cr3bpPotential(l4X, -l4Y, mu), gradX: 0, stable: isL45Stable, noteTh: isL45Stable ? 'เสถียร (ตามหลัง −60°)' : 'ไม่เสถียร (μ ≥ 0.0385)' }
  ];

  // Sampled JWST halo ellipse around L2 & Trojan tadpole arcs around L4/L5
  const haloL2Path = [];
  for (let i = 0; i <= 48; i += 1) {
    const th = (i / 48) * Math.PI * 2;
    haloL2Path.push({
      x: l2X + Math.cos(th) * hillR * 0.24,
      y: Math.sin(th) * hillR * 0.42,
      z: Math.sin(th * 2) * hillR * 0.16
    });
  }

  const trojanL4Path = [];
  const trojanL5Path = [];
  for (let i = 0; i <= 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const dAng = Math.sin(a) * 0.18;
    const r = 1.0 + Math.cos(a) * 0.04;
    const ang4 = Math.PI / 3 + dAng;
    const ang5 = -Math.PI / 3 - dAng;
    trojanL4Path.push({ x: -mu + r * Math.cos(ang4), y: r * Math.sin(ang4) });
    trojanL5Path.push({ x: -mu + r * Math.cos(ang5), y: r * Math.sin(ang5) });
  }

  return {
    mu,
    m1,
    m1Pos: { x: x1, y: 0 },
    m2Pos: { x: x2, y: 0 },
    hillRadius: hillR,
    massRatio,
    isL45Stable,
    points,
    L1: points[0],
    L2: points[1],
    L3: points[2],
    L4: points[3],
    L5: points[4],
    haloL2Path,
    trojanL4Path,
    trojanL5Path
  };
}

/**
 * Sample collinear potential profile Phi_eff(x) along y=0 for Chart 3.
 */
export function sampleCollinearPotentialProfile(mu = 0.01215, steps = 220) {
  const m = Math.max(1e-6, Math.min(0.25, Number(mu) || 0.01215));
  const pts = [];
  const xMin = -1.6;
  const xMax = 1.6;
  for (let i = 0; i <= steps; i += 1) {
    const x = xMin + (i / steps) * (xMax - xMin);
    const phiRaw = cr3bpPotential(x, 0, m);
    // Clamp deep singularities near primaries strictly for clean chart legibility
    const phi = Math.max(-4.5, phiRaw);
    pts.push({ x, phi, phiRaw });
  }
  return pts;
}

/**
 * Exact Rigid vs Fluid Roche limit & tidal disruption state.
 * Rigid: d_rigid = 1.26 * R_M * (rho_M / rho_m)^(1/3)
 * Fluid: d_fluid = 2.44 * R_M * (rho_M / rho_m)^(1/3)
 */
export function solveRocheLimit({
  primaryRadiusKm = 58232,
  rhoPrimary = 687,
  rhoMoon = 920,
  rhoRatio = null,
  distanceRp = 2.0,
  bodyType = 'fluid'
} = {}) {
  const Rm = Math.max(1000, Number(primaryRadiusKm) || 58232);
  const ratio = Number.isFinite(rhoRatio) && rhoRatio > 0
    ? Math.max(0.1, Math.min(8.0, Number(rhoRatio)))
    : Math.max(0.1, Math.min(8.0, (Number(rhoPrimary) || 687) / Math.max(1, Number(rhoMoon) || 920)));
  const d = Math.max(1.18, Math.min(5.0, Number(distanceRp) || 2.0));

  const cbrtRatio = Math.pow(ratio, 1 / 3);
  const dRigidRp = 1.26 * cbrtRatio;
  const dFluidRp = 2.44 * cbrtRatio;
  const dActiveRp = bodyType === 'rigid' ? dRigidRp : dFluidRp;

  // Tidal-to-self-gravity ratio scales as (d_active / d)^3
  const tidalRatio = Math.pow(dActiveRp / d, 3);

  let disruptionState = 'intact';
  let disruptionLabelTh = 'คงรูปทรงกลม';
  let ringSpread = 0;
  let stretchRatio = 1 + Math.min(0.45, 0.25 * Math.pow(dActiveRp / Math.max(d, dActiveRp * 0.8), 2.5));

  if (d <= dActiveRp) {
    disruptionState = 'disrupted';
    disruptionLabelTh = 'แตกกระจายเป็นวงแหวน';
    ringSpread = Math.min(1, 0.25 + 0.75 * (dActiveRp - d) / Math.max(0.25, dActiveRp - 1.15));
    stretchRatio = 1.75;
  } else if (d <= dActiveRp * 1.25) {
    disruptionState = 'stretched';
    disruptionLabelTh = 'ถูกยืดตัวด้วยแรงไทดัล';
    stretchRatio = 1.25 + 0.45 * (1 - (d - dActiveRp) / (0.25 * dActiveRp));
  }

  // 8 slim differential tidal acceleration vectors around moon surface
  // delta g = (2 cos(theta) r_hat - sin(theta) theta_hat) in body-centered frame
  const tidalVectors = [];
  for (let k = 0; k < 8; k += 1) {
    const th = (k / 8) * Math.PI * 2;
    const nx = Math.cos(th);
    const ny = Math.sin(th);
    // Primary sits along -X direction: radial tidal stretches +/-X (factor +2), compresses +/-Y (factor -1)
    const fx = 2 * nx;
    const fy = -ny;
    tidalVectors.push({
      thetaDeg: k * 45,
      nx,
      ny,
      fx,
      fy,
      mag: Math.hypot(fx, fy)
    });
  }

  return {
    primaryRadiusKm: Rm,
    rhoRatio: ratio,
    bodyType: bodyType === 'rigid' ? 'rigid' : 'fluid',
    distanceRp: d,
    distanceKm: d * Rm,
    dRigidRp,
    dRigidKm: dRigidRp * Rm,
    dFluidRp,
    dFluidKm: dFluidRp * Rm,
    dActiveRp,
    dActiveKm: dActiveRp * Rm,
    tidalRatio,
    disruptionState,
    disruptionLabelTh,
    stretchRatio,
    ringSpread,
    tidalVectors
  };
}
