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
export const G_SI = 6.67430e-11;

export const TWO_BODY_PRESETS = Object.freeze({
  'earth-moon': {
    id: 'earth-moon',
    nameTh: 'โลก–ดวงจันทร์',
    m1Label: 'โลก',
    m2Label: 'ดวงจันทร์',
    unitSystem: 'planet-moon',
    m1Kg: 5.9722e24,
    m2Kg: 7.342e22,
    m1Solar: 1.0,
    m2Solar: 0.0123,
    q: 0.0123,
    aKm: 384400,
    aAu: 384400 / 149597870.7,
    primaryRadiusKm: 6371,
    primaryRadiusFrac: 6371 / 384400,
    e: 0.0549,
    distanceUnitTh: 'พัน km',
    periodUnitTh: 'วัน',
    primaryColor: '#38bdf8',
    secondaryColor: '#cbd5e1',
    noteTh: 'จุดศูนย์กลางมวลอยู่ใต้ผิวโลก (~4,671 km จากใจกลางโลก < รัศมีโลก 6,371 km)'
  },
  'pluto-charon': {
    id: 'pluto-charon',
    nameTh: 'พลูโต–คารอน',
    m1Label: 'พลูโต',
    m2Label: 'คารอน',
    unitSystem: 'planet-moon',
    m1Kg: 1.303e22,
    m2Kg: 1.586e21,
    m1Solar: 1.0,
    m2Solar: 0.1218,
    q: 0.1218,
    aKm: 19591,
    aAu: 19591 / 149597870.7,
    primaryRadiusKm: 1188.3,
    primaryRadiusFrac: 1188.3 / 19591,
    e: 0.0002,
    distanceUnitTh: 'พัน km',
    periodUnitTh: 'วัน',
    primaryColor: '#d6bcfa',
    secondaryColor: '#94a3b8',
    noteTh: 'จุดศูนย์กลางมวลอยู่นอกผิวดาวพลูโต (~2,127 km > 1,188 km) จึงเป็นระบบดาวคู่แคระ'
  },
  'sirius-ab': {
    id: 'sirius-ab',
    nameTh: 'ซิริอัส A–B',
    m1Label: 'ซิริอัส A',
    m2Label: 'ซิริอัส B',
    unitSystem: 'binary-star',
    m1Solar: 2.063,
    m2Solar: 1.018,
    q: 0.493,
    aAu: 19.8,
    primaryRadiusFrac: 0.05,
    e: 0.59,
    distanceUnitTh: 'AU',
    periodUnitTh: 'ปี',
    primaryColor: '#7dd3fc',
    secondaryColor: '#f8fafc',
    noteTh: 'ดาวฤกษ์หลัก A คู่ดาวแคระขาว B มีความรีสูง (e = 0.59, คาบ ≈ 50 ปี)'
  },
  'equal-binary': {
    id: 'equal-binary',
    nameTh: 'ดาวคู่มวลเท่ากัน',
    m1Label: 'ดาว A',
    m2Label: 'ดาว B',
    unitSystem: 'binary-star',
    m1Solar: 1.0,
    m2Solar: 1.0,
    q: 1.0,
    aAu: 2.0,
    primaryRadiusFrac: 0.06,
    e: 0.30,
    distanceUnitTh: 'AU',
    periodUnitTh: 'ปี',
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
  presetId = null,
  m1Solar = null,
  m2Solar = null,
  aAu = null,
  m1Kg = null,
  aKm = null,
  q: qOverride = null,
  e = 0.25,
  meanAnomalyDeg = 45,
  incDeg = 60
} = {}) {
  const preset = presetId ? TWO_BODY_PRESETS[presetId] : null;
  const isPlanetMoon = Boolean((m1Kg && aKm) || preset?.unitSystem === 'planet-moon');
  const ecc = Math.max(0, Math.min(0.88, Number(e) || 0));
  const iRad = Math.max(0, Math.min(90, Number(incDeg) ?? 60)) * DEG2RAD;

  let M1; let M2; let Mtot; let q; let a; let periodYr; let periodDays; let vScaleBaseKms;
  let a1Km = null; let a2Km = null; let unitSystem = 'binary-star'; let distanceUnitTh = 'AU';
  let periodUnitTh = 'ปี'; let periodDisplay = 1; let a1Display = 0; let a2Display = 0;
  let primaryRadiusFrac = preset?.primaryRadiusFrac ?? 0.10;
  let barycenterExternal = false;

  if (isPlanetMoon) {
    unitSystem = 'planet-moon';
    distanceUnitTh = 'พัน km';
    periodUnitTh = 'วัน';
    const mass1Kg = Math.max(1e18, Number(m1Kg ?? preset?.m1Kg) || 5.9722e24);
    q = Math.max(0.001, Number(qOverride ?? (m2Solar && m1Solar ? m2Solar / m1Solar : preset?.q)) || 0.0123);
    const mass2Kg = mass1Kg * q;
    const totalKg = mass1Kg + mass2Kg;
    const sepKm = Math.max(1000, Number(aKm ?? preset?.aKm) || 384400);
    const sepM = sepKm * 1000;
    const muM3S2 = G_SI * totalKg;
    const periodSec = 2 * Math.PI * Math.sqrt((sepM * sepM * sepM) / muM3S2);
    periodDays = periodSec / 86400;
    periodYr = periodDays / 365.256363;
    periodDisplay = periodDays;
    a1Km = (mass2Kg / totalKg) * sepKm;
    a2Km = (mass1Kg / totalKg) * sepKm;
    a1Display = a1Km / 1000;
    a2Display = a2Km / 1000;
    M1 = mass1Kg / 1.98847e30;
    M2 = mass2Kg / 1.98847e30;
    Mtot = M1 + M2;
    a = sepKm / AU_KM;
    vScaleBaseKms = Math.sqrt(muM3S2 / sepM) / 1000;
    barycenterExternal = preset?.primaryRadiusKm ? a1Km > preset.primaryRadiusKm : (a1Km / sepKm > primaryRadiusFrac);
  } else {
    M1 = Math.max(0.05, Number(m1Solar ?? preset?.m1Solar) || 1.0);
    if (qOverride !== null && qOverride !== undefined && m2Solar === null) {
      q = Math.max(0.005, Number(qOverride) || 0.5);
      M2 = M1 * q;
    } else {
      M2 = Math.max(0.005, Number(m2Solar ?? preset?.m2Solar) || 0.5);
      q = M2 / M1;
    }
    Mtot = M1 + M2;
    a = Math.max(0.2, Number(aAu ?? preset?.aAu) || 2.0);
    periodYr = Math.sqrt((a * a * a) / Mtot);
    periodDays = periodYr * 365.256363;
    periodDisplay = periodYr;
    a1Display = (M2 / Mtot) * a;
    a2Display = (M1 / Mtot) * a;
    vScaleBaseKms = V_EARTH_KMS * Math.sqrt(Mtot / a);
    // Schematic primary radius fraction threshold 0.10*a (or q >= 0.11)
    barycenterExternal = (M2 / Mtot) > 0.10 || q >= 0.11;
  }

  const a1 = (M2 / Mtot) * a;
  const a2 = (M1 / Mtot) * a;

  const mRad = meanAnomalyDeg * DEG2RAD;
  const E = solveKeplerE(mRad, ecc);
  const nuRad = 2 * Math.atan2(
    Math.sqrt(1 + ecc) * Math.sin(E * 0.5),
    Math.sqrt(1 - ecc) * Math.cos(E * 0.5)
  );
  const rNormA = 1 - ecc * Math.cos(E);
  const rAu = a * rNormA;
  const rDisplay = isPlanetMoon ? (rNormA * (aKm ?? preset?.aKm ?? 384400)) / 1000 : rAu;

  // Relative vector r = r2 - r1
  const rx = rAu * Math.cos(nuRad);
  const ry = rAu * Math.sin(nuRad);
  const rxNorm = rNormA * Math.cos(nuRad);
  const ryNorm = rNormA * Math.sin(nuRad);

  const r1 = { x: -(M2 / Mtot) * rx, y: -(M2 / Mtot) * ry };
  const r2 = { x: (M1 / Mtot) * rx, y: (M1 / Mtot) * ry };
  const r1Norm = { x: -(M2 / Mtot) * rxNorm, y: -(M2 / Mtot) * ryNorm };
  const r2Norm = { x: (M1 / Mtot) * rxNorm, y: (M1 / Mtot) * ryNorm };

  // Relative orbital speed (km/s) via vis-viva: v = vCirc(a) * sqrt(2/rNorm - 1)
  const vRelKms = vScaleBaseKms * Math.sqrt(Math.max(0, 2 / Math.max(1e-6, rNormA) - 1));
  const v1Kms = (M2 / Mtot) * vRelKms;
  const v2Kms = (M1 / Mtot) * vRelKms;

  // Radial velocity along +Y line of sight tilted by inclination i
  const pNorm = Math.max(1e-6, 1 - ecc * ecc);
  const vScaleKms = vScaleBaseKms / Math.sqrt(pNorm);
  const vRelX = -vScaleKms * Math.sin(nuRad);
  const vRelY = vScaleKms * (ecc + Math.cos(nuRad));

  const vr1Kms = -(M2 / Mtot) * vRelY * Math.sin(iRad);
  const vr2Kms = (M1 / Mtot) * vRelY * Math.sin(iRad);

  return {
    unitSystem,
    distanceUnitTh,
    periodUnitTh,
    periodDisplay,
    periodDays,
    periodYr,
    a1Display,
    a2Display,
    a1Km,
    a2Km,
    rDisplay,
    primaryRadiusFrac,
    m1Solar: M1,
    m2Solar: M2,
    totalMassSolar: Mtot,
    q,
    aAu: a,
    a1Au: a1,
    a2Au: a2,
    e: ecc,
    incDeg,
    meanAnomalyDeg,
    nuRad,
    nuDeg: ((nuRad * RAD2DEG) % 360 + 360) % 360,
    rAu,
    rNormA,
    r1,
    r2,
    r1Norm,
    r2Norm,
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
      rAu: s.rAu,
      rDisplay: s.rDisplay,
      distanceUnitTh: s.distanceUnitTh
    });
  }
  return pts;
}

/**
 * Classical 3-1-3 active Euler transformation R_z(+Omega) R_x(+i) R_z(+omega)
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
  const ascNodeVel = perifocalToInertial(-vFac * Math.sin(nuAscRad), vFac * (ecc + Math.cos(nuAscRad)), {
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
  const descNodeVel = perifocalToInertial(-vFac * Math.sin(nuDescRad), vFac * (ecc + Math.cos(nuDescRad)), {
    omegaBigDeg: O,
    iDeg: inc,
    omegaSmallDeg: w
  });

  // Periapsis vector at nu = 0
  const rPeri = p / (1 + ecc);
  const periVec = perifocalToInertial(rPeri, 0, { omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w });

  // Orthonormal perifocal basis vectors in inertial frame
  const pHat = perifocalToInertial(1, 0, { omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w });
  const qHat = perifocalToInertial(0, 1, { omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w });
  const bAu = a * Math.sqrt(Math.max(0, 1 - ecc * ecc));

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
    bAu,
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
    ascNodeVel,
    descNode,
    descNodeVel,
    periVec,
    pHat,
    qHat,
    nodeLineDir,
    normalVec,
    motionType,
    motionLabelTh
  };
}

/**
 * Parametric exact [0..angle] arc sweeps for the 6 classical orbital elements (Ω, i, ω, ν).
 * Works smoothly across all 0..360° angles without acos(dot) shortest-path flips.
 */
export function sampleOrbitalElementArcs(
  params,
  { rOmega = 0.85, rInc = 0.78, rArgp = 1.02, rNu = 0.64, steps = 32 } = {}
) {
  const O = (((Number(params?.omegaBigDeg) || 0) % 360) + 360) % 360;
  const inc = Math.max(0, Math.min(180, Number(params?.iDeg) || 0));
  const w = (((Number(params?.omegaSmallDeg) || 0) % 360) + 360) % 360;
  const nu = (((Number(params?.nuDeg) || 0) % 360) + 360) % 360;
  const n = Math.max(8, Math.round(steps));

  const oRad = O * DEG2RAD;
  const iRad = inc * DEG2RAD;
  const wRad = w * DEG2RAD;
  const nuRad = nu * DEG2RAD;

  const omegaBigArc = [];
  if (O >= 1) {
    for (let s = 0; s <= n; s += 1) {
      const phi = (s / n) * oRad;
      omegaBigArc.push({ x: rOmega * Math.cos(phi), y: rOmega * Math.sin(phi), z: 0 });
    }
  }

  const incArc = [];
  if (inc >= 1) {
    for (let s = 0; s <= n; s += 1) {
      const a = (s / n) * iRad;
      incArc.push({
        x: rInc * Math.sin(oRad) * Math.sin(a),
        y: -rInc * Math.cos(oRad) * Math.sin(a),
        z: rInc * Math.cos(a)
      });
    }
  }

  const omegaSmallArc = [];
  if (w >= 1) {
    for (let s = 0; s <= n; s += 1) {
      const th = (s / n) * wRad;
      const pf = th - wRad;
      omegaSmallArc.push(perifocalToInertial(rArgp * Math.cos(pf), rArgp * Math.sin(pf), {
        omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w
      }));
    }
  }

  const nuArc = [];
  if (nu >= 1) {
    for (let s = 0; s <= n; s += 1) {
      const th = (s / n) * nuRad;
      nuArc.push(perifocalToInertial(rNu * Math.cos(th), rNu * Math.sin(th), {
        omegaBigDeg: O, iDeg: inc, omegaSmallDeg: w
      }));
    }
  }

  return { omegaBigArc, incArc, omegaSmallArc, nuArc };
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
