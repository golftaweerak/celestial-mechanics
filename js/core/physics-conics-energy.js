/**
 * Celestial Mechanics Lab — Mode 1: Conic Sections, Effective Potential & Virial Theorem
 * Pure, deterministic, DOM-free ES Module.
 */

export const MU_EARTH_KM3_S2 = 398600.4418;
export const R_EARTH_KM = 6371.0;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const SQRT2 = Math.SQRT2;

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Natural 1:1 turntable drag:
 * dx > 0 decreases yawDeg so the front of the orbital scene rotates right.
 * dy > 0 tilts pitchDeg smoothly within [-80, 85] (overridable via opts).
 */
export function applyTurntableDrag(cam, dx, dy, opts = {}) {
  const minPitch = Number.isFinite(opts?.minPitch) ? opts.minPitch : -80;
  const maxPitch = Number.isFinite(opts?.maxPitch) ? opts.maxPitch : 85;
  const nextYaw = ((cam.yawDeg - dx * 0.35) % 360 + 360) % 360;
  const nextPitch = clamp(cam.pitchDeg + dy * 0.28, minPitch, maxPitch);
  return { yawDeg: nextYaw, pitchDeg: nextPitch };
}

/**
 * Solve Newton's cannonball / general conic section from launch radius, speed ratio, and flight-path angle.
 * @param {object} opts
 * @param {number} [opts.r0Re=1.15] Launch radius in Earth radii (R_E)
 * @param {number} [opts.eta=1.0] Speed ratio v0 / v_circ
 * @param {number} [opts.gammaDeg=0] Flight-path angle above local horizontal (deg)
 */
export function solveConicFromLaunch({ r0Re = 1.15, eta = 1.0, gammaDeg = 0 } = {}) {
  const r0R = clamp(Number(r0Re) || 1.15, 1.04, 4.0);
  const etaC = clamp(Number(eta) || 1.0, 0.2, 2.2);
  const gammaC = clamp(Number(gammaDeg) || 0, -45, 45);
  const gammaRad = gammaC * DEG2RAD;

  const r0Km = r0R * R_EARTH_KM;
  const vCircKms = Math.sqrt(MU_EARTH_KM3_S2 / r0Km);
  const vEscKms = SQRT2 * vCircKms;
  const v0Kms = etaC * vCircKms;

  const specEnergyKm2S2 = 0.5 * v0Kms * v0Kms - MU_EARTH_KM3_S2 / r0Km;
  const hKm2S = r0Km * v0Kms * Math.cos(gammaRad);
  const pKm = (hKm2S * hKm2S) / MU_EARTH_KM3_S2;
  const pRe = pKm / R_EARTH_KM;

  const eSq = Math.max(0, 1 + (2 * specEnergyKm2S2 * hKm2S * hKm2S) / (MU_EARTH_KM3_S2 * MU_EARTH_KM3_S2));
  const e = Math.sqrt(eSq);

  const isParabolic = Math.abs(e - 1) <= 0.003 || (Math.abs(etaC - SQRT2) < 0.0015 && Math.abs(gammaC) < 0.3);
  const aKm = isParabolic ? Infinity : -MU_EARTH_KM3_S2 / (2 * specEnergyKm2S2);
  const aRe = isParabolic ? Infinity : aKm / R_EARTH_KM;

  const rPeriKm = pKm / (1 + e);
  const rPeriRe = rPeriKm / R_EARTH_KM;
  const rApoKm = e < 0.9999 && !isParabolic ? pKm / Math.max(1e-6, 1 - e) : Infinity;
  const rApoRe = Number.isFinite(rApoKm) ? rApoKm / R_EARTH_KM : Infinity;

  // Initial true anomaly from conic equation r0 = p / (1 + e cos nu0)
  // Sign matches vr = v0 sin(gamma)
  let nu0Rad = 0;
  if (e > 1e-4) {
    const cosNu0 = clamp((pKm / r0Km - 1) / e, -1, 1);
    nu0Rad = Math.acos(cosNu0);
    if (gammaC < 0) nu0Rad = -nu0Rad;
  }

  let regime = 'elliptical';
  let regimeTh = 'วงรี';
  if (isParabolic) {
    regime = 'parabolic';
    regimeTh = 'พาราโบลา (หลุดพ้น)';
  } else if (e > 1) {
    regime = 'hyperbolic';
    regimeTh = 'ไฮเปอร์โบลา';
  } else if (rPeriRe < 1.0) {
    regime = 'suborbital-impact';
    regimeTh = 'ตกกระทบพื้นโลก';
  } else if (e < 0.015) {
    regime = 'circular';
    regimeTh = 'วงกลม';
  }

  const isImpact = rPeriRe < 1.0 && !isParabolic && e < 1;
  const isBound = e < 1 && !isParabolic;
  const isClosedBoundOrbit = isBound && rPeriRe >= 1.0;
  const virialApplies = isClosedBoundOrbit;
  const vInfKms = specEnergyKm2S2 > 0 ? Math.sqrt(2 * specEnergyKm2S2) : 0;
  const deflectionDeg = e > 1.0001 ? 2 * Math.asin(clamp(1 / e, -1, 1)) * RAD2DEG : 0;
  const impactParamKm = e > 1.0001 && Number.isFinite(aKm) ? Math.abs(aKm) * Math.sqrt(e * e - 1) : 0;
  const impactParamRe = impactParamKm / R_EARTH_KM;

  const periodSec = isClosedBoundOrbit && Number.isFinite(aKm) && aKm > 0
    ? 2 * Math.PI * Math.sqrt((aKm * aKm * aKm) / MU_EARTH_KM3_S2)
    : Infinity;
  const periodMin = Number.isFinite(periodSec) ? periodSec / 60 : Infinity;

  // Virial Theorem averages strictly for closed non-impacting orbits (<K> = -E, <U> = 2E, 2<K> + <U> = 0)
  const virialAvgK = virialApplies ? -specEnergyKm2S2 : null;
  const virialAvgU = virialApplies ? 2 * specEnergyKm2S2 : null;
  const virialResidual = virialApplies ? 2 * virialAvgK + virialAvgU : null;

  return {
    r0Re: r0R,
    r0Km,
    eta: etaC,
    gammaDeg: gammaC,
    vCircKms,
    vEscKms,
    v0Kms,
    specEnergyKm2S2,
    hKm2S,
    pKm,
    pRe,
    e,
    aKm,
    aRe,
    rPeriKm,
    rPeriRe,
    rApoKm,
    rApoRe,
    nu0Rad,
    regime,
    regimeTh,
    isImpact,
    isBound,
    isClosedBoundOrbit,
    virialApplies,
    vInfKms,
    deflectionDeg,
    impactParamKm,
    impactParamRe,
    periodSec,
    periodMin,
    virialAvgK,
    virialAvgU,
    virialResidual
  };
}

/**
 * Evaluate state on a solved conic at true anomaly offset dNu (rad) measured from launch.
 * Coordinates place launch point near the top (+Y axis) in the orbital plane for Newton's cannonball framing.
 */
export function evaluateConicAtTrueAnomaly(conic, nuRad) {
  const { pRe, e, nu0Rad, specEnergyKm2S2 } = conic;
  const denom = 1 + e * Math.cos(nuRad);
  if (denom <= 0.015) return null;
  const rRe = pRe / denom;
  const rKm = rRe * R_EARTH_KM;
  // Rotate so launch (nu0Rad) sits at angle +90 deg (+Y axis, top of Earth)
  const phi = nuRad - nu0Rad + Math.PI * 0.5;
  const xRe = rRe * Math.cos(phi);
  const yRe = rRe * Math.sin(phi);

  const vSq = Math.max(0, 2 * (specEnergyKm2S2 + MU_EARTH_KM3_S2 / rKm));
  const speedKms = Math.sqrt(vSq);

  // Velocity tangent in rotated orbital plane (CCW prograde for positive h)
  const vr = (MU_EARTH_KM3_S2 / Math.max(1e-6, conic.hKm2S)) * e * Math.sin(nuRad);
  const vt = (MU_EARTH_KM3_S2 / Math.max(1e-6, conic.hKm2S)) * (1 + e * Math.cos(nuRad));
  const vNorm = Math.hypot(vr, vt) || 1;
  const vx = (vr * Math.cos(phi) - vt * Math.sin(phi)) / vNorm;
  const vy = (vr * Math.sin(phi) + vt * Math.cos(phi)) / vNorm;

  return {
    nuRad,
    rRe,
    rKm,
    xRe,
    yRe,
    speedKms,
    keKm2S2: 0.5 * speedKms * speedKms,
    peKm2S2: -MU_EARTH_KM3_S2 / rKm,
    vxUnit: vx,
    vyUnit: vy
  };
}

/**
 * Sample ordered trajectory points along the solved conic from launch point.
 * Stops cleanly at Earth surface (r = 1.0 R_E) for suborbital impact or maxRe for open escapes.
 */
export function sampleConicTrajectory(conic, { steps = 180, maxRe = 7.5 } = {}) {
  const points = [];
  const { e, nu0Rad } = conic;
  const maxNu = e < 0.999 ? Math.PI * 2 : Math.acos(clamp(-1 / Math.max(e, 1.0001), -1, 1)) - 0.04;
  let impacted = false;

  for (let i = 0; i <= steps; i += 1) {
    const frac = i / steps;
    const nu = e < 0.999 ? nu0Rad + frac * Math.PI * 2 : nu0Rad + frac * Math.max(0.2, maxNu - nu0Rad);
    if (e >= 0.999 && Math.abs(nu) >= Math.abs(maxNu) + 0.001 && i > 0) break;

    const pt = evaluateConicAtTrueAnomaly(conic, nu);
    if (!pt) break;

    if (i > 1 && pt.rRe <= 1.0) {
      const prev = points[points.length - 1];
      if (prev && prev.rRe > 1.0) {
        const t = (prev.rRe - 1.0) / Math.max(1e-6, prev.rRe - pt.rRe);
        points.push({
          ...pt,
          rRe: 1.0,
          rKm: R_EARTH_KM,
          xRe: prev.xRe + (pt.xRe - prev.xRe) * t,
          yRe: prev.yRe + (pt.yRe - prev.yRe) * t
        });
      }
      impacted = true;
      break;
    }

    if (pt.rRe > maxRe) {
      const prev = points[points.length - 1];
      if (prev && prev.rRe < maxRe) {
        const t = (maxRe - prev.rRe) / Math.max(1e-6, pt.rRe - prev.rRe);
        points.push({
          ...pt,
          rRe: maxRe,
          rKm: maxRe * R_EARTH_KM,
          xRe: prev.xRe + (pt.xRe - prev.xRe) * t,
          yRe: prev.yRe + (pt.yRe - prev.yRe) * t
        });
      }
      break;
    }

    points.push(pt);
  }

  return { points, impacted };
}

/**
 * Evaluate gravitational effective potential U_eff(r) = -mu/r + h^2/(2r^2)
 */
export function solveEffectivePotential({ rRe, hKm2S, mu = MU_EARTH_KM3_S2 } = {}) {
  const rR = Math.max(0.25, Number(rRe) || 1.15);
  const rKm = rR * R_EARTH_KM;
  const h = Number(hKm2S) || 0;
  const gravKm2S2 = -mu / rKm;
  const centKm2S2 = (h * h) / (2 * rKm * rKm);
  const uEffKm2S2 = gravKm2S2 + centKm2S2;
  return { rRe: rR, rKm, gravKm2S2, centKm2S2, uEffKm2S2 };
}

/**
 * Sample U_eff(r) curve and compute circular minimum plus turning radii (r_p, r_a).
 */
export function sampleEffectivePotentialCurve({
  hKm2S,
  epsKm2S2,
  rMinRe = 0.65,
  rMaxRe = 5.5,
  steps = 160,
  mu = MU_EARTH_KM3_S2
} = {}) {
  const h = Math.max(1000, Number(hKm2S) || 50000);
  const rCircKm = (h * h) / mu;
  const rCircRe = rCircKm / R_EARTH_KM;
  const uMinKm2S2 = -(mu * mu) / (2 * h * h);

  const curve = [];
  for (let i = 0; i <= steps; i += 1) {
    const rRe = rMinRe + (i / steps) * (rMaxRe - rMinRe);
    curve.push(solveEffectivePotential({ rRe, hKm2S: h, mu }));
  }

  let rPeriRe = null;
  let rApoRe = null;
  if (Number.isFinite(epsKm2S2)) {
    const disc = mu * mu + 2 * epsKm2S2 * h * h;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      if (Math.abs(epsKm2S2) < 1e-6) {
        rPeriRe = ((h * h) / (2 * mu)) / R_EARTH_KM;
      } else if (epsKm2S2 < 0) {
        const r1 = (-mu + sq) / (2 * epsKm2S2);
        const r2 = (-mu - sq) / (2 * epsKm2S2);
        const lo = Math.min(r1, r2);
        const hi = Math.max(r1, r2);
        if (lo > 0) rPeriRe = lo / R_EARTH_KM;
        if (hi > 0) rApoRe = hi / R_EARTH_KM;
      } else {
        const r1 = (-mu + sq) / (2 * epsKm2S2);
        if (r1 > 0) rPeriRe = r1 / R_EARTH_KM;
      }
    }
  }

  return {
    curve,
    rCircRe,
    uMinKm2S2,
    rPeriRe,
    rApoRe
  };
}

/**
 * Advance along a sampled conic trajectory proportionally to physical time
 * (dt ∝ r² dν / h — Kepler's 2nd Law: faster near periapsis, slower near apoapsis).
 */
export function evaluateConicAtPhaseFrac(conic, points, frac = 0) {
  if (!points || !points.length) return null;
  if (points.length === 1) return { point: points[0], index: 0, timeFrac: 0 };
  const f = ((Number(frac) || 0) % 1 + 1) % 1;
  const cumT = [0];
  let totalT = 0;
  for (let i = 1; i < points.length; i += 1) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const ds = Math.hypot(p1.xRe - p0.xRe, p1.yRe - p0.yRe);
    const vMean = Math.max(0.1, 0.5 * (p0.speedKms + p1.speedKms));
    totalT += ds / vMean;
    cumT.push(totalT);
  }
  if (totalT <= 1e-9) return { point: points[0], index: 0, timeFrac: 0 };
  const targetT = f * totalT;
  let lo = 0;
  let hi = cumT.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumT[mid] <= targetT) lo = mid;
    else hi = mid;
  }
  const span = Math.max(1e-9, cumT[hi] - cumT[lo]);
  const alpha = clamp((targetT - cumT[lo]) / span, 0, 1);
  const a = points[lo];
  const b = points[hi];
  const vxRaw = a.vxUnit + (b.vxUnit - a.vxUnit) * alpha;
  const vyRaw = a.vyUnit + (b.vyUnit - a.vyUnit) * alpha;
  const vn = Math.hypot(vxRaw, vyRaw) || 1;
  const rRe = a.rRe + (b.rRe - a.rRe) * alpha;
  const speedKms = a.speedKms + (b.speedKms - a.speedKms) * alpha;
  return {
    index: lo,
    timeFrac: f,
    point: {
      nuRad: a.nuRad + (b.nuRad - a.nuRad) * alpha,
      rRe,
      rKm: rRe * R_EARTH_KM,
      xRe: a.xRe + (b.xRe - a.xRe) * alpha,
      yRe: a.yRe + (b.yRe - a.yRe) * alpha,
      speedKms,
      keKm2S2: 0.5 * speedKms * speedKms,
      peKm2S2: -MU_EARTH_KM3_S2 / Math.max(1, rRe * R_EARTH_KM),
      vxUnit: vxRaw / vn,
      vyUnit: vyRaw / vn
    }
  };
}

/**
 * Radial oscillation helper for Mode 1B effective potential well bead.
 */
export function computeRadialOscillationAtPhase(conic, phaseRad = 0) {
  const { e, pRe, rPeriRe, rApoRe } = conic;
  if (e < 0.999 && Number.isFinite(rApoRe)) {
    const nu = phaseRad;
    const rRe = clamp(pRe / Math.max(0.05, 1 + e * Math.cos(nu)), rPeriRe, rApoRe);
    const pot = solveEffectivePotential({ rRe, hKm2S: conic.hKm2S });
    const kKm2S2 = Math.max(0, conic.specEnergyKm2S2 - pot.uEffKm2S2);
    return { rRe, uEffKm2S2: pot.uEffKm2S2, kKm2S2, nuRad: nu };
  }
  const swing = 0.5 - 0.5 * Math.cos(phaseRad);
  const rRe = rPeriRe + swing * 3.6;
  const pot = solveEffectivePotential({ rRe, hKm2S: conic.hKm2S });
  const kKm2S2 = Math.max(0, conic.specEnergyKm2S2 - pot.uEffKm2S2);
  return { rRe, uEffKm2S2: pot.uEffKm2S2, kKm2S2, nuRad: phaseRad };
}
