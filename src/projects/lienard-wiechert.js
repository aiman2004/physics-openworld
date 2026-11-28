import { registerProject } from './registry.js';

/**
 * Relativistic Liénard–Wiechert Radiation
 *
 * Numerical Methods:
 * 1. 4th-Order Runge–Kutta (RK4) relativistic momentum integrator (dp/dt, dx/dt = p / (gamma * m)),
 *    guaranteeing strict subluminal velocity |beta| < 1 for all finite momenta.
 * 2. Exact retarded-time light-cone solver: Newton–Raphson root-finding on
 *    f(t_ret) = t - t_ret - |r - r_s(t_ret)| / c = 0 with cubic Hermite worldline interpolation.
 *    Since df/dt_ret = -(1 - n · beta) < 0, the root is strictly monotonic and unique.
 * 3. Full Liénard–Wiechert E(r,t), B(r,t), Poynting vector S = (1/mu_0)(E x B),
 *    relativistic Larmor power invariant P_Larmor, and spherical angular radiation flux verification.
 */

const C_LIGHT = 1.0;
const FOUR_PI = 4.0 * Math.PI;
const MU_0 = FOUR_PI; // Since 1/(4*pi*eps_0) = 1 and c = 1 => eps_0 = 1/(4*pi), mu_0 = 4*pi

const DEFAULT_PARAMS = {
  beta0: 0.78,            // Characteristic relativistic speed v/c in [0.15, 0.94]
  orbitRadius: 1.65,      // Characteristic synchrotron / oscillation scale
  undulatorDrive: 0.35,   // Harmonic undulator modulation amplitude
  trajectoryMode: 0,      // 0: Synchrotron Circle, 1: Relativistic Figure-8, 2: Collinear Bremsstrahlung
  damping: 0.0,           // Radiation reaction damping coefficient
  dt: 0.015               // Base RK4 timestep
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createSimulation(customParams = {}) {
  const params = { ...DEFAULT_PARAMS, ...(customParams || {}) };

  const MAX_HISTORY = 4096;
  const histT = new Float64Array(MAX_HISTORY);
  const histX = new Float64Array(MAX_HISTORY);
  const histY = new Float64Array(MAX_HISTORY);
  const histBx = new Float64Array(MAX_HISTORY);
  const histBy = new Float64Array(MAX_HISTORY);
  const histAx = new Float64Array(MAX_HISTORY);
  const histAy = new Float64Array(MAX_HISTORY);

  let histStart = 0;
  let histCount = 0;

  let simTime = 0;
  let rx = 0;
  let ry = 0;
  let px = 0;
  let py = 0;
  let impulseX = 0;
  let impulseY = 0;

  let currentBeta = 0;
  let currentGamma = 1;
  let currentBx = 0;
  let currentBy = 0;
  let currentAx = 0;
  let currentAy = 0;
  let larmorPower = 0;
  let radiatedFluxIntegral = 0;
  let radiatedEnergy = 0;
  let detectorPoyntingMean = 0;
  let meanRetardedIterations = 0;

  function pushHistory(t, x, y, bx, by, ax, ay) {
    const idx = (histStart + histCount) % MAX_HISTORY;
    if (histCount === MAX_HISTORY) {
      histStart = (histStart + 1) % MAX_HISTORY;
    } else {
      histCount++;
    }
    histT[idx] = t;
    histX[idx] = x;
    histY[idx] = y;
    histBx[idx] = bx;
    histBy[idx] = by;
    histAx[idx] = ax;
    histAy[idx] = ay;
  }

  function getHistoryAtIndex(logicalIdx) {
    const clamped = clamp(logicalIdx, 0, histCount - 1);
    return (histStart + clamped) % MAX_HISTORY;
  }

  // Binary search + cubic Hermite interpolation on the worldline history
  function sampleWorldline(tQuery, out) {
    if (histCount === 0) {
      out.x = rx;
      out.y = ry;
      out.bx = currentBx;
      out.by = currentBy;
      out.ax = currentAx;
      out.ay = currentAy;
      return;
    }
    const firstIdx = histStart;
    const lastIdx = (histStart + histCount - 1) % MAX_HISTORY;
    const tMin = histT[firstIdx];
    const tMax = histT[lastIdx];

    if (tQuery <= tMin || histCount === 1) {
      out.x = histX[firstIdx];
      out.y = histY[firstIdx];
      out.bx = histBx[firstIdx];
      out.by = histBy[firstIdx];
      out.ax = histAx[firstIdx];
      out.ay = histAy[firstIdx];
      return;
    }
    if (tQuery >= tMax) {
      out.x = histX[lastIdx];
      out.y = histY[lastIdx];
      out.bx = histBx[lastIdx];
      out.by = histBy[lastIdx];
      out.ax = histAx[lastIdx];
      out.ay = histAy[lastIdx];
      return;
    }

    let lo = 0;
    let hi = histCount - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      const pMid = (histStart + mid) % MAX_HISTORY;
      if (histT[pMid] <= tQuery) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const i0 = getHistoryAtIndex(lo);
    const i1 = getHistoryAtIndex(hi);
    const t0 = histT[i0];
    const t1 = histT[i1];
    const span = t1 - t0;
    if (span <= 1e-14) {
      out.x = histX[i0];
      out.y = histY[i0];
      out.bx = histBx[i0];
      out.by = histBy[i0];
      out.ax = histAx[i0];
      out.ay = histAy[i0];
      return;
    }

    const s = clamp((tQuery - t0) / span, 0, 1);
    const s2 = s * s;
    const s3 = s2 * s;
    // Cubic Hermite basis functions using exact velocity c * beta
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;

    out.x = h00 * histX[i0] + h10 * span * (C_LIGHT * histBx[i0]) + h01 * histX[i1] + h11 * span * (C_LIGHT * histBx[i1]);
    out.y = h00 * histY[i0] + h10 * span * (C_LIGHT * histBy[i0]) + h01 * histY[i1] + h11 * span * (C_LIGHT * histBy[i1]);

    // Smooth Hermite velocity & linear acceleration
    out.bx = histBx[i0] + s * (histBx[i1] - histBx[i0]);
    out.by = histBy[i0] + s * (histBy[i1] - histBy[i0]);
    const bMagSq = out.bx * out.bx + out.by * out.by;
    if (bMagSq >= 0.992) {
      const scale = Math.sqrt(0.992 / bMagSq);
      out.bx *= scale;
      out.by *= scale;
    }
    out.ax = histAx[i0] + s * (histAx[i1] - histAx[i0]);
    out.ay = histAy[i0] + s * (histAy[i1] - histAy[i0]);
  }

  // Compute relativistic kinematics and force derivatives at (t, x, y, px, py)
  function computeDerivatives(t, x, y, momX, momY, out) {
    const betaTarget = clamp(params.beta0, 0.12, 0.95);
    const R0 = clamp(params.orbitRadius, 0.6, 2.6);
    const drive = clamp(params.undulatorDrive, 0.0, 1.2);
    const mode = Math.round(clamp(params.trajectoryMode, 0, 2));
    const damp = clamp(params.damping, 0.0, 0.25);

    const pSq = momX * momX + momY * momY;
    const gamma = Math.sqrt(1.0 + pSq);
    const vx = momX / gamma;
    const vy = momY / gamma;

    const gamma0 = 1.0 / Math.sqrt(1.0 - betaTarget * betaTarget);
    const pTarget = gamma0 * betaTarget;
    const omega0 = betaTarget / R0;

    let fx = impulseX;
    let fy = impulseY;

    if (mode === 0) {
      // Synchrotron cyclotron motion in perpendicular Bz with weak radial focusing + undulator ripple
      const Bz = (gamma0 * omega0) * (1.0 + 0.35 * drive * Math.sin(3.0 * omega0 * t));
      const kFocus = 0.14 * gamma0 * omega0 * omega0;
      fx += vy * Bz - kFocus * x;
      fy += -vx * Bz - kFocus * y;

      // Gentle synchrotron RF speed restoration when damping = 0 (or partial balance)
      const pMag = Math.sqrt(pSq);
      if (pMag > 1e-6 && damp < 1e-4) {
        const rfGain = 0.45 * omega0 * (pTarget - pMag) / pMag;
        fx += rfGain * momX;
        fy += rfGain * momY;
      }
    } else if (mode === 1) {
      // Relativistic anharmonic figure-8 / undulator Lissajous
      const kx = gamma0 * omega0 * omega0;
      const ky = 4.0 * gamma0 * omega0 * omega0 * (0.85 + 0.3 * drive);
      fx += -kx * x + 0.25 * drive * gamma0 * omega0 * Math.cos(omega0 * t);
      fy += -ky * y + 0.25 * drive * gamma0 * omega0 * Math.cos(2.0 * omega0 * t);

      const Ecur = gamma + 0.5 * kx * x * x + 0.5 * ky * y * y;
      const Eref = gamma0 + 0.35 * kx * R0 * R0;
      if (pSq > 1e-6 && damp < 1e-4) {
        const therm = 0.25 * omega0 * (Eref - Ecur) / (pSq + 0.25);
        fx += therm * momX;
        fy += therm * momY;
      }
    } else {
      // Collinear relativistic bremsstrahlung oscillator along x (with optional slight transverse undulation)
      const kx = 1.35 * gamma0 * omega0 * omega0;
      const ky = 3.2 * gamma0 * omega0 * omega0;
      fx += -kx * x;
      fy += -ky * y + drive * 0.55 * gamma0 * omega0 * Math.sin(2.0 * omega0 * t);
    }

    if (damp > 0) {
      // Relativistic damping proportional to gamma * p
      const drag = damp * 0.18 * gamma;
      fx -= drag * momX;
      fy -= drag * momY;
    }

    // Relativistic 3-acceleration a = dv/dt = (F - (v · F) v) / gamma
    const vDotF = vx * fx + vy * fy;
    const ax = (fx - vDotF * vx) / gamma;
    const ay = (fy - vDotF * vy) / gamma;

    out.vx = vx;
    out.vy = vy;
    out.fx = fx;
    out.fy = fy;
    out.ax = ax;
    out.ay = ay;
    out.gamma = gamma;
  }

  const k1 = { vx: 0, vy: 0, fx: 0, fy: 0, ax: 0, ay: 0, gamma: 1 };
  const k2 = { vx: 0, vy: 0, fx: 0, fy: 0, ax: 0, ay: 0, gamma: 1 };
  const k3 = { vx: 0, vy: 0, fx: 0, fy: 0, ax: 0, ay: 0, gamma: 1 };
  const k4 = { vx: 0, vy: 0, fx: 0, fy: 0, ax: 0, ay: 0, gamma: 1 };
  const sampleScratch = { x: 0, y: 0, bx: 0, by: 0, ax: 0, ay: 0 };

  function rk4Advance(h) {
    computeDerivatives(simTime, rx, ry, px, py, k1);
    computeDerivatives(
      simTime + 0.5 * h,
      rx + 0.5 * h * k1.vx,
      ry + 0.5 * h * k1.vy,
      px + 0.5 * h * k1.fx,
      py + 0.5 * h * k1.fy,
      k2
    );
    computeDerivatives(
      simTime + 0.5 * h,
      rx + 0.5 * h * k2.vx,
      ry + 0.5 * h * k2.vy,
      px + 0.5 * h * k2.fx,
      py + 0.5 * h * k2.fy,
      k3
    );
    computeDerivatives(
      simTime + h,
      rx + h * k3.vx,
      ry + h * k3.vy,
      px + h * k3.fx,
      py + h * k3.fy,
      k4
    );

    rx += (h / 6.0) * (k1.vx + 2.0 * k2.vx + 2.0 * k3.vx + k4.vx);
    ry += (h / 6.0) * (k1.vy + 2.0 * k2.vy + 2.0 * k3.vy + k4.vy);
    px += (h / 6.0) * (k1.fx + 2.0 * k2.fx + 2.0 * k3.fx + k4.fx);
    py += (h / 6.0) * (k1.fy + 2.0 * k2.fy + 2.0 * k3.fy + k4.fy);

    // Keep momentum bounded in ultra-extreme user impulse scenarios
    const pMag = Math.hypot(px, py);
    if (pMag > 14.0) {
      const s = 14.0 / pMag;
      px *= s;
      py *= s;
    }
    rx = clamp(rx, -4.8, 4.8);
    ry = clamp(ry, -4.8, 4.8);

    // Decay transient mouse kick smoothly
    impulseX *= Math.exp(-3.5 * h);
    impulseY *= Math.exp(-3.5 * h);

    simTime += h;

    computeDerivatives(simTime, rx, ry, px, py, k1);
    currentBx = k1.vx / C_LIGHT;
    currentBy = k1.vy / C_LIGHT;
    currentAx = k1.ax / C_LIGHT;
    currentAy = k1.ay / C_LIGHT;
    currentGamma = k1.gamma;
    currentBeta = Math.min(0.9999, Math.hypot(currentBx, currentBy));

    pushHistory(simTime, rx, ry, currentBx, currentBy, currentAx, currentAy);
  }

  /**
   * Exact Retarded-Time Liénard–Wiechert Field Solver at observation point (ox, oy, oz=0).
   * Solves f(t_ret) = t - t_ret - |r - r_s(t_ret)| / c = 0 via safeguarded Newton–Raphson.
   */
  function evaluateFieldAt(ox, oy, outField) {
    const firstIdx = histStart;
    const tMin = histCount > 0 ? histT[firstIdx] : simTime;
    const dxNow = ox - rx;
    const dyNow = oy - ry;
    const distNow = Math.sqrt(dxNow * dxNow + dyNow * dyNow + 1e-8);

    let tRet = clamp(simTime - distNow / C_LIGHT, tMin, simTime);
    let iters = 0;

    for (let m = 0; m < 7; m++) {
      iters++;
      sampleWorldline(tRet, sampleScratch);
      const Rx = ox - sampleScratch.x;
      const Ry = oy - sampleScratch.y;
      const R = Math.sqrt(Rx * Rx + Ry * Ry + 1e-10);
      const nx = Rx / R;
      const ny = Ry / R;
      const nDotBeta = nx * sampleScratch.bx + ny * sampleScratch.by;
      const kappa = Math.max(0.015, 1.0 - nDotBeta);
      const residual = simTime - tRet - R / C_LIGHT;
      const stepT = residual / kappa;
      tRet = clamp(tRet + stepT, tMin, simTime);
      if (Math.abs(residual) < 1e-8 || tRet === tMin) {
        break;
      }
    }

    sampleWorldline(tRet, sampleScratch);
    const Rx = ox - sampleScratch.x;
    const Ry = oy - sampleScratch.y;
    const RrawSq = Rx * Rx + Ry * Ry;
    const R = Math.sqrt(RrawSq + 0.0144); // Softened near-core radius r_soft = 0.12 for finite peak rendering
    const nx = Rx / R;
    const ny = Ry / R;

    const bx = sampleScratch.bx;
    const by = sampleScratch.by;
    const ax = sampleScratch.ax;
    const ay = sampleScratch.ay;

    const betaSq = Math.min(0.998, bx * bx + by * by);
    const oneMinusBetaSq = 1.0 - betaSq;
    const nDotBeta = nx * bx + ny * by;
    const kappa = Math.max(0.03, 1.0 - nDotBeta);
    const kappa3 = kappa * kappa * kappa;

    // Velocity (Coulomb-like Doppler) term: (n - beta)(1 - beta^2) / (kappa^3 * R^2)
    const ux = nx - bx;
    const uy = ny - by;
    const velFactor = oneMinusBetaSq / (kappa3 * R * R);
    const Evx = ux * velFactor;
    const Evy = uy * velFactor;

    // Radiation (acceleration) term: n x ((n - beta) x beta_dot) / (c * kappa^3 * R)
    // In 2D z-plane: w = (n - beta) x beta_dot has only z-component wz = ux * ay - uy * ax
    // And n x (0, 0, wz) = (ny * wz, -nx * wz, 0)
    const wz = ux * ay - uy * ax;
    const radFactor = 1.0 / (C_LIGHT * kappa3 * R);
    const Erx = ny * wz * radFactor;
    const Ery = -nx * wz * radFactor;

    const Ex = Evx + Erx;
    const Ey = Evy + Ery;
    // B = (1/c) n x E => only z-component Bz = (nx * Ey - ny * Ex) / c
    const Bz = (nx * Ey - ny * Ex) / C_LIGHT;

    // Poynting vector S = (1/mu_0) E x B = (1/mu_0) (Ey * Bz, -Ex * Bz, 0)
    const Sx = (Ey * Bz) / MU_0;
    const Sy = (-Ex * Bz) / MU_0;
    const Smag = Math.hypot(Sx, Sy);

    outField.Ex = Ex;
    outField.Ey = Ey;
    outField.Bz = Bz;
    outField.Sx = Sx;
    outField.Sy = Sy;
    outField.Smag = Smag;
    outField.tRet = tRet;
    outField.emitX = sampleScratch.x;
    outField.emitY = sampleScratch.y;
    outField.iters = iters;
    return outField;
  }

  // Gauss-Legendre / midpoint spherical surface quadrature verifying Larmor power invariant
  const N_THETA = 10;
  const N_PHI = 16;

  function computeRadiationObservables(dtDone) {
    // 1. Relativistic Larmor formula: P = (2/3) * gamma^6 * (|a|^2 - |beta x a|^2)
    // (Since 1/(4*pi*eps_0) = 1, q^2 / (6*pi*eps_0*c^3) = (2/3))
    const aSq = currentAx * currentAx + currentAy * currentAy;
    const crossZ = currentBx * currentAy - currentBy * currentAx;
    const gamma6 = Math.pow(currentGamma, 6);
    larmorPower = (2.0 / 3.0) * gamma6 * Math.max(0.0, aSq - crossZ * crossZ);

    // 2. Direct angular surface integral of emitted Poynting radiation power over 4*pi steradians:
    // dP_emit / dOmega = R^2 |S_rad| (1 - n·beta) = (1 / 4*pi) * |n x ((n - beta) x a)|^2 / (1 - n·beta)^5
    let fluxSum = 0.0;
    const dTheta = Math.PI / N_THETA;
    const dPhi = (2.0 * Math.PI) / N_PHI;
    for (let it = 0; it < N_THETA; it++) {
      const theta = (it + 0.5) * dTheta;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      for (let ip = 0; ip < N_PHI; ip++) {
        const phi = (ip + 0.5) * dPhi;
        const nx = sinT * Math.cos(phi);
        const ny = sinT * Math.sin(phi);
        const nz = cosT;

        const ux = nx - currentBx;
        const uy = ny - currentBy;
        const uz = nz;

        // cVec = u x a, with a = (ax, ay, 0)
        const cx = -uz * currentAy;
        const cy = uz * currentAx;
        const cz = ux * currentAy - uy * currentAx;

        // mVec = n x cVec
        const mx = ny * cz - nz * cy;
        const my = nz * cx - nx * cz;
        const mz = nx * cy - ny * cx;
        const mSq = mx * mx + my * my + mz * mz;

        const kap = Math.max(0.02, 1.0 - (nx * currentBx + ny * currentBy));
        const kap5 = kap * kap * kap * kap * kap;
        fluxSum += (mSq / (FOUR_PI * kap5)) * sinT * dTheta * dPhi;
      }
    }
    radiatedFluxIntegral = fluxSum;
    radiatedEnergy += larmorPower * dtDone;

    // 3. Evaluate retarded-time solver on 16 Eulerian far-field detector probes around R = 4.6
    let detSum = 0;
    let iterSum = 0;
    const detScratch = { Ex: 0, Ey: 0, Bz: 0, Sx: 0, Sy: 0, Smag: 0, tRet: 0, emitX: 0, emitY: 0, iters: 0 };
    const nDet = 16;
    for (let k = 0; k < nDet; k++) {
      const ang = (2.0 * Math.PI * k) / nDet;
      evaluateFieldAt(4.6 * Math.cos(ang), 4.6 * Math.sin(ang), detScratch);
      detSum += detScratch.Smag;
      iterSum += detScratch.iters;
    }
    detectorPoyntingMean = detSum / nDet;
    meanRetardedIterations = iterSum / nDet;
  }

  function initializeState() {
    histStart = 0;
    histCount = 0;
    impulseX = 0;
    impulseY = 0;
    radiatedEnergy = 0;

    const beta0 = clamp(params.beta0, 0.12, 0.95);
    const R0 = clamp(params.orbitRadius, 0.6, 2.6);
    const gamma0 = 1.0 / Math.sqrt(1.0 - beta0 * beta0);
    const p0 = gamma0 * beta0;
    const mode = Math.round(clamp(params.trajectoryMode, 0, 2));

    // Pre-integrate from t = -20 to t = 0 so retarded light-cones have exact smooth RK4 history everywhere
    const preRollTime = 20.0;
    const hPre = 0.015;
    const preSteps = Math.round(preRollTime / hPre);
    simTime = -preSteps * hPre;

    if (mode === 0) {
      rx = R0;
      ry = 0.0;
      px = 0.0;
      py = p0;
    } else if (mode === 1) {
      rx = 0.0;
      ry = 0.0;
      px = 0.78 * p0;
      py = 0.62 * p0;
    } else {
      rx = 0.0;
      ry = 0.0;
      px = p0;
      py = 0.0;
    }

    computeDerivatives(simTime, rx, ry, px, py, k1);
    currentBx = k1.vx / C_LIGHT;
    currentBy = k1.vy / C_LIGHT;
    currentAx = k1.ax / C_LIGHT;
    currentAy = k1.ay / C_LIGHT;
    currentGamma = k1.gamma;
    currentBeta = Math.hypot(currentBx, currentBy);
    pushHistory(simTime, rx, ry, currentBx, currentBy, currentAx, currentAy);

    for (let s = 0; s < preSteps; s++) {
      rk4Advance(hPre);
    }
    simTime = 0.0;
    const lastIdx = (histStart + histCount - 1) % MAX_HISTORY;
    histT[lastIdx] = 0.0;
    radiatedEnergy = 0.0;
    computeRadiationObservables(0.0);
  }

  function step(dt) {
    const baseDt = clamp(Number.isFinite(dt) && dt > 0 ? dt : params.dt, 0.001, 0.08);
    const maxSubDt = 0.016;
    const nSub = Math.max(1, Math.ceil(baseDt / maxSubDt));
    const h = baseDt / nSub;
    for (let i = 0; i < nSub; i++) {
      rk4Advance(h);
    }
    computeRadiationObservables(baseDt);
  }

  function reset() {
    initializeState();
  }

  function setParam(key, value) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    params[key] = num;
    if (key === 'trajectoryMode') {
      initializeState();
    }
  }

  function applyImpulse(ix, iy) {
    if (Number.isFinite(ix) && Number.isFinite(iy)) {
      impulseX = clamp(ix, -8.0, 8.0);
      impulseY = clamp(iy, -8.0, 8.0);
    }
  }

  function getTelemetry() {
    return {
      time: simTime,
      beta: currentBeta,
      gamma: currentGamma,
      larmorPower: larmorPower,
      radiatedFluxIntegral: radiatedFluxIntegral,
      kineticEnergy: currentGamma - 1.0,
      radiatedEnergy: radiatedEnergy,
      detectorPoyntingMean: detectorPoyntingMean,
      meanRetardedIterations: meanRetardedIterations
    };
  }

  function getState() {
    const trailLen = Math.min(histCount, 96);
    const trail = new Float64Array(trailLen * 3);
    for (let i = 0; i < trailLen; i++) {
      const idx = getHistoryAtIndex(histCount - trailLen + i);
      trail[i * 3] = histT[idx];
      trail[i * 3 + 1] = histX[idx];
      trail[i * 3 + 2] = histY[idx];
    }
    return {
      time: simTime,
      x: rx,
      y: ry,
      px: px,
      py: py,
      betaX: currentBx,
      betaY: currentBy,
      accelX: currentAx,
      accelY: currentAy,
      gamma: currentGamma,
      trail: trail
    };
  }

  initializeState();

  return {
    step,
    reset,
    getTelemetry,
    getState,
    setParam,
    params,
    evaluateFieldAt,
    applyImpulse
  };
}

function ensureLabStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aetheris-sim-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'aetheris-sim-lab-styles';
  style.textContent = `
    .sim-ctrl-wrap {
      display: flex;
      flex-direction: column;
      gap: 14px;
      color: #e2e8f0;
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      font-size: 13px;
      user-select: none;
    }
    .sim-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .sim-btn {
      flex: 1 1 auto;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(15, 23, 42, 0.78);
      color: #f1f5f9;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .sim-btn:hover {
      border-color: rgba(56, 189, 248, 0.7);
      background: rgba(30, 41, 59, 0.92);
      box-shadow: 0 0 14px rgba(56, 189, 248, 0.22);
    }
    .sim-btn--primary {
      border-color: rgba(0, 240, 255, 0.55);
      background: linear-gradient(135deg, rgba(0, 240, 255, 0.18), rgba(14, 116, 144, 0.28));
      color: #67e8f9;
    }
    .sim-preset-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .sim-preset-btn {
      flex: 1 1 30%;
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.2);
      background: rgba(7, 9, 15, 0.72);
      color: #94a3b8;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: center;
    }
    .sim-preset-btn:hover, .sim-preset-btn--active {
      border-color: rgba(0, 240, 255, 0.6);
      color: #e0f2fe;
      background: rgba(8, 47, 73, 0.55);
    }
    .sim-section-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: -6px;
    }
    .sim-telemetry-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .sim-tele-card {
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(7, 9, 15, 0.76);
      border: 1px solid rgba(148, 163, 184, 0.16);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .sim-tele-label {
      font-size: 10px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #94a3b8;
    }
    .sim-tele-val {
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 13px;
      font-weight: 600;
      color: #f8fafc;
    }
    .sim-sliders-box {
      display: flex;
      flex-direction: column;
      gap: 11px;
      padding: 12px;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.55);
      border: 1px solid rgba(148, 163, 184, 0.16);
    }
    .sim-slider-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sim-slider-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11.5px;
      color: #cbd5e1;
    }
    .sim-slider-val {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 11px;
      color: #38bdf8;
    }
    .sim-range {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(51, 65, 85, 0.85);
      outline: none;
    }
    .sim-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #38bdf8;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.8);
      cursor: pointer;
    }
    .sim-hint-banner {
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(14, 116, 144, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.24);
      font-size: 11px;
      line-height: 1.45;
      color: #bae6fd;
    }
  `;
  document.head.appendChild(style);
}

// Spectral Cherenkov-Synchrotron LUT (256 entries)
function buildSynchrotronLUT() {
  const lut = new Uint8ClampedArray(256 * 3);
  const stops = [
    [0.00, [7, 9, 15]],
    [0.18, [10, 28, 68]],
    [0.42, [0, 132, 214]],
    [0.68, [0, 240, 255]],
    [0.86, [186, 230, 253]],
    [1.00, [255, 250, 225]]
  ];
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j][0] && t <= stops[j + 1][0]) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const u = (t - s0[0]) / Math.max(1e-6, s1[0] - s0[0]);
    lut[i * 3] = Math.round(s0[1][0] + u * (s1[1][0] - s0[1][0]));
    lut[i * 3 + 1] = Math.round(s0[1][1] + u * (s1[1][1] - s0[1][1]));
    lut[i * 3 + 2] = Math.round(s0[1][2] + u * (s1[1][2] - s0[1][2]));
  }
  return lut;
}

export function createWorldLandmark(THREE) {
  const group = new THREE.Group();

  const setPos = (obj, x, y, z) => {
    if (obj && obj.position) {
      if (typeof obj.position.set === 'function') obj.position.set(x, y, z);
      else { obj.position.x = x; obj.position.y = y; obj.position.z = z; }
    }
  };
  const setRot = (obj, x, y, z) => {
    if (obj && obj.rotation) {
      if (typeof obj.rotation.set === 'function') obj.rotation.set(x, y, z);
      else { obj.rotation.x = x; obj.rotation.y = y; obj.rotation.z = z; }
    }
  };

  const matObsidian = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({ color: 0x0b1220, metalness: 0.85, roughness: 0.22 })
    : new THREE.MeshBasicMaterial({ color: 0x0b1220 });
  const matCyanGlow = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x00c8ff,
        emissiveIntensity: 1.6,
        metalness: 0.3,
        roughness: 0.2,
        transparent: true,
        opacity: 0.88
      })
    : new THREE.MeshBasicMaterial({ color: 0x00f0ff });
  const matBeamCone = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide || 2,
    depthWrite: false
  });

  // Base pedestal at y = 0..0.5
  if (THREE.CylinderGeometry && THREE.Mesh) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.5, 0.5, 32), matObsidian);
    setPos(base, 0, 0.25, 0);
    group.add(base);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.48, 5.4, 20), matObsidian);
    setPos(pillar, 0, 2.95, 0);
    group.add(pillar);
  }

  // Tilted superconducting synchrotron storage ring centered at y = 6.2
  const ringPivot = new THREE.Group();
  setPos(ringPivot, 0, 6.2, 0);
  setRot(ringPivot, 0.42, 0, -0.22);
  group.add(ringPivot);

  if (THREE.TorusGeometry && THREE.Mesh) {
    const mainRing = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.1, 18, 64), matObsidian);
    ringPivot.add(mainRing);
    const innerCoil = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.035, 12, 64), matCyanGlow);
    ringPivot.add(innerCoil);
  }

  // Nested eccentric Liénard–Wiechert wavefront shells (compressed forward to show Doppler beaming)
  const waveRings = [];
  if (THREE.TorusGeometry && THREE.Mesh) {
    for (let i = 0; i < 4; i++) {
      const rScale = 1.0 + i * 0.65;
      const wMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x00f0ff : 0x7dd3fc,
        transparent: true,
        opacity: 0.52 - i * 0.1
      });
      const wMesh = new THREE.Mesh(new THREE.TorusGeometry(rScale, 0.03, 12, 56), wMat);
      ringPivot.add(wMesh);
      waveRings.push({ mesh: wMesh, index: i });
    }
  }

  // Orbiting relativistic charge carrier + forward headlight radiation cone
  const chargeCarrier = new THREE.Group();
  ringPivot.add(chargeCarrier);

  if (THREE.SphereGeometry && THREE.Mesh) {
    const chargeSphere = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 20), matCyanGlow);
    chargeCarrier.add(chargeSphere);
  }
  if (THREE.ConeGeometry && THREE.Mesh) {
    const headlight = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.8, 24, 1, true), matBeamCone);
    // Orient cone forward along tangent (+y in local carrier frame)
    setPos(headlight, 0, 1.45, 0);
    setRot(headlight, Math.PI, 0, 0);
    chargeCarrier.add(headlight);
  }

  if (THREE.PointLight) {
    const light = new THREE.PointLight(0x00f0ff, 2.2, 16);
    setPos(light, 0, 6.5, 0);
    group.add(light);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    const angle = t * 2.6;
    const R = 2.5;
    const cx = R * Math.cos(angle);
    const cy = R * Math.sin(angle);
    setPos(chargeCarrier, cx, cy, 0);
    // Tangent direction (-sin, cos, 0) corresponds to rotation.z = angle
    setRot(chargeCarrier, 0, 0, angle);

    // Animate retarded wavefront shells bunched in the instantaneous velocity direction
    const tx = -Math.sin(angle);
    const ty = Math.cos(angle);
    for (let i = 0; i < waveRings.length; i++) {
      const phase = ((t * 1.35 + i * 0.25) % 1.0);
      const rad = 0.35 + phase * 3.2;
      const dopplerShift = 0.72 * phase * 2.1;
      const wm = waveRings[i].mesh;
      setPos(wm, cx - tx * dopplerShift, cy - ty * dopplerShift, 0);
      if (wm.scale && typeof wm.scale.setScalar === 'function') {
        wm.scale.setScalar(rad / (1.0 + i * 0.65));
      }
      if (wm.material) {
        wm.material.opacity = Math.max(0.05, 0.68 * (1.0 - phase));
      }
    }
    setRot(ringPivot, 0.42 + 0.08 * Math.sin(t * 0.7), t * 0.25, -0.22);
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureLabStyles();
  const sim = createSimulation();
  const lut = buildSynchrotronLUT();

  canvasContainer.innerHTML = '';
  controlsContainer.innerHTML = '';
  canvasContainer.style.position = 'relative';

  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.cursor = 'crosshair';
  canvasContainer.appendChild(canvas);

  const ctx = canvas.getContext('2d');

  // Offscreen low-res field buffer upscaled smoothly for crisp 60fps retarded-time field visualization
  const FIELD_W = 148;
  const FIELD_H = 104;
  const offCanvas = document.createElement('canvas');
  offCanvas.width = FIELD_W;
  offCanvas.height = FIELD_H;
  const offCtx = offCanvas.getContext('2d');
  const imgData = offCtx.createImageData(FIELD_W, FIELD_H);
  const pixels = imgData.data;

  const WORLD_HALF_Y = 5.6;
  let probePoint = { active: true, x: 2.9, y: 1.8 };
  let isDragging = false;
  let paused = false;
  let rafId = null;
  let lastFrameTs = 0;

  function resizeCanvas() {
    const rect = canvasContainer.getBoundingClientRect();
    const cssW = Math.max(320, Math.floor(rect.width || canvasContainer.clientWidth || 800));
    const cssH = Math.max(260, Math.floor(rect.height || canvasContainer.clientHeight || 520));
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const tw = Math.floor(cssW * dpr);
    const th = Math.floor(cssH * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
  }

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const aspect = w / h;
    const halfX = WORLD_HALF_Y * aspect;
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / h) * 2;
    return { x: nx * halfX, y: ny * WORLD_HALF_Y };
  }

  function onPointerDown(e) {
    isDragging = true;
    const pt = screenToWorld(e.clientX, e.clientY);
    probePoint = { active: true, x: pt.x, y: pt.y };
    const st = sim.getState();
    sim.applyImpulse((pt.x - st.x) * 0.85, (pt.y - st.y) * 0.85);
    if (paused) renderScene();
  }

  function onPointerMove(e) {
    if (!isDragging) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    probePoint = { active: true, x: pt.x, y: pt.y };
    const st = sim.getState();
    sim.applyImpulse((pt.x - st.x) * 0.65, (pt.y - st.y) * 0.65);
    if (paused) renderScene();
  }

  function onPointerUp() {
    isDragging = false;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  // Controls UI
  const wrap = document.createElement('div');
  wrap.className = 'sim-ctrl-wrap';

  // Transport buttons
  const btnRow = document.createElement('div');
  btnRow.className = 'sim-btn-row';
  const btnPause = document.createElement('button');
  btnPause.className = 'sim-btn sim-btn--primary';
  btnPause.textContent = 'Pause';
  const btnStep = document.createElement('button');
  btnStep.className = 'sim-btn';
  btnStep.textContent = 'Step';
  const btnReset = document.createElement('button');
  btnReset.className = 'sim-btn';
  btnReset.textContent = 'Reset';
  btnRow.append(btnPause, btnStep, btnReset);

  // Trajectory Mode Presets
  const modeTitle = document.createElement('div');
  modeTitle.className = 'sim-section-title';
  modeTitle.textContent = 'Relativistic Trajectory Regime';
  const presetRow = document.createElement('div');
  presetRow.className = 'sim-preset-row';
  const modeLabels = ['Synchrotron', 'Undulator Fig-8', 'Bremsstrahlung'];
  const presetBtns = modeLabels.map((lbl, idx) => {
    const b = document.createElement('button');
    b.className = 'sim-preset-btn' + (idx === 0 ? ' sim-preset-btn--active' : '');
    b.textContent = lbl;
    b.addEventListener('click', () => {
      presetBtns.forEach((el, j) => el.classList.toggle('sim-preset-btn--active', j === idx));
      sim.setParam('trajectoryMode', idx);
      renderScene();
      updateTelemetryDOM();
    });
    presetRow.appendChild(b);
    return b;
  });

  // Telemetry Grid
  const teleTitle = document.createElement('div');
  teleTitle.className = 'sim-section-title';
  teleTitle.textContent = 'Relativistic Invariants & Poynting Telemetry';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'sim-telemetry-grid';

  const teleDefs = [
    { key: 'beta', label: 'Speed β = v/c', fmt: (v) => v.toFixed(4) },
    { key: 'gamma', label: 'Lorentz Factor γ', fmt: (v) => v.toFixed(3) },
    { key: 'larmorPower', label: 'Larmor Power P', fmt: (v) => v.toFixed(3) },
    { key: 'radiatedFluxIntegral', label: '∮ S_rad·n dΩ', fmt: (v) => v.toFixed(3) },
    { key: 'radiatedEnergy', label: 'Radiated ∫ P dt', fmt: (v) => v.toFixed(2) },
    { key: 'meanRetardedIterations', label: 'Newton t_ret Iters', fmt: (v) => v.toFixed(2) }
  ];
  const teleValEls = {};
  for (const d of teleDefs) {
    const card = document.createElement('div');
    card.className = 'sim-tele-card';
    const lEl = document.createElement('div');
    lEl.className = 'sim-tele-label';
    lEl.textContent = d.label;
    const vEl = document.createElement('div');
    vEl.className = 'sim-tele-val';
    vEl.textContent = '0.000';
    card.append(lEl, vEl);
    teleGrid.appendChild(card);
    teleValEls[d.key] = { el: vEl, fmt: d.fmt };
  }

  // Parameter sliders
  const slidersTitle = document.createElement('div');
  slidersTitle.className = 'sim-section-title';
  slidersTitle.textContent = 'Electrodynamic Parameters';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'sim-sliders-box';

  const sliderConfigs = [
    { key: 'beta0', label: 'Relativistic β₀ (v/c)', min: 0.20, max: 0.94, step: 0.01, fmt: (v) => v.toFixed(2) },
    { key: 'orbitRadius', label: 'Cyclotron Scale R₀', min: 0.80, max: 2.40, step: 0.05, fmt: (v) => v.toFixed(2) },
    { key: 'undulatorDrive', label: 'Undulator Harmonic', min: 0.00, max: 1.00, step: 0.02, fmt: (v) => v.toFixed(2) },
    { key: 'damping', label: 'Radiation Damping', min: 0.00, max: 0.20, step: 0.01, fmt: (v) => v.toFixed(2) }
  ];

  for (const cfg of sliderConfigs) {
    const row = document.createElement('div');
    row.className = 'sim-slider-row';
    const head = document.createElement('div');
    head.className = 'sim-slider-head';
    const lbl = document.createElement('span');
    lbl.textContent = cfg.label;
    const valSpan = document.createElement('span');
    valSpan.className = 'sim-slider-val';
    valSpan.textContent = cfg.fmt(sim.params[cfg.key]);
    head.append(lbl, valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'sim-range';
    input.min = String(cfg.min);
    input.max = String(cfg.max);
    input.step = String(cfg.step);
    input.value = String(sim.params[cfg.key]);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      valSpan.textContent = cfg.fmt(v);
      sim.setParam(cfg.key, v);
    });
    row.append(head, input);
    slidersBox.appendChild(row);
  }

  const hint = document.createElement('div');
  hint.className = 'sim-hint-banner';
  hint.textContent = 'Click or drag anywhere in space to inspect the exact retarded-time light-cone ray r_s(t_ret) → r and apply an electromagnetic impulse.';

  wrap.append(btnRow, modeTitle, presetRow, teleTitle, teleGrid, slidersTitle, slidersBox, hint);
  controlsContainer.appendChild(wrap);

  const fieldScratch = { Ex: 0, Ey: 0, Bz: 0, Sx: 0, Sy: 0, Smag: 0, tRet: 0, emitX: 0, emitY: 0, iters: 0 };

  function renderScene() {
    resizeCanvas();
    const W = canvas.width;
    const H = canvas.height;
    const aspect = W / Math.max(1, H);
    const halfX = WORLD_HALF_Y * aspect;

    // 1. Compute exact Liénard–Wiechert Poynting flux heatmap on FIELD_W x FIELD_H grid
    for (let pyIdx = 0; pyIdx < FIELD_H; pyIdx++) {
      const wy = WORLD_HALF_Y * (1.0 - (2.0 * (pyIdx + 0.5)) / FIELD_H);
      for (let pxIdx = 0; pxIdx < FIELD_W; pxIdx++) {
        const wx = halfX * ((2.0 * (pxIdx + 0.5)) / FIELD_W - 1.0);
        sim.evaluateFieldAt(wx, wy, fieldScratch);

        // Logarithmic HDR compression of Poynting flux |S| + subtle retarded wavefront phase ripple
        const sLog = Math.log1p(fieldScratch.Smag * 34.0) / 4.25;
        const waveCrest = 0.5 + 0.5 * Math.cos(fieldScratch.tRet * 9.0);
        const intensity = clamp(sLog * (0.86 + 0.14 * waveCrest), 0, 1);
        const lutIdx = Math.min(255, Math.floor(intensity * 255)) * 3;

        const pOff = (pyIdx * FIELD_W + pxIdx) * 4;
        pixels[pOff] = lut[lutIdx];
        pixels[pOff + 1] = lut[lutIdx + 1];
        pixels[pOff + 2] = lut[lutIdx + 2];
        pixels[pOff + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(offCanvas, 0, 0, W, H);

    const worldToPx = (wx, wy) => ({
      x: ((wx / halfX) * 0.5 + 0.5) * W,
      y: (0.5 - (wy / WORLD_HALF_Y) * 0.5) * H
    });

    // Subtle cosmic coordinate grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 1;
    for (let gx = Math.ceil(-halfX); gx <= Math.floor(halfX); gx++) {
      const p = worldToPx(gx, 0);
      ctx.beginPath();
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, H);
      ctx.stroke();
    }
    for (let gy = -5; gy <= 5; gy++) {
      const p = worldToPx(0, gy);
      ctx.beginPath();
      ctx.moveTo(0, p.y);
      ctx.lineTo(W, p.y);
      ctx.stroke();
    }

    const st = sim.getState();
    const trail = st.trail;
    const nPts = trail.length / 3;

    // 2. Expanding causal light-spheres centered at historical emission events along the trail
    ctx.lineWidth = 1.15;
    for (let i = 0; i < nPts; i += 6) {
      const tEmit = trail[i * 3];
      const ex = trail[i * 3 + 1];
      const ey = trail[i * 3 + 2];
      const radiusWorld = (st.time - tEmit) * C_LIGHT;
      if (radiusWorld > 0.05 && radiusWorld < halfX * 2.1) {
        const center = worldToPx(ex, ey);
        const radPx = (radiusWorld / halfX) * 0.5 * W;
        const alpha = clamp(0.28 * (1.0 - radiusWorld / 11.0), 0.03, 0.28);
        ctx.strokeStyle = `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(center.x, center.y, radPx, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 3. Relativistic worldline trail
    if (nPts > 1) {
      ctx.beginPath();
      for (let i = 0; i < nPts; i++) {
        const pt = worldToPx(trail[i * 3 + 1], trail[i * 3 + 2]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // 4. Retarded light-cone causal connection to interactive observer probe
    if (probePoint.active) {
      sim.evaluateFieldAt(probePoint.x, probePoint.y, fieldScratch);
      const obsPx = worldToPx(probePoint.x, probePoint.y);
      const emitPx = worldToPx(fieldScratch.emitX, fieldScratch.emitY);

      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(emitPx.x, emitPx.y);
      ctx.lineTo(obsPx.x, obsPx.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Retarded emission event marker
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(emitPx.x, emitPx.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Observer reticle + Poynting vector arrow
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(obsPx.x, obsPx.y, 6.5, 0, Math.PI * 2);
      ctx.stroke();

      const sNorm = Math.hypot(fieldScratch.Sx, fieldScratch.Sy);
      if (sNorm > 1e-9) {
        const arrowLen = Math.min(42, 14 + Math.log1p(sNorm * 80) * 8);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(obsPx.x, obsPx.y);
        ctx.lineTo(
          obsPx.x + (fieldScratch.Sx / sNorm) * arrowLen,
          obsPx.y - (fieldScratch.Sy / sNorm) * arrowLen
        );
        ctx.stroke();
      }
    }

    // 5. Relativistic 1/gamma beaming cone & instantaneous charge position
    const chargePx = worldToPx(st.x, st.y);
    const bMag = Math.hypot(st.betaX, st.betaY);
    if (bMag > 0.05) {
      const heading = Math.atan2(-st.betaY, st.betaX);
      const halfCone = 1.0 / Math.max(1.05, st.gamma);
      const coneLen = 68;
      const grad = ctx.createRadialGradient(chargePx.x, chargePx.y, 2, chargePx.x, chargePx.y, coneLen);
      grad.addColorStop(0, 'rgba(0, 240, 255, 0.48)');
      grad.addColorStop(1, 'rgba(0, 240, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(chargePx.x, chargePx.y);
      ctx.arc(chargePx.x, chargePx.y, coneLen, heading - halfCone, heading + halfCone);
      ctx.closePath();
      ctx.fill();
    }

    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(chargePx.x, chargePx.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function updateTelemetryDOM() {
    const tele = sim.getTelemetry();
    for (const k of Object.keys(teleValEls)) {
      if (Number.isFinite(tele[k])) {
        teleValEls[k].el.textContent = teleValEls[k].fmt(tele[k]);
      }
    }
  }

  function tick(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const elapsed = Math.min(0.04, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (!paused) {
      sim.step(elapsed);
      renderScene();
      updateTelemetryDOM();
    }
    rafId = requestAnimationFrame(tick);
  }

  function pause() {
    paused = true;
    btnPause.textContent = 'Resume';
  }

  function resume() {
    if (!paused) return;
    paused = false;
    lastFrameTs = 0;
    btnPause.textContent = 'Pause';
  }

  function singleStep() {
    pause();
    sim.step(sim.params.dt);
    renderScene();
    updateTelemetryDOM();
  }

  function resetLab() {
    sim.reset();
    renderScene();
    updateTelemetryDOM();
  }

  btnPause.addEventListener('click', () => {
    if (paused) resume();
    else pause();
  });
  btnStep.addEventListener('click', singleStep);
  btnReset.addEventListener('click', resetLab);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      renderScene();
    });
    resizeObserver.observe(canvasContainer);
  }

  renderScene();
  updateTelemetryDOM();
  rafId = requestAnimationFrame(tick);

  return {
    destroy() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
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
  id: 'lienard-wiechert',
  title: 'Relativistic Liénard–Wiechert Radiation',
  domain: 'Relativistic Electrodynamics',
  coordinates: { x: 85, z: 0 },
  color: '#00f0ff',
  equationsLatex: String.raw`\begin{aligned}
\mathbf{E}(\mathbf{r}, t) &= \frac{q}{4\pi\varepsilon_0}\left[\frac{(\mathbf{n}-\boldsymbol{\beta})(1-\beta^2)}{(1-\mathbf{n}\cdot\boldsymbol{\beta})^3 R^2} + \frac{\mathbf{n}\times\big((\mathbf{n}-\boldsymbol{\beta})\times\dot{\boldsymbol{\beta}}\big)}{c(1-\mathbf{n}\cdot\boldsymbol{\beta})^3 R}\right]_{t_{\text{ret}}} \\
t_{\text{ret}} &= t - \frac{|\mathbf{r}-\mathbf{r}_s(t_{\text{ret}})|}{c}, \qquad P_{\text{Larmor}} = \frac{q^2\gamma^6}{6\pi\varepsilon_0 c}\left(|\dot{\boldsymbol{\beta}}|^2 - |\boldsymbol{\beta}\times\dot{\boldsymbol{\beta}}|^2\right)
\end{aligned}`,
  summary:
    'Exact Newton–Raphson retarded-time light-cone solver coupled to an RK4 relativistic charge integrator, revealing synchrotron headlight beaming (1/γ), Doppler wavefront compression, and Larmor power invariance.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
