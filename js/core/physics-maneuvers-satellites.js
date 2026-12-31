/**
 * Celestial Mechanics Lab — Mode 4: Earth Satellites, Orbital Maneuvers (Δv) & Gravity Assist
 * Pure, deterministic, DOM-free ES Module.
 */

export const MU_EARTH_KM3_S2 = 398600.4418;
export const R_EARTH_EQ_KM = 6378.137;
export const R_EARTH_MEAN_KM = 6371.0;
export const SIDEREAL_DAY_SEC = 86164.0905;
export const OMEGA_EARTH_RAD_S = (2 * Math.PI) / SIDEREAL_DAY_SEC;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const GEO_RADIUS_KM = Math.pow(MU_EARTH_KM3_S2 / (OMEGA_EARTH_RAD_S * OMEGA_EARTH_RAD_S), 1 / 3); // 42164.17 km
export const GEO_ALTITUDE_KM = GEO_RADIUS_KM - R_EARTH_EQ_KM; // 35786.0 km

export const SATELLITE_PRESETS = Object.freeze({
  leo: {
    id: 'leo',
    nameTh: 'LEO (ISS)',
    altitudeKm: 400,
    ecc: 0.0,
    incDeg: 51.6,
    argPeriDeg: 0,
    descTh: 'วงโคจรต่ำรอบโลก สูง ~400 km คาบ ~92.6 นาที'
  },
  meo: {
    id: 'meo',
    nameTh: 'MEO (GPS)',
    altitudeKm: 20200,
    ecc: 0.0,
    incDeg: 55.0,
    argPeriDeg: 0,
    descTh: 'วงโคจรกลางสำหรับดาวเทียมนำทาง สูง ~20,200 km คาบ ~12 ชม.'
  },
  molniya: {
    id: 'molniya',
    nameTh: 'Molniya',
    altitudeKm: 600,
    ecc: 0.74,
    incDeg: 63.4,
    argPeriDeg: 270,
    descTh: 'วงโคจรรีมาก มุมเอียงวิกฤต 63.4° ค้างเหนือละติจูดสูงได้นาน'
  },
  geo: {
    id: 'geo',
    nameTh: 'ค้างฟ้า GEO',
    altitudeKm: 35786,
    ecc: 0.0,
    incDeg: 0.0,
    argPeriDeg: 0,
    descTh: 'สูง 35,786 km คาบเท่าวันดาราคติ 23 ชม. 56 นาที 4 วินาที (86,164 s)'
  }
});

export const GRAVITY_ASSIST_PLANETS = Object.freeze({
  venus: {
    id: 'venus',
    nameTh: 'ดาวศุกร์',
    rAu: 0.723,
    vPlanetKms: 35.02,
    muKm3S2: 324859,
    radiusKm: 6052,
    color: '#fde68a'
  },
  earth: {
    id: 'earth',
    nameTh: 'โลก',
    rAu: 1.0,
    vPlanetKms: 29.78,
    muKm3S2: 398600.4418,
    radiusKm: 6378.137,
    color: '#38bdf8'
  },
  mars: {
    id: 'mars',
    nameTh: 'ดาวอังคาร',
    rAu: 1.524,
    vPlanetKms: 24.07,
    muKm3S2: 42828.37,
    radiusKm: 3390,
    color: '#fb7185'
  },
  jupiter: {
    id: 'jupiter',
    nameTh: 'ดาวพฤหัสบดี',
    rAu: 5.203,
    vPlanetKms: 13.07,
    muKm3S2: 126686534,
    radiusKm: 69911,
    color: '#f59e0b'
  },
  saturn: {
    id: 'saturn',
    nameTh: 'ดาวเสาร์',
    rAu: 9.537,
    vPlanetKms: 9.68,
    muKm3S2: 37931187,
    radiusKm: 58232,
    color: '#fcd34d'
  }
});

/**
 * Solve satellite orbit & impulsive Δv / plane-change maneuver.
 */
export function solveSatelliteOrbit({
  presetId = 'leo',
  altitudeKm = 400,
  ecc = 0,
  incDeg = 28.5,
  argPeriDeg = 0,
  deltaVKms = 0,
  planeChangeDeg = 0
} = {}) {
  const hpKm = Math.max(180, Math.min(45000, Number(altitudeKm) || 400));
  const e = Math.max(0, Math.min(0.82, Number(ecc) || 0));
  const inc = Math.max(0, Math.min(98, Number(incDeg) || 0));
  const dv = Math.max(-2.5, Math.min(3.5, Number(deltaVKms) || 0));
  const diDeg = Math.max(0, Math.min(60, Number(planeChangeDeg) || 0));

  const rpKm = R_EARTH_EQ_KM + hpKm;
  const aKm = rpKm / (1 - e);
  const raKm = aKm * (1 + e);
  const periodSec = 2 * Math.PI * Math.sqrt((aKm * aKm * aKm) / MU_EARTH_KM3_S2);
  const periodHr = periodSec / 3600;
  const vPeriKms = Math.sqrt(MU_EARTH_KM3_S2 * (2 / rpKm - 1 / aKm));
  const vApoKms = Math.sqrt(MU_EARTH_KM3_S2 * (2 / raKm - 1 / aKm));
  const vCircKms = Math.sqrt(MU_EARTH_KM3_S2 / rpKm);

  // Post-burn orbit from impulsive burn dv at periapsis
  const vAfterKms = Math.max(0.5, vPeriKms + dv);
  const epsAfter = 0.5 * vAfterKms * vAfterKms - MU_EARTH_KM3_S2 / rpKm;
  const hAfter = rpKm * vAfterKms;
  const pAfter = (hAfter * hAfter) / MU_EARTH_KM3_S2;
  const eAfter = Math.sqrt(Math.max(0, 1 + (2 * epsAfter * hAfter * hAfter) / (MU_EARTH_KM3_S2 * MU_EARTH_KM3_S2)));
  const isPostBurnEscape = epsAfter >= 0 || eAfter >= 0.999;
  const aAfterKm = isPostBurnEscape ? Infinity : -MU_EARTH_KM3_S2 / (2 * epsAfter);
  const rpAfterKm = isPostBurnEscape ? rpKm : pAfter / (1 + eAfter);
  const raAfterKm = isPostBurnEscape ? Infinity : pAfter / Math.max(1e-6, 1 - eAfter);
  const hpAfterKm = rpAfterKm - R_EARTH_EQ_KM;
  const haAfterKm = Number.isFinite(raAfterKm) ? raAfterKm - R_EARTH_EQ_KM : Infinity;
  const isReentry = rpAfterKm <= R_EARTH_EQ_KM + 100;
  const isEarthImpact = rpAfterKm <= R_EARTH_EQ_KM;
  const postBurnBurnAtApoapsis = !isPostBurnEscape && Math.abs(raAfterKm - rpKm) < Math.abs(rpAfterKm - rpKm);

  // Pure plane-change and combined burn Δv formulas
  const diRad = diDeg * DEG2RAD;
  const dvPlaneOnlyKms = 2 * vPeriKms * Math.sin(diRad * 0.5);
  const dvCombinedKms = Math.sqrt(
    Math.max(0, vPeriKms * vPeriKms + vAfterKms * vAfterKms - 2 * vPeriKms * vAfterKms * Math.cos(diRad))
  );

  const isGeo = Math.abs(periodSec - SIDEREAL_DAY_SEC) < 1200 && e < 0.05 && inc <= 2.0;

  return {
    presetId,
    altitudeKm: hpKm,
    rpKm,
    raKm,
    aKm,
    e,
    incDeg: inc,
    argPeriDeg,
    periodSec,
    periodHr,
    vPeriKms,
    vApoKms,
    vCircKms,
    deltaVKms: dv,
    planeChangeDeg: diDeg,
    vAfterKms,
    epsAfter,
    eAfter,
    aAfterKm,
    rpAfterKm,
    raAfterKm,
    hpAfterKm,
    haAfterKm,
    isReentry,
    isEarthImpact,
    postBurnBurnAtApoapsis,
    dvPlaneOnlyKms,
    dvCombinedKms,
    isGeo,
    isPostBurnEscape
  };
}

/**
 * Compare Hohmann vs Bi-elliptic transfer Δv for a radius ratio r2/r1.
 * Threshold: Bi-elliptic becomes cheaper than Hohmann when r2/r1 > 11.94 (for large rb/r1).
 */
export function compareHohmannVsBiElliptic(r1Km, r2Km, rbRatio = 25, mu = MU_EARTH_KM3_S2) {
  const r1 = Math.max(1, Number(r1Km) || 6778);
  const r2 = Math.max(r1, Number(r2Km) || 42164);
  const ratio = r2 / r1;
  const rb = Math.max(r2, r1 * Math.max(ratio, Number(rbRatio) || 25));

  const v1 = Math.sqrt(mu / r1);
  const v2 = Math.sqrt(mu / r2);

  // Hohmann
  const aH = 0.5 * (r1 + r2);
  const dvH1 = Math.abs(Math.sqrt(mu * (2 / r1 - 1 / aH)) - v1);
  const dvH2 = Math.abs(v2 - Math.sqrt(mu * (2 / r2 - 1 / aH)));
  const dvHohmann = dvH1 + dvH2;

  // Bi-elliptic (r1 -> rb -> r2)
  const aB1 = 0.5 * (r1 + rb);
  const aB2 = 0.5 * (rb + r2);
  const dvB1 = Math.abs(Math.sqrt(mu * (2 / r1 - 1 / aB1)) - v1);
  const dvB2 = Math.abs(Math.sqrt(mu * (2 / rb - 1 / aB2)) - Math.sqrt(mu * (2 / rb - 1 / aB1)));
  const dvB3 = Math.abs(v2 - Math.sqrt(mu * (2 / r2 - 1 / aB2)));
  const dvBiElliptic = dvB1 + dvB2 + dvB3;

  return {
    ratio,
    dvHohmannKms: dvHohmann,
    dvBiEllipticKms: dvBiElliptic,
    biEllipticBetter: dvBiElliptic < dvHohmann,
    thresholdRatio: 11.94
  };
}

/**
 * Compute sub-satellite ground track (lat, lon) accounting for Earth's sidereal rotation.
 */
export function computeGroundTrack({
  aKm = 6778,
  e = 0,
  incDeg = 51.6,
  argPeriDeg = 0,
  lon0Deg = 100.5,
  orbits = 1.25,
  steps = 160
} = {}) {
  const a = Math.max(R_EARTH_EQ_KM + 150, aKm);
  const ecc = Math.max(0, Math.min(0.82, e));
  const iRad = incDeg * DEG2RAD;
  const wRad = argPeriDeg * DEG2RAD;
  const periodSec = 2 * Math.PI * Math.sqrt((a * a * a) / MU_EARTH_KM3_S2);
  const totalSec = orbits * periodSec;

  const pts = [];
  for (let k = 0; k <= steps; k += 1) {
    const tSec = (k / steps) * totalSec;
    const M = (2 * Math.PI * tSec) / periodSec;
    // Newton-Raphson E
    let E = M;
    for (let it = 0; it < 8; it += 1) {
      E -= (E - ecc * Math.sin(E) - M) / Math.max(1e-8, 1 - ecc * Math.cos(E));
    }
    const nu = 2 * Math.atan2(
      Math.sqrt(1 + ecc) * Math.sin(E * 0.5),
      Math.sqrt(1 - ecc) * Math.cos(E * 0.5)
    );
    const u = wRad + nu;
    const sinLat = Math.sin(iRad) * Math.sin(u);
    const latDeg = Math.asin(Math.max(-1, Math.min(1, sinLat))) * RAD2DEG;
    const lonOrbRad = Math.atan2(Math.cos(iRad) * Math.sin(u), Math.cos(u));
    const earthRotRad = OMEGA_EARTH_RAD_S * tSec;
    let lonDeg = lon0Deg + (lonOrbRad - earthRotRad) * RAD2DEG;
    lonDeg = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
    pts.push({ tSec, latDeg, lonDeg, frac: k / steps });
  }
  return pts;
}

/**
 * Exact Keplerian satellite state at elapsed time tSec, locking 3D/2D orbit & Ground Track in exact phase.
 */
export function evaluateSatelliteAtTime({
  aKm = 6778,
  e = 0,
  incDeg = 51.6,
  argPeriDeg = 0,
  elapsedSec = 0,
  lon0Deg = 100.5
} = {}) {
  const a = Math.max(R_EARTH_EQ_KM + 150, Number(aKm) || 6778);
  const ecc = Math.max(0, Math.min(0.82, Number(e) || 0));
  const iRad = incDeg * DEG2RAD;
  const wRad = argPeriDeg * DEG2RAD;
  const periodSec = 2 * Math.PI * Math.sqrt((a * a * a) / MU_EARTH_KM3_S2);
  const tSec = Math.max(0, Number(elapsedSec) || 0);
  const M = ((2 * Math.PI * tSec) / periodSec) % (2 * Math.PI);
  let E = M;
  for (let it = 0; it < 10; it += 1) {
    E -= (E - ecc * Math.sin(E) - M) / Math.max(1e-9, 1 - ecc * Math.cos(E));
  }
  const nuRad = 2 * Math.atan2(
    Math.sqrt(1 + ecc) * Math.sin(E * 0.5),
    Math.sqrt(1 - ecc) * Math.cos(E * 0.5)
  );
  const rKm = a * (1 - ecc * Math.cos(E));
  const u = wRad + nuRad;
  // ECI (Z = North pole, X = ascending node)
  const eciKm = {
    x: rKm * Math.cos(u),
    y: rKm * Math.cos(iRad) * Math.sin(u),
    z: rKm * Math.sin(iRad) * Math.sin(u)
  };
  const sinLat = Math.sin(iRad) * Math.sin(u);
  const latDeg = Math.asin(Math.max(-1, Math.min(1, sinLat))) * RAD2DEG;
  const lonOrbRad = Math.atan2(Math.cos(iRad) * Math.sin(u), Math.cos(u));
  const earthRotRad = OMEGA_EARTH_RAD_S * tSec;
  let lonDeg = lon0Deg + (lonOrbRad - earthRotRad) * RAD2DEG;
  lonDeg = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
  return { rKm, nuRad, latDeg, lonDeg, eciKm, earthRotRad, periodSec };
}

/**
 * Sample exact planetocentric hyperbola r(nu) = p / (1 + e*cos(nu)) rotated so incoming
 * asymptote velocity aligns with inAngRad and outgoing asymptote aligns with outAngRad.
 */
export function sampleGravityAssistHyperbola(ga, { steps = 100, maxRMult = 8.5 } = {}) {
  const e = Math.max(1.01, ga.eHyp);
  const rpR = Math.max(1.2, ga.rpPlanetRadii);
  const pR = rpR * (1 + e);
  const nuAsym = Math.acos(-1 / e);
  const nuMax = Math.min(nuAsym - 0.05, Math.acos(Math.max(-1, Math.min(1, (pR / maxRMult - 1) / e))));
  const isTrailing = ga.approachSide !== 'leading';
  const sign = isTrailing ? -1 : 1; // -1 bends incoming +100° CW toward +X (boost)
  const inAngRad = ga.inAngRad ?? (100 * DEG2RAD);
  const deltaRad = ga.deltaRad ?? (2 * Math.asin(Math.max(-1, Math.min(1, 1 / e))));
  const outAngRad = ga.outAngRad ?? (inAngRad + sign * deltaRad);

  // Midpoint bisector points opposite to periapsis direction so incoming velocity enters at inAngRad
  // In standard CCW (sign=+1) or CW (sign=-1) hyperbola, periapsis velocity is tangent along midAng:
  const midAng = 0.5 * (inAngRad + outAngRad);
  const periAngle = midAng - sign * Math.PI * 0.5;
  const cp = Math.cos(periAngle);
  const sp = Math.sin(periAngle);

  const toWorld = (px, py) => ({ xR: px * cp - py * sp, yR: px * sp + py * cp });
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const nu = -nuMax + (i / steps) * (2 * nuMax);
    const rR = pR / Math.max(1e-4, 1 + e * Math.cos(nu));
    // Flip local Y sign for CW vs CCW bend so outgoing velocity matches outAngRad
    const lx = rR * Math.cos(nu);
    const ly = sign * rR * Math.sin(nu);
    const w = toWorld(lx, ly);
    // Exact velocity tangent in local frame
    const dxdn = -Math.sin(nu);
    const dydn = sign * (e + Math.cos(nu));
    const wn = toWorld(dxdn, dydn);
    const vNorm = Math.hypot(wn.xR, wn.yR) || 1;
    points.push({
      nu,
      rR,
      xR: w.xR,
      yR: w.yR,
      vxUnit: wn.xR / vNorm,
      vyUnit: wn.yR / vNorm
    });
  }

  const pIdx = Math.floor(points.length * 0.5);
  const periPt = points[pIdx] || { xR: rpR * cp, yR: rpR * sp };
  const cIdx = Math.min(points.length - 1, Math.max(0, Math.round((ga.progress ?? 0.5) * (points.length - 1))));
  const craftAtProgress = points[cIdx] || periPt;

  const asymptoteIn = {
    ux: Math.cos(inAngRad),
    uy: Math.sin(inAngRad)
  };
  const asymptoteOut = {
    ux: Math.cos(outAngRad),
    uy: Math.sin(outAngRad)
  };
  const bRadii = ga.bKm / Math.max(1, ga.planet.radiusKm);

  return {
    points,
    periPt,
    craftAtProgress,
    asymptoteIn,
    asymptoteOut,
    bRadii,
    deltaRad,
    inAngRad,
    outAngRad
  };
}

/**
 * Gravity Assist (Slingshot) solver coupling planetocentric hyperbolic flyby
 * with heliocentric velocity triangle V_out = V_p + v_inf,out.
 * Note: Spacecraft is an OPEN subsystem exchanging energy & momentum with the planet.
 */
export function solveGravityAssist({
  planetId = 'jupiter',
  vInfInKms = 9.0,
  rpPlanetRadii = 2.8,
  approachSide = 'trailing', // 'trailing' = boost, 'leading' = brake
  progress = 0.5
} = {}) {
  const planet = GRAVITY_ASSIST_PLANETS[planetId] || GRAVITY_ASSIST_PLANETS.jupiter;
  const vInf = Math.max(2.0, Math.min(22.0, Number(vInfInKms) || 9.0));
  const rpMult = Math.max(1.25, Math.min(12.0, Number(rpPlanetRadii) || 2.8));
  const rpKm = rpMult * planet.radiusKm;

  const eHyp = 1 + (rpKm * vInf * vInf) / planet.muKm3S2;
  const deltaRad = 2 * Math.asin(Math.max(-1, Math.min(1, 1 / eHyp)));
  const deltaDeg = deltaRad * RAD2DEG;
  const vPeriKms = Math.sqrt(vInf * vInf + (2 * planet.muKm3S2) / rpKm);
  const bKm = (planet.muKm3S2 / (vInf * vInf)) * Math.sqrt(Math.max(0, eHyp * eHyp - 1));

  // Planet moves along +X (0 deg) at V_p.
  // Approach vector v_inf_in comes roughly perpendicular/slightly inward (angle 90 deg from +X)
  // Trailing side deflects v_inf toward +X (gain); leading side deflects toward -X (brake).
  const isTrailing = approachSide !== 'leading';
  const sign = isTrailing ? -1 : 1; // rotating from +90 deg by -delta moves toward 0 deg (+V_p)
  const inAngRad = 100 * DEG2RAD;
  const outAngRad = inAngRad + sign * deltaRad;

  const vInfInVec = { x: vInf * Math.cos(inAngRad), y: vInf * Math.sin(inAngRad) };
  const vInfOutVec = { x: vInf * Math.cos(outAngRad), y: vInf * Math.sin(outAngRad) };
  const vPlanetVec = { x: planet.vPlanetKms, y: 0 };

  const vHelioInVec = { x: vPlanetVec.x + vInfInVec.x, y: vPlanetVec.y + vInfInVec.y };
  const vHelioOutVec = { x: vPlanetVec.x + vInfOutVec.x, y: vPlanetVec.y + vInfOutVec.y };

  const vHelioInKms = Math.hypot(vHelioInVec.x, vHelioInVec.y);
  const vHelioOutKms = Math.hypot(vHelioOutVec.x, vHelioOutVec.y);
  const deltaVHelioKms = vHelioOutKms - vHelioInKms;

  // Approximate sun-escape speed at planet's distance: sqrt(2) * vPlanet
  const vSolarEscKms = Math.SQRT2 * planet.vPlanetKms;

  return {
    planet,
    vInfKms: vInf,
    rpPlanetRadii: rpMult,
    rpKm,
    eHyp,
    deltaRad,
    deltaDeg,
    inAngRad,
    outAngRad,
    vPeriKms,
    bKm,
    bRadii: bKm / Math.max(1, planet.radiusKm),
    approachSide: isTrailing ? 'trailing' : 'leading',
    modeLabelTh: isTrailing ? 'เฉียดด้านหลัง (เร่งความเร็ว)' : 'เฉียดด้านหน้า (เบรกลดความเร็ว)',
    vPlanetKms: planet.vPlanetKms,
    vPlanetVec,
    vInfInVec,
    vInfOutVec,
    vHelioInVec,
    vHelioOutVec,
    vHelioInKms,
    vHelioOutKms,
    deltaVHelioKms,
    vSolarEscKms,
    escapesSolarSystem: vHelioOutKms >= vSolarEscKms,
    progress: Math.max(0, Math.min(1, Number(progress) || 0))
  };
}
