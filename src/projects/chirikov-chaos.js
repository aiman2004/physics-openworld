import { registerProject } from './registry.js';

/**
 * Chirikov–Taylor Standard Map & KAM Torus Breakdown
 *
 * Numerical Methods:
 * 1. Exact area-preserving symplectic twist map on T^2 = [0, 2*pi) x [-pi, pi):
 *      P_{n+1} = P_n + K sin(theta_n)
 *      theta_{n+1} = (theta_n + P_{n+1}) mod 2*pi
 * 2. Simultaneous tangent-space variational integration via Benettin QR orthonormalization
 *    of the exact Jacobian J_n = [[1 + K cos(theta_n), 1], [K cos(theta_n), 1]],
 *    computing Finite-Time Lyapunov Exponents (lambda_1, lambda_2) and verifying
 *    symplectic area conservation det(J) = exp(lambda_1 + lambda_2) = 1.000000.
 * 3. Unwrapped action transport tracking <Delta P^2> / (2n) across Greene's critical
 *    golden-mean KAM threshold K_c = 0.971635406.
 */

const TWO_PI = 2.0 * Math.PI;
const PI = Math.PI;
const K_CRITICAL = 0.9716354;

const DEFAULT_PARAMS = {
  kParameter: 0.971635,   // Nonlinearity kick parameter K (K_c ≈ 0.9716354 destroys last golden KAM torus)
  itersPerStep: 8,        // Symplectic map iterations per simulation step
  ensembleSize: 48,       // Number of phase-space trajectories tracked simultaneously
  colorByLyapunov: 1,     // 1 = FTLE Chaos Spectrum, 0 = Initial Action Seed Palette
  dt: 1.0                 // Discrete map unit step
};

function wrapTwoPi(angle) {
  const m = angle % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function wrapSymPi(p) {
  return wrapTwoPi(p + PI) - PI;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createSimulation(customParams = {}) {
  const params = { ...DEFAULT_PARAMS, ...(customParams || {}) };

  let orbits = [];
  let totalIterations = 0;
  let jacobianDet = 1.0;
  let maxLyapunov = 0.0;
  let meanLyapunov = 0.0;
  let lyapunovSum = 0.0;
  let actionDiffusion = 0.0;
  let chaoticFraction = 0.0;

  // Ring buffer of recent Poincaré points for headless state & immediate Canvas streaming
  const MAX_RECENT_POINTS = 1536;
  const recentTheta = new Float64Array(MAX_RECENT_POINTS);
  const recentP = new Float64Array(MAX_RECENT_POINTS);
  const recentFtle = new Float64Array(MAX_RECENT_POINTS);
  const recentSeed = new Float64Array(MAX_RECENT_POINTS);
  let recentWrite = 0;
  let recentCount = 0;

  function makeOrbit(theta0, p0, seedHue) {
    const wrappedTheta = wrapTwoPi(theta0);
    const wrappedP = wrapSymPi(p0);
    return {
      theta: wrappedTheta,
      p: wrappedP,
      unwrappedP: wrappedP,
      p0: wrappedP,
      // Orthonormal tangent basis Q = [q1, q2]
      q1x: 1.0,
      q1y: 0.0,
      q2x: 0.0,
      q2y: 1.0,
      logSum1: 0.0,
      logSum2: 0.0,
      steps: 0,
      ftle: 0.0,
      seedHue: seedHue
    };
  }

  function seedDefaultEnsemble() {
    orbits = [];
    totalIterations = 0;
    recentWrite = 0;
    recentCount = 0;

    const count = Math.max(8, Math.min(128, Math.round(params.ensembleSize)));
    for (let i = 0; i < count; i++) {
      const frac = (i + 0.5) / count;
      const p0 = -PI + frac * TWO_PI;
      // Distribute initial angles across hyperbolic X-point (theta = 0) and elliptic island (theta = pi)
      const theta0 = (i % 3 === 0) ? 0.02 : (i % 3 === 1 ? PI + 0.35 * Math.sin(i) : frac * TWO_PI);
      orbits.push(makeOrbit(theta0, p0, frac));
    }
    updateObservables();
  }

  function stepSingleIteration() {
    const K = params.kParameter;
    let stepDetSum = 0.0;

    for (let i = 0; i < orbits.length; i++) {
      const o = orbits[i];
      const th = o.theta;
      const sinTh = Math.sin(th);
      const cosTh = Math.cos(th);

      // 1. Exact tangent-space Jacobian J = [[1 + K cos(th), 1], [K cos(th), 1]]
      const j11 = 1.0 + K * cosTh;
      const j21 = K * cosTh;

      // Apply J to q1 and q2
      const w1x = j11 * o.q1x + o.q1y;
      const w1y = j21 * o.q1x + o.q1y;
      const w2x = j11 * o.q2x + o.q2y;
      const w2y = j21 * o.q2x + o.q2y;

      // Gram-Schmidt QR orthonormalization
      const r11 = Math.hypot(w1x, w1y);
      const invR11 = r11 > 1e-30 ? 1.0 / r11 : 1.0;
      const n1x = w1x * invR11;
      const n1y = w1y * invR11;

      const r12 = n1x * w2x + n1y * w2y;
      const perpX = w2x - r12 * n1x;
      const perpY = w2y - r12 * n1y;
      const r22 = Math.hypot(perpX, perpY);
      const invR22 = r22 > 1e-30 ? 1.0 / r22 : 1.0;

      o.q1x = n1x;
      o.q1y = n1y;
      o.q2x = perpX * invR22;
      o.q2y = perpY * invR22;

      o.logSum1 += Math.log(Math.max(1e-30, r11));
      o.logSum2 += Math.log(Math.max(1e-30, r22));
      o.steps += 1;
      o.ftle = o.logSum1 / o.steps;

      stepDetSum += r11 * r22;

      // 2. Symplectic Chirikov–Taylor map update
      const nextUnwrappedP = o.unwrappedP + K * sinTh;
      const nextTheta = wrapTwoPi(th + nextUnwrappedP);
      const nextP = wrapSymPi(nextUnwrappedP);

      o.unwrappedP = nextUnwrappedP;
      o.theta = nextTheta;
      o.p = nextP;

      // Record point for visualization & state inspection
      recentTheta[recentWrite] = nextTheta;
      recentP[recentWrite] = nextP;
      recentFtle[recentWrite] = o.ftle;
      recentSeed[recentWrite] = o.seedHue;
      recentWrite = (recentWrite + 1) % MAX_RECENT_POINTS;
      if (recentCount < MAX_RECENT_POINTS) recentCount++;
    }

    totalIterations += 1;
    if (orbits.length > 0) {
      jacobianDet = stepDetSum / orbits.length;
    }
  }

  function updateObservables() {
    if (orbits.length === 0) return;

    let maxL = 0.0;
    let sumL1 = 0.0;
    let sumL12 = 0.0;
    let sumDiffSq = 0.0;
    let chaoticCount = 0;

    for (let i = 0; i < orbits.length; i++) {
      const o = orbits[i];
      const l1 = o.steps > 0 ? o.logSum1 / o.steps : 0.0;
      const l2 = o.steps > 0 ? o.logSum2 / o.steps : 0.0;
      if (l1 > maxL) maxL = l1;
      sumL1 += l1;
      sumL12 += l1 + l2;

      const dP = o.unwrappedP - o.p0;
      sumDiffSq += dP * dP;

      if (l1 > 0.045) chaoticCount++;
    }

    const n = orbits.length;
    maxLyapunov = maxL;
    meanLyapunov = sumL1 / n;
    lyapunovSum = sumL12 / n;
    const denomSteps = Math.max(1, totalIterations);
    actionDiffusion = sumDiffSq / (2.0 * n * denomSteps);
    chaoticFraction = chaoticCount / n;
  }

  function step(dt) {
    const iters = clamp(Math.round(params.itersPerStep), 1, 48);
    // Keep batch size zero-overhead regardless of wall-clock dt
    const scale = Number.isFinite(dt) && dt > 0 ? 1 : 1;
    const totalSub = iters * scale;
    for (let k = 0; k < totalSub; k++) {
      stepSingleIteration();
    }
    updateObservables();
  }

  function reset() {
    seedDefaultEnsemble();
  }

  function injectBurst(thetaCenter, pCenter, count = 12) {
    const thC = wrapTwoPi(thetaCenter);
    const pC = wrapSymPi(pCenter);
    const baseHue = (thC / TWO_PI + 0.5 + (pC / TWO_PI)) % 1.0;

    for (let j = 0; j < count; j++) {
      const ang = (TWO_PI * j) / count;
      const rad = j === 0 ? 0.0 : 0.035;
      const orb = makeOrbit(thC + rad * Math.cos(ang), pC + rad * Math.sin(ang), baseHue);
      if (orbits.length >= 140) {
        orbits.shift();
      }
      orbits.push(orb);
    }
    updateObservables();
  }

  function setParam(key, value) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    params[key] = num;
    if (key === 'kParameter' || key === 'ensembleSize') {
      seedDefaultEnsemble();
    }
  }

  function getTelemetry() {
    return {
      iterations: totalIterations,
      kParameter: params.kParameter,
      jacobianDet: jacobianDet,
      lyapunovExponent: maxLyapunov,
      meanLyapunov: meanLyapunov,
      lyapunovSum: lyapunovSum,
      actionDiffusion: actionDiffusion,
      chaoticFraction: chaoticFraction
    };
  }

  function getState() {
    return {
      iterations: totalIterations,
      kParameter: params.kParameter,
      ensembleCount: orbits.length,
      recentCount: recentCount,
      recentTheta: recentTheta.subarray(0, recentCount),
      recentP: recentP.subarray(0, recentCount),
      recentFtle: recentFtle.subarray(0, recentCount),
      recentSeed: recentSeed.subarray(0, recentCount)
    };
  }

  function consumeBatchPoints() {
    const count = recentCount;
    recentWrite = 0;
    recentCount = 0;
    return {
      count,
      theta: recentTheta,
      p: recentP,
      ftle: recentFtle,
      seed: recentSeed
    };
  }

  seedDefaultEnsemble();

  return {
    step,
    reset,
    getTelemetry,
    getState,
    setParam,
    params,
    injectBurst,
    consumeBatchPoints
  };
}

function ensureChirikovStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aetheris-sim-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'aetheris-sim-lab-styles';
  style.textContent = `
    .sim-ctrl-wrap { display:flex; flex-direction:column; gap:14px; color:#e2e8f0; font-family:'Inter',system-ui,sans-serif; font-size:13px; user-select:none; }
    .sim-btn-row { display:flex; flex-wrap:wrap; gap:8px; }
    .sim-btn { flex:1 1 auto; padding:8px 12px; border-radius:8px; border:1px solid rgba(148,163,184,0.28); background:rgba(15,23,42,0.78); color:#f1f5f9; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; cursor:pointer; transition:all 0.16s ease; }
    .sim-btn:hover { border-color:rgba(52,211,153,0.7); background:rgba(30,41,59,0.92); }
    .sim-btn--primary { border-color:rgba(52,211,153,0.6); background:linear-gradient(135deg,rgba(52,211,153,0.2),rgba(5,150,105,0.28)); color:#a7f3d0; }
    .sim-preset-row { display:flex; flex-wrap:wrap; gap:6px; }
    .sim-preset-btn { flex:1 1 30%; padding:6px 8px; border-radius:6px; border:1px solid rgba(148,163,184,0.2); background:rgba(7,9,15,0.72); color:#94a3b8; font-size:11px; font-weight:500; cursor:pointer; text-align:center; }
    .sim-preset-btn:hover, .sim-preset-btn--active { border-color:rgba(52,211,153,0.65); color:#d1fae5; background:rgba(6,78,59,0.45); }
    .sim-section-title { font-size:10px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#64748b; margin-bottom:-6px; }
    .sim-telemetry-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    .sim-tele-card { padding:8px 10px; border-radius:8px; background:rgba(7,9,15,0.76); border:1px solid rgba(148,163,184,0.16); display:flex; flex-direction:column; gap:3px; }
    .sim-tele-label { font-size:10px; letter-spacing:0.06em; text-transform:uppercase; color:#94a3b8; }
    .sim-tele-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:13px; font-weight:600; color:#f8fafc; }
    .sim-sliders-box { display:flex; flex-direction:column; gap:11px; padding:12px; border-radius:10px; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.16); }
    .sim-slider-row { display:flex; flex-direction:column; gap:4px; }
    .sim-slider-head { display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#cbd5e1; }
    .sim-slider-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:11px; color:#34d399; }
    .sim-range { -webkit-appearance:none; appearance:none; width:100%; height:5px; border-radius:999px; background:rgba(51,65,85,0.85); outline:none; }
    .sim-range::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:14px; height:14px; border-radius:50%; background:#34d399; box-shadow:0 0 10px rgba(52,211,153,0.8); cursor:pointer; }
    .sim-hint-banner { padding:8px 10px; border-radius:8px; background:rgba(6,78,59,0.22); border:1px solid rgba(52,211,153,0.26); font-size:11px; line-height:1.45; color:#a7f3d0; }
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
    ? new THREE.MeshStandardMaterial({ color: 0x0a131f, metalness: 0.85, roughness: 0.22 })
    : new THREE.MeshBasicMaterial({ color: 0x0a131f });

  const matKamEmerald = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x059669,
        emissiveIntensity: 1.2,
        metalness: 0.35,
        roughness: 0.22,
        wireframe: true
      })
    : new THREE.MeshBasicMaterial({ color: 0x34d399, wireframe: true });

  const matCantoriKnot = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        emissive: 0x0d9488,
        emissiveIntensity: 1.1,
        metalness: 0.5,
        roughness: 0.2
      })
    : new THREE.MeshBasicMaterial({ color: 0x2dd4bf });

  const matIsland = new THREE.MeshBasicMaterial({ color: 0xfde047 });

  if (THREE.CylinderGeometry && THREE.Mesh) {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.4, 0.55, 32), matBase);
    setPos(plinth, 0, 0.275, 0);
    group.add(plinth);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.45, 3.2, 18), matBase);
    setPos(stem, 0, 2.0, 0);
    group.add(stem);
  }

  // KAM Torus & Cantori Poincaré sculpture centered at y = 6.4
  const torusHub = new THREE.Group();
  setPos(torusHub, 0, 6.4, 0);
  group.add(torusHub);

  let innerTorus = null;
  if (THREE.TorusGeometry && THREE.Mesh) {
    innerTorus = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.72, 20, 56), matKamEmerald);
    torusHub.add(innerTorus);
  }

  let knotMesh = null;
  if (THREE.Mesh) {
    const knotGeo = THREE.TorusKnotGeometry
      ? new THREE.TorusKnotGeometry(2.2, 0.08, 128, 16, 3, 5)
      : (THREE.TorusGeometry ? new THREE.TorusGeometry(2.6, 0.08, 16, 64) : null);
    if (knotGeo) {
      knotMesh = new THREE.Mesh(knotGeo, matCantoriKnot);
      torusHub.add(knotMesh);
    }
  }

  // 5-fold Poincaré resonance island chain orbiting the outer shell
  const islandRing = new THREE.Group();
  torusHub.add(islandRing);
  if (THREE.OctahedronGeometry && THREE.Mesh) {
    for (let k = 0; k < 5; k++) {
      const ang = (TWO_PI * k) / 5;
      const isl = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), matIsland);
      setPos(isl, 3.1 * Math.cos(ang), 0.35 * Math.sin(k * 2.0), 3.1 * Math.sin(ang));
      islandRing.add(isl);
    }
  }

  if (THREE.PointLight) {
    const light = new THREE.PointLight(0x34d399, 2.2, 16);
    setPos(light, 0, 6.4, 0);
    group.add(light);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    setRot(torusHub, 0.48 + 0.15 * Math.sin(t * 0.5), t * 0.35, 0.18);
    if (knotMesh) {
      setRot(knotMesh, t * 0.45, -t * 0.62, 0);
    }
    setRot(islandRing, 0.2 * Math.cos(t * 0.8), -t * 0.95, 0);
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

function ftleToColor(ftle, seedHue, useLyapunov) {
  if (!useLyapunov) {
    const h = Math.floor(seedHue * 360);
    return `hsla(${h}, 88%, 64%, 0.85)`;
  }
  // Map FTLE [0, 0.65+] smoothly: emerald/cyan regular KAM tori -> gold cantori -> magenta/crimson chaotic sea
  const u = clamp(ftle / 0.55, 0.0, 1.0);
  if (u < 0.18) {
    const s = u / 0.18;
    const r = Math.round(16 + s * 36);
    const g = Math.round(215 + s * 25);
    const b = Math.round(235 - s * 75);
    return `rgba(${r},${g},${b},0.86)`;
  } else if (u < 0.55) {
    const s = (u - 0.18) / 0.37;
    const r = Math.round(52 + s * 200);
    const g = Math.round(240 - s * 55);
    const b = Math.round(160 - s * 115);
    return `rgba(${r},${g},${b},0.86)`;
  } else {
    const s = (u - 0.55) / 0.45;
    const r = Math.round(252);
    const g = Math.round(185 - s * 115);
    const b = Math.round(45 + s * 155);
    return `rgba(${r},${g},${b},0.88)`;
  }
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureChirikovStyles();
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

  // Persistent Poincaré accumulation buffer so tens of thousands of points stay crisp at 60 FPS
  const accumCanvas = document.createElement('canvas');
  const accumCtx = accumCanvas.getContext('2d');

  let paused = false;
  let rafId = null;
  let isPointerDown = false;

  const PAD_L = 48;
  const PAD_R = 20;
  const PAD_T = 22;
  const PAD_B = 36;

  function clearAccumBuffer() {
    const W = accumCanvas.width;
    const H = accumCanvas.height;
    accumCtx.fillStyle = '#07090f';
    accumCtx.fillRect(0, 0, W, H);

    const plotW = Math.max(10, W - PAD_L - PAD_R);
    const plotH = Math.max(10, H - PAD_T - PAD_B);

    // Subtle phase-space grid lines
    accumCtx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    accumCtx.lineWidth = 1;
    for (let gx = 0; gx <= 4; gx++) {
      const x = PAD_L + (gx / 4) * plotW;
      accumCtx.beginPath();
      accumCtx.moveTo(x, PAD_T);
      accumCtx.lineTo(x, PAD_T + plotH);
      accumCtx.stroke();
    }
    for (let gy = 0; gy <= 4; gy++) {
      const y = PAD_T + (gy / 4) * plotH;
      accumCtx.beginPath();
      accumCtx.moveTo(PAD_L, y);
      accumCtx.lineTo(PAD_L + plotW, y);
      accumCtx.stroke();
    }

    // Golden-ratio winding number reference lines p = ±2*pi*(sqrt(5)-1)/2 mod 2*pi
    const goldenOmega = ((Math.sqrt(5) - 1) * 0.5) * TWO_PI;
    const pGoldPos = wrapSymPi(goldenOmega);
    const pGoldNeg = wrapSymPi(-goldenOmega);
    accumCtx.setLineDash([4, 5]);
    accumCtx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
    for (const pg of [pGoldPos, pGoldNeg]) {
      const y = PAD_T + (0.5 - pg / TWO_PI) * plotH;
      accumCtx.beginPath();
      accumCtx.moveTo(PAD_L, y);
      accumCtx.lineTo(PAD_L + plotW, y);
      accumCtx.stroke();
    }
    accumCtx.setLineDash([]);
  }

  function resizeAndRebuildIfNeeded(forceClear = false) {
    const rect = canvasContainer.getBoundingClientRect();
    const cssW = Math.max(320, Math.floor(rect.width || canvasContainer.clientWidth || 800));
    const cssH = Math.max(260, Math.floor(rect.height || canvasContainer.clientHeight || 520));
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const tw = Math.floor(cssW * dpr);
    const th = Math.floor(cssH * dpr);
    if (canvas.width !== tw || canvas.height !== th || forceClear) {
      canvas.width = tw;
      canvas.height = th;
      accumCanvas.width = tw;
      accumCanvas.height = th;
      clearAccumBuffer();
      // Pre-warm initial Poincaré points immediately so portrait is dense on first paint
      for (let w = 0; w < 14; w++) {
        sim.step(1.0);
        plotPendingPoints();
      }
    }
  }

  function plotPendingPoints() {
    const batch = sim.consumeBatchPoints();
    if (batch.count === 0) return;

    const W = accumCanvas.width;
    const H = accumCanvas.height;
    const plotW = Math.max(10, W - PAD_L - PAD_R);
    const plotH = Math.max(10, H - PAD_T - PAD_B);
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const ptSize = Math.max(1.4, 1.35 * dpr);
    const useLyap = Math.round(sim.params.colorByLyapunov) === 1;

    for (let i = 0; i < batch.count; i++) {
      const x = PAD_L + (batch.theta[i] / TWO_PI) * plotW;
      const y = PAD_T + (0.5 - batch.p[i] / TWO_PI) * plotH;
      accumCtx.fillStyle = ftleToColor(batch.ftle[i], batch.seed[i], useLyap);
      accumCtx.fillRect(x - ptSize * 0.5, y - ptSize * 0.5, ptSize, ptSize);
    }
  }

  function renderFrame() {
    ctx.drawImage(accumCanvas, 0, 0);

    const W = canvas.width;
    const H = canvas.height;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const plotW = Math.max(10, W - PAD_L - PAD_R);
    const plotH = Math.max(10, H - PAD_T - PAD_B);

    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(PAD_L, PAD_T, plotW, plotH);

    // Axis labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = `${Math.round(11 * dpr)}px 'JetBrains Mono', ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('0', PAD_L, PAD_T + plotH + 18 * dpr);
    ctx.fillText('π', PAD_L + plotW * 0.5, PAD_T + plotH + 18 * dpr);
    ctx.fillText('2π', PAD_L + plotW, PAD_T + plotH + 18 * dpr);
    ctx.fillText('Angle θ (mod 2π)', PAD_L + plotW * 0.5, PAD_T + plotH + 31 * dpr);

    ctx.textAlign = 'right';
    ctx.fillText('+π', PAD_L - 8, PAD_T + 8 * dpr);
    ctx.fillText('0', PAD_L - 8, PAD_T + plotH * 0.5 + 4 * dpr);
    ctx.fillText('-π', PAD_L - 8, PAD_T + plotH);

    // Regime badge in top-right of plot
    const K = sim.params.kParameter;
    const regimeText = K < K_CRITICAL - 0.02
      ? `KAM Tori Intact (K < K_c)`
      : (Math.abs(K - K_CRITICAL) <= 0.03 ? `Critical Golden Torus (K ≈ K_c)` : `Global Chaos & Cantori (K > K_c)`);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText(regimeText, PAD_L + plotW - 10, PAD_T + 18 * dpr);
    ctx.restore();
  }

  function pointerToPhaseSpace(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const px = (clientX - rect.left) * dpr;
    const py = (clientY - rect.top) * dpr;
    const plotW = Math.max(10, canvas.width - PAD_L - PAD_R);
    const plotH = Math.max(10, canvas.height - PAD_T - PAD_B);
    const u = clamp((px - PAD_L) / plotW, 0, 1);
    const v = clamp((py - PAD_T) / plotH, 0, 1);
    return { theta: u * TWO_PI, p: (0.5 - v) * TWO_PI };
  }

  function onPointerDown(e) {
    isPointerDown = true;
    const ps = pointerToPhaseSpace(e.clientX, e.clientY);
    sim.injectBurst(ps.theta, ps.p, 10);
    sim.step(1.0);
    plotPendingPoints();
    renderFrame();
    updateTelemetryDOM();
  }

  function onPointerMove(e) {
    if (!isPointerDown) return;
    const ps = pointerToPhaseSpace(e.clientX, e.clientY);
    sim.injectBurst(ps.theta, ps.p, 4);
  }

  function onPointerUp() {
    isPointerDown = false;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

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
  presetTitle.textContent = 'KAM Nonlinearity Regimes';
  const presetRow = document.createElement('div');
  presetRow.className = 'sim-preset-row';
  const presets = [
    { label: 'Integrable (K=0.45)', K: 0.45 },
    { label: 'Critical K_c (0.9716)', K: 0.971635 },
    { label: 'Chaotic Sea (K=2.15)', K: 2.15 }
  ];
  let kInputEl = null;
  let kValEl = null;

  const presetBtns = presets.map((p, idx) => {
    const b = document.createElement('button');
    b.className = 'sim-preset-btn' + (idx === 1 ? ' sim-preset-btn--active' : '');
    b.textContent = p.label;
    b.addEventListener('click', () => {
      presetBtns.forEach((el, j) => el.classList.toggle('sim-preset-btn--active', j === idx));
      sim.setParam('kParameter', p.K);
      if (kInputEl) kInputEl.value = String(p.K);
      if (kValEl) kValEl.textContent = p.K.toFixed(4);
      resizeAndRebuildIfNeeded(true);
      renderFrame();
      updateTelemetryDOM();
    });
    presetRow.appendChild(b);
    return b;
  });

  const teleTitle = document.createElement('div');
  teleTitle.className = 'sim-section-title';
  teleTitle.textContent = 'Symplectic Area & Chaos Telemetry';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'sim-telemetry-grid';

  const teleDefs = [
    { key: 'jacobianDet', label: 'Symplectic det(J)', fmt: (v) => v.toFixed(6) },
    { key: 'lyapunovExponent', label: 'Max FTLE λ_max', fmt: (v) => v.toFixed(4) },
    { key: 'actionDiffusion', label: 'Action Flux D_p', fmt: (v) => v.toFixed(4) },
    { key: 'chaoticFraction', label: 'Chaotic Fraction', fmt: (v) => (v * 100).toFixed(1) + '%' },
    { key: 'kParameter', label: 'Kick Parameter K', fmt: (v) => v.toFixed(4) },
    { key: 'iterations', label: 'Map Iterations n', fmt: (v) => String(Math.round(v)) }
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
  slidersTitle.textContent = 'Poincaré Section Controls';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'sim-sliders-box';

  const sliderConfigs = [
    { key: 'kParameter', label: 'Nonlinearity K', min: 0.0, max: 4.5, step: 0.005, fmt: (v) => v.toFixed(4), rebuild: true },
    { key: 'itersPerStep', label: 'Iterations / Frame', min: 2, max: 32, step: 1, fmt: (v) => String(Math.round(v)), rebuild: false },
    { key: 'ensembleSize', label: 'Initial Orbits M', min: 16, max: 96, step: 4, fmt: (v) => String(Math.round(v)), rebuild: true },
    { key: 'colorByLyapunov', label: 'Color: Seed (0) / FTLE (1)', min: 0, max: 1, step: 1, fmt: (v) => (Math.round(v) === 1 ? 'FTLE' : 'Seed'), rebuild: true }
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
    if (cfg.key === 'kParameter') {
      kInputEl = input;
      kValEl = valSpan;
    }
    input.addEventListener('input', () => {
      const v = Number(input.value);
      valSpan.textContent = cfg.fmt(v);
      sim.setParam(cfg.key, v);
      if (cfg.rebuild) {
        resizeAndRebuildIfNeeded(true);
        renderFrame();
        updateTelemetryDOM();
      }
    });
    row.append(head, input);
    slidersBox.appendChild(row);
  }

  const hint = document.createElement('div');
  hint.className = 'sim-hint-banner';
  hint.textContent = 'Click or drag anywhere on the (θ, p) torus to launch new ensembles! Emerald/Cyan = quasi-periodic KAM tori (λ ≈ 0); Gold/Magenta = hyperbolic chaos & Cantori turnstiles.';

  wrap.append(btnRow, presetTitle, presetRow, teleTitle, teleGrid, slidersTitle, slidersBox, hint);
  controlsContainer.appendChild(wrap);

  function updateTelemetryDOM() {
    const tele = sim.getTelemetry();
    for (const k of Object.keys(teleEls)) {
      if (Number.isFinite(tele[k])) {
        teleEls[k].el.textContent = teleEls[k].fmt(tele[k]);
      }
    }
  }

  function tick() {
    if (!paused) {
      sim.step(1.0);
      plotPendingPoints();
      renderFrame();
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
    btnPause.textContent = 'Pause';
  }

  function singleStep() {
    pause();
    sim.step(1.0);
    plotPendingPoints();
    renderFrame();
    updateTelemetryDOM();
  }

  function resetLab() {
    sim.reset();
    resizeAndRebuildIfNeeded(true);
    renderFrame();
    updateTelemetryDOM();
  }

  btnPause.addEventListener('click', () => (paused ? resume() : pause()));
  btnStep.addEventListener('click', singleStep);
  btnReset.addEventListener('click', resetLab);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      resizeAndRebuildIfNeeded(false);
      renderFrame();
    });
    resizeObserver.observe(canvasContainer);
  }

  resizeAndRebuildIfNeeded(true);
  renderFrame();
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
  id: 'chirikov-chaos',
  title: 'Chirikov–Taylor Standard Map & KAM Breakdown',
  domain: 'Hamiltonian Chaos & Nonlinear Dynamics',
  coordinates: { x: -68, z: -50 },
  color: '#34d399',
  equationsLatex: String.raw`\begin{aligned}
p_{n+1} &= p_n + K\sin\theta_n, \qquad \theta_{n+1} = (\theta_n + p_{n+1}) \bmod 2\pi \\
\mathbf{J}_n &= \begin{pmatrix}1+K\cos\theta_n & 1 \\ K\cos\theta_n & 1\end{pmatrix}, \qquad \det(\mathbf{J}_n) \equiv 1, \qquad K_c \approx 0.9716354
\end{aligned}`,
  summary:
    'Area-preserving symplectic Poincaré section explorer with Benettin QR tangent-space Lyapunov spectrum, tracking exact Jacobian invariance det(J) = 1 and diffusive action flux across Greene’s golden KAM threshold.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
