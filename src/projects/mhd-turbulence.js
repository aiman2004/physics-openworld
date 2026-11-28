import { registerProject } from './registry.js';

/**
 * 2D Incompressible Magnetohydrodynamic (MHD) Orszag–Tang & Reconnection Turbulence
 *
 * Numerical Methods:
 * 1. Pseudo-spectral 2D Fourier formulation on [0, 2*pi)^2 (N x N = 64 x 64) evolving
 *    vorticity omega = (nabla x u)_z = -nabla^2 psi and magnetic vector potential A_z
 *    with B = (d_y A_z, -d_x A_z) and current density J_z = -nabla^2 A_z:
 *      d_t omega + u · nabla omega = B · nabla J_z + nu nabla^2 omega
 *      d_t A_z   + u · nabla A_z   = eta nabla^2 A_z
 * 2. Exact Orszag 2/3-rule spectral dealiasing mask (|k_x|, |k_y| <= floor(N / 3) = 21)
 *    eliminating quadratic aliasing instabilities.
 * 3. Integrating-Factor 4th-Order Runge–Kutta (IF-RK4) treating visco-resistive dissipation
 *    exp(-nu k^2 dt) and exp(-eta k^2 dt) analytically for unconditional diffusive stability.
 * 4. Tracks ideal quadratic invariants: Total Energy E = E_kin + E_mag, Cross-Helicity <u · B>,
 *    Mean-Square Magnetic Potential <A_z^2>, Enstrophy <omega^2>/2, and Peak Current |J_z|_max.
 */

const GRID_N = 64;
const TOTAL_CELLS = GRID_N * GRID_N;
const TWO_PI = 2.0 * Math.PI;
const DX = TWO_PI / GRID_N;
const K_CUT = Math.floor(GRID_N / 3); // 21 for N = 64 (exact 2/3 Orszag dealiasing)

const DEFAULT_PARAMS = {
  viscosity: 0.0025,       // Kinematic viscosity nu
  resistivity: 0.0025,     // Magnetic diffusivity / resistivity eta
  alfvenAmplitude: 1.0,    // Initial magnetic field amplitude B_0
  initialPreset: 0,        // 0: Orszag-Tang Vortex, 1: Double Harris Current Sheet Reconnection
  displayField: 0,         // 0: Current Density J_z + Iso-A_z lines, 1: Vorticity omega, 2: Magnetic Energy |B|^2
  dt: 0.01                 // IF-RK4 timestep
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Precomputed bit-reversal & Radix-2 twiddle tables for N = 64
const BIT_REV_64 = new Uint8Array(GRID_N);
for (let i = 0, j = 0; i < GRID_N; i++) {
  BIT_REV_64[i] = j;
  let m = GRID_N >> 1;
  while (m >= 1 && j >= m) {
    j -= m;
    m >>= 1;
  }
  j += m;
}
const TWIDDLE_FWD_RE = new Float64Array(GRID_N);
const TWIDDLE_FWD_IM = new Float64Array(GRID_N);
const TWIDDLE_INV_RE = new Float64Array(GRID_N);
const TWIDDLE_INV_IM = new Float64Array(GRID_N);
for (let len = 2; len <= GRID_N; len <<= 1) {
  const half = len >> 1;
  const baseAng = TWO_PI / len;
  for (let k = 0; k < half; k++) {
    TWIDDLE_FWD_RE[half + k] = Math.cos(-baseAng * k);
    TWIDDLE_FWD_IM[half + k] = Math.sin(-baseAng * k);
    TWIDDLE_INV_RE[half + k] = Math.cos(baseAng * k);
    TWIDDLE_INV_IM[half + k] = Math.sin(baseAng * k);
  }
}

// Pure-JS in-place Radix-2 1D & 2D FFT
function fft1D(re, im, offset, stride, n, inverse) {
  for (let i = 0; i < n; i++) {
    const j = BIT_REV_64[i];
    if (i < j) {
      const iIdx = offset + i * stride;
      const jIdx = offset + j * stride;
      const tr = re[iIdx];
      const ti = im[iIdx];
      re[iIdx] = re[jIdx];
      im[iIdx] = im[jIdx];
      re[jIdx] = tr;
      im[jIdx] = ti;
    }
  }

  const twRe = inverse ? TWIDDLE_INV_RE : TWIDDLE_FWD_RE;
  const twIm = inverse ? TWIDDLE_INV_IM : TWIDDLE_FWD_IM;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    for (let start = 0; start < n; start += len) {
      const base = offset + start * stride;
      for (let k = 0; k < half; k++) {
        const wR = twRe[half + k];
        const wI = twIm[half + k];
        const uIdx = base + k * stride;
        const vIdx = uIdx + half * stride;
        const vr = re[vIdx] * wR - im[vIdx] * wI;
        const vi = re[vIdx] * wI + im[vIdx] * wR;
        const ur = re[uIdx];
        const ui = im[uIdx];
        re[uIdx] = ur + vr;
        im[uIdx] = ui + vi;
        re[vIdx] = ur - vr;
        im[vIdx] = ui - vi;
      }
    }
  }

  if (inverse) {
    const invN = 1.0 / n;
    for (let i = 0; i < n; i++) {
      const idx = offset + i * stride;
      re[idx] *= invN;
      im[idx] *= invN;
    }
  }
}

function fft2D(re, im, n, inverse) {
  for (let row = 0; row < n; row++) {
    fft1D(re, im, row * n, 1, n, inverse);
  }
  for (let col = 0; col < n; col++) {
    fft1D(re, im, col, n, n, inverse);
  }
}

export function createSimulation(customParams = {}) {
  const params = { ...DEFAULT_PARAMS, ...(customParams || {}) };

  // Spectral state: vorticity omega_hat and magnetic vector potential A_hat
  const wHatRe = new Float64Array(TOTAL_CELLS);
  const wHatIm = new Float64Array(TOTAL_CELLS);
  const aHatRe = new Float64Array(TOTAL_CELLS);
  const aHatIm = new Float64Array(TOTAL_CELLS);

  // Physical-space fields kept synchronized for telemetry & visualization
  const physOmega = new Float64Array(TOTAL_CELLS);
  const physA = new Float64Array(TOTAL_CELLS);
  const physJz = new Float64Array(TOTAL_CELLS);
  const physBsq = new Float64Array(TOTAL_CELLS);

  // Spectral wavevectors & Orszag 2/3 dealiasing mask
  const kxGrid = new Float64Array(TOTAL_CELLS);
  const kyGrid = new Float64Array(TOTAL_CELLS);
  const kSqGrid = new Float64Array(TOTAL_CELLS);
  const invKSqGrid = new Float64Array(TOTAL_CELLS);
  const dealiasMask = new Uint8Array(TOTAL_CELLS);

  for (let iy = 0; iy < GRID_N; iy++) {
    const ky = iy < GRID_N / 2 ? iy : iy - GRID_N;
    for (let ix = 0; ix < GRID_N; ix++) {
      const kx = ix < GRID_N / 2 ? ix : ix - GRID_N;
      const idx = iy * GRID_N + ix;
      kxGrid[idx] = kx;
      kyGrid[idx] = ky;
      const k2 = kx * kx + ky * ky;
      kSqGrid[idx] = k2;
      invKSqGrid[idx] = k2 > 0 ? 1.0 / k2 : 0.0;
      dealiasMask[idx] = (Math.abs(kx) <= K_CUT && Math.abs(ky) <= K_CUT) ? 1 : 0;
    }
  }

  // Packed complex-pair FFT scratch buffers:
  // Since physical derivatives (ux, uy), (wx, wy), (bx, by), (jx, jy) are purely real,
  // z = f + i*g has Fourier transform Z_k = F_k + i*G_k, cutting 2D IFFTs per stage in HALF (4 instead of 8)!
  const uPackRe = new Float64Array(TOTAL_CELLS);
  const uPackIm = new Float64Array(TOTAL_CELLS);
  const wPackRe = new Float64Array(TOTAL_CELLS);
  const wPackIm = new Float64Array(TOTAL_CELLS);
  const bPackRe = new Float64Array(TOTAL_CELLS);
  const bPackIm = new Float64Array(TOTAL_CELLS);
  const jPackRe = new Float64Array(TOTAL_CELLS);
  const jPackIm = new Float64Array(TOTAL_CELLS);

  // Cached Integrating-Factor exponential tables
  const ewHalfArr = new Float64Array(TOTAL_CELLS);
  const ewFullArr = new Float64Array(TOTAL_CELLS);
  const eaHalfArr = new Float64Array(TOTAL_CELLS);
  const eaFullArr = new Float64Array(TOTAL_CELLS);
  let cachedH = -1.0;
  let cachedNu = -1.0;
  let cachedEta = -1.0;

  function ensureExpTables(h, nu, eta) {
    if (h === cachedH && nu === cachedNu && eta === cachedEta) return;
    cachedH = h;
    cachedNu = nu;
    cachedEta = eta;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      const k2 = kSqGrid[i];
      const ewH = Math.exp(-0.5 * nu * k2 * h);
      const eaH = Math.exp(-0.5 * eta * k2 * h);
      ewHalfArr[i] = ewH;
      ewFullArr[i] = ewH * ewH;
      eaHalfArr[i] = eaH;
      eaFullArr[i] = eaH * eaH;
    }
  }

  // RK4 stage buffers
  const wStageRe = new Float64Array(TOTAL_CELLS);
  const wStageIm = new Float64Array(TOTAL_CELLS);
  const aStageRe = new Float64Array(TOTAL_CELLS);
  const aStageIm = new Float64Array(TOTAL_CELLS);

  const kw1Re = new Float64Array(TOTAL_CELLS);
  const kw1Im = new Float64Array(TOTAL_CELLS);
  const ka1Re = new Float64Array(TOTAL_CELLS);
  const ka1Im = new Float64Array(TOTAL_CELLS);

  const kw2Re = new Float64Array(TOTAL_CELLS);
  const kw2Im = new Float64Array(TOTAL_CELLS);
  const ka2Re = new Float64Array(TOTAL_CELLS);
  const ka2Im = new Float64Array(TOTAL_CELLS);

  const kw3Re = new Float64Array(TOTAL_CELLS);
  const kw3Im = new Float64Array(TOTAL_CELLS);
  const ka3Re = new Float64Array(TOTAL_CELLS);
  const ka3Im = new Float64Array(TOTAL_CELLS);

  const kw4Re = new Float64Array(TOTAL_CELLS);
  const kw4Im = new Float64Array(TOTAL_CELLS);
  const ka4Re = new Float64Array(TOTAL_CELLS);
  const ka4Im = new Float64Array(TOTAL_CELLS);

  let simTime = 0.0;
  let kineticEnergy = 0.0;
  let magneticEnergy = 0.0;
  let totalEnergy = 0.0;
  let crossHelicity = 0.0;
  let meanSquarePotential = 0.0;
  let enstrophy = 0.0;
  let peakCurrentDensity = 0.0;

  // Evaluate dealiased nonlinear spectral derivatives using Hermitian-packed 2D FFTs:
  //   N_omega = FFT( -u · nabla omega + B · nabla J_z )
  //   N_A     = FFT(  u_x B_y - u_y B_x )
  function computeNonlinearRHS(inWRe, inWIm, inARe, inAIm, outWRe, outWIm, outARe, outAIm) {
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (!dealiasMask[i]) {
        uPackRe[i] = uPackIm[i] = wPackRe[i] = wPackIm[i] = 0.0;
        bPackRe[i] = bPackIm[i] = jPackRe[i] = jPackIm[i] = 0.0;
        continue;
      }
      const kx = kxGrid[i];
      const ky = kyGrid[i];
      const k2 = kSqGrid[i];
      const invK2 = invKSqGrid[i];

      const wr = inWRe[i];
      const wi = inWIm[i];
      const ar = inARe[i];
      const ai = inAIm[i];

      // Pack U_k = ux_hat + i * uy_hat:
      // ux_hat = (-ky*wi + i*ky*wr)*invK2,  i*uy_hat = (kx*wr + i*kx*wi)*invK2
      uPackRe[i] = (-ky * wi + kx * wr) * invK2;
      uPackIm[i] = (ky * wr + kx * wi) * invK2;

      // Pack gradW_k = wx_hat + i * wy_hat:
      // wx_hat = -kx*wi + i*kx*wr,  i*wy_hat = -ky*wr - i*ky*wi
      wPackRe[i] = -kx * wi - ky * wr;
      wPackIm[i] = kx * wr - ky * wi;

      // Pack B_k = bx_hat + i * by_hat:
      bPackRe[i] = -ky * ai + kx * ar;
      bPackIm[i] = ky * ar + kx * ai;

      // Pack gradJ_k = jx_hat + i * jy_hat:
      const k2ar = k2 * ar;
      const k2ai = k2 * ai;
      jPackRe[i] = -kx * k2ai - ky * k2ar;
      jPackIm[i] = kx * k2ar - ky * k2ai;
    }

    fft2D(uPackRe, uPackIm, GRID_N, true);
    fft2D(wPackRe, wPackIm, GRID_N, true);
    fft2D(bPackRe, bPackIm, GRID_N, true);
    fft2D(jPackRe, jPackIm, GRID_N, true);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const ux = uPackRe[i];
      const uy = uPackIm[i];
      const bx = bPackRe[i];
      const by = bPackIm[i];

      outWRe[i] = -ux * wPackRe[i] - uy * wPackIm[i] + bx * jPackRe[i] + by * jPackIm[i];
      outWIm[i] = 0.0;

      outARe[i] = ux * by - uy * bx;
      outAIm[i] = 0.0;
    }

    fft2D(outWRe, outWIm, GRID_N, false);
    fft2D(outARe, outAIm, GRID_N, false);

    outWRe[0] = 0.0;
    outWIm[0] = 0.0;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (!dealiasMask[i]) {
        outWRe[i] = 0.0;
        outWIm[i] = 0.0;
        outARe[i] = 0.0;
        outAIm[i] = 0.0;
      }
    }
  }

  // Integrating-Factor RK4 step advancing wHat and aHat by h
  function ifRk4Step(h) {
    const nu = Math.max(0.0, params.viscosity);
    const eta = Math.max(0.0, params.resistivity);
    ensureExpTables(h, nu, eta);

    // Stage 1 at t_n
    computeNonlinearRHS(wHatRe, wHatIm, aHatRe, aHatIm, kw1Re, kw1Im, ka1Re, ka1Im);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const ewHalf = ewHalfArr[i];
      const eaHalf = eaHalfArr[i];
      wStageRe[i] = ewHalf * (wHatRe[i] + 0.5 * h * kw1Re[i]);
      wStageIm[i] = ewHalf * (wHatIm[i] + 0.5 * h * kw1Im[i]);
      aStageRe[i] = eaHalf * (aHatRe[i] + 0.5 * h * ka1Re[i]);
      aStageIm[i] = eaHalf * (aHatIm[i] + 0.5 * h * ka1Im[i]);
    }

    // Stage 2 at t_n + h/2
    computeNonlinearRHS(wStageRe, wStageIm, aStageRe, aStageIm, kw2Re, kw2Im, ka2Re, ka2Im);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const ewHalf = ewHalfArr[i];
      const eaHalf = eaHalfArr[i];
      wStageRe[i] = ewHalf * wHatRe[i] + 0.5 * h * kw2Re[i];
      wStageIm[i] = ewHalf * wHatIm[i] + 0.5 * h * kw2Im[i];
      aStageRe[i] = eaHalf * aHatRe[i] + 0.5 * h * ka2Re[i];
      aStageIm[i] = eaHalf * aHatIm[i] + 0.5 * h * ka2Im[i];
    }

    // Stage 3 at t_n + h/2
    computeNonlinearRHS(wStageRe, wStageIm, aStageRe, aStageIm, kw3Re, kw3Im, ka3Re, ka3Im);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const ewFull = ewFullArr[i];
      const eaFull = eaFullArr[i];
      const ewHalf = ewHalfArr[i];
      const eaHalf = eaHalfArr[i];
      wStageRe[i] = ewFull * wHatRe[i] + ewHalf * h * kw3Re[i];
      wStageIm[i] = ewFull * wHatIm[i] + ewHalf * h * kw3Im[i];
      aStageRe[i] = eaFull * aHatRe[i] + eaHalf * h * ka3Re[i];
      aStageIm[i] = eaFull * aHatIm[i] + eaHalf * h * ka3Im[i];
    }

    // Stage 4 at t_n + h
    computeNonlinearRHS(wStageRe, wStageIm, aStageRe, aStageIm, kw4Re, kw4Im, ka4Re, ka4Im);

    const h6 = h / 6.0;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (!dealiasMask[i]) {
        wHatRe[i] = wHatIm[i] = aHatRe[i] = aHatIm[i] = 0.0;
        continue;
      }
      const ewFull = ewFullArr[i];
      const ewHalf = ewHalfArr[i];
      const eaFull = eaFullArr[i];
      const eaHalf = eaHalfArr[i];

      wHatRe[i] = ewFull * wHatRe[i] + h6 * (ewFull * kw1Re[i] + 2.0 * ewHalf * (kw2Re[i] + kw3Re[i]) + kw4Re[i]);
      wHatIm[i] = ewFull * wHatIm[i] + h6 * (ewFull * kw1Im[i] + 2.0 * ewHalf * (kw2Im[i] + kw3Im[i]) + kw4Im[i]);

      aHatRe[i] = eaFull * aHatRe[i] + h6 * (eaFull * ka1Re[i] + 2.0 * eaHalf * (ka2Re[i] + ka3Re[i]) + ka4Re[i]);
      aHatIm[i] = eaFull * aHatIm[i] + h6 * (eaFull * ka1Im[i] + 2.0 * eaHalf * (ka2Im[i] + ka3Im[i]) + ka4Im[i]);
    }
    wHatRe[0] = 0.0;
    wHatIm[0] = 0.0;

    simTime += h;
  }

  // Reconstruct physical-space fields & compute exact Parseval MHD quadratic invariants
  function syncPhysicalAndObservables() {
    let sumKinSpec = 0.0;
    let sumMagSpec = 0.0;
    let sumCrossSpec = 0.0;
    let sumAsqSpec = 0.0;
    let sumOmegaSqSpec = 0.0;

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const kx = kxGrid[i];
      const ky = kyGrid[i];
      const k2 = kSqGrid[i];
      const invK2 = invKSqGrid[i];

      const wr = wHatRe[i];
      const wi = wHatIm[i];
      const ar = aHatRe[i];
      const ai = aHatIm[i];

      const wMagSq = wr * wr + wi * wi;
      const aMagSq = ar * ar + ai * ai;

      sumKinSpec += 0.5 * wMagSq * invK2;
      sumMagSpec += 0.5 * k2 * aMagSq;
      sumCrossSpec += wr * ar + wi * ai; // <u · B> = <omega * A> via integration by parts
      sumAsqSpec += aMagSq;
      sumOmegaSqSpec += 0.5 * wMagSq;

      // Pack 1: omega + i * J_z => F_k = w_hat + i * (k^2 A_hat) = (wr - k^2*ai) + i*(wi + k^2*ar)
      wPackRe[i] = wr - k2 * ai;
      wPackIm[i] = wi + k2 * ar;

      // Pack 2: A_z (real) and B_x + i * B_y
      uPackRe[i] = ar;
      uPackIm[i] = ai;

      bPackRe[i] = -ky * ai + kx * ar;
      bPackIm[i] = ky * ar + kx * ai;
    }

    fft2D(wPackRe, wPackIm, GRID_N, true);
    fft2D(uPackRe, uPackIm, GRID_N, true);
    fft2D(bPackRe, bPackIm, GRID_N, true);

    let maxJ = 0.0;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      const om = wPackRe[i];
      const jz = wPackIm[i];
      const az = uPackRe[i];
      const bx = bPackRe[i];
      const by = bPackIm[i];

      physOmega[i] = om;
      physJz[i] = jz;
      physA[i] = az;
      physBsq[i] = bx * bx + by * by;

      const absJ = Math.abs(jz);
      if (absJ > maxJ) maxJ = absJ;
    }

    const invN4 = 1.0 / (TOTAL_CELLS * TOTAL_CELLS);
    kineticEnergy = sumKinSpec * invN4;
    magneticEnergy = sumMagSpec * invN4;
    totalEnergy = kineticEnergy + magneticEnergy;
    crossHelicity = sumCrossSpec * invN4;
    meanSquarePotential = sumAsqSpec * invN4;
    enstrophy = sumOmegaSqSpec * invN4;
    peakCurrentDensity = maxJ;
  }

  function reset() {
    simTime = 0.0;
    const B0 = clamp(params.alfvenAmplitude, 0.2, 1.8);
    const preset = Math.round(clamp(params.initialPreset, 0, 1));

    for (let iy = 0; iy < GRID_N; iy++) {
      const y = iy * DX;
      for (let ix = 0; ix < GRID_N; ix++) {
        const x = ix * DX;
        const idx = iy * GRID_N + ix;

        if (preset === 0) {
          // Classic Orszag–Tang (1979) compressible/incompressible vortex benchmark:
          // u = (-sin y, sin x) => omega = cos x + cos y
          // B = B0 * (-sin y, sin 2x) => A_z = B0 * (cos y + 0.5 cos 2x)
          wPackRe[idx] = Math.cos(x) + Math.cos(y);
          wPackIm[idx] = 0.0;
          uPackRe[idx] = B0 * (Math.cos(y) + 0.5 * Math.cos(2.0 * x));
          uPackIm[idx] = 0.0;
        } else {
          // Periodic Double Current Sheet tearing-mode / magnetic island reconnection:
          // B_x(y) smoothly reverses across y = pi/2 and y = 3*pi/2 + GEM-like X-point pinch perturbation
          const sheetA = B0 * (0.55 * Math.cos(2.0 * y) + 0.12 * Math.cos(x) * Math.sin(2.0 * y));
          const vortSeed = 0.45 * Math.sin(x) * Math.sin(y) + 0.25 * Math.cos(2.0 * x + y);
          wPackRe[idx] = vortSeed;
          wPackIm[idx] = 0.0;
          uPackRe[idx] = sheetA;
          uPackIm[idx] = 0.0;
        }
      }
    }

    fft2D(wPackRe, wPackIm, GRID_N, false);
    fft2D(uPackRe, uPackIm, GRID_N, false);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (dealiasMask[i]) {
        wHatRe[i] = wPackRe[i];
        wHatIm[i] = wPackIm[i];
        aHatRe[i] = uPackRe[i];
        aHatIm[i] = uPackIm[i];
      } else {
        wHatRe[i] = wHatIm[i] = aHatRe[i] = aHatIm[i] = 0.0;
      }
    }
    wHatRe[0] = wHatIm[0] = 0.0;

    syncPhysicalAndObservables();
  }

  function injectAlfvenPulse(xWorld, yWorld, sign = 1.0) {
    // Inject localized Gaussian magnetic flux tube & co-rotating Alfvénic vortex
    const x0 = ((xWorld % TWO_PI) + TWO_PI) % TWO_PI;
    const y0 = ((yWorld % TWO_PI) + TWO_PI) % TWO_PI;
    const invSigSq = 1.0 / (2.0 * 0.28 * 0.28);

    for (let iy = 0; iy < GRID_N; iy++) {
      const y = iy * DX;
      let dy = y - y0;
      if (dy > Math.PI) dy -= TWO_PI;
      if (dy < -Math.PI) dy += TWO_PI;

      for (let ix = 0; ix < GRID_N; ix++) {
        const x = ix * DX;
        let dx = x - x0;
        if (dx > Math.PI) dx -= TWO_PI;
        if (dx < -Math.PI) dx += TWO_PI;

        const g = Math.exp(-(dx * dx + dy * dy) * invSigSq);
        const idx = iy * GRID_N + ix;
        physOmega[idx] = clamp(physOmega[idx] + sign * 2.2 * g, -18.0, 18.0);
        physA[idx] = clamp(physA[idx] + sign * 0.38 * g, -6.0, 6.0);
        wPackIm[idx] = 0.0;
        uPackIm[idx] = 0.0;
      }
    }

    wPackRe.set(physOmega);
    uPackRe.set(physA);
    fft2D(wPackRe, wPackIm, GRID_N, false);
    fft2D(uPackRe, uPackIm, GRID_N, false);

    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (dealiasMask[i]) {
        wHatRe[i] = wPackRe[i];
        wHatIm[i] = wPackIm[i];
        aHatRe[i] = uPackRe[i];
        aHatIm[i] = uPackIm[i];
      } else {
        wHatRe[i] = wHatIm[i] = aHatRe[i] = aHatIm[i] = 0.0;
      }
    }
    wHatRe[0] = wHatIm[0] = 0.0;
    syncPhysicalAndObservables();
  }

  function step(dt) {
    const reqDt = clamp(Number.isFinite(dt) && dt > 0 ? dt : params.dt, 0.001, 0.04);
    // Adaptive CFL safeguard based on instantaneous energy scale
    const characteristicSpeed = Math.max(1.2, Math.sqrt(2.0 * Math.max(0.01, totalEnergy)) * 1.8);
    const cflMaxDt = Math.min(0.014, 1.35 / (K_CUT * characteristicSpeed));
    const nSub = Math.max(1, Math.ceil(reqDt / cflMaxDt));
    const h = reqDt / nSub;

    for (let s = 0; s < nSub; s++) {
      ifRk4Step(h);
    }
    syncPhysicalAndObservables();
  }

  function setParam(key, value) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    params[key] = num;
    if (key === 'initialPreset' || key === 'alfvenAmplitude') {
      reset();
    }
  }

  function getTelemetry() {
    return {
      time: simTime,
      totalEnergy: totalEnergy,
      kineticEnergy: kineticEnergy,
      magneticEnergy: magneticEnergy,
      crossHelicity: crossHelicity,
      meanSquarePotential: meanSquarePotential,
      peakCurrentDensity: peakCurrentDensity,
      enstrophy: enstrophy
    };
  }

  function getState() {
    return {
      time: simTime,
      gridN: GRID_N,
      vorticity: physOmega,
      vectorPotential: physA,
      currentDensity: physJz,
      magneticEnergyDensity: physBsq
    };
  }

  reset();

  return {
    step,
    reset,
    getTelemetry,
    getState,
    setParam,
    params,
    injectAlfvenPulse
  };
}

function ensureMhdStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aetheris-sim-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'aetheris-sim-lab-styles';
  style.textContent = `
    .sim-ctrl-wrap { display:flex; flex-direction:column; gap:14px; color:#e2e8f0; font-family:'Inter',system-ui,sans-serif; font-size:13px; user-select:none; }
    .sim-btn-row { display:flex; flex-wrap:wrap; gap:8px; }
    .sim-btn { flex:1 1 auto; padding:8px 12px; border-radius:8px; border:1px solid rgba(148,163,184,0.28); background:rgba(15,23,42,0.78); color:#f1f5f9; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; cursor:pointer; transition:all 0.16s ease; }
    .sim-btn:hover { border-color:rgba(251,113,133,0.7); background:rgba(30,41,59,0.92); }
    .sim-btn--primary { border-color:rgba(251,113,133,0.6); background:linear-gradient(135deg,rgba(251,113,133,0.2),rgba(190,18,60,0.28)); color:#fecdd3; }
    .sim-preset-row { display:flex; flex-wrap:wrap; gap:6px; }
    .sim-preset-btn { flex:1 1 30%; padding:6px 8px; border-radius:6px; border:1px solid rgba(148,163,184,0.2); background:rgba(7,9,15,0.72); color:#94a3b8; font-size:11px; font-weight:500; cursor:pointer; text-align:center; }
    .sim-preset-btn:hover, .sim-preset-btn--active { border-color:rgba(251,113,133,0.65); color:#ffe4e6; background:rgba(136,19,55,0.45); }
    .sim-section-title { font-size:10px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#64748b; margin-bottom:-6px; }
    .sim-telemetry-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    .sim-tele-card { padding:8px 10px; border-radius:8px; background:rgba(7,9,15,0.76); border:1px solid rgba(148,163,184,0.16); display:flex; flex-direction:column; gap:3px; }
    .sim-tele-label { font-size:10px; letter-spacing:0.06em; text-transform:uppercase; color:#94a3b8; }
    .sim-tele-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:13px; font-weight:600; color:#f8fafc; }
    .sim-sliders-box { display:flex; flex-direction:column; gap:11px; padding:12px; border-radius:10px; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.16); }
    .sim-slider-row { display:flex; flex-direction:column; gap:4px; }
    .sim-slider-head { display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#cbd5e1; }
    .sim-slider-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:11px; color:#fb7185; }
    .sim-range { -webkit-appearance:none; appearance:none; width:100%; height:5px; border-radius:999px; background:rgba(51,65,85,0.85); outline:none; }
    .sim-range::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:14px; height:14px; border-radius:50%; background:#fb7185; box-shadow:0 0 10px rgba(251,113,133,0.8); cursor:pointer; }
    .sim-hint-banner { padding:8px 10px; border-radius:8px; background:rgba(136,19,55,0.22); border:1px solid rgba(251,113,133,0.26); font-size:11px; line-height:1.45; color:#fecdd3; }
  `;
  document.head.appendChild(style);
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

  const matBase = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({ color: 0x110c18, metalness: 0.85, roughness: 0.22 })
    : new THREE.MeshBasicMaterial({ color: 0x110c18 });

  const matPlasmaCrimson = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0xfb7185,
        emissive: 0xe11d48,
        emissiveIntensity: 1.5,
        metalness: 0.35,
        roughness: 0.2
      })
    : new THREE.MeshBasicMaterial({ color: 0xfb7185 });

  const matAlfvenCyan = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.25,
        metalness: 0.35,
        roughness: 0.2
      })
    : new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  const matCore = new THREE.MeshBasicMaterial({ color: 0xfff1f2 });

  if (THREE.CylinderGeometry && THREE.Mesh) {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.5, 0.55, 32), matBase);
    setPos(plinth, 0, 0.275, 0);
    group.add(plinth);

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.5, 3.4, 20), matBase);
    setPos(column, 0, 2.1, 0);
    group.add(column);
  }

  // Braided magnetic flux tubes & reconnection plasma tokamak centered at y = 6.5
  const mhdHub = new THREE.Group();
  setPos(mhdHub, 0, 6.5, 0);
  group.add(mhdHub);

  let braidA = null;
  let braidB = null;
  if (THREE.Mesh) {
    const geoA = THREE.TorusKnotGeometry
      ? new THREE.TorusKnotGeometry(2.05, 0.14, 120, 18, 2, 3)
      : (THREE.TorusGeometry ? new THREE.TorusGeometry(2.1, 0.14, 18, 64) : null);
    const geoB = THREE.TorusKnotGeometry
      ? new THREE.TorusKnotGeometry(2.05, 0.1, 120, 16, 3, 2)
      : (THREE.TorusGeometry ? new THREE.TorusGeometry(2.4, 0.1, 18, 64) : null);
    if (geoA) {
      braidA = new THREE.Mesh(geoA, matPlasmaCrimson);
      mhdHub.add(braidA);
    }
    if (geoB) {
      braidB = new THREE.Mesh(geoB, matAlfvenCyan);
      mhdHub.add(braidB);
    }
  }

  let xPointCore = null;
  if (THREE.IcosahedronGeometry && THREE.Mesh) {
    xPointCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), matCore);
    mhdHub.add(xPointCore);
  }

  const poloidalRings = [];
  if (THREE.TorusGeometry && THREE.Mesh) {
    for (let i = 0; i < 3; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfda4af : 0x7dd3fc,
        transparent: true,
        opacity: 0.65
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.95, 0.035, 12, 56), rMat);
      mhdHub.add(ring);
      poloidalRings.push(ring);
    }
  }

  if (THREE.PointLight) {
    const light = new THREE.PointLight(0xfb7185, 2.4, 17);
    setPos(light, 0, 6.5, 0);
    group.add(light);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    if (braidA) setRot(braidA, t * 0.55, t * 0.8, 0.25);
    if (braidB) setRot(braidB, -t * 0.48, t * 0.62, -0.35);
    if (xPointCore) {
      setRot(xPointCore, t * 2.2, -t * 1.8, 0);
      const s = 1.0 + 0.18 * Math.sin(t * 5.0);
      if (xPointCore.scale && typeof xPointCore.scale.setScalar === 'function') {
        xPointCore.scale.setScalar(s);
      }
    }
    for (let i = 0; i < poloidalRings.length; i++) {
      const phase = t * 0.7 + (i * Math.PI) / 3;
      setRot(poloidalRings[i], phase, phase * 0.65, i * 1.05);
    }
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

// Diverging plasma colormap: Deep Cyan (-1) -> Cosmic Obsidian (0) -> Crimson/Incandescent White (+1)
function mapDivergingPlasma(u, contourBoost) {
  const s = clamp(u, -1.0, 1.0);
  let r = 7;
  let g = 9;
  let b = 15;
  if (s >= 0) {
    // Positive sheet: obsidian -> crimson -> orange-gold -> white-hot
    const a = Math.pow(s, 0.78);
    r = 7 + a * 248;
    g = 9 + Math.pow(s, 1.65) * 215;
    b = 15 + Math.pow(s, 2.8) * 210 + a * 45;
  } else {
    // Negative sheet: obsidian -> deep sapphire -> electric cyan -> ice white
    const m = -s;
    const a = Math.pow(m, 0.78);
    r = 7 + Math.pow(m, 2.4) * 185;
    g = 9 + a * 215;
    b = 15 + a * 240;
  }
  if (contourBoost > 0) {
    r += contourBoost * 180;
    g += contourBoost * 200;
    b += contourBoost * 220;
  }
  return [clamp(Math.round(r), 0, 255), clamp(Math.round(g), 0, 255), clamp(Math.round(b), 0, 255)];
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureMhdStyles();
  const sim = createSimulation();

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

  const offCanvas = document.createElement('canvas');
  offCanvas.width = GRID_N;
  offCanvas.height = GRID_N;
  const offCtx = offCanvas.getContext('2d');
  const imgData = offCtx.createImageData(GRID_N, GRID_N);
  const pixels = imgData.data;

  let paused = false;
  let rafId = null;
  let lastTs = 0;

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

  function getSquareViewport(W, H) {
    const pad = 18;
    const size = Math.min(W - pad * 2, H - pad * 2);
    return {
      x0: Math.floor((W - size) * 0.5),
      y0: Math.floor((H - size) * 0.5),
      size
    };
  }

  function onPointerDown(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const px = (e.clientX - rect.left) * dpr;
    const py = (e.clientY - rect.top) * dpr;
    const vp = getSquareViewport(canvas.width, canvas.height);
    if (px >= vp.x0 && px <= vp.x0 + vp.size && py >= vp.y0 && py <= vp.y0 + vp.size) {
      const wx = ((px - vp.x0) / vp.size) * TWO_PI;
      const wy = (1.0 - (py - vp.y0) / vp.size) * TWO_PI;
      const sign = e.shiftKey ? -1.0 : 1.0;
      sim.injectAlfvenPulse(wx, wy, sign);
      renderScene();
      updateTelemetryDOM();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);

  // Controls UI
  const wrap = document.createElement('div');
  wrap.className = 'sim-ctrl-wrap';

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

  const presetTitle = document.createElement('div');
  presetTitle.className = 'sim-section-title';
  presetTitle.textContent = 'MHD Initial Topology & Field Channel';
  const presetRow = document.createElement('div');
  presetRow.className = 'sim-preset-row';
  const topoOptions = [
    { label: 'Orszag–Tang', preset: 0, view: 0 },
    { label: 'Current Sheet', preset: 1, view: 0 },
    { label: 'Vorticity ω', preset: null, view: 1 }
  ];
  const presetBtns = topoOptions.map((opt, idx) => {
    const b = document.createElement('button');
    b.className = 'sim-preset-btn' + (idx === 0 ? ' sim-preset-btn--active' : '');
    b.textContent = opt.label;
    b.addEventListener('click', () => {
      presetBtns.forEach((el, j) => el.classList.toggle('sim-preset-btn--active', j === idx));
      if (opt.preset !== null) {
        sim.setParam('initialPreset', opt.preset);
      }
      sim.setParam('displayField', opt.view);
      renderScene();
      updateTelemetryDOM();
    });
    presetRow.appendChild(b);
    return b;
  });

  const teleTitle = document.createElement('div');
  teleTitle.className = 'sim-section-title';
  teleTitle.textContent = 'MHD Quadratic Invariants & Current Sheets';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'sim-telemetry-grid';

  const teleDefs = [
    { key: 'totalEnergy', label: 'Total E_kin + E_mag', fmt: (v) => v.toFixed(4) },
    { key: 'magneticEnergy', label: 'Magnetic Energy E_B', fmt: (v) => v.toFixed(4) },
    { key: 'crossHelicity', label: 'Cross Helicity ⟨u·B⟩', fmt: (v) => v.toFixed(4) },
    { key: 'meanSquarePotential', label: 'Mean Flux ⟨A_z²⟩', fmt: (v) => v.toFixed(4) },
    { key: 'peakCurrentDensity', label: 'Peak Current |J_z|', fmt: (v) => v.toFixed(2) },
    { key: 'enstrophy', label: 'Enstrophy ⟨ω²⟩/2', fmt: (v) => v.toFixed(2) }
  ];
  const teleEls = {};
  for (const d of teleDefs) {
    const card = document.createElement('div');
    card.className = 'sim-tele-card';
    const lEl = document.createElement('div');
    lEl.className = 'sim-tele-label';
    lEl.textContent = d.label;
    const vEl = document.createElement('div');
    vEl.className = 'sim-tele-val';
    vEl.textContent = '0';
    card.append(lEl, vEl);
    teleGrid.appendChild(card);
    teleEls[d.key] = { el: vEl, fmt: d.fmt };
  }

  const slidersTitle = document.createElement('div');
  slidersTitle.className = 'sim-section-title';
  slidersTitle.textContent = 'Visco-Resistive Plasma Parameters';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'sim-sliders-box';

  const sliderConfigs = [
    { key: 'resistivity', label: 'Magnetic Resistivity η', min: 0.0005, max: 0.02, step: 0.0005, fmt: (v) => v.toFixed(4) },
    { key: 'viscosity', label: 'Kinematic Viscosity ν', min: 0.0005, max: 0.02, step: 0.0005, fmt: (v) => v.toFixed(4) },
    { key: 'alfvenAmplitude', label: 'Alfvén Field Scale B₀', min: 0.4, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) },
    {
      key: 'displayField',
      label: 'Channel: J_z (0) / ω (1) / |B|² (2)',
      min: 0,
      max: 2,
      step: 1,
      fmt: (v) => (Math.round(v) === 0 ? 'J_z + A_z' : Math.round(v) === 1 ? 'Vorticity' : '|B|²')
    }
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
      renderScene();
      updateTelemetryDOM();
    });
    row.append(head, input);
    slidersBox.appendChild(row);
  }

  const hint = document.createElement('div');
  hint.className = 'sim-hint-banner';
  hint.textContent = 'Glowing contours show exact magnetic field lines (iso-A_z); crimson/cyan sheets show intense reconnection current J_z = -∇²A_z. Click canvas to inject an Alfvénic flux tube!';

  wrap.append(btnRow, presetTitle, presetRow, teleTitle, teleGrid, slidersTitle, slidersBox, hint);
  controlsContainer.appendChild(wrap);

  function renderScene() {
    resizeCanvas();
    const W = canvas.width;
    const H = canvas.height;

    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, 0, W, H);

    const st = sim.getState();
    const mode = Math.round(clamp(sim.params.displayField, 0, 2));
    const fieldArr = mode === 0 ? st.currentDensity : (mode === 1 ? st.vorticity : st.magneticEnergyDensity);
    const vecA = st.vectorPotential;

    let maxAbs = 1e-5;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      const v = Math.abs(fieldArr[i]);
      if (v > maxAbs) maxAbs = v;
    }

    for (let iy = 0; iy < GRID_N; iy++) {
      const imgRow = GRID_N - 1 - iy;
      for (let ix = 0; ix < GRID_N; ix++) {
        const idx = iy * GRID_N + ix;
        const val = fieldArr[idx];

        // Iso-A_z magnetic field line contour highlight: sin(N_contours * A_z) near zero crossings
        const isoPhase = Math.abs(Math.sin(vecA[idx] * 9.5));
        const contourGlow = isoPhase < 0.13 ? (1.0 - isoPhase / 0.13) * 0.28 : 0.0;

        const normVal = mode === 2 ? (val / maxAbs) : (val / (maxAbs * 0.82));
        const rgb = mapDivergingPlasma(normVal, contourGlow);

        const pOff = (imgRow * GRID_N + ix) * 4;
        pixels[pOff] = rgb[0];
        pixels[pOff + 1] = rgb[1];
        pixels[pOff + 2] = rgb[2];
        pixels[pOff + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    const vp = getSquareViewport(W, H);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(offCanvas, vp.x0, vp.y0, vp.size, vp.size);

    ctx.strokeStyle = 'rgba(251, 113, 133, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vp.x0, vp.y0, vp.size, vp.size);

    // Subtle periodic domain [0, 2*pi)^2 ticks
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    ctx.fillStyle = 'rgba(254, 205, 211, 0.82)';
    ctx.font = `${Math.round(11 * dpr)}px 'JetBrains Mono', ui-monospace, monospace`;
    const channelLabel = mode === 0
      ? 'Current Sheet J_z = -∇²A_z + Magnetic Flux Contours'
      : (mode === 1 ? 'Plasma Vorticity ω = (∇×u)_z' : 'Magnetic Energy Density |B|² / 2');
    ctx.fillText(channelLabel, vp.x0 + 12, vp.y0 + 20 * dpr);
    ctx.restore();
  }

  function updateTelemetryDOM() {
    const tele = sim.getTelemetry();
    for (const k of Object.keys(teleEls)) {
      if (Number.isFinite(tele[k])) {
        teleEls[k].el.textContent = teleEls[k].fmt(tele[k]);
      }
    }
  }

  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const elapsed = Math.min(0.032, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    if (!paused) {
      sim.step(elapsed * 0.9);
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
    lastTs = 0;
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

  btnPause.addEventListener('click', () => (paused ? resume() : pause()));
  btnStep.addEventListener('click', singleStep);
  btnReset.addEventListener('click', resetLab);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => renderScene());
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
  id: 'mhd-turbulence',
  title: '2D Magnetohydrodynamic Orszag–Tang Turbulence',
  domain: 'Plasma Physics & Magnetohydrodynamics',
  coordinates: { x: 27, z: -82 },
  color: '#fb7185',
  equationsLatex: String.raw`\begin{aligned}
\frac{\partial \omega}{\partial t} + \mathbf{u}\cdot\nabla\omega &= \mathbf{B}\cdot\nabla J_z + \nu\nabla^2\omega, \qquad \omega = -\nabla^2\psi \\
\frac{\partial A_z}{\partial t} + \mathbf{u}\cdot\nabla A_z &= \eta\nabla^2 A_z, \qquad \mathbf{B} = \nabla A_z \times \hat{\mathbf{z}}, \quad J_z = -\nabla^2 A_z
\end{aligned}`,
  summary:
    'Dealiased 2D pseudo-spectral Fourier IF-RK4 solver for visco-resistive incompressible MHD, resolving Orszag–Tang Alfvénic shocklets, Sweet–Parker current sheets, magnetic island reconnection, and quadratic ideal invariants.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
