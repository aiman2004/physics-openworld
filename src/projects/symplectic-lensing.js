import { registerProject } from './registry.js';

/**
 * Symplectic N-Body Chaos & Gravitational Lensing
 *
 * Numerical Methods:
 * 1. 4th-Order Yoshida (1990) Symplectic Integrator (w1 = 1/(2 - 2^(1/3)), w0 = 1 - 2*w1)
 *    preserving phase-space symplectic 2-form, center-of-mass momentum P = 0, angular
 *    momentum L_z, and bounded shadow Hamiltonian energy E = T + V_eff with near-zero secular drift.
 * 2. Conservative Plummer-softened Newtonian + 1PN relativistic central potential V_eff(r_ij).
 * 3. General Relativistic thin-lens ray-deflection equation:
 *      beta(theta) = theta - sum_i theta_{E,i}^2 (theta - theta_i) / (|theta - theta_i|^2 + eps_L^2)
 *    computing live Einstein rings, relativistic arcs, and Jacobian magnification critical curves.
 */

const CBRT2 = Math.cbrt(2.0);
const YOSHIDA_W1 = 1.0 / (2.0 - CBRT2);
const YOSHIDA_W0 = -CBRT2 / (2.0 - CBRT2);
const YOSHIDA_C = [
  0.5 * YOSHIDA_W1,
  0.5 * (YOSHIDA_W0 + YOSHIDA_W1),
  0.5 * (YOSHIDA_W0 + YOSHIDA_W1),
  0.5 * YOSHIDA_W1
];
const YOSHIDA_D = [YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1];

const DEFAULT_PARAMS = {
  gravG: 1.0,             // Gravitational constant G
  softening: 0.14,        // Plummer gravitational softening epsilon
  relativisticPN: 0.015,  // Conservative 1PN perihelion precession strength
  einsteinScale: 0.72,    // Gravitational lens Einstein radius scale
  presetMode: 0,          // 0: Hierarchical 4-Body Binary, 1: Chenciner-Montgomery Figure-8, 2: Chaotic 5-Body
  dt: 0.008               // 4th-order Yoshida symplectic step
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createSimulation(customParams = {}) {
  const params = { ...DEFAULT_PARAMS, ...(customParams || {}) };

  let bodies = [];
  let simTime = 0.0;
  let initialEnergy = -1.0;
  let kineticEnergy = 0.0;
  let potentialEnergy = 0.0;
  let totalEnergy = 0.0;
  let angularMomentumZ = 0.0;
  let fractionalEnergyDrift = 0.0;
  let virialRatio = 1.0;
  let lensingMagnification = 1.0;

  let sourceX = 0.08;
  let sourceY = -0.05;

  const MAX_TRAIL = 110;

  function computeForces(accX, accY) {
    const n = bodies.length;
    const G = params.gravG;
    const epsSq = Math.max(1e-4, params.softening * params.softening);
    const alphaPN = Math.max(0.0, params.relativisticPN);

    for (let i = 0; i < n; i++) {
      accX[i] = 0.0;
      accY[i] = 0.0;
    }

    for (let i = 0; i < n; i++) {
      const xi = bodies[i].x;
      const yi = bodies[i].y;
      const mi = bodies[i].mass;
      for (let j = i + 1; j < n; j++) {
        const dx = xi - bodies[j].x;
        const dy = yi - bodies[j].y;
        const mj = bodies[j].mass;

        const rSq = dx * dx + dy * dy + epsSq;
        const invR = 1.0 / Math.sqrt(rSq);
        const invR3 = invR * invR * invR;
        const invR5 = invR3 * invR * invR;

        // F_ij = -dV/dr_ij, where V = -G m_i m_j / s - alphaPN * G^2 m_i m_j (m_i + m_j) / s^3
        const coeff = G * invR3 + 3.0 * alphaPN * G * G * (mi + mj) * invR5;
        const fxPerMass = coeff * dx;
        const fyPerMass = coeff * dy;

        accX[i] -= mj * fxPerMass;
        accY[i] -= mj * fyPerMass;
        accX[j] += mi * fxPerMass;
        accY[j] += mi * fyPerMass;
      }
    }
  }

  let accBufX = new Float64Array(8);
  let accBufY = new Float64Array(8);

  function yoshidaStep(h) {
    const n = bodies.length;
    if (accBufX.length < n) {
      accBufX = new Float64Array(n + 4);
      accBufY = new Float64Array(n + 4);
    }

    for (let stage = 0; stage < 3; stage++) {
      const cDt = YOSHIDA_C[stage] * h;
      for (let i = 0; i < n; i++) {
        bodies[i].x += bodies[i].vx * cDt;
        bodies[i].y += bodies[i].vy * cDt;
      }

      computeForces(accBufX, accBufY);
      const dDt = YOSHIDA_D[stage] * h;
      for (let i = 0; i < n; i++) {
        bodies[i].vx += accBufX[i] * dDt;
        bodies[i].vy += accBufY[i] * dDt;
      }
    }

    const cLast = YOSHIDA_C[3] * h;
    for (let i = 0; i < n; i++) {
      bodies[i].x += bodies[i].vx * cLast;
      bodies[i].y += bodies[i].vy * cLast;
    }

    simTime += h;
  }

  // Exact GR thin-lens ray mapping & Jacobian magnification determinant |det(d beta / d theta)|^-1
  function evaluateLensRay(thetaX, thetaY, out) {
    const einsteinSqScale = params.einsteinScale * params.einsteinScale;
    const epsLensSq = 0.022;

    let alphaX = 0.0;
    let alphaY = 0.0;
    // Shear/convergence derivatives d(alpha_x)/d(theta_x), d(alpha_x)/d(theta_y), d(alpha_y)/d(theta_y)
    let dAxDx = 0.0;
    let dAxDy = 0.0;
    let dAyDy = 0.0;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const thetaESq = einsteinSqScale * b.mass * 0.45;
      const dx = thetaX - b.x;
      const dy = thetaY - b.y;
      const rSq = dx * dx + dy * dy + epsLensSq;
      const invRSq = 1.0 / rSq;
      const invR4 = invRSq * invRSq;

      alphaX += thetaESq * dx * invRSq;
      alphaY += thetaESq * dy * invRSq;

      dAxDx += thetaESq * (rSq - 2.0 * dx * dx) * invR4;
      dAxDy += thetaESq * (-2.0 * dx * dy) * invR4;
      dAyDy += thetaESq * (rSq - 2.0 * dy * dy) * invR4;
    }

    const j11 = 1.0 - dAxDx;
    const j12 = -dAxDy;
    const j22 = 1.0 - dAyDy;
    const detJ = j11 * j22 - j12 * j12;
    const mag = 1.0 / Math.max(0.015, Math.abs(detJ));

    out.betaX = thetaX - alphaX;
    out.betaY = thetaY - alphaY;
    out.detJ = detJ;
    out.magnification = mag;
    return out;
  }

  const lensScratch = { betaX: 0, betaY: 0, detJ: 1, magnification: 1 };

  function computeObservables(isInitial = false) {
    const n = bodies.length;
    const G = params.gravG;
    const epsSq = Math.max(1e-4, params.softening * params.softening);
    const alphaPN = Math.max(0.0, params.relativisticPN);

    let T = 0.0;
    let V = 0.0;
    let Lz = 0.0;

    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      T += 0.5 * bi.mass * (bi.vx * bi.vx + bi.vy * bi.vy);
      Lz += bi.mass * (bi.x * bi.vy - bi.y * bi.vx);

      for (let j = i + 1; j < n; j++) {
        const bj = bodies[j];
        const dx = bi.x - bj.x;
        const dy = bi.y - bj.y;
        const s = Math.sqrt(dx * dx + dy * dy + epsSq);
        const s3 = s * s * s;
        V += -(G * bi.mass * bj.mass) / s - (alphaPN * G * G * bi.mass * bj.mass * (bi.mass + bj.mass)) / s3;
      }
    }

    kineticEnergy = T;
    potentialEnergy = V;
    totalEnergy = T + V;
    angularMomentumZ = Lz;
    virialRatio = (2.0 * T) / Math.max(1e-8, Math.abs(V));

    if (isInitial) {
      initialEnergy = totalEnergy;
      fractionalEnergyDrift = 0.0;
    } else {
      fractionalEnergyDrift = Math.abs(totalEnergy - initialEnergy) / Math.max(1e-6, Math.abs(initialEnergy));
    }

    // Sample background source flux magnification across a 7x7 lens-plane sensor array
    let fluxAmp = 0.0;
    let weightNorm = 0.0;
    for (let gx = -3; gx <= 3; gx++) {
      for (let gy = -3; gy <= 3; gy++) {
        evaluateLensRay(gx * 0.45, gy * 0.45, lensScratch);
        const dxs = lensScratch.betaX - sourceX;
        const dys = lensScratch.betaY - sourceY;
        const srcProfile = Math.exp(-(dxs * dxs + dys * dys) / 0.35);
        fluxAmp += srcProfile * Math.min(25.0, lensScratch.magnification);
        weightNorm += Math.exp(-((gx * 0.45 - sourceX) ** 2 + (gy * 0.45 - sourceY) ** 2) / 0.35);
      }
    }
    lensingMagnification = clamp(fluxAmp / Math.max(0.05, weightNorm), 0.1, 80.0);
  }

  function centerOfMassShift() {
    let mTot = 0.0;
    let cx = 0.0;
    let cy = 0.0;
    let pvx = 0.0;
    let pvy = 0.0;
    for (const b of bodies) {
      mTot += b.mass;
      cx += b.mass * b.x;
      cy += b.mass * b.y;
      pvx += b.mass * b.vx;
      pvy += b.mass * b.vy;
    }
    if (mTot > 0) {
      cx /= mTot;
      cy /= mTot;
      pvx /= mTot;
      pvy /= mTot;
      for (const b of bodies) {
        b.x -= cx;
        b.y -= cy;
        b.vx -= pvx;
        b.vy -= pvy;
      }
    }
  }

  function recordTrails() {
    for (const b of bodies) {
      b.trail.push(b.x, b.y);
      if (b.trail.length > MAX_TRAIL * 2) {
        b.trail.splice(0, 2);
      }
    }
  }

  function reset() {
    simTime = 0.0;
    const mode = Math.round(clamp(params.presetMode, 0, 2));
    const palette = ['#fbbf24', '#38bdf8', '#f472b6', '#34d399', '#c084fc'];

    if (mode === 0) {
      // Hierarchical relativistic binary black hole + resonant outer companions
      bodies = [
        { mass: 1.45, x: -0.58, y: 0.0, vx: 0.0, vy: -0.92, color: palette[0], trail: [] },
        { mass: 1.35, x: 0.62, y: 0.0, vx: 0.0, vy: 0.98, color: palette[1], trail: [] },
        { mass: 0.55, x: 0.0, y: 2.05, vx: -0.88, vy: 0.0, color: palette[2], trail: [] },
        { mass: 0.50, x: 0.0, y: -2.15, vx: 0.86, vy: 0.0, color: palette[3], trail: [] }
      ];
    } else if (mode === 1) {
      // Exact Chenciner–Montgomery (2000) Three-Body Figure-8 Choreography
      bodies = [
        { mass: 1.0, x: 0.97000436, y: -0.24308753, vx: 0.466203685, vy: 0.43236573, color: palette[0], trail: [] },
        { mass: 1.0, x: -0.97000436, y: 0.24308753, vx: 0.466203685, vy: 0.43236573, color: palette[1], trail: [] },
        { mass: 1.0, x: 0.0, y: 0.0, vx: -0.93240737, vy: -0.86473146, color: palette[2], trail: [] }
      ];
    } else {
      // Chaotic 5-Body Star Cluster
      bodies = [
        { mass: 1.25, x: -1.1, y: -0.6, vx: 0.35, vy: -0.62, color: palette[0], trail: [] },
        { mass: 1.15, x: 1.1, y: 0.6, vx: -0.38, vy: 0.60, color: palette[1], trail: [] },
        { mass: 0.80, x: -0.7, y: 1.25, vx: -0.64, vy: -0.28, color: palette[2], trail: [] },
        { mass: 0.75, x: 0.85, y: -1.2, vx: 0.58, vy: 0.32, color: palette[3], trail: [] },
        { mass: 0.65, x: 0.05, y: 0.1, vx: 0.04, vy: -0.05, color: palette[4], trail: [] }
      ];
    }

    centerOfMassShift();
    recordTrails();
    computeObservables(true);
  }

  let trailCounter = 0;

  function step(dt) {
    const reqDt = clamp(Number.isFinite(dt) && dt > 0 ? dt : params.dt, 0.0005, 0.04);
    const maxSub = 0.008;
    const nSub = Math.max(1, Math.ceil(reqDt / maxSub));
    const h = reqDt / nSub;

    for (let i = 0; i < nSub; i++) {
      yoshidaStep(h);
    }

    trailCounter++;
    if (trailCounter % 2 === 0) {
      recordTrails();
    }
    computeObservables(false);
  }

  function setParam(key, value) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    params[key] = num;
    if (key === 'presetMode') {
      reset();
    } else if (key === 'gravG' || key === 'softening' || key === 'relativisticPN') {
      // Re-anchor reference energy when Hamiltonian parameters themselves are adjusted by user
      computeObservables(true);
    } else {
      computeObservables(false);
    }
  }

  function setSourcePosition(sx, sy) {
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      sourceX = clamp(sx, -3.5, 3.5);
      sourceY = clamp(sy, -3.5, 3.5);
      computeObservables(false);
    }
  }

  function getTelemetry() {
    return {
      time: simTime,
      totalEnergy: totalEnergy,
      kineticEnergy: kineticEnergy,
      potentialEnergy: potentialEnergy,
      angularMomentumZ: angularMomentumZ,
      fractionalEnergyDrift: fractionalEnergyDrift,
      virialRatio: virialRatio,
      lensingMagnification: lensingMagnification
    };
  }

  function getState() {
    return {
      time: simTime,
      sourceX: sourceX,
      sourceY: sourceY,
      bodies: bodies.map((b) => ({
        mass: b.mass,
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy
      }))
    };
  }

  function getBodiesInternal() {
    return bodies;
  }

  reset();

  return {
    step,
    reset,
    getTelemetry,
    getState,
    setParam,
    params,
    evaluateLensRay,
    setSourcePosition,
    getBodiesInternal
  };
}

function ensureLensingStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('aetheris-sim-lab-styles')) return;
  const style = document.createElement('style');
  style.id = 'aetheris-sim-lab-styles';
  style.textContent = `
    .sim-ctrl-wrap { display:flex; flex-direction:column; gap:14px; color:#e2e8f0; font-family:'Inter',system-ui,sans-serif; font-size:13px; user-select:none; }
    .sim-btn-row { display:flex; flex-wrap:wrap; gap:8px; }
    .sim-btn { flex:1 1 auto; padding:8px 12px; border-radius:8px; border:1px solid rgba(148,163,184,0.28); background:rgba(15,23,42,0.78); color:#f1f5f9; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; cursor:pointer; transition:all 0.16s ease; }
    .sim-btn:hover { border-color:rgba(251,191,36,0.7); background:rgba(30,41,59,0.92); }
    .sim-btn--primary { border-color:rgba(251,191,36,0.6); background:linear-gradient(135deg,rgba(251,191,36,0.2),rgba(180,83,9,0.28)); color:#fde68a; }
    .sim-preset-row { display:flex; flex-wrap:wrap; gap:6px; }
    .sim-preset-btn { flex:1 1 30%; padding:6px 8px; border-radius:6px; border:1px solid rgba(148,163,184,0.2); background:rgba(7,9,15,0.72); color:#94a3b8; font-size:11px; font-weight:500; cursor:pointer; text-align:center; }
    .sim-preset-btn:hover, .sim-preset-btn--active { border-color:rgba(251,191,36,0.65); color:#fef3c7; background:rgba(120,53,15,0.45); }
    .sim-section-title { font-size:10px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#64748b; margin-bottom:-6px; }
    .sim-telemetry-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    .sim-tele-card { padding:8px 10px; border-radius:8px; background:rgba(7,9,15,0.76); border:1px solid rgba(148,163,184,0.16); display:flex; flex-direction:column; gap:3px; }
    .sim-tele-label { font-size:10px; letter-spacing:0.06em; text-transform:uppercase; color:#94a3b8; }
    .sim-tele-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:13px; font-weight:600; color:#f8fafc; }
    .sim-sliders-box { display:flex; flex-direction:column; gap:11px; padding:12px; border-radius:10px; background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.16); }
    .sim-slider-row { display:flex; flex-direction:column; gap:4px; }
    .sim-slider-head { display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#cbd5e1; }
    .sim-slider-val { font-family:'JetBrains Mono',ui-monospace,monospace; font-size:11px; color:#fbbf24; }
    .sim-range { -webkit-appearance:none; appearance:none; width:100%; height:5px; border-radius:999px; background:rgba(51,65,85,0.85); outline:none; }
    .sim-range::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:14px; height:14px; border-radius:50%; background:#fbbf24; box-shadow:0 0 10px rgba(251,191,36,0.8); cursor:pointer; }
    .sim-hint-banner { padding:8px 10px; border-radius:8px; background:rgba(120,53,15,0.2); border:1px solid rgba(251,191,36,0.26); font-size:11px; line-height:1.45; color:#fde68a; }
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

  const matObsidian = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.9, roughness: 0.18 })
    : new THREE.MeshBasicMaterial({ color: 0x090d16 });

  const matBlackHole = new THREE.MeshBasicMaterial({ color: 0x020308 });
  const matEinsteinGold = THREE.MeshStandardMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.5,
        metalness: 0.4,
        roughness: 0.2
      })
    : new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  const matCyanRing = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.65
  });

  // Gravitational funnel pedestal at y = 0..2.2
  if (THREE.CylinderGeometry && THREE.Mesh) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.5, 32), matObsidian);
    setPos(base, 0, 0.25, 0);
    group.add(base);

    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 2.2, 2.2, 28, 4, true), matObsidian);
    setPos(funnel, 0, 1.5, 0);
    group.add(funnel);
  }

  // Suspended celestial armillary & Einstein ring centered at y = 6.5
  const centerHub = new THREE.Group();
  setPos(centerHub, 0, 6.5, 0);
  group.add(centerHub);

  if (THREE.SphereGeometry && THREE.Mesh) {
    const horizon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 28, 28), matBlackHole);
    centerHub.add(horizon);
  }

  // Luminous Einstein Ring halo
  let einsteinHalo = null;
  if (THREE.TorusGeometry && THREE.Mesh) {
    einsteinHalo = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.085, 20, 72), matEinsteinGold);
    setRot(einsteinHalo, 0.22, 0.0, 0.15);
    centerHub.add(einsteinHalo);
  }

  // Three symplectic armillary rings with orbiting N-body masses
  const orbiters = [];
  const ringRadii = [1.55, 2.15, 2.65];
  const bodyColors = [0xfbbf24, 0x38bdf8, 0xf472b6];

  for (let i = 0; i < 3; i++) {
    const ringGrp = new THREE.Group();
    centerHub.add(ringGrp);
    if (THREE.TorusGeometry && THREE.Mesh) {
      const rMat = i === 0 ? matEinsteinGold : matCyanRing;
      const torus = new THREE.Mesh(new THREE.TorusGeometry(ringRadii[i], 0.03, 12, 56), rMat);
      ringGrp.add(torus);
    }
    if (THREE.SphereGeometry && THREE.Mesh) {
      const bMat = new THREE.MeshBasicMaterial({ color: bodyColors[i] });
      const bMesh = new THREE.Mesh(new THREE.SphereGeometry(0.22 - i * 0.02, 18, 18), bMat);
      setPos(bMesh, ringRadii[i], 0, 0);
      ringGrp.add(bMesh);
    }
    orbiters.push({ group: ringGrp, idx: i });
  }

  if (THREE.PointLight) {
    const light = new THREE.PointLight(0xfbbf24, 2.5, 18);
    setPos(light, 0, 6.5, 0);
    group.add(light);
  }

  const update = (time = 0) => {
    const t = Number.isFinite(time) ? time : 0;
    if (einsteinHalo) {
      setRot(einsteinHalo, 0.25 * Math.sin(t * 0.45), t * 0.28, 0.2 * Math.cos(t * 0.35));
    }
    for (let i = 0; i < orbiters.length; i++) {
      const speed = 1.6 - i * 0.34;
      const tilt = 0.55 + i * 0.48;
      setRot(orbiters[i].group, tilt * Math.sin(t * 0.3 + i), t * speed * 0.4, t * speed);
    }
  };

  group.userData = group.userData || {};
  group.userData.update = update;
  group.update = update;
  return group;
}

export function mountLab(canvasContainer, controlsContainer) {
  ensureLensingStyles();
  const sim = createSimulation();

  canvasContainer.innerHTML = '';
  controlsContainer.innerHTML = '';
  canvasContainer.style.position = 'relative';

  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.cursor = 'grab';
  canvasContainer.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  // Offscreen gravitational lens ray-deflection buffer
  const LENS_W = 168;
  const LENS_H = 116;
  const offCanvas = document.createElement('canvas');
  offCanvas.width = LENS_W;
  offCanvas.height = LENS_H;
  const offCtx = offCanvas.getContext('2d');
  const imgData = offCtx.createImageData(LENS_W, LENS_H);
  const pixels = imgData.data;

  const WORLD_HALF_Y = 3.2;
  let draggingSource = false;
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

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const halfX = WORLD_HALF_Y * (w / h);
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / h) * 2;
    return { x: nx * halfX, y: ny * WORLD_HALF_Y };
  }

  function onPointerDown(e) {
    draggingSource = true;
    canvas.style.cursor = 'grabbing';
    const pt = screenToWorld(e.clientX, e.clientY);
    sim.setSourcePosition(pt.x, pt.y);
    if (paused) {
      renderScene();
      updateTelemetryDOM();
    }
  }

  function onPointerMove(e) {
    if (!draggingSource) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    sim.setSourcePosition(pt.x, pt.y);
    if (paused) {
      renderScene();
      updateTelemetryDOM();
    }
  }

  function onPointerUp() {
    draggingSource = false;
    canvas.style.cursor = 'grab';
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
  presetTitle.textContent = 'Choreography & Cluster Presets';
  const presetRow = document.createElement('div');
  presetRow.className = 'sim-preset-row';
  const presetNames = ['4-Body Binary', 'Figure-8 Exact', '5-Body Chaos'];
  const presetBtns = presetNames.map((name, idx) => {
    const b = document.createElement('button');
    b.className = 'sim-preset-btn' + (idx === 0 ? ' sim-preset-btn--active' : '');
    b.textContent = name;
    b.addEventListener('click', () => {
      presetBtns.forEach((el, j) => el.classList.toggle('sim-preset-btn--active', j === idx));
      sim.setParam('presetMode', idx);
      renderScene();
      updateTelemetryDOM();
    });
    presetRow.appendChild(b);
    return b;
  });

  const teleTitle = document.createElement('div');
  teleTitle.className = 'sim-section-title';
  teleTitle.textContent = 'Symplectic Invariants & Lensing Telemetry';
  const teleGrid = document.createElement('div');
  teleGrid.className = 'sim-telemetry-grid';

  const teleDefs = [
    { key: 'totalEnergy', label: 'Total Energy E', fmt: (v) => v.toFixed(5) },
    { key: 'fractionalEnergyDrift', label: 'Drift |ΔE / E₀|', fmt: (v) => v.toExponential(2) },
    { key: 'angularMomentumZ', label: 'Ang. Mom. L_z', fmt: (v) => v.toFixed(5) },
    { key: 'virialRatio', label: 'Virial 2T / |V|', fmt: (v) => v.toFixed(3) },
    { key: 'lensingMagnification', label: 'Lens Flux μ', fmt: (v) => v.toFixed(2) + '×' },
    { key: 'time', label: 'Proper Time t', fmt: (v) => v.toFixed(2) }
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
  slidersTitle.textContent = 'Gravitational & Relativistic Parameters';
  const slidersBox = document.createElement('div');
  slidersBox.className = 'sim-sliders-box';

  const sliderConfigs = [
    { key: 'einsteinScale', label: 'Einstein Radius θ_E', min: 0.0, max: 1.4, step: 0.02, fmt: (v) => v.toFixed(2) },
    { key: 'gravG', label: 'Gravity Constant G', min: 0.4, max: 2.0, step: 0.02, fmt: (v) => v.toFixed(2) },
    { key: 'softening', label: 'Plummer Softening ε', min: 0.05, max: 0.40, step: 0.01, fmt: (v) => v.toFixed(2) },
    { key: 'relativisticPN', label: '1PN Precession α_GR', min: 0.0, max: 0.06, step: 0.002, fmt: (v) => v.toFixed(3) }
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
      if (paused) {
        renderScene();
        updateTelemetryDOM();
      }
    });
    row.append(head, input);
    slidersBox.appendChild(row);
  }

  const hint = document.createElement('div');
  hint.className = 'sim-hint-banner';
  hint.textContent = 'Drag anywhere on the canvas to sweep the background quasar source across the N-body gravitational caustics, forming live Einstein rings and Einstein crosses!';

  wrap.append(btnRow, presetTitle, presetRow, teleTitle, teleGrid, slidersTitle, slidersBox, hint);
  controlsContainer.appendChild(wrap);

  const rayOut = { betaX: 0, betaY: 0, detJ: 1, magnification: 1 };

  function renderScene() {
    resizeCanvas();
    const W = canvas.width;
    const H = canvas.height;
    const aspect = W / Math.max(1, H);
    const halfX = WORLD_HALF_Y * aspect;

    const st = sim.getState();
    const sx = st.sourceX;
    const sy = st.sourceY;

    // 1. Ray-shoot background spiral quasar + celestial grid through the N-body lens plane
    for (let iy = 0; iy < LENS_H; iy++) {
      const thetaY = WORLD_HALF_Y * (1.0 - (2.0 * (iy + 0.5)) / LENS_H);
      for (let ix = 0; ix < LENS_W; ix++) {
        const thetaX = halfX * ((2.0 * (ix + 0.5)) / LENS_W - 1.0);
        sim.evaluateLensRay(thetaX, thetaY, rayOut);

        const bx = rayOut.betaX;
        const by = rayOut.betaY;

        // Lensed background coordinate grid lines
        const gx = Math.abs(((bx * 1.4) % 1.0 + 1.0) % 1.0 - 0.5);
        const gy = Math.abs(((by * 1.4) % 1.0 + 1.0) % 1.0 - 0.5);
        const gridLine = Math.exp(-Math.min(gx, gy) * 32.0) * 0.28;

        // Lensed background quasar + spiral galaxy host centered at (sx, sy)
        const dxS = bx - sx;
        const dyS = by - sy;
        const rSqS = dxS * dxS + dyS * dyS;
        const rS = Math.sqrt(rSqS);
        const phiS = Math.atan2(dyS, dxS);
        const spiral = 0.65 + 0.35 * Math.cos(2.0 * phiS - 4.8 * rS);

        const quasarCore = Math.exp(-rSqS / 0.045);
        const galaxyDisk = Math.exp(-rSqS / 0.42) * spiral;

        // Critical curve glow where Jacobian determinant det(d beta / d theta) -> 0
        const criticalGlow = Math.exp(-Math.abs(rayOut.detJ) * 14.0) * (sim.params.einsteinScale > 0.05 ? 0.55 : 0.0);

        const magBoost = clamp(0.65 + 0.22 * Math.log1p(rayOut.magnification), 0.65, 1.55);

        const rCol = 7 + gridLine * 35 + galaxyDisk * 95 * magBoost + quasarCore * 245 + criticalGlow * 235;
        const gCol = 9 + gridLine * 82 + galaxyDisk * 145 * magBoost + quasarCore * 225 + criticalGlow * 175;
        const bCol = 16 + gridLine * 145 + galaxyDisk * 235 * magBoost + quasarCore * 185 + criticalGlow * 55;

        const pOff = (iy * LENS_W + ix) * 4;
        pixels[pOff] = clamp(Math.round(rCol), 0, 255);
        pixels[pOff + 1] = clamp(Math.round(gCol), 0, 255);
        pixels[pOff + 2] = clamp(Math.round(bCol), 0, 255);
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

    // Unlensed background source reticle
    const srcPx = worldToPx(sx, sy);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(srcPx.x - 8, srcPx.y);
    ctx.lineTo(srcPx.x + 8, srcPx.y);
    ctx.moveTo(srcPx.x, srcPx.y - 8);
    ctx.lineTo(srcPx.x, srcPx.y + 8);
    ctx.stroke();

    // Draw symplectic N-body trails & black-hole horizon markers
    const bodies = sim.getBodiesInternal();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const tr = b.trail;
      if (tr.length >= 4) {
        ctx.beginPath();
        for (let k = 0; k < tr.length; k += 2) {
          const pt = worldToPx(tr[k], tr[k + 1]);
          if (k === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = b.color + '88';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      const bp = worldToPx(b.x, b.y);
      const rad = Math.max(5.5, 5.5 * Math.sqrt(b.mass));

      // Photon-ring halo + dark event horizon core
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = '#03050a';
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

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
      sim.step(elapsed * 0.65);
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
  id: 'symplectic-lensing',
  title: 'Symplectic N-Body Chaos & Gravitational Lensing',
  domain: 'Gravitation & Celestial Mechanics',
  coordinates: { x: -70, z: 51 },
  color: '#fbbf24',
  equationsLatex: String.raw`\begin{aligned}
\mathcal{H}(\mathbf{r},\mathbf{p}) &= \sum_{i=1}^{N}\frac{|\mathbf{p}_i|^2}{2m_i} - \sum_{i<j}\frac{Gm_im_j}{\sqrt{r_{ij}^2+\varepsilon^2}}, \qquad e^{\Delta t\,\hat{L}_{\mathcal{H}}} = \prod_{k=1}^{4} e^{c_k\Delta t\,\hat{L}_T} e^{d_k\Delta t\,\hat{L}_V} + \mathcal{O}(\Delta t^5) \\
\boldsymbol{\beta}(\boldsymbol{\theta}) &= \boldsymbol{\theta} - \sum_{i=1}^{N}\theta_{E,i}^2\frac{\boldsymbol{\theta}-\boldsymbol{\theta}_i}{|\boldsymbol{\theta}-\boldsymbol{\theta}_i|^2+\varepsilon_L^2}, \qquad \mu(\boldsymbol{\theta}) = \left|\det\frac{\partial\boldsymbol{\beta}}{\partial\boldsymbol{\theta}}\right|^{-1}
\end{aligned}`,
  summary:
    '4th-order Yoshida symplectic N-body integrator coupled with real-time General Relativistic gravitational lensing ray deflection, critical curves, and exact mechanical energy & angular momentum telemetry.',
  createWorldLandmark,
  createSimulation,
  mountLab
};

registerProject(project);
export default project;
