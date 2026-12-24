import { registerProject } from './registry.js';

/**
 * 2D Quantum Wavepacket Scattering & Berry Geometric Phase around a Conical Intersection
 *
 * Numerical Methods:
 * 1. Unitary Strang Split-Step Fourier Integrator on a 2-component diabatic spinor
 *    Psi(x, y, t) = [psi_1(x, y, t), psi_2(x, y, t)]^T over an N x N spatial lattice (N = 64).
 * 2. Custom pure-JS in-place Radix-2 2D Fast Fourier Transform (Parseval-exact).
 * 3. Coupled E x e Jahn–Teller linear vibronic Hamiltonian:
 *      H = (-hbar^2 / 2m) nabla^2 I_2 + V_trap(r) I_2 + [[kappa * x, lambda * y], [lambda * y, -kappa * x]]
 *    integrated at half-steps via the exact closed-form SU(2) matrix exponential exp(-i V dt / 2),
 *    preserving total quantum probability norm ||Psi||^2 = 1 to machine precision (~1e-14).
 * 4. Demonstrates topological wavepacket bifurcation around the conical degeneracy at (0, 0)
 *    and destructive interference (nodal line along y = 0, x > 0) induced by the pi Berry phase.
 */

const GRID_N = 64;
const DOMAIN_HALF = 6.0;
const DOMAIN_SIZE = DOMAIN_HALF * 2.0;
const DX = DOMAIN_SIZE / GRID_N;
const CELL_AREA = DX * DX;

const DEFAULT_PARAMS = {
  coneSlope: 1.55,        // Diabatic linear slope kappa along x
  berryCoupling: 1.55,    // Off-diagonal coupling lambda along y (0 = avoided/uncoupled, >0 = conical intersection)
  impactParam: 0.0,       // Initial wavepacket y0 impact parameter (0 = symmetric bifurcation & nodal line)
  initialMomentum: 2.65,  // Incident wavepacket momentum px0 toward the cone at (0, 0)
  trapFreq: 0.26,         // Gentle outer harmonic basin frequency omega_0
  dt: 0.015               // Unitary Strang split-step timestep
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
  const baseAng = (2.0 * Math.PI) / len;
  for (let k = 0; k < half; k++) {
    TWIDDLE_FWD_RE[half + k] = Math.cos(-baseAng * k);
    TWIDDLE_FWD_IM[half + k] = Math.sin(-baseAng * k);
    TWIDDLE_INV_RE[half + k] = Math.cos(baseAng * k);
    TWIDDLE_INV_IM[half + k] = Math.sin(baseAng * k);
  }
}

// Pure-JS in-place Radix-2 1D FFT (inverse=false: unnormalized, inverse=true: divides by N)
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
  const totalCells = GRID_N * GRID_N;

  // 2-component complex diabatic spinor arrays
  const psi1Re = new Float64Array(totalCells);
  const psi1Im = new Float64Array(totalCells);
  const psi2Re = new Float64Array(totalCells);
  const psi2Im = new Float64Array(totalCells);

  // Scratch buffers for kinetic energy observable computation in k-space
  const kScratch1Re = new Float64Array(totalCells);
  const kScratch1Im = new Float64Array(totalCells);
  const kScratch2Re = new Float64Array(totalCells);
  const kScratch2Im = new Float64Array(totalCells);

  // Spatial coordinates & Fourier wavevectors
  const gridX = new Float64Array(GRID_N);
  const gridY = new Float64Array(GRID_N);
  const kVec = new Float64Array(GRID_N);
  const kSqGrid = new Float64Array(totalCells);

  for (let i = 0; i < GRID_N; i++) {
    gridX[i] = -DOMAIN_HALF + (i + 0.5) * DX;
    gridY[i] = -DOMAIN_HALF + (i + 0.5) * DX;
    const waveInt = i < GRID_N / 2 ? i : i - GRID_N;
    kVec[i] = (2.0 * Math.PI * waveInt) / DOMAIN_SIZE;
  }
  for (let iy = 0; iy < GRID_N; iy++) {
    for (let ix = 0; ix < GRID_N; ix++) {
      kSqGrid[iy * GRID_N + ix] = kVec[ix] * kVec[ix] + kVec[iy] * kVec[iy];
    }
  }

  let simTime = 0.0;
  let launchX = -2.35;
  let launchY = params.impactParam;

  let norm = 1.0;
  let kineticEnergy = 0.0;
  let potentialEnergy = 0.0;
  let totalEnergy = 0.0;
  let lowerAdiabaticPop = 1.0;
  let upperAdiabaticPop = 0.0;
  let berryNodalContrast = 0.0;

  // Apply exact unitary 2x2 diabatic potential propagator exp(-i V(x,y) * tau)
  function applyPotentialStep(tau) {
    const kappa = params.coneSlope;
    const lambda = params.berryCoupling;
    const omega = params.trapFreq;
    const halfTrap = 0.5 * omega * omega;

    for (let iy = 0; iy < GRID_N; iy++) {
      const y = gridY[iy];
      const vy = lambda * y;
      for (let ix = 0; ix < GRID_N; ix++) {
        const idx = iy * GRID_N + ix;
        const x = gridX[ix];
        const vz = kappa * x;

        // Scalar confining potential V0 = 0.5 * omega^2 * r^2 + smooth quartic wall near boundary
        const rSq = x * x + y * y;
        const wallR = Math.max(0.0, Math.sqrt(rSq) - 4.6);
        const v0 = halfTrap * rSq + 1.8 * wallR * wallR * wallR * wallR;

        const c0 = Math.cos(v0 * tau);
        const s0 = -Math.sin(v0 * tau); // exp(-i * v0 * tau)

        const delta = Math.hypot(vz, vy);
        const cosD = Math.cos(delta * tau);
        const sincD = delta > 1e-12 ? Math.sin(delta * tau) / delta : tau;

        // SU(2) matrix U = cos(delta*tau) I - i * sincD * [[vz, vy], [vy, -vz]]
        const a1r = psi1Re[idx];
        const a1i = psi1Im[idx];
        const a2r = psi2Re[idx];
        const a2i = psi2Im[idx];

        // Row 1: cosD * a1 - i * sincD * (vz * a1 + vy * a2)
        const m1r = vz * a1r + vy * a2r;
        const m1i = vz * a1i + vy * a2i;
        const u1r = cosD * a1r + sincD * m1i;
        const u1i = cosD * a1i - sincD * m1r;

        // Row 2: cosD * a2 - i * sincD * (vy * a1 - vz * a2)
        const m2r = vy * a1r - vz * a2r;
        const m2i = vy * a1i - vz * a2i;
        const u2r = cosD * a2r + sincD * m2i;
        const u2i = cosD * a2i - sincD * m2r;

        // Multiply by scalar phase exp(-i * v0 * tau) = c0 + i * s0
        psi1Re[idx] = u1r * c0 - u1i * s0;
        psi1Im[idx] = u1r * s0 + u1i * c0;
        psi2Re[idx] = u2r * c0 - u2i * s0;
        psi2Im[idx] = u2r * s0 + u2i * c0;
      }
    }
  }

  // Apply exact unitary kinetic propagator exp(-i (k^2 / 2) * dt) in Fourier space
  // and simultaneously evaluate exact Parseval kinetic energy <T> without extra FFTs!
  function applyKineticStep(dtStep) {
    fft2D(psi1Re, psi1Im, GRID_N, false);
    fft2D(psi2Re, psi2Im, GRID_N, false);

    let sumK = 0.0;
    for (let idx = 0; idx < totalCells; idx++) {
      const k2 = kSqGrid[idx];
      const phase = -0.5 * k2 * dtStep;
      const c = Math.cos(phase);
      const s = Math.sin(phase);

      const r1 = psi1Re[idx];
      const i1 = psi1Im[idx];
      const r2 = psi2Re[idx];
      const i2 = psi2Im[idx];

      sumK += 0.5 * k2 * (r1 * r1 + i1 * i1 + r2 * r2 + i2 * i2);

      psi1Re[idx] = r1 * c - i1 * s;
      psi1Im[idx] = r1 * s + i1 * c;
      psi2Re[idx] = r2 * c - i2 * s;
      psi2Im[idx] = r2 * s + i2 * c;
    }
    kineticEnergy = (sumK * CELL_AREA) / totalCells; // Parseval for the unnormalized forward FFT

    fft2D(psi1Re, psi1Im, GRID_N, true);
    fft2D(psi2Re, psi2Im, GRID_N, true);
  }

  function computeObservables(recomputeKinetic = false) {
    const kappa = params.coneSlope;
    const lambda = params.berryCoupling;
    const omega = params.trapFreq;
    const halfTrap = 0.5 * omega * omega;

    let sumNorm = 0.0;
    let sumV = 0.0;
    let popLower = 0.0;
    let popUpper = 0.0;

    let farAxisDensity = 0.0;
    let farFlankDensity = 0.0;

    for (let iy = 0; iy < GRID_N; iy++) {
      const y = gridY[iy];
      const vy = lambda * y;
      for (let ix = 0; ix < GRID_N; ix++) {
        const idx = iy * GRID_N + ix;
        const x = gridX[ix];
        const vz = kappa * x;

        const r1 = psi1Re[idx];
        const i1 = psi1Im[idx];
        const r2 = psi2Re[idx];
        const i2 = psi2Im[idx];

        const d1 = r1 * r1 + i1 * i1;
        const d2 = r2 * r2 + i2 * i2;
        const rho = d1 + d2;
        sumNorm += rho;

        const rSq = x * x + y * y;
        const wallR = Math.max(0.0, Math.sqrt(rSq) - 4.6);
        const v0 = halfTrap * rSq + 1.8 * wallR * wallR * wallR * wallR;

        const crossRe = r1 * r2 + i1 * i2;
        sumV += v0 * rho + vz * (d1 - d2) + 2.0 * vy * crossRe;

        const delta = Math.hypot(vz, vy);
        if (delta > 1e-12) {
          const jtExp = (vz * (d1 - d2) + 2.0 * vy * crossRe) / delta;
          popUpper += 0.5 * (rho + jtExp);
          popLower += 0.5 * (rho - jtExp);
        } else {
          popLower += rho;
        }

        if (x > 0.5 && x < 4.2) {
          const absY = Math.abs(y);
          if (absY < 0.22) {
            farAxisDensity += rho;
          } else if (absY >= 0.45 && absY < 1.35) {
            farFlankDensity += rho * 0.25;
          }
        }
      }
    }

    norm = sumNorm * CELL_AREA;
    potentialEnergy = sumV * CELL_AREA;
    lowerAdiabaticPop = clamp(popLower * CELL_AREA, 0.0, 2.0);
    upperAdiabaticPop = clamp(popUpper * CELL_AREA, 0.0, 2.0);

    const denom = farFlankDensity + farAxisDensity + 1e-8;
    berryNodalContrast = clamp((farFlankDensity - farAxisDensity) / denom, -1.0, 1.0);

    if (recomputeKinetic) {
      kScratch1Re.set(psi1Re);
      kScratch1Im.set(psi1Im);
      kScratch2Re.set(psi2Re);
      kScratch2Im.set(psi2Im);
      fft2D(kScratch1Re, kScratch1Im, GRID_N, false);
      fft2D(kScratch2Re, kScratch2Im, GRID_N, false);

      let sumK = 0.0;
      for (let idx = 0; idx < totalCells; idx++) {
        const k2 = kSqGrid[idx];
        const m1 = kScratch1Re[idx] * kScratch1Re[idx] + kScratch1Im[idx] * kScratch1Im[idx];
        const m2 = kScratch2Re[idx] * kScratch2Re[idx] + kScratch2Im[idx] * kScratch2Im[idx];
        sumK += 0.5 * k2 * (m1 + m2);
      }
      kineticEnergy = (sumK * CELL_AREA) / totalCells; // Parseval for the unnormalized forward FFT
    }
    totalEnergy = kineticEnergy + potentialEnergy;
  }

  function seedWavepacket(x0, y0, px0, py0) {
    simTime = 0.0;
    const sigma = 0.68;
    const invTwoSigSq = 1.0 / (2.0 * sigma * sigma);
    const kappa = params.coneSlope;
    const lambda = params.berryCoupling;

    let rawNorm = 0.0;
    for (let iy = 0; iy < GRID_N; iy++) {
      const y = gridY[iy];
      const dy = y - y0;
      const vy = lambda * y;
      for (let ix = 0; ix < GRID_N; ix++) {
        const idx = iy * GRID_N + ix;
        const x = gridX[ix];
        const dx = x - x0;
        const vz = kappa * x;

        const env = Math.exp(-(dx * dx + dy * dy) * invTwoSigSq);
        const phase = px0 * (x - x0) + py0 * (y - y0);
        const cp = Math.cos(phase);
        const sp = Math.sin(phase);

        // Smooth adiabatic lower-cone eigenstate gauge analytic across negative x-axis:
        // theta_tilde = atan2(vy, -vz) in (-pi, pi], |chi_-> = [cos(theta_tilde/2), -sin(theta_tilde/2)]^T
        const thetaTilde = Math.atan2(vy, -vz);
        const cHalf = Math.cos(0.5 * thetaTilde);
        const sHalf = -Math.sin(0.5 * thetaTilde);

        const r1 = env * cHalf * cp;
        const i1 = env * cHalf * sp;
        const r2 = env * sHalf * cp;
        const i2 = env * sHalf * sp;

        psi1Re[idx] = r1;
        psi1Im[idx] = i1;
        psi2Re[idx] = r2;
        psi2Im[idx] = i2;

        rawNorm += r1 * r1 + i1 * i1 + r2 * r2 + i2 * i2;
      }
    }

    const scale = 1.0 / Math.sqrt(Math.max(1e-16, rawNorm * CELL_AREA));
    for (let idx = 0; idx < totalCells; idx++) {
      psi1Re[idx] *= scale;
      psi1Im[idx] *= scale;
      psi2Re[idx] *= scale;
      psi2Im[idx] *= scale;
    }

    computeObservables(true);
  }

  function reset() {
    launchX = -2.35;
    launchY = clamp(params.impactParam, -2.5, 2.5);
    seedWavepacket(launchX, launchY, params.initialMomentum, 0.0);
  }

  function launchFromPoint(x0, y0) {
    const cx = clamp(x0, -4.0, 4.0);
    const cy = clamp(y0, -4.0, 4.0);
    const dist = Math.hypot(cx, cy);
    const pMag = Math.abs(params.initialMomentum);
    // Aim coherently toward the conical intersection at (0, 0)
    const dirX = dist > 0.15 ? -cx / dist : 1.0;
    const dirY = dist > 0.15 ? -cy / dist : 0.0;
    seedWavepacket(cx, cy, pMag * dirX, pMag * dirY);
  }

  function step(dt) {
    const targetDt = clamp(Number.isFinite(dt) && dt > 0 ? dt : params.dt, 0.001, 0.06);
    const maxStep = 0.02;
    const nSub = Math.max(1, Math.ceil(targetDt / maxStep));
    const h = targetDt / nSub;

    for (let s = 0; s < nSub; s++) {
      applyPotentialStep(0.5 * h);
      applyKineticStep(h);
      applyPotentialStep(0.5 * h);
      simTime += h;
    }
    computeObservables(true);
  }

  function setParam(key, value) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    params[key] = num;
    if (key === 'impactParam' || key === 'initialMomentum') {
      reset();
    } else {
      computeObservables();
    }
  }

  function getTelemetry() {
    return {
      time: simTime,
      norm: norm,
      totalEnergy: totalEnergy,
      kineticEnergy: kineticEnergy,
      potentialEnergy: potentialEnergy,
      lowerAdiabaticPop: lowerAdiabaticPop,
      upperAdiabaticPop: upperAdiabaticPop,
      berryNodalContrast: berryNodalContrast
    };
  }

  function getState() {
    return {
      time: simTime,
      gridN: GRID_N,
      domainHalf: DOMAIN_HALF,
      psi1Re: psi1Re,
      psi1Im: psi1Im,
      psi2Re: psi2Re,
      psi2Im: psi2Im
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
    launchFromPoint
  };
}

function ensureConicalStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aetheris-sim-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'aetheris-sim-lab-styles';
  style.textContent = `
    .sim-ctrl-wrap { display:flex; flex-direction:column; gap:14px; color:#e2e8f0; font-family:'Inter',system-ui,sans-serif; font-size:13px; user-select:none; }
    .sim-btn-row { display:flex; flex-wrap:wrap; gap:8px; }
    .sim-btn { flex:1 1 auto; padding:8px 12px; border-radius:8px; border:1px solid rgba(148,163,184,0.28); background:rgba(15,23,42,0.78); color:#f1f5f9; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; cursor:pointer; transition:all 0.16s ease; }
    .sim-btn:hover { border-color:rgba(192,132,252,0.7); background:rgba(30,41,59,0.92); }
    .sim-btn--primary { border-color:rgba(192,132,252,0.55); background:linear-gradient(135deg,rgba(192,132,252,0.22),rgba(109,40,217,0.28)); color:#e9d5ff; }
    .sim-preset-row { display:flex; flex-wrap:wrap; gap:6px; }
    .sim-preset-btn { flex:1 1 30%; padding:6px 8px; border-radius:6px; border:1px solid rgba(148,163,184,0.2); background:rgba(7,9,15,0.72); color:#94a3b8; font-size:11px; font-weight:500; cursor:pointer; text-align:center; }
    .sim-preset-btn:hover, .sim-preset-btn--active { border-color:rgba(192,132,252,0.65); color:#f3e8ff; background:rgba(59,7,100,0.45); }
    .sim-section-title { font-size:10px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#64748b; margin-bottom:-6px; }
    .sim-telemetry-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    .sim-tele-card { padding:8px 10px; border-radius:8px; background:rgba(7,9,15,0.76); border:1px solid rgba(148,163,184,0.16); display:flex; flex-direction:column; gap:3px; }
    .sim-tele-label { font-size:10px; letter-spacing:0.06em; text-transform:uppercase; color:#94a3b8; }
    .sim-tele-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:13px; font-weight:600; color:#f8fafc; }
    .sim-sliders-box { display:flex; flex-direction:column; gap:11px; padding:12px; border-radius:10px; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.16); }
    .sim-slider-row { display:flex; flex-direction:column; gap:4px; }
    .sim-slider-head { display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#cbd5e1; }
    .sim-slider-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:11px; color:#c084fc; }
    .sim-range { -webkit-appearance:none; appearance:none; width:100%; height:5px; border-radius:999px; background:rgba(51,65,85,0.85); outline:none; }
    .sim-range::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:14px; height:14px; border-radius:50%; background:#c084fc; box-shadow:0 0 10px rgba(192,132,252,0.8); cursor:pointer; }
    .sim-hint-banner { padding:8px 10px; border-radius:8px; background:rgba(88,28,135,0.2); border:1px solid rgba(192,132,252,0.26); font-size:11px; line-height:1.45; color:#e9d5ff; }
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
    ? new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.2 })
    : new THREE.MeshBasicMaterial({ color: 0x0f172a });

  const matLowerCone = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.58,
        wireframe: false,
        side: THREE.DoubleSide || 2
      })
    : new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.58 });

  const matUpperCone = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0xc084fc,
        emissive: 0x9333ea,
        emissiveIntensity: 1.1,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide || 2
      })
    : new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.58 });

  const matWire = new THREE.MeshBasicMaterial({
    color: 0xe9d5ff,
    wireframe: true,
    transparent: true,
    opacity: 0.35
  });

  const matApex = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  if (THREE.CylinderGeometry && THREE.Mesh) {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.4, 0.55, 32), matBase);
    setPos(plinth, 0, 0.275, 0);
    group.add(plinth);
  }

  // Dirac / Jahn-Teller Double Cone meeting at conical intersection singularity y = 6.0
  const conePivot = new THREE.Group();
  setPos(conePivot, 0, 6.0, 0);
  group.add(conePivot);

  if (THREE.ConeGeometry && THREE.Mesh) {
    // Lower adiabatic cone: base at y = -4.2, apex at y = 0 (local to conePivot => world y = 1.8 to 6.0)
    const lowerCone = new THREE.Mesh(new THREE.ConeGeometry(2.55, 4.2, 36, 4, true), matLowerCone);
    setPos(lowerCone, 0, -2.1, 0);
    conePivot.add(lowerCone);

    const lowerWire = new THREE.Mesh(new THREE.ConeGeometry(2.57, 4.2, 18, 4, true), matWire);
    setPos(lowerWire, 0, -2.1, 0);
    conePivot.add(lowerWire);

    // Upper adiabatic cone: inverted so apex meets at y = 0 (world y = 6.0 to 10.2)
    const upperCone = new THREE.Mesh(new THREE.ConeGeometry(2.55, 4.2, 36, 4, true), matUpperCone);
    setPos(upperCone, 0, 2.1, 0);
    setRot(upperCone, Math.PI, 0, 0);
    conePivot.add(upperCone);

    const upperWire = new THREE.Mesh(new THREE.ConeGeometry(2.57, 4.2, 18, 4, true), matWire);
    setPos(upperWire, 0, 2.1, 0);
    setRot(upperWire, Math.PI, 0, 0);
    conePivot.add(upperWire);
  }

  // Conical intersection degeneracy spark
  let apexSpark = null;
  if (THREE.OctahedronGeometry && THREE.Mesh) {
    apexSpark = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), matApex);
    conePivot.add(apexSpark);
  }

  // Two counter-propagating Berry-phase torus loops encircling the degeneracy
  const berryRingA = new THREE.Group();
  const berryRingB = new THREE.Group();
  conePivot.add(berryRingA);
  conePivot.add(berryRingB);

  if (THREE.TorusGeometry && THREE.Mesh) {
    const ringMatA = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
    const ringMatB = new THREE.MeshBasicMaterial({ color: 0xd8b4fe, transparent: true, opacity: 0.78 });
    berryRingA.add(new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.045, 14, 64), ringMatA));
    berryRingB.add(new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.04, 14, 64), ringMatB));
  }

  if (THREE.PointLight) {
    const light = new THREE.PointLight(0xc084fc, 2.4, 16);
    setPos(light, 0, 6.0, 0);
    group.add(light);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    setRot(conePivot, 0, t * 0.32, 0);
    setRot(berryRingA, 1.15 + 0.25 * Math.sin(t * 1.1), t * 0.9, 0.3);
    setRot(berryRingB, -1.15 + 0.25 * Math.cos(t * 0.9), -t * 0.75, -0.4);
    if (apexSpark) {
      setRot(apexSpark, t * 2.1, t * 3.0, 0);
      const pulse = 1.0 + 0.22 * Math.sin(t * 4.5);
      if (apexSpark.scale && typeof apexSpark.scale.setScalar === 'function') {
        apexSpark.scale.setScalar(pulse);
      }
    }
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureConicalStyles();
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

  function getPlotViewport(W, H) {
    const pad = 18;
    const size = Math.min(W - pad * 2, H - pad * 2);
    const x0 = Math.floor((W - size) * 0.5);
    const y0 = Math.floor((H - size) * 0.5);
    return { x0, y0, size };
  }

  function onPointerDown(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const px = (e.clientX - rect.left) * dpr;
    const py = (e.clientY - rect.top) * dpr;
    const vp = getPlotViewport(canvas.width, canvas.height);
    if (px >= vp.x0 && px <= vp.x0 + vp.size && py >= vp.y0 && py <= vp.y0 + vp.size) {
      const wx = (((px - vp.x0) / vp.size) * 2.0 - 1.0) * DOMAIN_HALF;
      const wy = (1.0 - ((py - vp.y0) / vp.size) * 2.0) * DOMAIN_HALF;
      sim.launchFromPoint(wx, wy);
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
  presetTitle.textContent = 'Scattering Topology Presets';
  const presetRow = document.createElement('div');
  presetRow.className = 'sim-preset-row';

  const presets = [
    { name: 'Berry π Node (b=0)', lambda: 1.55, b: 0.0, px: 2.65 },
    { name: 'Uncoupled (λ=0)', lambda: 0.0, b: 0.0, px: 2.65 },
    { name: 'Grazing (b=0.65)', lambda: 1.55, b: 0.65, px: 2.75 }
  ];
  const sliderInputs = {};

  const presetBtns = presets.map((p, idx) => {
    const b = document.createElement('button');
    b.className = 'sim-preset-btn' + (idx === 0 ? ' sim-preset-btn--active' : '');
    b.textContent = p.name;
    b.addEventListener('click', () => {
      presetBtns.forEach((el, j) => el.classList.toggle('sim-preset-btn--active', j === idx));
      sim.params.berryCoupling = p.lambda;
      sim.params.impactParam = p.b;
      sim.params.initialMomentum = p.px;
      if (sliderInputs.berryCoupling) sliderInputs.berryCoupling.updateUI(p.lambda);
      if (sliderInputs.impactParam) sliderInputs.impactParam.updateUI(p.b);
      if (sliderInputs.initialMomentum) sliderInputs.initialMomentum.updateUI(p.px);
      sim.reset();
      renderScene();
      updateTelemetryDOM();
    });
    presetRow.appendChild(b);
    return b;
  });

  const teleTitle = document.createElement('div');
  teleTitle.className = 'sim-section-title';
  teleTitle.textContent = 'Unitary Conservation & Adiabatic Populations';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'sim-telemetry-grid';

  const teleDefs = [
    { key: 'norm', label: 'Unitary Norm ‖Ψ‖²', fmt: (v) => v.toFixed(6) },
    { key: 'totalEnergy', label: 'Expectation ⟨H⟩', fmt: (v) => v.toFixed(4) },
    { key: 'lowerAdiabaticPop', label: 'Lower Cone P₋', fmt: (v) => (v * 100).toFixed(1) + '%' },
    { key: 'upperAdiabaticPop', label: 'Upper Cone P₊', fmt: (v) => (v * 100).toFixed(1) + '%' },
    { key: 'berryNodalContrast', label: 'Berry Nodal Contrast', fmt: (v) => v.toFixed(3) },
    { key: 'time', label: 'Quantum Time t', fmt: (v) => v.toFixed(2) }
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
  slidersTitle.textContent = 'Jahn–Teller Hamiltonian Controls';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'sim-sliders-box';

  const sliderConfigs = [
    { key: 'coneSlope', label: 'Cone Slope κ', min: 0.4, max: 2.8, step: 0.05, fmt: (v) => v.toFixed(2) },
    { key: 'berryCoupling', label: 'Berry Coupling λ', min: 0.0, max: 2.8, step: 0.05, fmt: (v) => v.toFixed(2) },
    { key: 'impactParam', label: 'Impact Parameter b', min: -1.6, max: 1.6, step: 0.05, fmt: (v) => v.toFixed(2) },
    { key: 'initialMomentum', label: 'Incident Momentum p₀', min: 1.0, max: 4.2, step: 0.05, fmt: (v) => v.toFixed(2) }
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
    sliderInputs[cfg.key] = {
      updateUI(v) {
        input.value = String(v);
        valSpan.textContent = cfg.fmt(v);
      }
    };
    row.append(head, input);
    slidersBox.appendChild(row);
  }

  const hint = document.createElement('div');
  hint.className = 'sim-hint-banner';
  hint.textContent = 'Cyan = lower adiabatic state |χ₋⟩; Violet/Magenta = non-adiabatic excited cone |χ₊⟩. Notice the dark y = 0 nodal line behind (0, 0) from the π Berry geometric phase! Click canvas to launch a wavepacket.';

  wrap.append(btnRow, presetTitle, presetRow, teleTitle, teleGrid, slidersTitle, slidersBox, hint);
  controlsContainer.appendChild(wrap);

  function renderScene() {
    resizeCanvas();
    const W = canvas.width;
    const H = canvas.height;

    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, 0, W, H);

    const st = sim.getState();
    const p1r = st.psi1Re;
    const p1i = st.psi1Im;
    const p2r = st.psi2Re;
    const p2i = st.psi2Im;
    const kappa = sim.params.coneSlope;
    const lambda = sim.params.berryCoupling;

    let maxRho = 1e-6;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const rho = p1r[i] * p1r[i] + p1i[i] * p1i[i] + p2r[i] * p2r[i] + p2i[i] * p2i[i];
      if (rho > maxRho) maxRho = rho;
    }

    for (let iy = 0; iy < GRID_N; iy++) {
      const y = -DOMAIN_HALF + (iy + 0.5) * DX;
      const vy = lambda * y;
      const imgRow = GRID_N - 1 - iy;
      for (let ix = 0; ix < GRID_N; ix++) {
        const idx = iy * GRID_N + ix;
        const x = -DOMAIN_HALF + (ix + 0.5) * DX;
        const vz = kappa * x;

        const r1 = p1r[idx];
        const i1 = p1i[idx];
        const r2 = p2r[idx];
        const i2 = p2i[idx];
        const d1 = r1 * r1 + i1 * i1;
        const d2 = r2 * r2 + i2 * i2;
        const rho = d1 + d2;

        const delta = Math.hypot(vz, vy);
        let rhoLower = rho;
        let rhoUpper = 0.0;
        if (delta > 1e-12) {
          const jtExp = (vz * (d1 - d2) + 2.0 * vy * (r1 * r2 + i1 * i2)) / delta;
          rhoUpper = Math.max(0.0, 0.5 * (rho + jtExp));
          rhoLower = Math.max(0.0, 0.5 * (rho - jtExp));
        }

        // Quantum phase fringes from dominant spinor component
        const phase = Math.atan2(i1 + i2, r1 + r2);
        const phaseMod = 0.84 + 0.16 * Math.cos(phase * 2.0);

        const nLow = Math.pow(clamp(rhoLower / maxRho, 0, 1), 0.55) * phaseMod;
        const nUp = Math.pow(clamp(rhoUpper / maxRho, 0, 1), 0.55) * phaseMod;

        // Blend cosmic background + cyan lower cone + luminous violet/rose upper cone
        const R = clamp(Math.round(7 + nLow * 16 + nUp * 238), 0, 255);
        const G = clamp(Math.round(9 + nLow * 230 + nUp * 68), 0, 255);
        const B = clamp(Math.round(15 + nLow * 245 + nUp * 245), 0, 255);

        const pOff = (imgRow * GRID_N + ix) * 4;
        pixels[pOff] = R;
        pixels[pOff + 1] = G;
        pixels[pOff + 2] = B;
        pixels[pOff + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    const vp = getPlotViewport(W, H);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(offCanvas, vp.x0, vp.y0, vp.size, vp.size);

    // Viewport border
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vp.x0, vp.y0, vp.size, vp.size);

    const cx = vp.x0 + vp.size * 0.5;
    const cy = vp.y0 + vp.size * 0.5;

    // Coordinate crosshairs & y = 0 Berry nodal reference axis (x > 0)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(vp.x0, cy);
    ctx.lineTo(cx, cy);
    ctx.moveTo(cx, vp.y0);
    ctx.lineTo(cx, vp.y0 + vp.size);
    ctx.stroke();

    // Highlight x > 0, y = 0 topological Berry-phase nodal axis
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(vp.x0 + vp.size, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Jahn-Teller adiabatic cone contours sqrt(kappa^2 x^2 + lambda^2 y^2) = E_level
    const kxScale = Math.max(0.25, Math.abs(kappa));
    const lyScale = Math.max(0.25, Math.abs(lambda));
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.22)';
    ctx.lineWidth = 1.1;
    for (let level = 1; level <= 5; level++) {
      const E = level * 1.1;
      const rxPx = ((E / kxScale) / DOMAIN_HALF) * (vp.size * 0.5);
      const ryPx = ((E / lyScale) / DOMAIN_HALF) * (vp.size * 0.5);
      if (rxPx < vp.size * 0.49 && ryPx < vp.size * 0.49) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rxPx, ryPx, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Conical intersection singularity marker at (0, 0)
    ctx.shadowColor = '#fde047';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Corner 3D wireframe mini-diagram of the Dirac Double Cone
    const insetR = Math.min(54, vp.size * 0.11);
    const ix0 = vp.x0 + vp.size - insetR - 18;
    const iy0 = vp.y0 + insetR + 22;
    ctx.fillStyle = 'rgba(7, 9, 15, 0.78)';
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(ix0 - insetR - 8, iy0 - insetR - 12, (insetR + 8) * 2, (insetR + 12) * 2, 8)
                  : ctx.rect(ix0 - insetR - 8, iy0 - insetR - 12, (insetR + 8) * 2, (insetR + 12) * 2);
    ctx.fill();
    ctx.stroke();

    // Upper & lower cones in inset
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
    ctx.beginPath();
    ctx.ellipse(ix0, iy0 - insetR * 0.72, insetR * 0.78, insetR * 0.24, 0, 0, Math.PI * 2);
    ctx.moveTo(ix0 - insetR * 0.78, iy0 - insetR * 0.72);
    ctx.lineTo(ix0, iy0);
    ctx.lineTo(ix0 + insetR * 0.78, iy0 - insetR * 0.72);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.beginPath();
    ctx.ellipse(ix0, iy0 + insetR * 0.72, insetR * 0.78, insetR * 0.24, 0, 0, Math.PI * 2);
    ctx.moveTo(ix0 - insetR * 0.78, iy0 + insetR * 0.72);
    ctx.lineTo(ix0, iy0);
    ctx.lineTo(ix0 + insetR * 0.78, iy0 + insetR * 0.72);
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(ix0, iy0, 2.8, 0, Math.PI * 2);
    ctx.fill();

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
    const elapsed = Math.min(0.035, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    if (!paused) {
      sim.step(elapsed * 0.85);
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
  id: 'conical-wavepacket',
  title: 'Conical Intersection & Berry Geometric Phase',
  domain: 'Molecular Quantum Dynamics',
  coordinates: { x: 26, z: 80 },
  color: '#c084fc',
  equationsLatex: String.raw`\begin{aligned}
i\hbar\frac{\partial}{\partial t}\begin{pmatrix}\psi_1 \\ \psi_2\end{pmatrix} &= \left[-\frac{\hbar^2}{2m}\nabla^2\mathbf{I}_2 + V_0(r)\mathbf{I}_2 + \begin{pmatrix}\kappa x & \lambda y \\ \lambda y & -\kappa x\end{pmatrix}\right]\begin{pmatrix}\psi_1 \\ \psi_2\end{pmatrix} \\
\gamma_B &= i\oint_{\mathcal{C}}\langle\chi_-(\mathbf{R})|\nabla_{\mathbf{R}}\chi_-(\mathbf{R})\rangle\cdot d\mathbf{R} = \pi \pmod{2\pi}
\end{aligned}`,
  summary:
    'Unitary 2-component spinor split-step 2D Fourier propagator on coupled Jahn–Teller diabatic surfaces, demonstrating wavepacket bifurcation around a conical degeneracy and destructive nodal interference from the π Berry geometric phase.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
