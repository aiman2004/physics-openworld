import { registerProject } from './registry.js';

/**
 * General Relativistic Kerr Black Hole: Boyer–Lindquist Geodesics,
 * Relativistic Ray-Traced Shadow & Accretion Disk, and Effective Potential Lab
 *
 * Units: G = c = 1 (geometrized units; lengths in M, times in M).
 *
 * Numerical & Analytical Methods:
 * 1. Exact Kerr spacetime in Boyer–Lindquist coordinates (t, r, theta, phi) with
 *    mass M and dimensionless spin a_* = J / M^2 in [0, 0.998] (a = a_* M):
 *      Sigma = r^2 + a^2 cos^2(theta),   Delta = r^2 - 2 M r + a^2,
 *      A     = (r^2 + a^2)^2 - a^2 Delta sin^2(theta).
 * 2. 4th-Order Runge–Kutta (RK4) canonical Hamiltonian Kerr geodesic integrator
 *    for both null photons (mu = 0) and massive test particles (mu = 1),
 *    preserving Killing energy E = -p_t, axial angular momentum L_z = p_phi,
 *    Hamiltonian mass-shell H = (1/2) g^{ab} p_a p_b = -(1/2) mu^2, and
 *    Carter's fourth constant Q = p_theta^2 + cos^2(theta)[a^2(mu^2 - E^2) + L_z^2 / sin^2(theta)].
 * 3. Exact Bardeen–Press–Teukolsky (1972) prograde/retrograde ISCO r_ISCO(a_*),
 *    horizon r_+ = M + sqrt(M^2 - a^2), equatorial ergosphere r_E = 2M,
 *    circular photon-sphere radii r_ph^{+/-}, and shadow critical impact parameters b_c, b_+, b_-.
 * 4. Custom WebGL2 (#version 300 es) backward null-geodesic RK4 ray tracer in
 *    curved Kerr spacetime resolving the asymmetric D-shaped shadow, Novikov–Thorne
 *    Keplerian accretion disk truncated at r_ISCO(a_*), n = 1 Einstein photon sub-ring,
 *    exact relativistic Doppler beaming & gravitational redshift g = 1 / [u^t (1 - Omega_K lambda)],
 *    and gravitationally lensed celestial starfield.
 *
 * Headless Node.js safe: zero top-level 'three' or 'katex' imports.
 */

const TWO_PI = 2.0 * Math.PI;
const DEG_TO_RAD = Math.PI / 180.0;

export const KERR_PRESETS = ['capture', 'photon-sphere', 'zoom-whirl', 'slingshot'];

export const KERR_PRESET_INFO = {
  'capture': {
    id: 'capture',
    label: 'Capture',
    mu: 0.0,
    description: 'Sub-critical null photon (b < b_+) plunging across the ergosphere and captured at r_+.'
  },
  'photon-sphere': {
    id: 'photon-sphere',
    label: 'Photon Sphere Unstable Orbit',
    mu: 0.0,
    description: 'Near-critical photon (b ≈ b_+ + ε) whirling multiple revolutions on the unstable prograde photon sphere.'
  },
  'zoom-whirl': {
    id: 'zoom-whirl',
    label: 'Zoom-Whirl Precessing Orbit',
    mu: 1.0,
    description: 'Bound relativistic massive particle (μ = 1) whirling rapidly near the inner barrier before zooming to apoapsis.'
  },
  'slingshot': {
    id: 'slingshot',
    label: 'Gravitational Slingshot',
    mu: 0.0,
    description: 'Strong-field relativistic flyby undergoing >140° frame-dragged gravitational deflection.'
  }
};

const DEFAULT_PARAMS = {
  mass: 1.0,              // Black hole mass M (G = c = 1)
  spin: 0.90,             // Dimensionless Kerr spin a_* = J / M^2 in [0, 0.998]
  inclination: 78.0,      // Observer viewing inclination theta_0 in degrees [5, 175]
  diskTemp: 1.05,         // Normalized Novikov–Thorne accretion disk temperature scale [0.4, 2.0]
  dopplerBoost: 1.0,      // Relativistic Doppler beaming strength [0.0, 1.8]
  mu: 1.0,                // Geodesic rest mass: 0 = null photon, 1 = massive test particle
  impactParam: 3.42,      // Impact parameter b = L_z / E (in units of M when M=1)
  energy: 0.956,          // Specific Killing energy E = -p_t
  angularMomentum: 2.85,  // Axial Killing angular momentum L_z = p_phi
  carterQ: 0.0,           // Polar Carter constant seed Q_0 >= 0
  preset: 'zoom-whirl',   // Default preset: smooth 500+ step bound zoom-whirl orbit
  dt: 0.05                // Base affine-parameter RK4 step
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Computes exact analytical Kerr black hole radii and critical shadow parameters (G = c = 1).
 */
export function computeKerrMetrics(mass = 1.0, spin = 0.9, inclinationDeg = 78.0) {
  const M = Math.max(0.05, Number.isFinite(mass) ? mass : 1.0);
  const aStar = clamp(Number.isFinite(spin) ? spin : 0.0, 0.0, 0.998);
  const a = aStar * M;
  const incRad = clamp(Number.isFinite(inclinationDeg) ? inclinationDeg : 78.0, 1.0, 179.0) * DEG_TO_RAD;
  const cosInc = Math.cos(incRad);

  const rootHorizon = Math.sqrt(Math.max(0.0, M * M - a * a));
  const rPlus = M + rootHorizon;
  const rMinus = M - rootHorizon;

  // Equatorial ergosphere static limit (theta = pi/2 => g_tt = 0 => r_E = 2M)
  const rErgosphere = 2.0 * M;
  const rErgosphereAtTheta = M + Math.sqrt(Math.max(0.0, M * M - a * a * cosInc * cosInc));

  // Exact Bardeen–Press–Teukolsky (1972) ISCO radii
  const oneMinusA2 = Math.max(0.0, 1.0 - aStar * aStar);
  const z1 =
    1.0 +
    Math.cbrt(oneMinusA2) * (Math.cbrt(1.0 + aStar) + Math.cbrt(Math.max(0.0, 1.0 - aStar)));
  const z2 = Math.sqrt(3.0 * aStar * aStar + z1 * z1);
  const iscoRadicand = Math.max(0.0, (3.0 - z1) * (3.0 + z1 + 2.0 * z2));
  const iscoRoot = Math.sqrt(iscoRadicand);

  const rIscoPrograde = M * (3.0 + z2 - iscoRoot);
  const rIscoRetrograde = M * (3.0 + z2 + iscoRoot);

  // Equatorial circular photon-sphere radii (Bardeen 1973)
  const rPhotonPrograde = 2.0 * M * (1.0 + Math.cos((2.0 / 3.0) * Math.acos(clamp(-aStar, -1.0, 1.0))));
  const rPhotonRetrograde = 2.0 * M * (1.0 + Math.cos((2.0 / 3.0) * Math.acos(clamp(aStar, -1.0, 1.0))));

  // Exact equatorial critical impact parameters: b^2 - a^2 = 3 r_ph^2
  const bCriticalPrograde = Math.sqrt(3.0 * rPhotonPrograde * rPhotonPrograde + a * a);
  const bCriticalRetrograde = Math.sqrt(3.0 * rPhotonRetrograde * rPhotonRetrograde + a * a);
  // Equatorial shadow horizontal half-width (equals 3*sqrt(3)*M at a_* = 0)
  const bCritical = 0.5 * (bCriticalPrograde + bCriticalRetrograde);

  const omegaHorizon = a / Math.max(1e-12, 2.0 * M * rPlus);

  return {
    mass: M,
    spin: aStar,
    a,
    rPlus,
    rMinus,
    rErgosphere,
    rErgosphereAtTheta,
    rISCO: rIscoPrograde,
    rIscoPrograde,
    rIscoRetrograde,
    rPhotonPrograde,
    rPhotonRetrograde,
    bCritical,
    bCriticalPrograde,
    bCriticalRetrograde,
    omegaHorizon
  };
}

/**
 * Evaluates the exact Boyer–Lindquist radial effective potential V_eff(r)
 * (the future-directed turning-point energy E where R(r) = 0):
 *   V_eff(r) = [ 2 M a r L_z + sqrt( Delta * ( A (mu^2 r^2 + Q) + r^4 L_z^2 ) ) ] / A
 * where A = (r^2 + a^2)^2 - a^2 Delta.
 */
export function evaluateEffectivePotential(
  r,
  { mass = 1.0, spin = 0.9, lz = 2.85, mu = 1.0, q = 0.0 } = {}
) {
  const M = Math.max(0.05, Number.isFinite(mass) ? mass : 1.0);
  const aStar = clamp(Number.isFinite(spin) ? spin : 0.0, 0.0, 0.998);
  const a = aStar * M;
  const rSafe = Math.max(1e-4, Number.isFinite(r) ? r : 2.0 * M);
  const Lz = Number.isFinite(lz) ? lz : 0.0;
  const muVal = Number.isFinite(mu) ? mu : 1.0;
  const Q = Math.max(0.0, Number.isFinite(q) ? q : 0.0);

  const r2 = rSafe * rSafe;
  const a2 = a * a;
  const deltaRaw = r2 - 2.0 * M * rSafe + a2;
  const delta = Math.max(0.0, deltaRaw);
  const r2pa2 = r2 + a2;
  const A = Math.max(1e-12, r2pa2 * r2pa2 - a2 * deltaRaw);

  const inner = delta * (A * (muVal * muVal * r2 + Q) + r2 * r2 * Lz * Lz);
  return (2.0 * M * a * rSafe * Lz + Math.sqrt(Math.max(0.0, inner))) / A;
}

/**
 * Solves for exact bound Zoom-Whirl orbital invariants (E, L_z) with turning points
 * at periapsis r1 (just outside the inner relativistic barrier) and apoapsis r2.
 */
function solveZoomWhirlOrbitParams(M, aStar) {
  const metrics = computeKerrMetrics(M, aStar, 90.0);
  // Place periapsis between r_ph^+ and r_ISCO so particle whirls strongly near the inner peak!
  // At a_* = 0: r_ISCO = 6M, r_ibco = 4M => r1 = 4.65M gives dramatic multi-radian whirl.
  // At a_* = 0.998: r_ISCO = 1.237M, r_ph^+ = 1.074M => r1 sits safely outside inner barrier.
  const r1 = 0.56 * metrics.rIscoPrograde + 0.44 * metrics.rPhotonPrograde;
  const r2 = 15.5 * M;

  // Bisect L_z > L_ISCO so V_eff(r1; L_z) === V_eff(r2; L_z) and the peak inside r1 exceeds E
  let lo = 1.2 * M;
  let hi = 5.2 * M;

  const diffAt = (lzTest) => {
    const v1 = evaluateEffectivePotential(r1, { mass: M, spin: aStar, lz: lzTest, mu: 1.0, q: 0.0 });
    const v2 = evaluateEffectivePotential(r2, { mass: M, spin: aStar, lz: lzTest, mu: 1.0, q: 0.0 });
    return v1 - v2;
  };

  // Ensure bracket where diffAt(lo) < 0 (inner barrier collapsed) and diffAt(hi) > 0 (centrifugal barrier high)
  while (diffAt(lo) > 0.0 && lo > 0.2 * M) lo *= 0.7;
  while (diffAt(hi) < 0.0 && hi < 20.0 * M) hi *= 1.4;

  for (let iter = 0; iter < 42; iter++) {
    const mid = 0.5 * (lo + hi);
    if (diffAt(mid) < 0.0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const lz = 0.5 * (lo + hi);
  const energy = evaluateEffectivePotential(r2, { mass: M, spin: aStar, lz, mu: 1.0, q: 0.0 });
  return { r1, r2, energy, lz };
}

export function createSimulation(customParams = {}) {
  const params = { ...DEFAULT_PARAMS, ...(customParams || {}) };
  const userOverrodeOrbit =
    customParams &&
    (Object.prototype.hasOwnProperty.call(customParams, 'energy') ||
      Object.prototype.hasOwnProperty.call(customParams, 'angularMomentum') ||
      Object.prototype.hasOwnProperty.call(customParams, 'impactParam'));

  // Geodesic canonical state: (t, r, theta, phi, pr, ptheta) with Killing E0, Lz0
  let coordT = 0.0;
  let simAffine = 0.0;
  let r = 14.0;
  let theta = 0.5 * Math.PI;
  let phi = 0.0;
  let pr = 0.0;
  let ptheta = 0.0;

  let E0 = 0.956;
  let Lz0 = 2.85;
  let Q0 = 0.0;
  let muVal = 1.0;

  let measuredE = 0.956;
  let measuredLz = 2.85;
  let measuredQ = 0.0;
  let energyDrift = 0.0;
  let carterDrift = 0.0;
  let captured = false;

  const MAX_TRAIL = 900;
  const trailX = new Float64Array(MAX_TRAIL);
  const trailY = new Float64Array(MAX_TRAIL);
  const trailR = new Float64Array(MAX_TRAIL);
  let trailStart = 0;
  let trailCount = 0;

  function clearTrail() {
    trailStart = 0;
    trailCount = 0;
  }

  function pushTrailPoint(rad, ang) {
    const idx = (trailStart + trailCount) % MAX_TRAIL;
    if (trailCount === MAX_TRAIL) {
      trailStart = (trailStart + 1) % MAX_TRAIL;
    } else {
      trailCount++;
    }
    trailX[idx] = rad * Math.cos(ang);
    trailY[idx] = rad * Math.sin(ang);
    trailR[idx] = rad;
  }

  function getTrail() {
    const out = new Float64Array(trailCount * 3);
    for (let i = 0; i < trailCount; i++) {
      const idx = (trailStart + i) % MAX_TRAIL;
      out[i * 3] = trailX[idx];
      out[i * 3 + 1] = trailY[idx];
      out[i * 3 + 2] = trailR[idx];
    }
    return out;
  }

  /**
   * Computes exact ADM Hamiltonian energy E and radial/polar Carter constant Q
   * directly from current canonical coordinates (r, theta, pr, ptheta) to monitor RK4 conservation.
   */
  function updateInvariants(isInitial = false) {
    const M = Math.max(0.05, params.mass);
    const aStar = clamp(params.spin, 0.0, 0.998);
    const a = aStar * M;

    const sinTh = Math.sin(theta);
    const cosTh = Math.cos(theta);
    const sinSq = Math.max(1e-10, sinTh * sinTh);
    const r2 = r * r;
    const a2 = a * a;
    const sigma = r2 + a2 * cosTh * cosTh;
    const delta = Math.max(1e-10, r2 - 2.0 * M * r + a2);
    const r2pa2 = r2 + a2;
    const A = Math.max(1e-12, r2pa2 * r2pa2 - a2 * delta * sinSq);

    const alphaSq = (sigma * delta) / A;
    const omega = (2.0 * M * a * r) / A;
    const gPhiPhi = (A * sinSq) / sigma;

    const kineticSpatial =
      muVal * muVal +
      (delta / sigma) * pr * pr +
      (1.0 / sigma) * ptheta * ptheta +
      (Lz0 * Lz0) / Math.max(1e-12, gPhiPhi);

    measuredE = omega * Lz0 + Math.sqrt(Math.max(0.0, alphaSq * kineticSpatial));
    measuredLz = Lz0;

    const qTheta =
      ptheta * ptheta +
      cosTh * cosTh * (a2 * (muVal * muVal - measuredE * measuredE) + (Lz0 * Lz0) / sinSq);
    const P = (r2 + a2) * measuredE - a * Lz0;
    const qRadial =
      (P * P) / delta -
      muVal * muVal * r2 -
      (Lz0 - a * measuredE) * (Lz0 - a * measuredE) -
      delta * pr * pr;

    // On equatorial orbits qTheta === 0 identically while qRadial tracks radial RK4 error directly
    measuredQ = Math.abs(cosTh) < 1e-7 && Math.abs(ptheta) < 1e-7 ? qRadial : 0.5 * (qTheta + qRadial);

    if (isInitial) {
      E0 = measuredE;
      Q0 = measuredQ;
      energyDrift = 0.0;
      carterDrift = 0.0;
    } else if (!captured) {
      energyDrift = Math.abs(measuredE - E0);
      carterDrift = Math.abs(measuredQ - Q0);
    }
  }

  /**
   * Evaluates Hamilton's geodesic equations d/d(sigma) for H = F / (2 Sigma)
   * with p_t = -E0, p_phi = Lz0. Smoothly passes through all radial & polar turning points!
   */
  function geodesicRHS(rIn, thIn, prIn, pthIn, out) {
    const M = Math.max(0.05, params.mass);
    const a = clamp(params.spin, 0.0, 0.998) * M;
    const pt = -E0;
    const pphi = Lz0;

    const sinTh = Math.sin(thIn);
    const cosTh = Math.cos(thIn);
    const sgnSin = sinTh >= 0.0 ? 1.0 : -1.0;
    const safeSin = sgnSin * Math.max(Math.abs(sinTh), 1e-4);
    const sinSq = safeSin * safeSin;
    const sinCube = safeSin * sinSq;

    const r2 = rIn * rIn;
    const a2 = a * a;
    const sigma = r2 + a2 * cosTh * cosTh;
    const invSigma = 1.0 / sigma;
    const delta = Math.max(1e-8, r2 - 2.0 * M * rIn + a2);
    const invDelta = 1.0 / delta;

    // P = (r^2 + a^2) p_t + a p_phi
    const P = (r2 + a2) * pt + a * pphi;
    const F =
      -(P * P) * invDelta +
      delta * prIn * prIn +
      pthIn * pthIn +
      (pphi * pphi) / sinSq +
      2.0 * a * pt * pphi +
      a2 * sinSq * pt * pt;
    const fOverSigma = F * invSigma;

    out.dt = invSigma * (-(r2 + a2) * P * invDelta + a * (pphi + a * sinSq * pt));
    out.dr = delta * invSigma * prIn;
    out.dtheta = invSigma * pthIn;
    out.dphi = invSigma * (-a * P * invDelta + pphi / sinSq + a * pt);
    out.dpr =
      invSigma *
      (2.0 * rIn * pt * P * invDelta -
        (rIn - M) * P * P * invDelta * invDelta -
        (rIn - M) * prIn * prIn +
        rIn * fOverSigma);
    out.dptheta =
      cosTh * invSigma * ((pphi * pphi) / sinCube - a2 * safeSin * (pt * pt + fOverSigma));
  }

  const k1 = { dt: 0, dr: 0, dtheta: 0, dphi: 0, dpr: 0, dptheta: 0 };
  const k2 = { dt: 0, dr: 0, dtheta: 0, dphi: 0, dpr: 0, dptheta: 0 };
  const k3 = { dt: 0, dr: 0, dtheta: 0, dphi: 0, dpr: 0, dptheta: 0 };
  const k4 = { dt: 0, dr: 0, dtheta: 0, dphi: 0, dpr: 0, dptheta: 0 };

  function rk4Substep(h, horizonStopRadius) {
    if (captured) return;

    if (r <= horizonStopRadius && pr <= 0.0) {
      r = horizonStopRadius;
      pr = 0.0;
      captured = true;
      return;
    }

    geodesicRHS(r, theta, pr, ptheta, k1);

    const r2s = Math.max(horizonStopRadius * 0.992, r + 0.5 * h * k1.dr);
    const th2s = theta + 0.5 * h * k1.dtheta;
    const pr2s = pr + 0.5 * h * k1.dpr;
    const pth2s = ptheta + 0.5 * h * k1.dptheta;
    geodesicRHS(r2s, th2s, pr2s, pth2s, k2);

    const r3s = Math.max(horizonStopRadius * 0.992, r + 0.5 * h * k2.dr);
    const th3s = theta + 0.5 * h * k2.dtheta;
    const pr3s = pr + 0.5 * h * k2.dpr;
    const pth3s = ptheta + 0.5 * h * k2.dptheta;
    geodesicRHS(r3s, th3s, pr3s, pth3s, k3);

    const r4s = Math.max(horizonStopRadius * 0.992, r + h * k3.dr);
    const th4s = theta + h * k3.dtheta;
    const pr4s = pr + h * k3.dpr;
    const pth4s = ptheta + h * k3.dptheta;
    geodesicRHS(r4s, th4s, pr4s, pth4s, k4);

    const h6 = h / 6.0;
    const nextR = r + h6 * (k1.dr + 2.0 * k2.dr + 2.0 * k3.dr + k4.dr);
    const nextT = coordT + h6 * (k1.dt + 2.0 * k2.dt + 2.0 * k3.dt + k4.dt);
    const nextTh = theta + h6 * (k1.dtheta + 2.0 * k2.dtheta + 2.0 * k3.dtheta + k4.dtheta);
    const nextPhi = phi + h6 * (k1.dphi + 2.0 * k2.dphi + 2.0 * k3.dphi + k4.dphi);
    const nextPr = pr + h6 * (k1.dpr + 2.0 * k2.dpr + 2.0 * k3.dpr + k4.dpr);
    const nextPth = ptheta + h6 * (k1.dptheta + 2.0 * k2.dptheta + 2.0 * k3.dptheta + k4.dptheta);

    simAffine += h;
    coordT = nextT;
    theta = clamp(nextTh, 0.02, Math.PI - 0.02);
    phi = nextPhi;
    ptheta = nextPth;

    if (nextR <= horizonStopRadius) {
      r = horizonStopRadius;
      pr = 0.0;
      captured = true;
    } else {
      r = nextR;
      pr = nextPr;
    }
  }

  /**
   * Initializes canonical momenta (pr, ptheta) on the exact mass shell H = -mu^2 / 2
   * at (r, theta = pi/2) heading inward (pr <= 0).
   */
  function initializeStateAtRadius(rStart, phiStart, energyIn, lzIn, muIn, qIn, inward = true) {
    const M = Math.max(0.05, params.mass);
    const aStar = clamp(params.spin, 0.0, 0.998);
    const a = aStar * M;
    const metrics = computeKerrMetrics(M, aStar, params.inclination);

    coordT = 0.0;
    simAffine = 0.0;
    captured = false;

    r = Math.max(metrics.rPlus + 0.08 * M, rStart);
    theta = 0.5 * Math.PI;
    phi = phiStart;
    muVal = muIn >= 0.5 ? 1.0 : 0.0;
    E0 = Math.max(1e-4, energyIn);
    Lz0 = lzIn;
    const qSeed = Math.max(0.0, qIn);
    ptheta = Math.sqrt(qSeed);

    const r2 = r * r;
    const a2 = a * a;
    const delta = Math.max(1e-6, r2 - 2.0 * M * r + a2);
    const P = (r2 + a2) * E0 - a * Lz0;
    let Rval = P * P - delta * (muVal * muVal * r2 + (Lz0 - a * E0) * (Lz0 - a * E0) + qSeed);

    // If user picked E0 slightly below V_eff(rStart), lift E0 cleanly onto V_eff(rStart) so pr stays real!
    if (Rval < 0.0) {
      E0 = evaluateEffectivePotential(r, { mass: M, spin: aStar, lz: Lz0, mu: muVal, q: qSeed }) + 1e-6;
      const P2 = (r2 + a2) * E0 - a * Lz0;
      Rval = Math.max(0.0, P2 * P2 - delta * (muVal * muVal * r2 + (Lz0 - a * E0) * (Lz0 - a * E0) + qSeed));
    }

    const absPr = Math.sqrt(Math.max(0.0, Rval)) / delta;
    pr = inward ? -absPr : absPr;

    params.mu = muVal;
    params.energy = E0;
    params.angularMomentum = Lz0;
    params.impactParam = Lz0 / Math.max(1e-6, E0);
    params.carterQ = qSeed;

    clearTrail();
    pushTrailPoint(r, phi);
    updateInvariants(true);
  }

  function applyPresetParameters(presetName) {
    const M = Math.max(0.05, params.mass);
    const aStar = clamp(params.spin, 0.0, 0.998);
    const metrics = computeKerrMetrics(M, aStar, params.inclination);
    const mode = KERR_PRESETS.includes(presetName) ? presetName : 'zoom-whirl';
    params.preset = mode;

    if (mode === 'capture') {
      // Sub-critical photon plunging across ergosphere to event horizon r_+
      const E = 1.0;
      const b = 0.68 * metrics.bCriticalPrograde;
      initializeStateAtRadius(14.5 * M, 2.75, E, b * E, 0.0, 0.0, true);
    } else if (mode === 'photon-sphere') {
      // Hair-thin super-critical photon spiraling onto unstable r_ph^+ for multiple whirls before escaping
      const E = 1.0;
      const b = metrics.bCriticalPrograde * (1.0 + 1.6e-4);
      initializeStateAtRadius(13.5 * M, 2.85, E, b * E, 0.0, 0.0, true);
    } else if (mode === 'slingshot') {
      // Strong-field photon gravitational slingshot (~150°-210° relativistic deflection)
      const E = 1.0;
      const b = metrics.bCriticalPrograde * 1.14;
      initializeStateAtRadius(16.0 * M, 2.92, E, b * E, 0.0, 0.0, true);
    } else {
      // 'zoom-whirl': Exact bound massive test particle oscillating between inner whirl & outer apoapsis
      const zw = solveZoomWhirlOrbitParams(M, aStar);
      const rInit = 0.82 * zw.r2 + 0.18 * zw.r1;
      initializeStateAtRadius(rInit, 0.35, zw.energy, zw.lz, 1.0, 0.0, true);
    }
  }

  function reset() {
    if (userOverrodeOrbit && params.preset === 'custom') {
      const M = Math.max(0.05, params.mass);
      initializeStateAtRadius(
        13.5 * M,
        2.7,
        params.energy,
        params.angularMomentum,
        params.mu,
        params.carterQ,
        true
      );
    } else {
      applyPresetParameters(params.preset);
    }
  }

  function loadPreset(presetName) {
    if (typeof presetName !== 'string') return;
    const key = presetName.trim().toLowerCase();
    if (!KERR_PRESETS.includes(key)) return;
    applyPresetParameters(key);
  }

  let stepCounter = 0;

  function step(dt) {
    const M = Math.max(0.05, params.mass);
    const aStar = clamp(params.spin, 0.0, 0.998);
    const metrics = computeKerrMetrics(M, aStar, params.inclination);
    const horizonStopRadius = metrics.rPlus + 0.025 * M;

    if (captured) {
      updateInvariants(false);
      return;
    }

    // Gentle outer boundary guard for unbound rays after far escape so r never grows unboundedly
    if (r > 180.0 * M && pr > 0.0) {
      updateInvariants(false);
      return;
    }

    const baseDt = clamp(Number.isFinite(dt) && dt > 0.0 ? dt : params.dt, 0.001, 0.25);
    // Scale affine step so massive particles (v ~ 0.25c) and null photons (v = c) both advance smoothly
    const scaledDt = muVal >= 0.5 ? baseDt * 3.2 : baseDt * 0.55;

    // Adaptive RK4 substepping near the black hole for ~1e-10 invariant conservation!
    const radialGap = Math.max(0.08 * M, r - metrics.rPlus);
    const maxSafeH = Math.min(0.04 * M, 0.032 * radialGap);
    const nSub = clamp(Math.ceil(scaledDt / maxSafeH), 2, 48);
    const h = scaledDt / nSub;

    for (let s = 0; s < nSub; s++) {
      rk4Substep(h, horizonStopRadius);
      if (captured) break;
    }

    stepCounter++;
    if (stepCounter % 1 === 0) {
      pushTrailPoint(r, phi);
    }
    updateInvariants(false);
  }

  function setParam(key, value) {
    if (key === 'preset' && typeof value === 'string') {
      loadPreset(value);
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;

    if (key === 'mass') {
      params.mass = clamp(num, 0.2, 5.0);
      if (params.preset !== 'custom') applyPresetParameters(params.preset);
      else reset();
    } else if (key === 'spin') {
      params.spin = clamp(num, 0.0, 0.998);
      if (params.preset !== 'custom') applyPresetParameters(params.preset);
      else reset();
    } else if (key === 'inclination') {
      params.inclination = clamp(num, 5.0, 175.0);
    } else if (key === 'diskTemp') {
      params.diskTemp = clamp(num, 0.3, 2.5);
    } else if (key === 'dopplerBoost') {
      params.dopplerBoost = clamp(num, 0.0, 2.0);
    } else if (key === 'mu') {
      params.mu = num >= 0.5 ? 1.0 : 0.0;
      params.preset = 'custom';
      const M = Math.max(0.05, params.mass);
      const defaultE = params.mu >= 0.5 ? 0.968 : 1.0;
      initializeStateAtRadius(14.0 * M, 2.75, defaultE, params.angularMomentum, params.mu, params.carterQ, true);
    } else if (key === 'impactParam') {
      const b = clamp(num, -14.0, 14.0);
      params.impactParam = b;
      params.preset = 'custom';
      const E = params.mu >= 0.5 ? Math.max(0.9, params.energy) : 1.0;
      const lz = b * E;
      const M = Math.max(0.05, params.mass);
      initializeStateAtRadius(14.5 * M, 2.8, E, lz, params.mu, params.carterQ, true);
    } else if (key === 'energy') {
      params.energy = clamp(num, 0.75, 2.0);
      params.preset = 'custom';
      const M = Math.max(0.05, params.mass);
      initializeStateAtRadius(14.0 * M, 2.75, params.energy, params.angularMomentum, params.mu, params.carterQ, true);
    } else if (key === 'angularMomentum') {
      params.angularMomentum = clamp(num, -14.0, 14.0);
      params.preset = 'custom';
      const M = Math.max(0.05, params.mass);
      initializeStateAtRadius(14.0 * M, 2.75, params.energy, params.angularMomentum, params.mu, params.carterQ, true);
    } else if (key === 'carterQ') {
      params.carterQ = clamp(num, 0.0, 16.0);
      params.preset = 'custom';
      const M = Math.max(0.05, params.mass);
      initializeStateAtRadius(14.0 * M, 2.75, params.energy, params.angularMomentum, params.mu, params.carterQ, true);
    } else {
      params[key] = num;
    }
  }

  function evaluateVeff(rQuery) {
    return evaluateEffectivePotential(rQuery, {
      mass: params.mass,
      spin: params.spin,
      lz: Lz0,
      mu: muVal,
      q: Math.max(0.0, Q0)
    });
  }

  function getTelemetry() {
    const m = computeKerrMetrics(params.mass, params.spin, params.inclination);
    const vEffHere = evaluateVeff(r);
    return {
      time: simAffine,
      coordTime: coordT,
      mass: m.mass,
      spin: m.spin,
      a: m.a,
      inclination: params.inclination,
      rPlus: m.rPlus,
      rMinus: m.rMinus,
      rErgosphere: m.rErgosphere,
      rE: m.rErgosphere,
      rISCO: m.rISCO,
      rIscoRetrograde: m.rIscoRetrograde,
      rPhotonPrograde: m.rPhotonPrograde,
      rPhotonRetrograde: m.rPhotonRetrograde,
      bCritical: m.bCritical,
      bc: m.bCritical,
      bCriticalPrograde: m.bCriticalPrograde,
      bCriticalRetrograde: m.bCriticalRetrograde,
      r: r,
      theta: theta,
      phi: phi,
      pr: pr,
      ptheta: ptheta,
      mu: muVal,
      impactParam: Lz0 / Math.max(1e-8, measuredE),
      energy: measuredE,
      E: measuredE,
      angularMomentum: measuredLz,
      Lz: measuredLz,
      carterConstant: measuredQ,
      Q: measuredQ,
      energyDrift: energyDrift,
      carterDrift: carterDrift,
      effectivePotential: vEffHere,
      captured: captured ? 1 : 0
    };
  }

  function getState() {
    return {
      time: simAffine,
      coordTime: coordT,
      r,
      theta,
      phi,
      x: r * Math.sin(theta) * Math.cos(phi),
      y: r * Math.sin(theta) * Math.sin(phi),
      z: r * Math.cos(theta),
      pr,
      ptheta,
      mu: muVal,
      energy: measuredE,
      angularMomentum: measuredLz,
      carterConstant: measuredQ,
      captured: captured ? 1 : 0
    };
  }

  if (userOverrodeOrbit) {
    params.preset = 'custom';
    initializeStateAtRadius(
      14.0 * Math.max(0.05, params.mass),
      2.75,
      params.energy,
      params.angularMomentum,
      params.mu,
      params.carterQ,
      true
    );
  } else {
    applyPresetParameters(params.preset);
  }

  return {
    step,
    reset,
    loadPreset,
    getTelemetry,
    getState,
    getTrail,
    evaluateVeff,
    setParam,
    params
  };
}

/**
 * Builds the 3D Kinetic Relativistic Kerr Black Hole World Landmark:
 *  (a) Pitch-black event horizon core + cyan/amber Fresnel photon-ring rim,
 *  (b) Tilted differentially rotating accretion disk with relativistic Doppler brightness asymmetry,
 *  (c) Twin collimated polar Blandford–Znajek relativistic jets along the tilted spin axis,
 *  (d) Warped Flamm-paraboloid spacetime embedding funnel & curved metric grid at the base.
 */
export function createWorldLandmark(THREE) {
  const group = new THREE.Group();

  const setPos = (obj, x, y, z) => {
    if (obj && obj.position) {
      if (typeof obj.position.set === 'function') obj.position.set(x, y, z);
      else {
        obj.position.x = x;
        obj.position.y = y;
        obj.position.z = z;
      }
    }
  };
  const setRot = (obj, x, y, z) => {
    if (obj && obj.rotation) {
      if (typeof obj.rotation.set === 'function') obj.rotation.set(x, y, z);
      else {
        obj.rotation.x = x;
        obj.rotation.y = y;
        obj.rotation.z = z;
      }
    }
  };

  // ---------------------------------------------------------------------------
  // (d) Warped Spacetime Embedding Funnel (Flamm's Paraboloid) at base y = 0.05..3.9
  // ---------------------------------------------------------------------------
  const funnelGroup = new THREE.Group();
  group.add(funnelGroup);

  if (THREE.BufferGeometry && THREE.Float32BufferAttribute) {
    const RAD_RINGS = 16;
    const ANG_SEGS = 48;
    const rMin = 0.48;
    const rMax = 4.95;

    // Flamm paraboloid height: deep throat near rMin curving smoothly outward to flat rim
    const flammY = (rad) => {
      const u = Math.max(0.0, (rad - rMin) / (rMax - rMin));
      return 0.15 + 3.15 * (1.0 - Math.sqrt(u)) * -1.0 + 3.35;
    };
    // Invert so rim sits around y = 3.1 and throat plunges down to y = 0.2 at the base!
    const funnelHeight = (rad) => {
      const u = clamp((rad - rMin) / (rMax - rMin), 0.0, 1.0);
      return 0.18 + 2.95 * Math.pow(u, 0.42);
    };
    void flammY;

    // Translucent dark obsidian Flamm funnel surface
    const triPos = [];
    for (let ir = 0; ir < RAD_RINGS; ir++) {
      const r0 = rMin + (rMax - rMin) * (ir / RAD_RINGS);
      const r1 = rMin + (rMax - rMin) * ((ir + 1) / RAD_RINGS);
      const y0 = funnelHeight(r0);
      const y1 = funnelHeight(r1);

      for (let ia = 0; ia < ANG_SEGS; ia++) {
        const a0 = (ia / ANG_SEGS) * TWO_PI;
        const a1 = ((ia + 1) / ANG_SEGS) * TWO_PI;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);

        triPos.push(
          r0 * c0, y0, r0 * s0,
          r1 * c0, y1, r1 * s0,
          r1 * c1, y1, r1 * s1,
          r0 * c0, y0, r0 * s0,
          r1 * c1, y1, r1 * s1,
          r0 * c1, y0, r0 * s1
        );
      }
    }
    const surfGeom = new THREE.BufferGeometry();
    surfGeom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(triPos), 3));
    surfGeom.computeVertexNormals?.();

    const surfMat = new THREE.MeshBasicMaterial({
      color: 0x060a16,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide
    });
    if (THREE.Mesh) {
      funnelGroup.add(new THREE.Mesh(surfGeom, surfMat));
    }

    // Glowing curved Boyer–Lindquist metric coordinate grid lines (frame-dragged meridians + parallels)
    const linePos = [];
    for (let ir = 1; ir <= 7; ir++) {
      const rr = rMin + (rMax - rMin) * Math.pow(ir / 7, 1.15);
      const yy = funnelHeight(rr) + 0.025;
      for (let ia = 0; ia < ANG_SEGS; ia++) {
        const a0 = (ia / ANG_SEGS) * TWO_PI;
        const a1 = ((ia + 1) / ANG_SEGS) * TWO_PI;
        linePos.push(
          rr * Math.cos(a0), yy, rr * Math.sin(a0),
          rr * Math.cos(a1), yy, rr * Math.sin(a1)
        );
      }
    }
    const MERIDIANS = 16;
    for (let im = 0; im < MERIDIANS; im++) {
      const basePhi = (im / MERIDIANS) * TWO_PI;
      for (let ir = 0; ir < RAD_RINGS; ir++) {
        const r0 = rMin + (rMax - rMin) * (ir / RAD_RINGS);
        const r1 = rMin + (rMax - rMin) * ((ir + 1) / RAD_RINGS);
        // Kerr frame-dragging twist stronger near throat!
        const twist0 = basePhi + 0.85 / (r0 + 0.35);
        const twist1 = basePhi + 0.85 / (r1 + 0.35);
        linePos.push(
          r0 * Math.cos(twist0), funnelHeight(r0) + 0.03, r0 * Math.sin(twist0),
          r1 * Math.cos(twist1), funnelHeight(r1) + 0.03, r1 * Math.sin(twist1)
        );
      }
    }
    const gridGeom = new THREE.BufferGeometry();
    gridGeom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(linePos), 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending
    });
    if (THREE.LineSegments) {
      funnelGroup.add(new THREE.LineSegments(gridGeom, gridMat));
    }
  }

  // ---------------------------------------------------------------------------
  // Suspended Tilted Kerr Black Hole System at y = 7.2
  // ---------------------------------------------------------------------------
  const bhPivot = new THREE.Group();
  setPos(bhPivot, 0, 7.2, 0);
  // 24-degree spin-axis tilt for dramatic 3D silhouette
  setRot(bhPivot, 0.38, 0.0, -0.26);
  group.add(bhPivot);

  // (a) Pitch-black Event Horizon Core + Cyan/Amber Photon-Ring Fresnel Rim
  if (THREE.SphereGeometry && THREE.Mesh) {
    const horizonMat = new THREE.MeshBasicMaterial({ color: 0x010206 });
    const horizonMesh = new THREE.Mesh(new THREE.SphereGeometry(1.18, 36, 36), horizonMat);
    bhPivot.add(horizonMesh);

    const fresnelUniforms = {
      uTime: { value: 0.0 }
    };
    const fresnelMat = THREE.ShaderMaterial
      ? new THREE.ShaderMaterial({
          uniforms: fresnelUniforms,
          vertexShader: `
            varying vec3 vNormalW;
            varying vec3 vPosW;
            varying vec3 vLocalPos;
            void main() {
              vLocalPos = position;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vPosW = wp.xyz;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            varying vec3 vNormalW;
            varying vec3 vPosW;
            varying vec3 vLocalPos;
            void main() {
              vec3 V = normalize(cameraPosition - vPosW);
              float ndotv = abs(dot(normalize(vNormalW), V));
              float rim = pow(clamp(1.0 - ndotv, 1e-5, 1.0), 3.4);
              // Asymmetric prograde cyan vs receding amber photon-ring tint
              float dopplerSide = clamp(0.5 - 0.5 * normalize(vLocalPos.xz + vec2(1e-4)).x, 0.0, 1.0);
              vec3 cyanCol = vec3(0.22, 0.82, 1.0);
              vec3 amberCol = vec3(1.0, 0.58, 0.14);
              vec3 col = mix(amberCol, cyanCol, dopplerSide) * (1.25 + 0.2 * sin(uTime * 3.0));
              gl_FragColor = vec4(col * rim * 1.65, rim * 0.92);
            }
          `,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      : new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 });

    const rimShell = new THREE.Mesh(new THREE.SphereGeometry(1.30, 36, 36), fresnelMat);
    bhPivot.add(rimShell);
    group.userData.fresnelUniforms = fresnelUniforms;
  }

  // Secondary vertical lensed Einstein photon ring wrapping over/under the horizon
  let photonHalo = null;
  if (THREE.TorusGeometry && THREE.Mesh) {
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    photonHalo = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.032, 16, 72), haloMat);
    bhPivot.add(photonHalo);
  }

  // (b) Tilted Differentially Rotating Accretion Disk with Relativistic Doppler Asymmetry
  const diskUniforms = { uTime: { value: 0.0 } };
  if (THREE.RingGeometry && THREE.Mesh) {
    const diskGeom = new THREE.RingGeometry(1.62, 4.75, 96, 24);
    diskGeom.rotateX(-0.5 * Math.PI);

    const diskMat = THREE.ShaderMaterial
      ? new THREE.ShaderMaterial({
          uniforms: diskUniforms,
          vertexShader: `
            varying vec3 vLocal;
            varying vec3 vWorld;
            void main() {
              vLocal = position;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorld = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            varying vec3 vLocal;
            varying vec3 vWorld;
            void main() {
              float r = length(vLocal.xz);
              float phi = atan(vLocal.z, vLocal.x);

              // Keplerian differential angular velocity Omega(r) ~ r^(-3/2)
              float omega = 5.4 / pow(max(r, 1.2), 1.5);
              float spiral1 = 0.5 + 0.5 * sin(3.0 * (phi - omega * uTime) + 5.5 * log(max(r, 1.0)));
              float spiral2 = 0.5 + 0.5 * cos(7.0 * (phi - omega * uTime * 1.15) - 3.8 * r);
              float turb = 0.58 + 0.28 * spiral1 + 0.18 * spiral2;

              // Novikov-Thorne radial profile peaking outside ISCO (r_in = 1.62)
              float uIn = clamp((r - 1.62) / 0.42, 0.0, 1.0);
              float uOut = 1.0 - smoothstep(3.4, 4.75, r);
              float radialFlux = uIn * uOut * pow(1.85 / max(r, 1.62), 1.35);

              // Relativistic Doppler beaming relative to observer line of sight!
              vec3 viewDir = normalize(cameraPosition - vWorld);
              // Prograde tangential velocity in local XZ plane: (-sin(phi), 0, cos(phi))
              vec3 velLocal = vec3(-sin(phi), 0.0, cos(phi));
              // Approximate world tangential velocity & beta = sqrt(M / r)
              float beta = clamp(0.68 / sqrt(max(r, 1.5)), 0.12, 0.56);
              float cosPsi = dot(normalize(vec3(velLocal.x, 0.0, velLocal.z)), normalize(vec3(viewDir.x, 0.0, viewDir.z) + vec3(1e-5)));
              float gamma = inversesqrt(max(1.0 - beta * beta, 0.15));
              float dopplerG = 1.0 / max(gamma * (1.0 - beta * cosPsi), 0.12);
              float beam = clamp(pow(max(dopplerG, 1e-3), 2.6), 0.22, 2.85);

              vec3 recedingAmber = vec3(0.92, 0.28, 0.06);
              vec3 midGold = vec3(1.0, 0.76, 0.34);
              vec3 approachingCyan = vec3(0.35, 0.88, 1.0);
              vec3 hotCore = vec3(0.92, 0.98, 1.0);

              float shiftT = clamp((dopplerG - 0.68) / 0.78, 0.0, 1.0);
              vec3 col = mix(recedingAmber, midGold, smoothstep(0.0, 0.5, shiftT));
              col = mix(col, approachingCyan, smoothstep(0.45, 0.88, shiftT));
              col = mix(col, hotCore, smoothstep(0.82, 1.0, shiftT) * (1.0 - smoothstep(1.62, 2.5, r)));

              float intensity = radialFlux * turb * beam;
              float alpha = clamp(radialFlux * (0.55 + 0.42 * turb) * clamp(beam, 0.45, 1.5), 0.0, 0.96);
              gl_FragColor = vec4(col * intensity * 1.45, alpha);
            }
          `,
          side: THREE.DoubleSide,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      : new THREE.MeshBasicMaterial({
          color: 0xf97316,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.75
        });

    const diskMesh = new THREE.Mesh(diskGeom, diskMat);
    bhPivot.add(diskMesh);
  }

  // Differentially rotating discrete Keplerian plasma ringlets for crisp kinetic motion even without custom shaders
  const keplerRings = [];
  if (THREE.TorusGeometry && THREE.Mesh) {
    const radii = [1.82, 2.48, 3.25, 4.05];
    const colors = [0x7dd3fc, 0x38bdf8, 0xfbbf24, 0xf97316];
    for (let i = 0; i < radii.length; i++) {
      const rRing = radii[i];
      const ringHolder = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({
        color: colors[i],
        transparent: true,
        opacity: 0.46 - i * 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      // Partial arcs (4.8 rad) so differential rotation is visibly unmistakable!
      const torus = new THREE.Mesh(new THREE.TorusGeometry(rRing, 0.025, 10, 48, 4.6), ringMat);
      setRot(torus, 0.5 * Math.PI, 0, 0);
      ringHolder.add(torus);
      bhPivot.add(ringHolder);
      keplerRings.push({
        holder: ringHolder,
        omega: 3.8 / Math.pow(rRing, 1.5),
        phase: i * 1.55
      });
    }
  }

  // (c) Twin Collimated Polar Relativistic Jets along the Tilted Spin Axis (+/- Y of bhPivot)
  const jetKnots = [];
  if (THREE.CylinderGeometry && THREE.Mesh) {
    const jetOuterMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const jetCoreMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    for (const dir of [1, -1]) {
      const jetLen = dir > 0 ? 5.6 : 4.2;
      const outerCone = new THREE.Mesh(
        new THREE.CylinderGeometry(dir > 0 ? 0.58 : 0.09, dir > 0 ? 0.09 : 0.48, jetLen, 20, 1, true),
        jetOuterMat
      );
      setPos(outerCone, 0, dir * (1.22 + 0.5 * jetLen), 0);
      bhPivot.add(outerCone);

      const coreSpine = new THREE.Mesh(
        new THREE.CylinderGeometry(dir > 0 ? 0.16 : 0.04, dir > 0 ? 0.04 : 0.14, jetLen * 0.95, 14, 1, true),
        jetCoreMat
      );
      setPos(coreSpine, 0, dir * (1.2 + 0.475 * jetLen), 0);
      bhPivot.add(coreSpine);

      if (THREE.SphereGeometry) {
        for (let k = 0; k < 3; k++) {
          const knotMat = new THREE.MeshBasicMaterial({
            color: k % 2 === 0 ? 0x7dd3fc : 0xfde68a,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          });
          const knot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), knotMat);
          bhPivot.add(knot);
          jetKnots.push({
            mesh: knot,
            dir,
            maxDist: jetLen,
            speed: 1.55,
            offset: k / 3.0 + (dir < 0 ? 0.17 : 0.0)
          });
        }
      }
    }
  }

  if (THREE.PointLight) {
    const cyanLight = new THREE.PointLight(0x38bdf8, 2.0, 18);
    setPos(cyanLight, -1.8, 7.2, 0.8);
    group.add(cyanLight);

    const amberLight = new THREE.PointLight(0xf97316, 1.8, 18);
    setPos(amberLight, 1.8, 7.2, -0.8);
    group.add(amberLight);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    diskUniforms.uTime.value = t;
    if (group.userData.fresnelUniforms) {
      group.userData.fresnelUniforms.uTime.value = t;
    }

    // Subtle Lense–Thirring precession of the tilted Kerr black hole assembly
    setRot(bhPivot, 0.38 + 0.04 * Math.sin(t * 0.4), t * 0.14, -0.26 + 0.04 * Math.cos(t * 0.4));

    if (photonHalo) {
      setRot(photonHalo, 0.15 * Math.sin(t * 0.9), t * 0.85, 0.12 * Math.cos(t * 0.7));
    }

    // Differential Keplerian rotation: inner rings orbit much faster than outer rings
    for (let i = 0; i < keplerRings.length; i++) {
      const kr = keplerRings[i];
      setRot(kr.holder, 0, kr.phase + t * kr.omega, 0);
    }

    // Superluminal-style relativistic jet plasmoid knots streaming outward along both poles
    for (let i = 0; i < jetKnots.length; i++) {
      const jk = jetKnots[i];
      const u = ((t * jk.speed * 0.35 + jk.offset) % 1.0 + 1.0) % 1.0;
      const yDist = 1.25 + u * jk.maxDist;
      const helixR = 0.06 + 0.16 * u;
      const helixAng = t * 5.2 + u * 8.0;
      setPos(
        jk.mesh,
        helixR * Math.cos(helixAng),
        jk.dir * yDist,
        helixR * Math.sin(helixAng)
      );
      const s = (1.0 - 0.55 * u) * (0.85 + 0.25 * Math.sin(t * 7.0 + i));
      if (jk.mesh.scale && typeof jk.mesh.scale.setScalar === 'function') {
        jk.mesh.scale.setScalar(s);
      }
    }

    // Gentle frame-dragging rotation of base Flamm embedding funnel
    setRot(funnelGroup, 0, t * 0.18, 0);
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

// =============================================================================
// WebGL2 (#version 300 es) Backward Null-Geodesic Kerr Ray-Tracing Shaders
// =============================================================================

const KERR_RAYTRACE_VERT_GLSL = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const KERR_RAYTRACE_FRAG_GLSL = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uMass;
uniform float uSpin;
uniform float uInclination;
uniform float uAzimuth;
uniform float uCamDist;
uniform float uDiskTemp;
uniform float uDopplerBoost;
uniform float uShowGuides;

// Deterministic celestial starfield & Milky Way dust hash
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

vec3 sampleLensedStarfield(vec3 dir) {
  vec3 d = normalize(dir);

  // Deep cosmic background + tilted galactic nebula plane
  vec3 galNormal = normalize(vec3(0.24, 0.88, -0.41));
  float galLat = dot(d, galNormal);
  float band = exp(-galLat * galLat * 18.0);

  // Smooth procedural nebula modulation
  float n1 = 0.5 + 0.5 * sin(d.x * 5.3 + d.z * 4.1) * cos(d.y * 6.2 - d.x * 3.4);
  float n2 = 0.5 + 0.5 * cos(d.z * 11.7 - d.y * 8.3 + 1.2);
  vec3 bg = vec3(0.012, 0.016, 0.032);
  bg += vec3(0.032, 0.058, 0.115) * band * (0.55 + 0.65 * n1);
  bg += vec3(0.065, 0.035, 0.085) * band * n2 * 0.55;

  // Two octaves of crisp point stars (visibly stretched into Einstein arcs near shadow!)
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 58.0 : 118.0;
    vec3 gridP = d * scale;
    vec3 cell = floor(gridP);
    vec3 f = fract(gridP) - 0.5;
    vec3 rnd = hash33(cell + float(layer) * 19.7);
    float prob = layer == 0 ? 0.90 : 0.945;
    if (rnd.x > prob) {
      vec3 starOffset = (rnd - 0.5) * 0.62;
      float distSq = dot(f - starOffset, f - starOffset);
      float sharpness = layer == 0 ? 52.0 : 85.0;
      float brightness = exp(-distSq * sharpness) * smoothstep(prob, 1.0, rnd.x) * (layer == 0 ? 2.4 : 1.5);
      vec3 starTint = mix(vec3(1.0, 0.78, 0.58), vec3(0.68, 0.86, 1.0), rnd.y);
      bg += starTint * brightness;
    }
  }
  return bg;
}

// Planck-inspired relativistic blackbody spectrum: deep crimson -> amber -> solar white -> Cherenkov cyan-blue
vec3 blackbodySpectrum(float tempNorm) {
  float t = clamp(tempNorm, 0.05, 3.6);
  vec3 coldRed = vec3(0.55, 0.07, 0.02);
  vec3 warmAmber = vec3(0.98, 0.44, 0.08);
  vec3 goldWhite = vec3(1.0, 0.88, 0.62);
  vec3 pureWhite = vec3(0.96, 0.98, 1.0);
  vec3 blueShiftCyan = vec3(0.38, 0.82, 1.0);

  vec3 c = mix(coldRed, warmAmber, smoothstep(0.08, 0.55, t));
  c = mix(c, goldWhite, smoothstep(0.50, 1.05, t));
  c = mix(c, pureWhite, smoothstep(0.98, 1.55, t));
  c = mix(c, blueShiftCyan, smoothstep(1.45, 2.55, t));
  return c;
}

// Exact Bardeen-Press-Teukolsky prograde ISCO in shader
float computeProgradeISCO(float M, float aStar) {
  float oneMinusA2 = max(1e-9, 1.0 - aStar * aStar);
  float z1 = 1.0 + pow(oneMinusA2, 1.0 / 3.0) * (pow(1.0 + aStar, 1.0 / 3.0) + pow(max(1e-9, 1.0 - aStar), 1.0 / 3.0));
  float z2 = sqrt(3.0 * aStar * aStar + z1 * z1);
  float rad = max(0.0, (3.0 - z1) * (3.0 + z1 + 2.0 * z2));
  return M * (3.0 + z2 - sqrt(rad));
}

// Evaluates Hamilton's equations d/d(sigma) for null geodesic (mu = 0, p_t = -1, p_phi = Lz)
// using a coordinate-singularity-free S^2 unit-vector + tangent-momentum (u, piVec) representation
// so rays crossing near or directly over the spin poles (theta = 0, pi) never suffer 1/sin(theta) seams.
void kerrNullRHS_S2(
  vec2 radSt,
  vec3 u,
  vec3 piVec,
  float M,
  float a,
  float Lz,
  out vec2 dRad,
  out vec3 du,
  out vec3 dpiVec
) {
  float r = radSt.x;
  float pr = radSt.y;
  float uz = clamp(u.z, -1.0, 1.0);

  float r2 = r * r;
  float a2 = a * a;
  float sigma = r2 + a2 * uz * uz;
  float invSigma = 1.0 / max(sigma, 1e-6);
  float delta = max(r2 - 2.0 * M * r + a2, 1e-5);
  float invDelta = 1.0 / delta;

  float piSq = dot(piVec, piVec);
  float sinSq = max(0.0, 1.0 - uz * uz);

  // With p_t = -1, P = -(r^2 + a^2) + a * Lz
  float P = -(r2 + a2) + a * Lz;
  float F = -(P * P) * invDelta + delta * pr * pr + piSq - 2.0 * a * Lz + a2 * sinSq;
  float fOverSigma = F * invSigma;

  float dr = delta * invSigma * pr;
  float dpr = invSigma * (
    -2.0 * r * P * invDelta
    - (r - M) * P * P * invDelta * invDelta
    - (r - M) * pr * pr
    + r * fOverSigma
  );
  dRad = vec2(dr, dpr);

  // Frame-dragging angular rate omega_FD = (-a * P / Delta - a) / Sigma
  float omegaFD = invSigma * (-a * P * invDelta - a);
  du = invSigma * piVec + omegaFD * vec3(-u.y, u.x, 0.0);

  vec3 zMinusUzU = vec3(-uz * u.x, -uz * u.y, 1.0 - uz * uz);
  dpiVec = -(piSq * invSigma) * u
           + omegaFD * vec3(-piVec.y, piVec.x, 0.0)
           + (a2 * uz * invSigma * (1.0 + fOverSigma)) * zMinusUzU;
}

// Evaluates glowing thin Novikov-Thorne Keplerian accretion disk emission at equatorial hit (rHit, phiHit)
void shadeAccretionDisk(
  float rHit,
  float phiHit,
  float M,
  float a,
  float rISCO,
  float lambda,
  int hitOrder,
  inout vec3 accumCol,
  inout float transmittance
) {
  float rDiskOut = 16.2 * M;
  if (rHit < rISCO || rHit > rDiskOut) return;

  // Exact prograde Kerr Keplerian angular velocity Omega_K = sqrt(M) / (r^(3/2) + a * sqrt(M))
  float sqrtM = sqrt(M);
  float r32 = pow(max(rHit, 1e-4), 1.5);
  float omegaK = sqrtM / (r32 + a * sqrtM);

  // Exact 4-velocity time component u^t of prograde circular Kerr orbit (BPT 1972 Eq. 2.14)
  float denomUtSq = max(1.0 - (3.0 * M) / rHit + 2.0 * a * sqrtM / r32, 0.04);
  float ut = (1.0 + a * sqrtM / r32) / sqrt(denomUtSq);

  // Exact relativistic frequency shift (Doppler beaming + gravitational redshift):
  //   g = nu_obs / nu_emit = 1 / [ u^t * (1 - Omega_K * lambda) ]
  float gRaw = 1.0 / max(ut * (1.0 - omegaK * lambda), 0.12);
  float gFactor = mix(1.0 / max(ut, 1.0), gRaw, clamp(uDopplerBoost, 0.0, 2.0));

  // Novikov-Thorne radial emission vanishing smoothly right at r = rISCO
  float xRatio = clamp(rISCO / max(rHit, 1e-4), 1e-4, 1.0);
  float ntFlux = pow(xRatio, 2.15) * (1.0 - sqrt(xRatio)) * 4.6;
  float innerSoft = smoothstep(rISCO, rISCO + 0.16 * M, rHit);
  float outerFade = 1.0 - smoothstep(11.5 * M, rDiskOut, rHit);

  // Differential Keplerian shear spiral MRI filaments
  float shearPhase = phiHit - omegaK * uTime * 2.8;
  float spiralA = 0.5 + 0.5 * sin(3.0 * shearPhase + 6.8 * log(rHit / M));
  float spiralB = 0.5 + 0.5 * cos(8.0 * shearPhase - 4.2 * (rHit / M));
  float rings = 0.5 + 0.5 * sin(14.0 * sqrt(rHit / M) + 1.5 * sin(2.0 * shearPhase));
  float textureMod = 0.54 + 0.24 * spiralA + 0.14 * spiralB + 0.12 * rings;

  // Relativistic Liouville intensity beaming I_obs = g^4 I_emit
  float beamIntensity = pow(clamp(gFactor, 0.18, 2.8), 3.35);
  float tempObserved = uDiskTemp * pow(max(ntFlux, 0.02), 0.28) * pow(clamp(gFactor, 0.3, 2.5), 0.92) * 1.55;
  vec3 diskCol = blackbodySpectrum(tempObserved);

  // Subtle boost for n >= 1 Einstein photon sub-ring so secondary/tertiary rings gleam crisply
  float subRingGain = hitOrder == 0 ? 1.0 : (hitOrder == 1 ? 1.38 : 1.6);
  float emissive = ntFlux * innerSoft * outerFade * textureMod * beamIntensity * subRingGain * 2.25;
  float alpha = clamp(innerSoft * outerFade * (0.48 + 0.44 * textureMod) * clamp(ntFlux * 1.9 + 0.22, 0.0, 1.0), 0.0, 0.93);

  accumCol += transmittance * diskCol * emissive;
  transmittance *= (1.0 - alpha);
}

void main() {
  float M = max(0.1, uMass);
  float aStar = clamp(uSpin, 0.0, 0.998);
  float a = aStar * M;

  float rPlus = M + sqrt(max(0.0, M * M - a * a));
  float rISCO = computeProgradeISCO(M, aStar);

  // Normalized screen coordinates: u > 0 is screen RIGHT, u < 0 is screen LEFT (approaching prograde side!), v > 0 is UP
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float tanHalfFov = 0.36; // Crisp observatory telephoto framing (~39.6 deg vertical FOV)
  float scrU = ndc.x * aspect * tanHalfFov;
  float scrV = ndc.y * tanHalfFov;

  // Observer at (rObs, theta0, phi0) in exact ZAMO orthonormal tetrad
  float rObs = max(12.0 * M, uCamDist * M);
  float th0 = clamp(uInclination, 0.08, 3.0615);
  float phi0 = uAzimuth;

  float sinTh0 = sin(th0);
  float cosTh0 = cos(th0);
  float cosPhi0 = cos(phi0);
  float sinPhi0 = sin(phi0);
  float rObs2 = rObs * rObs;
  float a2 = a * a;
  float sigma0 = rObs2 + a2 * cosTh0 * cosTh0;
  float delta0 = max(rObs2 - 2.0 * M * rObs + a2, 1e-4);
  float A0 = (rObs2 + a2) * (rObs2 + a2) - a2 * delta0 * sinTh0 * sinTh0;

  float alpha0 = sqrt((sigma0 * delta0) / A0);
  float omega0 = (2.0 * M * a * rObs) / A0;
  float sqrtAOverSigma0 = sqrt(A0 / sigma0);

  // Physical forward photon arriving at camera moves along (+e_r - scrU * e_phi + scrV * e_theta):
  // -> Left screen (scrU < 0) gives n_phi > 0 => Lz > 0 (prograde: flattened D-shadow AND Doppler blueshift!)
  vec3 nLocal = normalize(vec3(1.0, scrV, -scrU));
  float nr = nLocal.x;
  float nth = nLocal.y;
  float nphi = nLocal.z;

  float prInit = nr * sqrt(sigma0 / delta0);
  float pthInit = nth * sqrt(sigma0);
  float pphiOverSinInit = nphi * sqrtAOverSigma0;
  float pphiInit = pphiOverSinInit * sinTh0;
  float energyObs = alpha0 + omega0 * pphiInit;

  // Normalize covariant 4-momentum by E = energyObs so p_t = -1.0 and Lz = lambda = p_phi / E
  float invE = 1.0 / max(energyObs, 1e-6);
  vec2 radState = vec2(rObs, prInit * invE);
  float Lz = pphiInit * invE;

  // Unit-sphere S^2 position uVec and tangent angular momentum piVec (singularity-free across poles!)
  vec3 uVec = vec3(sinTh0 * cosPhi0, sinTh0 * sinPhi0, cosTh0);
  vec3 eTh0 = vec3(cosTh0 * cosPhi0, cosTh0 * sinPhi0, -sinTh0);
  vec3 ePhi0 = vec3(-sinPhi0, cosPhi0, 0.0);
  vec3 piVec = (pthInit * invE) * eTh0 + (pphiOverSinInit * invE) * ePhi0;

  vec3 accumCol = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;
  int diskCrossings = 0;

  vec3 prevU = uVec;
  float prevR = radState.x;

  float horizonCaptureR = rPlus * 1.016;
  float rEscape = max(34.0 * M, rObs * 1.18);

  // Backward RK4 geodesic integration (d_sigma = -h < 0) through curved Kerr spacetime
  const int MAX_STEPS = 128;
  for (int stepIdx = 0; stepIdx < MAX_STEPS; stepIdx++) {
    float rCurr = radState.x;
    if (rCurr <= horizonCaptureR) {
      captured = true;
      break;
    }
    // Note: backward ray moves outward toward infinity when radState.y (pr) < 0!
    if (stepIdx > 4 && rCurr > rEscape && radState.y < 0.0) {
      break;
    }
    if (transmittance < 0.015) {
      break;
    }

    // Smooth adaptive radial & angular step sizing: fast in flat region, ultra-fine near photon sphere & poles
    float gap = max(0.03 * M, rCurr - 0.95 * rPlus);
    float h = clamp(0.135 * gap, 0.024 * M, 1.35 * M);
    if (rCurr > 10.0 * M) {
      h = min(2.2 * M, 0.15 * rCurr);
    }
    float angRate = (length(piVec) + 2.0 * a) / max(rCurr * rCurr, 0.5 * M * M);
    h = min(h, 0.18 / max(angRate, 1e-4));

    vec2 dr1, dr2, dr3, dr4;
    vec3 du1, du2, du3, du4;
    vec3 dp1, dp2, dp3, dp4;

    kerrNullRHS_S2(radState, uVec, piVec, M, a, Lz, dr1, du1, dp1);
    vec2 kr1 = -h * dr1;
    vec3 ku1 = -h * du1;
    vec3 kp1 = -h * dp1;

    vec2 rSt2 = radState + 0.5 * kr1;
    rSt2.x = max(rPlus * 1.004, rSt2.x);
    kerrNullRHS_S2(rSt2, uVec + 0.5 * ku1, piVec + 0.5 * kp1, M, a, Lz, dr2, du2, dp2);
    vec2 kr2 = -h * dr2;
    vec3 ku2 = -h * du2;
    vec3 kp2 = -h * dp2;

    vec2 rSt3 = radState + 0.5 * kr2;
    rSt3.x = max(rPlus * 1.004, rSt3.x);
    kerrNullRHS_S2(rSt3, uVec + 0.5 * ku2, piVec + 0.5 * kp2, M, a, Lz, dr3, du3, dp3);
    vec2 kr3 = -h * dr3;
    vec3 ku3 = -h * du3;
    vec3 kp3 = -h * dp3;

    vec2 rSt4 = radState + kr3;
    rSt4.x = max(rPlus * 1.004, rSt4.x);
    kerrNullRHS_S2(rSt4, uVec + ku3, piVec + kp3, M, a, Lz, dr4, du4, dp4);
    vec2 kr4 = -h * dr4;
    vec3 ku4 = -h * du4;
    vec3 kp4 = -h * dp4;

    vec2 nextRad = radState + (kr1 + 2.0 * kr2 + 2.0 * kr3 + kr4) / 6.0;
    vec3 nextU = normalize(uVec + (ku1 + 2.0 * ku2 + 2.0 * ku3 + ku4) / 6.0);
    vec3 rawNextPi = piVec + (kp1 + 2.0 * kp2 + 2.0 * kp3 + kp4) / 6.0;
    vec3 nextPi = rawNextPi - dot(rawNextPi, nextU) * nextU;

    // Check equatorial disk plane crossing (theta = pi/2 <=> u.z = 0)
    if (prevU.z * nextU.z <= 0.0 && diskCrossings < 3 && nextRad.x > horizonCaptureR) {
      float frac = abs(prevU.z) / max(abs(prevU.z) + abs(nextU.z), 1e-7);
      float rHit = mix(prevR, nextRad.x, frac);
      vec3 uHit = normalize(mix(prevU, nextU, frac));
      float phiHit = atan(uHit.y, uHit.x);
      shadeAccretionDisk(rHit, phiHit, M, a, rISCO, Lz, diskCrossings, accumCol, transmittance);
      diskCrossings++;
    }

    prevU = nextU;
    prevR = nextRad.x;
    radState = nextRad;
    uVec = nextU;
    piVec = nextPi;

    if (radState.x <= horizonCaptureR) {
      captured = true;
      break;
    }
  }

  if (!captured && transmittance > 0.005) {
    // Asymptotic 1/r sky projection so distant stars never swim with finite rEscape
    float rEnd = max(radState.x, 4.0 * M);
    vec3 uSky = normalize(uVec - piVec / rEnd);
    vec3 skyDir = vec3(uSky.x, uSky.z, uSky.y);
    accumCol += transmittance * sampleLensedStarfield(skyDir);
  }

  // Optional subtle Bardeen analytical critical shadow outline overlay when guide toggle active
  if (uShowGuides > 0.5 && captured && transmittance > 0.85) {
    accumCol += vec3(0.01, 0.015, 0.028);
  }

  // Filmic ACES-inspired astronomical HDR tonemapping + gamma
  vec3 mapped = (accumCol * (2.51 * accumCol + 0.03)) / (accumCol * (2.43 * accumCol + 0.59) + 0.14);
  mapped = pow(clamp(mapped, 1e-6, 1.0), vec3(0.92));

  fragColor = vec4(mapped, 1.0);
}
`;

// =============================================================================
// Interactive General Relativity Lab UI & Dual Renderer (mountLab)
// =============================================================================

const KERR_LAB_STYLE_ID = 'aetheris-kerr-lab-styles';

function ensureKerrLabStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(KERR_LAB_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = KERR_LAB_STYLE_ID;
  style.textContent = `
    .kerr-stage-grid {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1.48fr) minmax(275px, 1fr);
      width: 100%;
      height: 100%;
      background: #05070e;
      overflow: hidden;
    }
    @media (max-width: 900px) {
      .kerr-stage-grid {
        grid-template-columns: 1fr;
        grid-template-rows: 1.2fr 1fr;
      }
    }
    .kerr-gl-pane {
      position: relative;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      border-right: 1px solid rgba(56, 189, 248, 0.18);
      overflow: hidden;
    }
    .kerr-inspector-pane {
      position: relative;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      background: #060913;
      overflow: hidden;
    }
    .kerr-hud-chip {
      position: absolute;
      top: 10px;
      left: 12px;
      z-index: 4;
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 6px 10px;
      border-radius: 9px;
      background: rgba(6, 10, 20, 0.76);
      border: 1px solid rgba(56, 189, 248, 0.28);
      backdrop-filter: blur(8px);
      pointer-events: none;
      font-family: 'JetBrains Mono', ui-monospace, monospace;
    }
    .kerr-hud-chip-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #38bdf8;
      text-transform: uppercase;
    }
    .kerr-hud-chip-sub {
      font-size: 10.5px;
      color: #cbd5e1;
    }
    .kerr-ctrl-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
      color: #e2e8f0;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 12.5px;
      user-select: none;
    }
    .kerr-btn-row {
      display: flex;
      gap: 7px;
    }
    .kerr-btn {
      flex: 1 1 auto;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(15, 23, 42, 0.82);
      color: #f1f5f9;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .kerr-btn:hover {
      border-color: rgba(249, 115, 22, 0.72);
      background: rgba(30, 41, 59, 0.94);
    }
    .kerr-btn--primary {
      border-color: rgba(249, 115, 22, 0.65);
      background: linear-gradient(135deg, rgba(249, 115, 22, 0.24), rgba(56, 189, 248, 0.18));
      color: #ffedd5;
    }
    .kerr-section-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: -5px;
    }
    .kerr-mode-toggle {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .kerr-preset-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .kerr-chip-btn {
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: rgba(7, 10, 19, 0.78);
      color: #94a3b8;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.25;
      cursor: pointer;
      text-align: center;
      transition: all 0.15s ease;
    }
    .kerr-chip-btn:hover {
      border-color: rgba(56, 189, 248, 0.55);
      color: #e2e8f0;
    }
    .kerr-chip-btn--active {
      border-color: rgba(249, 115, 22, 0.75);
      background: rgba(124, 45, 18, 0.42);
      color: #ffedd5;
      box-shadow: 0 0 12px rgba(249, 115, 22, 0.22);
    }
    .kerr-tele-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
    }
    .kerr-tele-card {
      padding: 7px 9px;
      border-radius: 8px;
      background: rgba(7, 10, 18, 0.82);
      border: 1px solid rgba(148, 163, 184, 0.16);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .kerr-tele-label {
      font-size: 9.5px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #94a3b8;
    }
    .kerr-tele-val {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 12.5px;
      font-weight: 600;
      color: #f8fafc;
    }
    .kerr-tele-sub {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 9.5px;
      color: #64748b;
    }
    .kerr-sliders-box {
      display: flex;
      flex-direction: column;
      gap: 9px;
      padding: 10px 11px;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.52);
      border: 1px solid rgba(148, 163, 184, 0.16);
    }
    .kerr-slider-row {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .kerr-slider-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #cbd5e1;
    }
    .kerr-slider-val {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 11px;
      color: #fb923c;
    }
    .kerr-range {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(51, 65, 85, 0.88);
      outline: none;
    }
    .kerr-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 13px;
      height: 13px;
      border-radius: 50%;
      background: #f97316;
      box-shadow: 0 0 9px rgba(249, 115, 22, 0.85);
      cursor: pointer;
    }
    .kerr-katex-box {
      padding: 9px 10px;
      border-radius: 9px;
      background: rgba(7, 10, 19, 0.84);
      border: 1px solid rgba(56, 189, 248, 0.2);
      overflow-x: auto;
      font-size: 11px;
      color: #e2e8f0;
    }
    .kerr-katex-box .katex-display {
      margin: 0.25em 0;
    }
    .kerr-hint {
      padding: 7px 9px;
      border-radius: 8px;
      background: rgba(15, 35, 58, 0.36);
      border: 1px solid rgba(56, 189, 248, 0.24);
      font-size: 10.8px;
      line-height: 1.42;
      color: #bae6fd;
    }
  `;
  document.head.appendChild(style);
}

function compileWebGL2Program(gl, vertSrc, fragSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vertSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(vs);
    gl.deleteShader(vs);
    throw new Error(`Kerr WebGL2 vertex shader error: ${info}`);
  }

  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fragSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error(`Kerr WebGL2 fragment shader error: ${info}`);
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.deleteProgram(prog);
    throw new Error(`Kerr WebGL2 program link error: ${info}`);
  }

  return { program: prog, vs, fs };
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureKerrLabStyles();
  const sim = createSimulation();

  canvasContainer.innerHTML = '';
  controlsContainer.innerHTML = '';

  // Dual-stage layout: Left = WebGL2 Ray-Traced Black Hole, Right = Live RK4 Geodesic + V_eff(r) Inspector
  const stageGrid = document.createElement('div');
  stageGrid.className = 'kerr-stage-grid';

  const glPane = document.createElement('div');
  glPane.className = 'kerr-gl-pane';

  const glCanvas = document.createElement('canvas');
  glCanvas.style.display = 'block';
  glCanvas.style.width = '100%';
  glCanvas.style.height = '100%';
  glCanvas.style.cursor = 'grab';
  glPane.appendChild(glCanvas);

  const glHudChip = document.createElement('div');
  glHudChip.className = 'kerr-hud-chip';
  const glHudTitle = document.createElement('div');
  glHudTitle.className = 'kerr-hud-chip-title';
  glHudTitle.textContent = 'WebGL2 Kerr Null-Geodesic Ray Tracer · G = c = 1';
  const glHudSub = document.createElement('div');
  glHudSub.className = 'kerr-hud-chip-sub';
  glHudSub.textContent = 'Drag: Orbit & Inclination θ₀ · Wheel: Zoom';
  glHudChip.append(glHudTitle, glHudSub);
  glPane.appendChild(glHudChip);

  const inspectorPane = document.createElement('div');
  inspectorPane.className = 'kerr-inspector-pane';
  const inspectorCanvas = document.createElement('canvas');
  inspectorCanvas.style.display = 'block';
  inspectorCanvas.style.width = '100%';
  inspectorCanvas.style.height = '100%';
  inspectorCanvas.style.cursor = 'crosshair';
  inspectorPane.appendChild(inspectorCanvas);

  stageGrid.append(glPane, inspectorPane);
  canvasContainer.appendChild(stageGrid);

  // Initialize WebGL2 Ray Tracer
  let gl = glCanvas.getContext('webgl2', { antialias: false, depth: false, stencil: false });
  let glResources = null;
  let glUniforms = null;

  if (gl) {
    try {
      const compiled = compileWebGL2Program(gl, KERR_RAYTRACE_VERT_GLSL, KERR_RAYTRACE_FRAG_GLSL);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      // Fullscreen triangle strip
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );

      const aPosLoc = gl.getAttribLocation(compiled.program, 'aPos');
      gl.enableVertexAttribArray(aPosLoc);
      gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      glResources = { ...compiled, vao, vbo };
      glUniforms = {
        uResolution: gl.getUniformLocation(compiled.program, 'uResolution'),
        uTime: gl.getUniformLocation(compiled.program, 'uTime'),
        uMass: gl.getUniformLocation(compiled.program, 'uMass'),
        uSpin: gl.getUniformLocation(compiled.program, 'uSpin'),
        uInclination: gl.getUniformLocation(compiled.program, 'uInclination'),
        uAzimuth: gl.getUniformLocation(compiled.program, 'uAzimuth'),
        uCamDist: gl.getUniformLocation(compiled.program, 'uCamDist'),
        uDiskTemp: gl.getUniformLocation(compiled.program, 'uDiskTemp'),
        uDopplerBoost: gl.getUniformLocation(compiled.program, 'uDopplerBoost'),
        uShowGuides: gl.getUniformLocation(compiled.program, 'uShowGuides')
      };
    } catch (err) {
      console.error('[KerrLab] WebGL2 shader setup failed:', err);
      gl = null;
    }
  }

  const ctx2d = inspectorCanvas.getContext('2d');

  // Camera & playback state
  let camAzimuth = 0.0;
  let camDistM = 27.0;
  let shaderClock = 0.0;
  let paused = false;
  let rafId = null;
  let lastTs = 0;

  let draggingGL = false;
  let lastPtrX = 0;
  let lastPtrY = 0;

  // Controls Sidebar DOM
  const wrap = document.createElement('div');
  wrap.className = 'kerr-ctrl-wrap';

  // 1. Playback buttons
  const btnRow = document.createElement('div');
  btnRow.className = 'kerr-btn-row';
  const btnPause = document.createElement('button');
  btnPause.type = 'button';
  btnPause.className = 'kerr-btn kerr-btn--primary';
  btnPause.textContent = 'Pause';
  const btnStep = document.createElement('button');
  btnStep.type = 'button';
  btnStep.className = 'kerr-btn';
  btnStep.textContent = 'Step';
  const btnReset = document.createElement('button');
  btnReset.type = 'button';
  btnReset.className = 'kerr-btn';
  btnReset.textContent = 'Reset';
  btnRow.append(btnPause, btnStep, btnReset);

  // 2. Test-particle rest-mass toggle (Photon mu=0 vs Massive mu=1)
  const modeTitle = document.createElement('div');
  modeTitle.className = 'kerr-section-title';
  modeTitle.textContent = 'Test Particle Rest Mass μ';
  const modeRow = document.createElement('div');
  modeRow.className = 'kerr-mode-toggle';
  const btnPhoton = document.createElement('button');
  btnPhoton.type = 'button';
  btnPhoton.className = 'kerr-chip-btn';
  btnPhoton.textContent = 'Null Photon (μ = 0)';
  const btnMassive = document.createElement('button');
  btnMassive.type = 'button';
  btnMassive.className = 'kerr-chip-btn';
  btnMassive.textContent = 'Massive Particle (μ = 1)';
  modeRow.append(btnPhoton, btnMassive);

  // 3. Relativistic Geodesic Presets (all 4 exact required presets)
  const presetTitle = document.createElement('div');
  presetTitle.className = 'kerr-section-title';
  presetTitle.textContent = 'Kerr Geodesic Orbit Presets';
  const presetGrid = document.createElement('div');
  presetGrid.className = 'kerr-preset-grid';

  const presetBtnMap = {};
  for (const key of KERR_PRESETS) {
    const info = KERR_PRESET_INFO[key];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kerr-chip-btn' + (sim.params.preset === key ? ' kerr-chip-btn--active' : '');
    b.textContent = info.label;
    b.title = info.description;
    b.addEventListener('click', () => {
      sim.loadPreset(key);
      syncControlsFromSim();
      renderAll();
    });
    presetGrid.appendChild(b);
    presetBtnMap[key] = b;
  }

  // 4. Live Analytical Kerr Radii & Conserved Geodesic Invariants Telemetry
  const teleTitle = document.createElement('div');
  teleTitle.className = 'kerr-section-title';
  teleTitle.textContent = 'Horizons, ISCO & Geodesic Invariants';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'kerr-tele-grid';

  const teleDefs = [
    {
      key: 'rPlus',
      label: 'Event Horizon r₊',
      fmt: (t) => `${t.rPlus.toFixed(4)} (${(t.rPlus / t.mass).toFixed(3)}M)`,
      sub: (t) => `r₋ = ${(t.rMinus / t.mass).toFixed(3)}M`
    },
    {
      key: 'rErgosphere',
      label: 'Ergosphere r_E (eq)',
      fmt: (t) => `${t.rErgosphere.toFixed(4)} (${(t.rErgosphere / t.mass).toFixed(2)}M)`,
      sub: () => `Static limit g_tt = 0`
    },
    {
      key: 'rISCO',
      label: 'Prograde r_ISCO(a*)',
      fmt: (t) => `${t.rISCO.toFixed(4)} (${(t.rISCO / t.mass).toFixed(3)}M)`,
      sub: (t) => `Retro: ${(t.rIscoRetrograde / t.mass).toFixed(2)}M`
    },
    {
      key: 'bCritical',
      label: 'Shadow Radius b_c',
      fmt: (t) => `${t.bCritical.toFixed(4)} (${(t.bCritical / t.mass).toFixed(3)}M)`,
      sub: (t) => `b₊=${(t.bCriticalPrograde / t.mass).toFixed(2)}M · |b₋|=${(t.bCriticalRetrograde / t.mass).toFixed(2)}M`
    },
    {
      key: 'energy',
      label: 'Specific Energy E',
      fmt: (t) => t.energy.toFixed(5),
      sub: (t) => `|ΔE| = ${t.energyDrift.toExponential(1)}`
    },
    {
      key: 'angularMomentum',
      label: 'Ang. Momentum L_z',
      fmt: (t) => (Math.abs(t.angularMomentum) < 1e-11 ? 0 : t.angularMomentum).toFixed(4),
      sub: (t) => `b = L_z/E = ${(Math.abs(t.impactParam) < 1e-11 ? 0 : t.impactParam).toFixed(3)}`
    },
    {
      key: 'carterConstant',
      label: 'Carter Constant Q',
      fmt: (t) => (Math.abs(t.carterConstant) < 1e-11 ? 0 : t.carterConstant).toFixed(5),
      sub: (t) => `|ΔQ| = ${t.carterDrift.toExponential(1)}`
    },
    {
      key: 'r',
      label: 'Geodesic Radius r',
      fmt: (t) => `${(t.r / t.mass).toFixed(3)}M`,
      sub: (t) => (t.captured ? 'CAPTURED AT HORIZON' : (t.mu >= 0.5 ? 'TIMELIKE (μ=1)' : 'NULL RAY (μ=0)'))
    }
  ];

  const teleCards = {};
  for (const d of teleDefs) {
    const card = document.createElement('div');
    card.className = 'kerr-tele-card';
    const lbl = document.createElement('div');
    lbl.className = 'kerr-tele-label';
    lbl.textContent = d.label;
    const val = document.createElement('div');
    val.className = 'kerr-tele-val';
    const sub = document.createElement('div');
    sub.className = 'kerr-tele-sub';
    card.append(lbl, val, sub);
    teleGrid.appendChild(card);
    teleCards[d.key] = { val, sub, fmt: d.fmt, subFmt: d.sub };
  }

  // 5. Parameter Sliders
  const slidersTitle = document.createElement('div');
  slidersTitle.className = 'kerr-section-title';
  slidersTitle.textContent = 'Spacetime, Disk & Orbit Parameters';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'kerr-sliders-box';

  const sliderDefs = [
    { key: 'mass', label: 'Black Hole Mass M', min: 0.5, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}` },
    { key: 'spin', label: 'Dimensionless Spin a* = J/M²', min: 0.0, max: 0.998, step: 0.002, fmt: (v) => v.toFixed(3) },
    { key: 'inclination', label: 'Observer Inclination θ₀', min: 5.0, max: 175.0, step: 1.0, fmt: (v) => `${v.toFixed(0)}°` },
    { key: 'diskTemp', label: 'Accretion Disk Temp T_disk', min: 0.4, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'dopplerBoost', label: 'Doppler Beaming Boost', min: 0.0, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'impactParam', label: 'Geodesic Impact Param b', min: -9.0, max: 10.0, step: 0.02, fmt: (v) => `${v.toFixed(2)}` },
    { key: 'energy', label: 'Specific Energy E', min: 0.86, max: 1.35, step: 0.002, fmt: (v) => v.toFixed(3) },
    { key: 'angularMomentum', label: 'Angular Momentum L_z', min: -9.0, max: 10.0, step: 0.02, fmt: (v) => v.toFixed(2) }
  ];

  const sliderRefs = {};
  for (const cfg of sliderDefs) {
    const row = document.createElement('div');
    row.className = 'kerr-slider-row';
    const head = document.createElement('div');
    head.className = 'kerr-slider-head';
    const lbl = document.createElement('span');
    lbl.textContent = cfg.label;
    const valSpan = document.createElement('span');
    valSpan.className = 'kerr-slider-val';
    valSpan.textContent = cfg.fmt(sim.params[cfg.key]);
    head.append(lbl, valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'kerr-range';
    input.min = String(cfg.min);
    input.max = String(cfg.max);
    input.step = String(cfg.step);
    input.value = String(sim.params[cfg.key]);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      sim.setParam(cfg.key, v);
      syncControlsFromSim();
      renderAll();
    });

    row.append(head, input);
    slidersBox.appendChild(row);
    sliderRefs[cfg.key] = { input, valSpan, fmt: cfg.fmt };
  }

  // 6. Crisp KaTeX Formula Card inside Controls Pane (Boyer-Lindquist metric, Geodesic eq, r_ISCO)
  const eqTitle = document.createElement('div');
  eqTitle.className = 'kerr-section-title';
  eqTitle.textContent = 'Relativistic Identities (G = c = 1)';
  const katexBox = document.createElement('div');
  katexBox.className = 'kerr-katex-box';

  const labFormulasLatex = String.raw`\begin{aligned}
r_{\pm} &= M \pm \sqrt{M^2 - a^2}, \quad g = \frac{\nu_{\text{obs}}}{\nu_{\text{emit}}} = \frac{1}{u^t(1 - \Omega_K \lambda)} \\
r_{\text{ISCO}} &= M\Big(3 + Z_2 - \sqrt{(3-Z_1)(3+Z_1+2Z_2)}\Big) \\
Q &= p_\theta^2 + \cos^2\theta\Big[a^2(\mu^2 - E^2) + \frac{L_z^2}{\sin^2\theta}\Big]
\end{aligned}`;

  function renderControlsKatex() {
    const kLib = typeof window !== 'undefined' ? window.katex : null;
    if (kLib && typeof kLib.render === 'function') {
      kLib.render(labFormulasLatex, katexBox, {
        displayMode: true,
        throwOnError: false,
        strict: false
      });
    } else {
      katexBox.textContent = labFormulasLatex;
      import('katex')
        .then((mod) => {
          const k = mod?.default || mod;
          if (k && typeof k.render === 'function' && katexBox.isConnected) {
            k.render(labFormulasLatex, katexBox, {
              displayMode: true,
              throwOnError: false,
              strict: false
            });
          }
        })
        .catch(() => {});
    }
  }
  renderControlsKatex();

  const hint = document.createElement('div');
  hint.className = 'kerr-hint';
  hint.textContent =
    'Push a* → 0.998 at θ₀ ≈ 80°–90° to inspect the D-shaped prograde shadow edge and blueshifted approaching Keplerian plasma on the left, or click the equatorial orbit plot to launch custom geodesics!';

  wrap.append(
    btnRow,
    modeTitle,
    modeRow,
    presetTitle,
    presetGrid,
    teleTitle,
    teleGrid,
    slidersTitle,
    slidersBox,
    eqTitle,
    katexBox,
    hint
  );
  controlsContainer.appendChild(wrap);

  function syncControlsFromSim() {
    for (const key of Object.keys(sliderRefs)) {
      const ref = sliderRefs[key];
      const val = sim.params[key];
      if (Number.isFinite(val)) {
        ref.input.value = String(val);
        ref.valSpan.textContent = ref.fmt(val);
      }
    }
    const isMassive = sim.params.mu >= 0.5;
    btnPhoton.classList.toggle('kerr-chip-btn--active', !isMassive);
    btnMassive.classList.toggle('kerr-chip-btn--active', isMassive);

    for (const key of KERR_PRESETS) {
      presetBtnMap[key].classList.toggle('kerr-chip-btn--active', sim.params.preset === key);
    }
  }

  btnPhoton.addEventListener('click', () => {
    sim.setParam('mu', 0);
    syncControlsFromSim();
    renderAll();
  });
  btnMassive.addEventListener('click', () => {
    sim.setParam('mu', 1);
    syncControlsFromSim();
    renderAll();
  });

  // WebGL2 Canvas Orbit & Inclination Dragging (synced two-way with theta_0 slider!)
  function onGlPointerDown(e) {
    draggingGL = true;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    glCanvas.style.cursor = 'grabbing';
    glCanvas.setPointerCapture?.(e.pointerId);
  }

  function onGlPointerMove(e) {
    if (!draggingGL) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;

    camAzimuth -= dx * 0.0085;
    const newInc = clamp(sim.params.inclination - dy * 0.35, 5.0, 175.0);
    sim.setParam('inclination', newInc);
    if (sliderRefs.inclination) {
      sliderRefs.inclination.input.value = String(newInc);
      sliderRefs.inclination.valSpan.textContent = sliderRefs.inclination.fmt(newInc);
    }
    if (paused) renderAll();
  }

  function onGlPointerUp(e) {
    if (!draggingGL) return;
    draggingGL = false;
    glCanvas.style.cursor = 'grab';
    glCanvas.releasePointerCapture?.(e.pointerId);
  }

  function onGlWheel(e) {
    e.preventDefault();
    camDistM = clamp(camDistM + e.deltaY * 0.018, 13.0, 44.0);
    if (paused) renderAll();
  }

  glCanvas.addEventListener('pointerdown', onGlPointerDown);
  window.addEventListener('pointermove', onGlPointerMove);
  window.addEventListener('pointerup', onGlPointerUp);
  glCanvas.addEventListener('wheel', onGlWheel, { passive: false });

  // Click on top half of 2D Inspector to launch a custom geodesic with impact parameter b!
  function onInspectorPointerDown(e) {
    const rect = inspectorCanvas.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (relY > 0.54) return; // Bottom half is V_eff(r) plot

    const plotH = rect.height * 0.54;
    const cx = rect.width * 0.5;
    const cy = plotH * 0.52;
    const px = e.clientX - rect.left - cx;
    const py = cy - (e.clientY - rect.top);
    const viewMaxM = 17.5;
    const scale = Math.min(rect.width, plotH) * 0.44 / viewMaxM;
    const yWorldM = py / Math.max(1e-4, scale);

    // Launch inward from right/left at clicked impact parameter b = yWorldM * M
    const bClicked = clamp(yWorldM * sim.params.mass, -9.0, 10.0);
    sim.setParam('impactParam', bClicked);
    syncControlsFromSim();
    renderAll();
  }
  inspectorCanvas.addEventListener('pointerdown', onInspectorPointerDown);

  function resizeCanvases() {
    // Render WebGL2 ray tracer at crisp adaptive pixel scale (max DPR 1.35 for silky 60fps RK4 raymarching)
    const glRect = glPane.getBoundingClientRect();
    const glW = Math.max(240, Math.floor(glRect.width || glPane.clientWidth || 560));
    const glH = Math.max(220, Math.floor(glRect.height || glPane.clientHeight || 460));
    const glScale = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.25);
    const targetGlW = Math.max(200, Math.floor(glW * glScale));
    const targetGlH = Math.max(180, Math.floor(glH * glScale));
    if (glCanvas.width !== targetGlW || glCanvas.height !== targetGlH) {
      glCanvas.width = targetGlW;
      glCanvas.height = targetGlH;
    }

    const insRect = inspectorPane.getBoundingClientRect();
    const insW = Math.max(220, Math.floor(insRect.width || inspectorPane.clientWidth || 340));
    const insH = Math.max(240, Math.floor(insRect.height || inspectorPane.clientHeight || 460));
    const insDpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.0);
    const targetInsW = Math.floor(insW * insDpr);
    const targetInsH = Math.floor(insH * insDpr);
    if (inspectorCanvas.width !== targetInsW || inspectorCanvas.height !== targetInsH) {
      inspectorCanvas.width = targetInsW;
      inspectorCanvas.height = targetInsH;
    }
  }

  function renderWebGLRayTracer() {
    if (!gl || !glResources || !glUniforms) return;

    const w = glCanvas.width;
    const h = glCanvas.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(glResources.program);

    gl.uniform2f(glUniforms.uResolution, w, h);
    gl.uniform1f(glUniforms.uTime, shaderClock);
    gl.uniform1f(glUniforms.uMass, sim.params.mass);
    gl.uniform1f(glUniforms.uSpin, sim.params.spin);
    gl.uniform1f(glUniforms.uInclination, sim.params.inclination * DEG_TO_RAD);
    gl.uniform1f(glUniforms.uAzimuth, camAzimuth);
    gl.uniform1f(glUniforms.uCamDist, camDistM);
    gl.uniform1f(glUniforms.uDiskTemp, sim.params.diskTemp);
    gl.uniform1f(glUniforms.uDopplerBoost, sim.params.dopplerBoost);
    gl.uniform1f(glUniforms.uShowGuides, 0.0);

    gl.bindVertexArray(glResources.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    glHudSub.textContent = `a* = ${sim.params.spin.toFixed(3)} · θ₀ = ${sim.params.inclination.toFixed(0)}° · r_ISCO = ${(computeKerrMetrics(sim.params.mass, sim.params.spin).rISCO / sim.params.mass).toFixed(2)}M`;
  }

  function renderInspector2D() {
    if (!ctx2d) return;
    const W = inspectorCanvas.width;
    const H = inspectorCanvas.height;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.0);

    ctx2d.clearRect(0, 0, W, H);
    ctx2d.fillStyle = '#060913';
    ctx2d.fillRect(0, 0, W, H);

    const tele = sim.getTelemetry();
    const M = tele.mass;
    const splitY = Math.floor(H * 0.54);

    // =========================================================================
    // TOP PANE: Equatorial Kerr Geodesic Trajectory (x/M, y/M)
    // =========================================================================
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(0, 0, W, splitY);
    ctx2d.clip();

    const cx = W * 0.5;
    const cy = splitY * 0.53;
    const viewMaxM = 17.5;
    const pxPerM = (Math.min(W, splitY) * 0.44) / viewMaxM;
    const toPxX = (xWorld) => cx + (xWorld / M) * pxPerM;
    const toPxY = (yWorld) => cy - (yWorld / M) * pxPerM;

    // Polar coordinate background grid rings every 5M
    ctx2d.lineWidth = 1 * dpr;
    for (const rGridM of [5, 10, 15]) {
      ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.09)';
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, rGridM * pxPerM, 0, TWO_PI);
      ctx2d.stroke();
    }
    ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx2d.beginPath();
    ctx2d.moveTo(0, cy);
    ctx2d.lineTo(W, cy);
    ctx2d.moveTo(cx, 0);
    ctx2d.lineTo(cx, splitY);
    ctx2d.stroke();

    // Prograde ISCO ring r_ISCO(a_*)
    ctx2d.save();
    ctx2d.strokeStyle = 'rgba(251, 191, 36, 0.68)';
    ctx2d.lineWidth = 1.4 * dpr;
    ctx2d.setLineDash([5 * dpr, 4 * dpr]);
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, (tele.rISCO / M) * pxPerM, 0, TWO_PI);
    ctx2d.stroke();
    ctx2d.restore();

    // Equatorial Ergosphere static limit r_E = 2M
    ctx2d.save();
    ctx2d.fillStyle = 'rgba(168, 85, 247, 0.12)';
    ctx2d.strokeStyle = 'rgba(192, 132, 252, 0.72)';
    ctx2d.lineWidth = 1.3 * dpr;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, (tele.rErgosphere / M) * pxPerM, 0, TWO_PI);
    ctx2d.fill();
    ctx2d.stroke();
    ctx2d.restore();

    // Unstable prograde photon ring r_ph^+
    ctx2d.save();
    ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx2d.lineWidth = 1.1 * dpr;
    ctx2d.setLineDash([2.5 * dpr, 2.5 * dpr]);
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, (tele.rPhotonPrograde / M) * pxPerM, 0, TWO_PI);
    ctx2d.stroke();
    ctx2d.restore();

    // Event Horizon core r_+
    ctx2d.fillStyle = '#020308';
    ctx2d.strokeStyle = '#f97316';
    ctx2d.lineWidth = 1.5 * dpr;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, Math.max(2.5 * dpr, (tele.rPlus / M) * pxPerM), 0, TWO_PI);
    ctx2d.fill();
    ctx2d.stroke();

    // Live RK4 Geodesic Trajectory Trail
    const trail = sim.getTrail();
    const nPts = Math.floor(trail.length / 3);
    if (nPts > 1) {
      ctx2d.lineCap = 'round';
      ctx2d.lineJoin = 'round';
      for (let i = 1; i < nPts; i++) {
        const alpha = 0.16 + 0.84 * (i / nPts);
        ctx2d.strokeStyle = tele.mu >= 0.5
          ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
          : `rgba(251, 146, 60, ${alpha.toFixed(3)})`;
        ctx2d.lineWidth = (1.1 + 1.2 * (i / nPts)) * dpr;
        ctx2d.beginPath();
        ctx2d.moveTo(toPxX(trail[(i - 1) * 3]), toPxY(trail[(i - 1) * 3 + 1]));
        ctx2d.lineTo(toPxX(trail[i * 3]), toPxY(trail[i * 3 + 1]));
        ctx2d.stroke();
      }
    }

    // Current particle marker
    const curX = toPxX(tele.r * Math.cos(tele.phi));
    const curY = toPxY(tele.r * Math.sin(tele.phi));
    ctx2d.save();
    ctx2d.fillStyle = tele.captured ? '#ef4444' : (tele.mu >= 0.5 ? '#e0f2fe' : '#fef08a');
    ctx2d.shadowColor = tele.mu >= 0.5 ? '#38bdf8' : '#f97316';
    ctx2d.shadowBlur = 10 * dpr;
    ctx2d.beginPath();
    ctx2d.arc(curX, curY, 4.2 * dpr, 0, TWO_PI);
    ctx2d.fill();
    ctx2d.restore();

    // Legend & Header
    ctx2d.font = `600 ${Math.round(10.5 * dpr)}px "JetBrains Mono", monospace`;
    ctx2d.fillStyle = '#38bdf8';
    ctx2d.fillText('RK4 EQUATORIAL GEODESIC (x/M, y/M)', 11 * dpr, 16 * dpr);

    ctx2d.font = `500 ${Math.round(9.5 * dpr)}px "JetBrains Mono", monospace`;
    ctx2d.fillStyle = '#94a3b8';
    ctx2d.fillText(
      `r₊=${(tele.rPlus / M).toFixed(2)}M  r_E=2M  r_ISCO=${(tele.rISCO / M).toFixed(2)}M`,
      11 * dpr,
      (splitY - 9 * dpr)
    );
    ctx2d.restore();

    // Divider line
    ctx2d.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx2d.lineWidth = 1 * dpr;
    ctx2d.beginPath();
    ctx2d.moveTo(0, splitY);
    ctx2d.lineTo(W, splitY);
    ctx2d.stroke();

    // =========================================================================
    // BOTTOM PANE: Live Kerr Radial Effective Potential V_eff(r) & Turning Points
    // =========================================================================
    const padL = 42 * dpr;
    const padR = 14 * dpr;
    const padT = splitY + 26 * dpr;
    const padB = H - 24 * dpr;
    const plotW = Math.max(40, W - padL - padR);
    const plotH = Math.max(40, padB - padT);

    const rMinM = tele.rPlus / M;
    const rMaxM = 20.0;

    // Sample V_eff(r) across [r_+, 20M]
    const SAMPLES = 180;
    const rs = new Float64Array(SAMPLES);
    const vs = new Float64Array(SAMPLES);
    let vMin = tele.energy;
    let vMax = tele.energy;

    for (let i = 0; i < SAMPLES; i++) {
      const rm = rMinM + (rMaxM - rMinM) * (i / (SAMPLES - 1));
      const v = sim.evaluateVeff(rm * M);
      rs[i] = rm;
      vs[i] = v;
      if (i > 2) {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }

    // Sensible vertical window capturing peak barrier, well minimum, and current E
    if (tele.mu >= 0.5) {
      vMin = Math.min(vMin, 0.86);
      vMax = Math.min(Math.max(vMax, tele.energy + 0.04, 1.03), 1.45);
    } else {
      vMin = Math.min(0.0, vMin);
      vMax = Math.max(vMax * 1.12, tele.energy * 1.18, 0.35);
    }
    const vSpan = Math.max(0.06, vMax - vMin);
    const yLo = vMin - 0.08 * vSpan;
    const yHi = vMax + 0.1 * vSpan;

    const mapX = (rm) => padL + clamp((rm - rMinM) / (rMaxM - rMinM), 0, 1) * plotW;
    const mapY = (v) => padB - clamp((v - yLo) / (yHi - yLo), 0, 1) * plotH;

    // Axes box
    ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx2d.lineWidth = 1 * dpr;
    ctx2d.strokeRect(padL, padT, plotW, plotH);

    // Vertical reference markers for r_E = 2M and r_ISCO
    for (const mk of [
      { rm: 2.0, col: 'rgba(192, 132, 252, 0.45)', lbl: 'r_E' },
      { rm: tele.rISCO / M, col: 'rgba(251, 191, 36, 0.5)', lbl: 'ISCO' }
    ]) {
      if (mk.rm >= rMinM && mk.rm <= rMaxM) {
        const mx = mapX(mk.rm);
        ctx2d.save();
        ctx2d.strokeStyle = mk.col;
        ctx2d.setLineDash([3 * dpr, 3 * dpr]);
        ctx2d.beginPath();
        ctx2d.moveTo(mx, padT);
        ctx2d.lineTo(mx, padB);
        ctx2d.stroke();
        ctx2d.restore();
      }
    }

    // Shaded potential curve V_eff(r)
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.moveTo(mapX(rs[0]), padB);
    for (let i = 0; i < SAMPLES; i++) {
      ctx2d.lineTo(mapX(rs[i]), mapY(vs[i]));
    }
    ctx2d.lineTo(mapX(rs[SAMPLES - 1]), padB);
    ctx2d.closePath();
    ctx2d.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx2d.fill();

    ctx2d.strokeStyle = '#38bdf8';
    ctx2d.lineWidth = 1.8 * dpr;
    ctx2d.beginPath();
    for (let i = 0; i < SAMPLES; i++) {
      const px = mapX(rs[i]);
      const py = mapY(vs[i]);
      if (i === 0) ctx2d.moveTo(px, py);
      else ctx2d.lineTo(px, py);
    }
    ctx2d.stroke();
    ctx2d.restore();

    // Horizontal Specific Energy line E
    const ey = mapY(tele.energy);
    ctx2d.save();
    ctx2d.strokeStyle = '#fb923c';
    ctx2d.lineWidth = 1.3 * dpr;
    ctx2d.setLineDash([5 * dpr, 3 * dpr]);
    ctx2d.beginPath();
    ctx2d.moveTo(padL, ey);
    ctx2d.lineTo(padL + plotW, ey);
    ctx2d.stroke();
    ctx2d.restore();

    // Detect & highlight radial turning points where (V_eff(r) - E) crosses zero!
    for (let i = 1; i < SAMPLES; i++) {
      const d0 = vs[i - 1] - tele.energy;
      const d1 = vs[i] - tele.energy;
      if (d0 * d1 <= 0.0 && Math.abs(d0 - d1) > 1e-9) {
        const f = Math.abs(d0) / (Math.abs(d0) + Math.abs(d1));
        const rTurn = rs[i - 1] + f * (rs[i] - rs[i - 1]);
        ctx2d.fillStyle = '#fbbf24';
        ctx2d.beginPath();
        ctx2d.arc(mapX(rTurn), ey, 3.2 * dpr, 0, TWO_PI);
        ctx2d.fill();
      }
    }

    // Live particle dot at (r(t)/M, E)
    const curRm = tele.r / M;
    if (curRm <= rMaxM * 1.02) {
      ctx2d.save();
      ctx2d.fillStyle = tele.captured ? '#ef4444' : '#ffffff';
      ctx2d.shadowColor = '#f97316';
      ctx2d.shadowBlur = 9 * dpr;
      ctx2d.beginPath();
      ctx2d.arc(mapX(curRm), ey, 4.4 * dpr, 0, TWO_PI);
      ctx2d.fill();
      ctx2d.restore();
    }

    // Labels
    ctx2d.font = `600 ${Math.round(10.5 * dpr)}px "JetBrains Mono", monospace`;
    ctx2d.fillStyle = '#fb923c';
    ctx2d.fillText(`EFFECTIVE POTENTIAL V_eff(r)  [E = ${tele.energy.toFixed(3)}]`, 11 * dpr, splitY + 17 * dpr);

    ctx2d.font = `500 ${Math.round(9 * dpr)}px "JetBrains Mono", monospace`;
    ctx2d.fillStyle = '#94a3b8';
    ctx2d.fillText(yHi.toFixed(2), 5 * dpr, padT + 8 * dpr);
    ctx2d.fillText(yLo.toFixed(2), 5 * dpr, padB);
    ctx2d.fillText(`r₊`, padL, H - 7 * dpr);
    ctx2d.fillText(`10M`, mapX(10.0) - 10 * dpr, H - 7 * dpr);
    ctx2d.fillText(`20M`, padL + plotW - 22 * dpr, H - 7 * dpr);
  }

  function updateTelemetryDOM() {
    const t = sim.getTelemetry();
    for (const key of Object.keys(teleCards)) {
      const c = teleCards[key];
      c.val.textContent = c.fmt(t);
      c.sub.textContent = c.subFmt(t);
    }
  }

  function renderAll() {
    resizeCanvases();
    renderWebGLRayTracer();
    renderInspector2D();
    updateTelemetryDOM();
  }

  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const wallDt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000.0));
    lastTs = ts;

    if (!paused) {
      shaderClock += wallDt;
      sim.step(sim.params.dt);
      renderAll();
    }

    rafId = requestAnimationFrame(tick);
  }

  function pause() {
    if (paused) return;
    paused = true;
    btnPause.textContent = 'Resume';
  }

  function resume() {
    if (!paused) return;
    paused = false;
    lastTs = 0;
    btnPause.textContent = 'Pause';
  }

  function singleStep() {
    pause();
    shaderClock += 0.025;
    sim.step(sim.params.dt);
    renderAll();
  }

  function resetLab() {
    sim.reset();
    syncControlsFromSim();
    renderAll();
  }

  btnPause.addEventListener('click', () => (paused ? resume() : pause()));
  btnStep.addEventListener('click', singleStep);
  btnReset.addEventListener('click', resetLab);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => renderAll());
    resizeObserver.observe(canvasContainer);
  }

  syncControlsFromSim();
  renderAll();
  rafId = requestAnimationFrame(tick);

  return {
    destroy() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      glCanvas.removeEventListener('pointerdown', onGlPointerDown);
      window.removeEventListener('pointermove', onGlPointerMove);
      window.removeEventListener('pointerup', onGlPointerUp);
      glCanvas.removeEventListener('wheel', onGlWheel);
      inspectorCanvas.removeEventListener('pointerdown', onInspectorPointerDown);

      if (gl && glResources) {
        gl.deleteBuffer(glResources.vbo);
        gl.deleteVertexArray(glResources.vao);
        gl.deleteShader(glResources.vs);
        gl.deleteShader(glResources.fs);
        gl.deleteProgram(glResources.program);
        glResources = null;
      }

      canvasContainer.innerHTML = '';
      controlsContainer.innerHTML = '';
    },
    pause,
    resume,
    step: singleStep,
    reset: resetLab,
    getTelemetry: () => sim.getTelemetry()
  };
}

export const project = {
  id: 'kerr-black-hole',
  title: 'General Relativistic Kerr Black Hole',
  domain: 'General Relativity & Black Hole Astrophysics',
  coordinates: { x: 82, z: -60 },
  color: '#f97316',
  equationsLatex: String.raw`\begin{aligned}
ds^2 &= -\left(1-\frac{2Mr}{\Sigma}\right)dt^2 - \frac{4Mar\sin^2\theta}{\Sigma}\,dt\,d\phi + \frac{\Sigma}{\Delta}\,dr^2 + \Sigma\,d\theta^2 + \left(r^2+a^2+\frac{2Ma^2r\sin^2\theta}{\Sigma}\right)\sin^2\theta\,d\phi^2 \\
\frac{d^2 x^\mu}{d\lambda^2} &+ \Gamma^\mu_{\alpha\beta}\frac{dx^\alpha}{d\lambda}\frac{dx^\beta}{d\lambda} = 0, \qquad \Sigma = r^2 + a^2\cos^2\theta, \quad \Delta = r^2 - 2Mr + a^2, \quad r_{\text{ISCO}} = M\Big(3 + Z_2 - \sqrt{(3-Z_1)(3+Z_1+2Z_2)}\Big)
\end{aligned}`,
  summary:
    'Real-time WebGL2 backward null-geodesic RK4 ray tracer in curved Kerr spacetime coupled to a canonical Boyer–Lindquist geodesic & effective-potential laboratory, resolving frame-dragging, D-shaped shadow asymmetry, Einstein photon sub-rings, and relativistic Doppler beaming.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
