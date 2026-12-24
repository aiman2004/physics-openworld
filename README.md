# AETHERIS // Open-World Physics Observatory

[![Stack: Zero-Bundler ESM](https://img.shields.io/badge/Stack-Zero--Bundler_Vanilla_ESM-38bdf8?style=flat-square&logo=javascript&logoColor=white)](./index.html)
[![Engine: Three.js 0.169.0](https://img.shields.io/badge/Three.js-0.169.0-a855f7?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Shaders: WebGL2 & GLSL ES 3.00](https://img.shields.io/badge/Shaders-WebGL2_%2F_GLSL_ES_3.00-f97316?style=flat-square&logo=webgl&logoColor=white)](./src/projects/kerr-black-hole.js)
[![Typesetting: KaTeX 0.16.11](https://img.shields.io/badge/Equations-KaTeX_0.16.11-34d399?style=flat-square)](https://katex.org/)
[![Tests: Node.js 500-Step Sanity Suite](https://img.shields.io/badge/Physics_Tests-6%2F6_Passing_(500%2B_Steps)-fbbf24?style=flat-square&logo=nodedotjs&logoColor=white)](./tests/physics_sanity.test.mjs)

**Aetheris** is an interactive, zero-bundler 3D cosmic physics observatory that unifies open-world spatial exploration with research-grade numerical physics laboratories. Built entirely with native browser ES modules (`<script type="module">`), **Three.js (`0.169.0`)**, custom **WebGL2 (`#version 300 es`) & high-DPI Canvas2D** rendering pipelines, and **KaTeX (`0.16.11`)** mathematical typesetting, Aetheris requires zero build steps, bundlers, or frontend frameworks.

Pilot a geometric telemetry probe across a procedural analytical manifold, follow luminous geodesic pathways to kinetic 3D monuments, and step inside full-screen laboratories running genuine symplectic, pseudo-spectral, unitary split-step Fourier, relativistic retarded-time, and curved-spacetime General Relativistic integrators—complete with live conserved-quantity telemetry.

<p>
  <img src="docs/kerr-black-hole.webp" width="100%" alt="The Kerr black hole lab: a ray-traced black hole with its bright disk, the orbit of a test particle and the effective potential">
  <img src="docs/world.webp" width="49%" alt="The open world: a probe on its landing pad, glowing paths leading to the labs and a radar in the corner">
  <img src="docs/chirikov-map.webp" width="49%" alt="The Chirikov standard map lab: closed orbits in cyan inside a gold band of chaotic points">
</p>

---

## Key Features

- **Navigable 3D Procedural Manifold (`WORLD_RADIUS = 180`)**
  - Smooth $C^\infty$ multi-octave analytical heightmap featuring a central spawn dais at $(0, 0)$, harmonic ridges, scientific caldera craters, and an outer amphitheater rim.
  - Custom GLSL terrain shader rendering glowing Cartesian coordinate grids and topographic elevation contours over deep cosmic obsidian (`#07090f`).
  - Dynamic sky dome shader and atmospheric lighting cycling across three spectral presets: **Deep Vacuum**, **Cherenkov Blue**, and **Solar Corona**, accompanied by drifting ambient quantum-field particles.
  - Animated luminous **geodesic pathways** linking the central origin nexus to bespoke **kinetic 3D monuments** (`proximityRadius = 14`) crowned with holographic beacons.

- **Cosmic Glassmorphism Scientific HUD & 3D Topological Fast-Travel Map**
  - Translucent glassmorphism telemetry panels displaying live explorer kinematics and real-time differential manifold field metrics (`elevation`, `slope`, `scalarPotential`, `curvature`, and `fluxDensity`).
  - High-DPI Canvas2D **directional monument radar** tracking relative bearings and proximity to every registered physics laboratory.
  - One-click **Random Portal** warp transitions with arrival-pad alignment, plus an interactive **3D Wireframe Topological World Map (`M`)** supporting rotatable isometric terrain inspection, click-anywhere coordinate teleportation, and direct monument lab entry.

- **Full-Screen Interactive Laboratory Overlay (`E`)**
  - Seamless transition from 3D world exploration into dedicated simulation chambers while pausing background world rendering.
  - Crisp **KaTeX-typeset governing equations**, interactive physical parameter sliders, dynamical regime presets, direct canvas pointer perturbations, `Pause` / `Step` / `Reset` execution controls, and live invariant readouts.

- **Strict Numerical Rigor & Headless Node.js Verification**
  - Every simulation is powered by a pure-JavaScript `createSimulation()` numerical core with zero canned keyframe animations and zero top-level DOM/Three.js/KaTeX coupling.
  - Verified by an automated headless Node.js test suite (`tests/physics_sanity.test.mjs`) stepping every integrator for **500+ timesteps** and asserting strict `Number.isFinite` stability alongside domain-specific conservation laws.

---

## Interactive Physics Laboratories

All simulations self-register in [`src/projects/registry.js`](./src/projects/registry.js) and populate the open-world manifold at radial distances $r \in [55, 105]$ with pairwise separation $\ge 45$ units:

| Lab ID | Title & Domain | Coordinates $(x, z)$ | Numerical Scheme | Conserved Observables & Live Telemetry |
| :--- | :--- | :---: | :--- | :--- |
| [`lienard-wiechert`](./src/projects/lienard-wiechert.js) | **Relativistic Liénard–Wiechert Radiation**<br>*Relativistic Electrodynamics* | `(85, 0)` | Relativistic momentum **RK4** + **Newton–Raphson** retarded-time light-cone root-finder over cubic Hermite worldlines | Subluminal $\beta = v/c < 1$, Lorentz $\gamma \ge 1$, relativistic $P_{\text{Larmor}}$, spherical Poynting flux integral, radiated energy |
| [`conical-wavepacket`](./src/projects/conical-wavepacket.js) | **Conical Intersection & Berry Geometric Phase**<br>*Molecular Quantum Dynamics* | `(26, 80)` | Unitary **Strang Split-Step 2D FFT** ($64 \times 64$) + exact closed-form $\mathrm{SU}(2)$ vibronic matrix exponential | Unitary norm $\lVert\Psi\rVert^2 \equiv 1$, total energy $\langle H \rangle = \langle T \rangle + \langle V \rangle$, adiabatic populations $P_\pm$, Berry nodal contrast |
| [`symplectic-lensing`](./src/projects/symplectic-lensing.js) | **Symplectic N-Body Chaos & Gravitational Lensing**<br>*Gravitation & Celestial Mechanics* | `(-70, 51)` | **4th-Order Yoshida (1990)** symplectic integrator (Plummer + 1PN potential) + GR thin-lens Jacobian solver | Shadow Hamiltonian $E = T + V_{\text{eff}}$, fractional drift $\lvert\Delta E / E_0\rvert$, axial $L_z$, virial ratio $2T/\lvert V\rvert$, magnification $\mu$ |
| [`chirikov-chaos`](./src/projects/chirikov-chaos.js) | **Chirikov–Taylor Standard Map & KAM Breakdown**<br>*Hamiltonian Chaos & Nonlinear Dynamics* | `(-68, -50)` | Exact **area-preserving symplectic twist map** on $\mathbb{T}^2$ + **Benettin QR** tangent-space variational Jacobian | Exact symplectic determinant $\det(\mathbf{J}_n) \equiv 1$, Lyapunov spectrum $(\lambda_1, \lambda_2)$, action diffusion $D_p$, chaotic fraction |
| [`mhd-turbulence`](./src/projects/mhd-turbulence.js) | **2D Magnetohydrodynamic Orszag–Tang Turbulence**<br>*Plasma Physics & Magnetohydrodynamics* | `(27, -82)` | Dealiased **2D Pseudo-Spectral Fourier** ($64 \times 64$, Orszag $2/3$-rule) + **Integrating-Factor RK4 (IF-RK4)** | Total energy $E_{\text{kin}} + E_{\text{mag}}$, cross-helicity $\langle\mathbf{u}\cdot\mathbf{B}\rangle$, mean-square potential $\langle A_z^2 \rangle$, enstrophy $\Omega$, peak $\lvert J_z \rvert_{\max}$ |
| [`kerr-black-hole`](./src/projects/kerr-black-hole.js) | **General Relativistic Kerr Black Hole**<br>*General Relativity & Black Hole Astrophysics* | `(82, -60)` | **WebGL2 backward null-geodesic RK4 ray tracer** (ZAMO tetrad + singularity-free $S^2$ angular basis) + canonical **Boyer–Lindquist Hamiltonian RK4** | Killing energy $E = -p_t$, axial $L_z = p_\phi$, **Carter's constant $Q$**, mass-shell $\mathcal{H}$, analytical $r_+$, $r_E$, $r_{\text{ISCO}}$, $b_c$ |

---

### 1. Relativistic Liénard–Wiechert Radiation (`lienard-wiechert`)

Integrates relativistic point-charge dynamics $\dot{\mathbf{x}} = \mathbf{p}/(\gamma m)$ via 4th-order Runge–Kutta across synchrotron cyclotron, anharmonic figure-8 undulator, and collinear bremsstrahlung trajectories (plus interactive pointer-drag impulse kicks). At every field evaluation point, a monotonic Newton–Raphson solver resolves the exact intersection with the backward light cone over a cubic Hermite-interpolated worldline history, revealing relativistic headlight beaming ($\Delta\theta \sim 1/\gamma$) and Doppler shock-like wavefront compression:

$$
\begin{aligned}
\mathbf{E}(\mathbf{r}, t) &= \frac{q}{4\pi\varepsilon_0}\left[\frac{(\mathbf{n}-\boldsymbol{\beta})(1-\beta^2)}{(1-\mathbf{n}\cdot\boldsymbol{\beta})^3 R^2} + \frac{\mathbf{n}\times\big((\mathbf{n}-\boldsymbol{\beta})\times\dot{\boldsymbol{\beta}}\big)}{c(1-\mathbf{n}\cdot\boldsymbol{\beta})^3 R}\right]_{t_{\text{ret}}} \\
t_{\text{ret}} &= t - \frac{\lvert\mathbf{r}-\mathbf{r}_s(t_{\text{ret}})\rvert}{c}, \qquad P_{\text{Larmor}} = \frac{q^2\gamma^6}{6\pi\varepsilon_0 c}\left(\lvert\dot{\boldsymbol{\beta}}\rvert^2 - \lvert\boldsymbol{\beta}\times\dot{\boldsymbol{\beta}}\rvert^2\right)
\end{aligned}
$$

### 2. Conical Intersection & Berry Geometric Phase (`conical-wavepacket`)

Propagates a two-component diabatic quantum spinor $\Psi(x, y, t) = [\psi_1, \psi_2]^T$ on a $64 \times 64$ spatial grid across a linear $E \otimes e$ Jahn–Teller vibronic conical intersection at $(0, 0)$. Using Strang operator splitting, kinetic steps execute via an exact Parseval-preserving pure-JS Radix-2 2D FFT while potential half-steps apply the closed-form $\mathrm{SU}(2)$ propagator $\exp(-i\mathbf{V}\Delta t/2\hbar)$, preserving total norm $\lVert\Psi\rVert^2 = 1$ to machine precision ($\sim 10^{-14}$) and exhibiting exact destructive nodal interference along $(y = 0, x > 0)$ induced by the topological $\gamma_B = \pi$ Berry geometric phase:

$$
\begin{aligned}
i\hbar\frac{\partial}{\partial t}\begin{pmatrix}\psi_1 \\ \psi_2\end{pmatrix} &= \left[-\frac{\hbar^2}{2m}\nabla^2\mathbf{I}_2 + V_0(r)\mathbf{I}_2 + \begin{pmatrix}\kappa x & \lambda y \\ \lambda y & -\kappa x\end{pmatrix}\right]\begin{pmatrix}\psi_1 \\ \psi_2\end{pmatrix} \\
\gamma_B &= i\oint_{\mathcal{C}}\langle\chi_-(\mathbf{R})\vert\nabla_{\mathbf{R}}\chi_-(\mathbf{R})\rangle\cdot d\mathbf{R} = \pi \pmod{2\pi}
\end{aligned}
$$

### 3. Symplectic N-Body Chaos & Gravitational Lensing (`symplectic-lensing`)

Evolves hierarchical binaries, the Chenciner–Montgomery 3-body figure-8 choreography, and chaotic 5-body star clusters using Yoshida's 4th-order symplectic composition scheme on a Plummer-softened Newtonian + conservative 1PN relativistic potential. Simultaneously solves the General Relativistic multi-plane/thin-lens ray equation to render live Einstein rings, tangential/radial critical curves, and flux magnification $\mu(\boldsymbol{\theta})$:

$$
\begin{aligned}
\mathcal{H}(\mathbf{r},\mathbf{p}) &= \sum_{i=1}^{N}\frac{\lvert\mathbf{p}_i\rvert^2}{2m_i} - \sum_{i<j}\frac{Gm_im_j}{\sqrt{r_{ij}^2+\varepsilon^2}}, \qquad e^{\Delta t\,\hat{L}_{\mathcal{H}}} = \prod_{k=1}^{4} e^{c_k\Delta t\,\hat{L}_T} e^{d_k\Delta t\,\hat{L}_V} + \mathcal{O}(\Delta t^5) \\
\boldsymbol{\beta}(\boldsymbol{\theta}) &= \boldsymbol{\theta} - \sum_{i=1}^{N}\theta_{E,i}^2\frac{\boldsymbol{\theta}-\boldsymbol{\theta}_i}{\lvert\boldsymbol{\theta}-\boldsymbol{\theta}_i\rvert^2+\varepsilon_L^2}, \qquad \mu(\boldsymbol{\theta}) = \left\lvert\det\frac{\partial\boldsymbol{\beta}}{\partial\boldsymbol{\theta}}\right\rvert^{-1}
\end{aligned}
$$

### 4. Chirikov–Taylor Standard Map & KAM Breakdown (`chirikov-chaos`)

Iterates ensembles of phase-space trajectories on the 2-torus $\mathbb{T}^2 = [0, 2\pi) \times [-\pi, \pi)$ alongside Benettin Gram–Schmidt QR orthonormalization of the exact tangent-space Jacobian $\mathbf{J}_n$. Visualizes the destruction of Kolmogorov–Arnold–Moser (KAM) invariant tori into Cantori turnstiles and stochastic seas across Greene's critical golden-mean threshold $K_c \approx 0.9716354$, while verifying exact symplectic area preservation $\det(\mathbf{J}_n) = \exp(\lambda_1 + \lambda_2) \equiv 1$:

$$
\begin{aligned}
p_{n+1} &= p_n + K\sin\theta_n, \qquad \theta_{n+1} = (\theta_n + p_{n+1}) \bmod 2\pi \\
\mathbf{J}_n &= \begin{pmatrix}1+K\cos\theta_n & 1 \\ K\cos\theta_n & 1\end{pmatrix}, \qquad \det(\mathbf{J}_n) \equiv 1, \qquad K_c \approx 0.9716354
\end{aligned}
$$

### 5. 2D Magnetohydrodynamic Orszag–Tang Turbulence (`mhd-turbulence`)

Solves the 2D visco-resistive incompressible MHD vorticity–vector-potential equations on $[0, 2\pi)^2$ ($64 \times 64$ spectral modes) using Hermitian-packed 2D FFTs, exact Orszag $2/3$-rule dealiasing ($\lvert k_x \rvert, \lvert k_y \rvert \le 21$), and an Integrating-Factor 4th-Order Runge–Kutta (IF-RK4) propagator with adaptive CFL substepping. Resolves Alfvénic shocklets, Sweet–Parker current sheet thinning, and tearing-mode magnetic island reconnection:

$$
\begin{aligned}
\frac{\partial \omega}{\partial t} + \mathbf{u}\cdot\nabla\omega &= \mathbf{B}\cdot\nabla J_z + \nu\nabla^2\omega, \qquad \omega = -\nabla^2\psi \\
\frac{\partial A_z}{\partial t} + \mathbf{u}\cdot\nabla A_z &= \eta\nabla^2 A_z, \qquad \mathbf{B} = \nabla A_z \times \hat{\mathbf{z}}, \quad J_z = -\nabla^2 A_z
\end{aligned}
$$

### 6. General Relativistic Kerr Black Hole (`kerr-black-hole`)

Combines a real-time **WebGL2 (`#version 300 es`) backward null-geodesic adaptive RK4 ray tracer** in a Zero-Angular-Momentum Observer (ZAMO) orthonormal tetrad (using a coordinate-singularity-free $S^2$ unit-sphere & tangent-momentum formulation across the spin poles) with a canonical **Boyer–Lindquist Hamiltonian geodesic & radial effective-potential laboratory** ($G = c = 1$, dimensionless spin $a_* = J/M^2 \in [0, 0.998]$). Resolves Lense–Thirring frame-dragging, the asymmetric D-shaped shadow, $n \ge 1$ lensed Einstein photon sub-rings, and a Novikov–Thorne Keplerian accretion disk truncated at the Bardeen–Press–Teukolsky ISCO with exact relativistic Liouville Doppler beaming $I_{\text{obs}} = g^4 I_{\text{emit}}$:

$$
\begin{aligned}
ds^2 &= -\left(1-\frac{2Mr}{\Sigma}\right)dt^2 - \frac{4Mar\sin^2\theta}{\Sigma}\,dt\,d\phi + \frac{\Sigma}{\Delta}\,dr^2 + \Sigma\,d\theta^2 + \left(r^2+a^2+\frac{2Ma^2r\sin^2\theta}{\Sigma}\right)\sin^2\theta\,d\phi^2 \\
\frac{d^2 x^\mu}{d\lambda^2} &+ \Gamma^\mu_{\alpha\beta}\frac{dx^\alpha}{d\lambda}\frac{dx^\beta}{d\lambda} = 0, \qquad \Sigma = r^2 + a^2\cos^2\theta, \quad \Delta = r^2 - 2Mr + a^2, \quad r_{\text{ISCO}} = M\Big(3 + Z_2 - \sqrt{(3-Z_1)(3+Z_1+2Z_2)}\Big)
\end{aligned}
$$

---

## Controls Reference

| Input | Action | Details |
| :--- | :--- | :--- |
| `W` `A` `S` `D` / `Arrow Keys` | **Move Probe** | Planar navigation across the procedural cosmic manifold |
| `Shift` *(Hold)* | **Thruster Boost** | High-speed plasma boost jet across long geodesic spans |
| `Space` *(Tap / Hold)* | **Jump & Hover-Glide** | Tap to launch vertically; hold mid-air for damped thruster hover-glide |
| `Mouse Drag` / `Double-Click` | **Camera Look** | Left/right drag to yaw & pitch, or double-click viewport for pointer-lock look (`Mouse Wheel` zooms in Orbit mode) |
| `C` | **Toggle Camera Mode** | Switch between **Follow** mode (behind the gimbaled explorer probe) and **Orbit** mode |
| `T` | **Cycle Sky Preset** | Cycle atmospheric shaders: *Deep Vacuum* $\rightarrow$ *Cherenkov Blue* $\rightarrow$ *Solar Corona* |
| `M` | **3D Topological Map** | Open/close the interactive 3D wireframe world map; click terrain to fast-travel or click a monument pin to warp & enter its lab |
| `E` | **Enter Physics Lab** | Open the full-screen interactive Laboratory Overlay when within `14` units of a monument |
| `Escape` | **Exit Overlay** | Close the active Laboratory Overlay, 3D Topological Map, or release pointer lock |

---

## Project Structure & Self-Registering Plugin Architecture

```text
physics-openworld/
├── index.html                      # Zero-bundler ESM entry & CDN importmap (Three.js 0.169.0, KaTeX 0.16.11)
├── README.md                       # Observatory documentation, physics derivations & quickstart guide
├── GEMINI.md                       # Permanent architecture, numerical rigor & module contracts
├── .gitignore                      # Excludes OS, editor, and temporary build/log artifacts
├── styles/
│   └── main.css                    # Cosmic-observatory #07090f palette, glassmorphism & typography
├── src/
│   ├── main.js                     # Runtime bridge: WebGL loop, HUD sync, Lab Modal & window.__AETHERIS__
│   ├── world/
│   │   ├── terrain.js              # Analytical C^∞ heightmap, differential field metrics & GLSL grid mesh
│   │   ├── environment.js          # Sky presets, cosmic particles, monument spawner & proximity detector
│   │   └── player.js               # Probe kinematics, Follow/Orbit camera & 3D topological map (#map-root)
│   ├── ui/
│   │   ├── hud.js                  # Scientific HUD, field telemetry, 2D radar & Random Portal warp
│   │   └── labModal.js             # Full-screen Lab Overlay, KaTeX equation renderer & lifecycle manager
│   └── projects/
│       ├── registry.js             # Hoisted TDZ-safe self-registering simulation registry
│       ├── lienard-wiechert.js     # Relativistic Liénard–Wiechert Radiation lab & kinetic monument
│       ├── conical-wavepacket.js   # Conical Intersection & Berry Geometric Phase lab & monument
│       ├── symplectic-lensing.js   # Symplectic N-Body Chaos & Gravitational Lensing lab & monument
│       ├── chirikov-chaos.js       # Chirikov–Taylor Standard Map & KAM Breakdown lab & monument
│       ├── mhd-turbulence.js       # 2D MHD Orszag–Tang Turbulence lab & monument
│       └── kerr-black-hole.js      # General Relativistic Kerr Black Hole WebGL2 ray tracer & geodesic lab
└── tests/
    └── physics_sanity.test.mjs     # Headless Node.js 500-step stability, invariant & schema test suite
```

### Adding a New Physics Laboratory

Aetheris uses a **self-registering simulation plugin contract** backed by hoisted `var`/`function` storage in [`src/projects/registry.js`](./src/projects/registry.js) so circular ES module imports never trigger a Temporal Dead Zone (`ReferenceError`). To remain compatible with headless Node.js tests, simulation modules **never** use bare top-level `'three'` or `'katex'` imports—instead, `THREE` is injected into `createWorldLandmark(THREE)`.

1. Create `src/projects/<slug>.js` exporting `createSimulation`, `project`, and `default`, and invoke `registerProject(project)`:

```js
import { registerProject } from './registry.js';

export function createSimulation(customParams = {}) {
  const params = { dt: 0.01, ...customParams };
  // Pure-JS numerical integrator (RK4, Yoshida, Split-Step FFT, IF-RK4, etc.)
  return {
    params,
    step(dt = params.dt) { /* advance state & conserved observables */ },
    reset() { /* restore initial conditions */ },
    setParam(key, value) { params[key] = value; },
    getState() { return { /* finite typed arrays / coordinates */ }; },
    getTelemetry() { return { /* finite invariants & physical observables */ }; },
  };
}

export const project = {
  id: 'my-new-lab',
  title: 'Topological Soliton Dynamics',
  domain: 'Nonlinear Field Theory',
  coordinates: { x: -24, z: 92 }, // Radius in [55, 105], pairwise separation >= 45
  color: '#38bdf8',
  equationsLatex: String.raw`\partial_{tt}\phi - \partial_{xx}\phi + \sin\phi = 0`,
  summary: 'Symplectic finite-difference sine-Gordon breather and kink-antikink scattering.',
  createWorldLandmark(THREE) {
    const group = new THREE.Group();
    // Build kinetic 3D monument meshes anchored at local y = 0...
    group.userData.update = (time, dt) => { /* animate monument */ };
    group.update = group.userData.update;
    return group;
  },
  createSimulation,
  mountLab(canvasContainer, controlsContainer) {
    const sim = createSimulation();
    // Mount WebGL2 / Canvas2D viewport, parameter sliders, Pause/Step/Reset & live telemetry...
    return {
      destroy() { /* cancelAnimationFrame & clean up DOM/WebGL resources */ },
      pause() {},
      resume() {},
      step() { sim.step(); },
      reset() { sim.reset(); },
      getTelemetry: () => sim.getTelemetry(),
    };
  },
};

registerProject(project);
export default project;
```

2. Add `import './<slug>.js';` at the bottom of [`src/projects/registry.js`](./src/projects/registry.js). Your monument, geodesic pathway, HUD radar blip, 3D topological map pin, KaTeX lab overlay, and 500-step headless test coverage activate automatically.

---

## Getting Started & Running Tests

### Zero-Install Static Server Quickstart

Because Aetheris uses native browser ES modules and an `<script type="importmap">`, serve the repository root over HTTP using any static file server (no `npm install` or build step required):

```bash
# Option 1: Node.js (npx serve)
npx serve .

# Option 2: Python 3 built-in HTTP server
python -m http.server 8080

# Option 3: Zero-dependency Node.js one-liner
node -e "const http=require('http'),fs=require('fs'),path=require('path'),m={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};http.createServer((q,r)=>{const f=path.join('.',q.url==='/'?'index.html':q.url.split('?')[0]);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();}else{r.writeHead(200,{'Content-Type':m[path.extname(f)]||'application/octet-stream'});r.end(d);}});}).listen(8080,()=>console.log('Aetheris running at http://localhost:8080'));"
```

Open `http://localhost:8080` (or the port printed by `npx serve`) in any modern WebGL2-capable browser (Chrome, Edge, Firefox, or Safari). For live runtime inspection, `window.__AETHERIS__` exposes the active Three.js scene, player controller, environment, HUD, and registry helpers in DevTools.

### Running the Headless Physics & Numerical Stability Test Suite

Requires **Node.js 18+** (uses the built-in `node:test` and `node:assert/strict` runners—zero external dependencies):

```bash
node --test tests/physics_sanity.test.mjs
```

The test suite verifies:
1. **Headless Module Decoupling**: Asserts zero bare top-level `'three'` or `'katex'` imports across `terrain.js`, `registry.js`, and all `src/projects/*.js` modules.
2. **Manifold Differential Geometry**: Sweeps interior, boundary, and extreme ($\pm 10^5$) coordinates to verify finite heights, unit upward normals ($\lVert\mathbf{n}\rVert = 1, n_y > 0$), and finite field metrics.
3. **Registry Contract & Spatial Topology**: Validates schema completeness, radial placement $r \in [55, 105]$, pairwise separation $\ge 45$, and 30-frame kinetic `createWorldLandmark(THREE)` animation finiteness.
4. **500-Step Integrator Stability & Conservation Laws**: Steps every registered simulation 500 times and checks domain invariants ($\beta < 1$, $\lVert\Psi\rVert^2 \approx 1$, bounded Yoshida energy drift, $\det(\mathbf{J}) = 1$, bounded visco-resistive MHD energy, and Kerr Killing/Carter conservation).
5. **Analytical Kerr Spacetime Bounds**: Verifies $r_\pm$, $r_E = 2M$, prograde/retrograde Bardeen–Press–Teukolsky $r_{\text{ISCO}}$, photon spheres $r_{\text{ph}}^\pm$, and critical shadow radius $b_c(0) = 3\sqrt{3}M$ across spins $a_* \in \{0, 0.5, 0.9, 0.998\}$.
6. **550-Step Relativistic Geodesic Presets & 3D Polar Orbits**: Validates `capture`, `photon-sphere`, `zoom-whirl`, `slingshot`, and non-equatorial ($Q > 0$) 3D Carter-constant libration orbits.
