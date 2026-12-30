/**
 * Celestial Mechanics Lab — Mode 2: Two-Body Barycenter & 6 Classical Orbital Elements
 * Pure, deterministic, DOM-free ES Module.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const AU_KM = 149597870.7;
export const YEAR_SEC = 365.256363 * 86400;
export const GMSUN_AU3_YR2 = 4 * Math.PI * Math.PI;
export const V_EARTH_KMS = 29.7847;

export const TWO_BODY_PRESETS = Object.freeze({
  'earth-moon': {
    id: 'earth-moon',
    nameTh: 'โลก–ดวงจันทร์',
    m1Label: 'โลก',
    m2Label: 'ดวงจันทร์',
    m1Solar: 1.0,
    m2Solar: 0.0123,
    q: 0.0123,
    aAu: 1.0,
    e: 0.055,
    primaryColor: '#38bdf8',
    secondaryColor: '#cbd5e1',
    noteTh: 'จุดศูนย์กลางมวลอยู่ใต้ผิวโลก (~4,671 km จากใจกลางโลก)'
  },
  'pluto-charon': {
    id: 'pluto-charon',
    nameTh: 'พลูโต–คารอน',
    m1Label: 'พลูโต',
    m2Label: 'คารอน',
    m1Solar: 1.0,
    m2Solar: 0.1218,
    q: 0.1218,
    aAu: 1.4,
    e: 0.08,
    primaryColor: '#d6bcfa',
    secondaryColor: '#94a3b8',
    noteTh: 'จุดศูนย์กลางมวลอยู่นอกผิวดาวพลูโต จึงเรียกว่าระบบดาวคู่แคระ'
  },
  'sirius-ab': {
    id: 'sirius-ab',
    nameTh: 'ซิริอัส A–B',
    m1Label: 'ซิริอัส A',
    m2Label: 'ซิริอัส B',
    m1Solar: 2.063,
    m2Solar: 1.018,
    q: 0.493,
    aAu: 2.4,
    e: 0.59,
    primaryColor: '#7dd3fc',
    secondaryColor: '#f8fafc',
    noteTh: 'ดาวฤกษ์หลัก A คู่ดาวแคระขาว B มีความรีสูง (e = 0.59)'
  },
  'equal-binary': {
    id: 'equal-binary',
    nameTh: 'ดาวคู่มวลเท่ากัน',
    m1Label: 'ดาว A',
    m2Label: 'ดาว B',
    m1Solar: 1.0,
    m2Solar: 1.0,
    q: 1.0,
    aAu: 2.0,
    e: 0.30,
    primaryColor: '#fde047',
    secondaryColor: '#38bdf8',
    noteTh: 'มวลเท่ากัน (q = 1) ทำให้วงโคจรทั้งสองสมมาตรรอบจุดกึ่งกลาง'
  }
});

/**
 * Newton-Raphson solver for Kepler's equation M = E - e sin E
 */
export function solveKeplerE(meanAnomalyRad, ecc) {
  const e = Math.max(0, Math.min(0.95, ecc));
  const M = ((meanAnomalyRad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 12; i += 1) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = f / Math.max(1e-12, fp);
    E -= dE;
    if (Math.abs(dE) < 1e-11) break;
  }
  return E;
}

/**
 * Exact two-body barycentric solver.
 * Guarantees a1*M1 = a2*M2 and M1*r1 + M2*r2 = 0.
 */
export function solveTwoBodySystem({
  m1Solar = 1.0,
  m2Solar = 0.5,
  aAu = 2.0,
  e = 0.25,
  meanAnomalyDeg = 45,
  incDeg = 60
} = {}) {
  const M1 = Math.max(0.05, Number(m1Solar) || 1.0);
  const M2 = Math.max(0.005, Number(m2Solar) || 0.5);
  const Mtot = M1 + M2;
  const q = M2 / M1;
  const a = Math.max(0.2, Number(aAu) || 2.0);
  const ecc = Math.max(0, Math.min(0.88, Number(e) || 0));
  const iRad = Math.max(0, Math.min(90, Number(incDeg) ?? 60)) * DEG2RAD;

  const a1 = (M2 / Mtot) * a;
  const a2 = (M1 / Mtot) * a;
  const periodYr = Math.sqrt((a * a * a) / Mtot);

  const mRad = meanAnomalyDeg * DEG2RAD;
  const E = solveKeplerE(mRad, ecc);
  const nuRad = 2 * Math.atan2(
    Math.sqrt(1 + ecc) * Math.sin(E * 0.5),
    Math.sqrt(1 - ecc) * Math.cos(E * 0.5)
  );
  const rAu = a * (1 - ecc * Math.cos(E));

  // Relative vector r = r2 - r1
  const rx = rAu * Math.cos(nuRad);
  const ry = rAu * Math.sin(nuRad);

  const r1 = { x: -(M2 / Mtot) * rx, y: -(M2 / Mtot) * ry };
  const r2 = { x: (M1 / Mtot) * rx, y: (M1 / Mtot) * ry };

  // Relative orbital speed (km/s) via vis-viva
  const vRelKms = V_EARTH_KMS * Math.sqrt(Mtot * (2 / rAu - 1 / a));
  const v1Kms = (M2 / Mtot) * vRelKms;
  const v2Kms = (M1 / Mtot) * vRelKms;

  // Radial velocity along +Y line of sight tilted by inclination i
  const pAu = a * (1 - ecc * ecc);
  const vScaleKms = V_EARTH_KMS * Math.sqrt(Mtot / Math.max(1e-6, pAu));
  const vRelX = -vScaleKms * Math.sin(nuRad);
  const vRelY = vScaleKms * (ecc + Math.cos(nuRad));

  const vr1Kms = -(M2 / Mtot) * vRelY * Math.sin(iRad);
  const vr2Kms = (M1 / Mtot) * vRelY * Math.sin(iRad);

  // Whether barycenter lies outside primary star (using schematic primary radius fraction 0.14*a)
  const barycenterExternal = a1 > 0.10 * a || q >= 0.11;

  return {
    m1Solar: M1,
    m2Solar: M2,
    totalMassSolar: Mtot,
    q,
    aAu: a,
    a1Au: a1,
    a2Au: a2,
    e: ecc,
    incDeg,
    periodYr,
    meanAnomalyDeg,
    nuRad,
    nuDeg: ((nuRad * RAD2DEG) % 360 + 360) % 360,
    rAu,
    r1,
    r2,
    vRelKms,
    v1Kms,
    v2Kms,
    vRelVecKms: { x: vRelX, y: vRelY },
    vr1Kms,
    vr2Kms,
    barycenterExternal
  };
}

/**
 * Sample radial velocity curves v_r1, v_r2 and separation r(t) over one full orbit [0..360 deg].
 */
export function sampleTwoBodyRadialVelocityCurve(params, steps = 120) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const phaseDeg = (i / steps) * 360;
    const s = solveTwoBodySystem({ ...params, meanAnomalyDeg: phaseDeg });
    pts.push({
      phaseDeg,
      vr1Kms: s.vr1Kms,
      vr2Kms: s.vr2Kms,
      rAu: s.rAu
    });
  }
  return pts;
}

/**
 * Classical 3-1-3 Euler transformation R_z(-Omega) R_x(-i) R_z(-omega)
 * transforming perifocal coordinates into inertial reference frame (X, Y, Z).
 * Strictly preserves |r_eci| === r to machine precision.
 */
export function perifocalToInertial(px, py, { omegaBigDeg = 0, iDeg = 0, omegaSmallDeg = 0 } = {}) {
  const O = omegaBigDeg * DEG2RAD;
  const i = iDeg * DEG2RAD;
  const w = omegaSmallDeg * DEG2RAD;

  const cO = Math.cos(O); const sO = Math.sin(O);
  const ci = Math.cos(i); const si = Math.sin(i);
  const cw = Math.cos(w); const sw = Math.sin(w);

  const x = (cO * cw - sO * sw * ci) * px + (-cO * sw - sO * cw * ci) * py;
  const y = (sO * cw + cO * sw * ci) * px + (-sO * sw + cO * cw * ci) * py;
  const z = (sw * si) * px + (cw * si) * py;
  return { x, y, z };
}

/**
 * Solve full 6 classical orbital elements (a, e, i, Omega, omega, nu).
 */
export function solveOrbitalElements3D({
  aAu = 2.0,
  e = 0.35,
  iDeg = 35,
  omegaBigDeg = 45,
  omegaSmallDeg = 60,
  nuDeg = 40
} = {}) {
  const a = Math.max(0.5, Number(aAu) || 2.0);
  const ecc = Math.max(0, Math.min(0.85, Number(e) || 0));
  const inc = Math.max(0, Math.min(180, Number(iDeg) || 0));
  const O = ((Number(omegaBigDeg) || 0) % 360 + 360) % 360;
  const w = ((Number(omegaSmallDeg) || 0) % 360 + 360) % 360;
  const nu = ((Number(nuDeg) || 0) % 360 + 360) % 360;

  const p = a * (1 - ecc * ecc);
  const nuRad = nu * DEG2RAD;
  const r = p / Math.max(1e-6, 1 + ecc * Math.cos(nuRad));

  const pfX = r * Math.cos(nuRad);
  const pfY = r * Math.sin(nuRad);
  const rVec = perifocalToInertial(pfX, pfY, { omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w });

  const vFac = V_EARTH_KMS / Math.sqrt(Math.max(1e-6, p));
  const vVec = perifocalToInertial(-vFac * Math.sin(nuRad), vFac * (ecc + Math.cos(nuRad)), {
    omegaBigDeg: O,
    iDeg: inc,
    omegaSmallDeg: w
  });

  // Ascending & Descending Nodes lie at nu = -w and nu = 180 - w
  const nuAscRad = -w * DEG2RAD;
  const rAsc = p / Math.max(1e-6, 1 + ecc * Math.cos(nuAscRad));
  const ascNode = perifocalToInertial(rAsc * Math.cos(nuAscRad), rAsc * Math.sin(nuAscRad), {
    omegaBigDeg: O,
    iDeg: inc,
    omegaSmallDeg: w
  });

  const nuDescRad = (180 - w) * DEG2RAD;
  const rDesc = p / Math.max(1e-6, 1 + ecc * Math.cos(nuDescRad));
  const descNode = perifocalToInertial(rDesc * Math.cos(nuDescRad), rDesc * Math.sin(nuDescRad), {
    omegaBigDeg: O,
    iDeg: inc,
    omegaSmallDeg: w
  });

  // Periapsis vector at nu = 0
  const rPeri = p / (1 + ecc);
  const periVec = perifocalToInertial(rPeri, 0, { omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w });

  // Line of Nodes unit vector along Omega in reference plane (Z = 0)
  const ORad = O * DEG2RAD;
  const nodeLineDir = { x: Math.cos(ORad), y: Math.sin(ORad), z: 0 };

  // Orbit normal unit vector h_hat = R_z(O) R_x(i) (0, 0, 1)
  const iRad = inc * DEG2RAD;
  const normalVec = {
    x: Math.sin(ORad) * Math.sin(iRad),
    y: -Math.cos(ORad) * Math.sin(iRad),
    z: Math.cos(iRad)
  };

  let motionType = 'prograde';
  let motionLabelTh = 'โคจรตามทิศหลัก (Prograde)';
  if (Math.abs(inc - 90) <= 1.0) {
    motionType = 'polar';
    motionLabelTh = 'วงโคจรขั้วโลก (Polar)';
  } else if (inc > 90) {
    motionType = 'retrograde';
    motionLabelTh = 'โคจรย้อนทิศ (Retrograde)';
  }

  return {
    aAu: a,
    e: ecc,
    iDeg: inc,
    omegaBigDeg: O,
    omegaSmallDeg: w,
    nuDeg: nu,
    pAu: p,
    rAu: r,
    rNorm: Math.hypot(rVec.x, rVec.y, rVec.z),
    rVec,
    vVec,
    speedKms: Math.hypot(vVec.x, vVec.y, vVec.z),
    ascNode,
    descNode,
    periVec,
    nodeLineDir,
    normalVec,
    motionType,
    motionLabelTh
  };
}

/**
 * Sample full 3D orbital ellipse points in inertial reference frame (X, Y, Z).
 */
export function sampleOrbitalEllipse3D(params, steps = 128) {
  const a = Math.max(0.5, Number(params.aAu) || 2.0);
  const e = Math.max(0, Math.min(0.85, Number(params.e) || 0));
  const p = a * (1 - e * e);
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const nu = (i / steps) * Math.PI * 2;
    const r = p / Math.max(1e-6, 1 + e * Math.cos(nu));
    pts.push(perifocalToInertial(r * Math.cos(nu), r * Math.sin(nu), params));
  }
  return pts;
}
