# GEMINI.md — Permanent Architecture & Engineering Rules

## Permanent Rules

1. **Zero-Bundler Web Stack**
   - Use vanilla ES modules (`<script type="module">`) with zero build steps, bundlers, or frontend frameworks.
   - Load Three.js via CDN `importmap` (`three` and `three/addons/`), use custom WebGL2 / Canvas2D shaders and rendering pipelines, and load KaTeX via CDN.

2. **Self-Registering Simulation Architecture**
   - Every physics project lives in `src/projects/<slug>.js` exporting:
     ```js
     {
       id,
       title,
       domain,
       coordinates: { x, z },
       color,
       equationsLatex,
       summary,
       createWorldLandmark(THREE),
       mountLab(canvasContainer, controlsContainer)
     }
     ```
   - Every project module self-registers in `src/projects/registry.js` via `registerProject(project)`, and `src/projects/registry.js` imports all project modules so importing the registry guarantees every project is registered.

3. **Numerical Rigor**
   - Implement real numerical integrators (4th-order Runge–Kutta `RK4`, symplectic velocity-Verlet / Yoshida, split-step Fourier / unitary Crank–Nicolson, pseudo-spectral, symplectic maps, or FDTD) with live conserved-quantity and observable telemetry (e.g., total energy, probability norm, circulation/enstrophy, angular momentum, or phase-space flux).
   - Never fake physics with canned keyframe or sine-wave animations. All simulations must remain numerically finite (`Number.isFinite`) across 500+ integration steps.

4. **Cosmic-Observatory Aesthetic**
   - Deep void `#07090f` background, glowing coordinate contour/grid lines, translucent glassmorphism scientific HUD panels, luminous spectral accents, and crisp KaTeX-rendered governing equations.

---

## Shared Module & Integration Contracts

To keep modules strictly decoupled and compatible across both browser ES modules and headless Node.js unit tests (`tests/physics_sanity.test.mjs`):

### 1. Headless Node.js Compatibility
- `src/world/terrain.js`, `src/projects/registry.js`, and `src/projects/*.js` **must not** contain top-level bare `'three'` or `'katex'` imports. Pass `THREE` as an explicit argument into 3D factory functions (`createWorldLandmark(THREE)`, `createTerrainMesh(THREE, ...)`, `createGeodesicPathways(THREE, ...)`).

### 2. DOM Root Structure (`index.html`)
- Importmap specifiers:
  - `"three"`: `"https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js"`
  - `"three/addons/"`: `"https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/"`
  - `"katex"`: `"https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.mjs"`
- Also load KaTeX stylesheet (`katex.min.css`) and `katex.min.js` (`defer`) in `<head>` so both `window.katex` and ESM `katex` are available.
- Root containers inside `<body>`:
  - `<div id="world-container"></div>` — Three.js WebGL viewport
  - `<div id="hud-root"></div>` — Scientific HUD overlay
  - `<div id="map-root"></div>` — Interactive 3D topological world map overlay (`M`)
  - `<div id="lab-modal-root"></div>` — Full-screen interactive Lab Overlay (`E` / map selection)
- Entry script: `<script type="module" src="./src/main.js"></script>`

### 3. Simulation Registry & Project Contract (`src/projects/*`)
- `src/projects/registry.js`:
  - Uses a hoisted (`var`/`function`) backing store so circular ES module self-registration never triggers a Temporal Dead Zone (`ReferenceError`).
  - Exports `registerProject(project)`, `getProjects()`, and `getProjectById(id)`.
- Each `src/projects/<slug>.js`:
  - Exports `project` (named `export const project` and `export default project`) and calls `registerProject(project)`.
  - Places `coordinates: { x, z }` at radius `55`–`105` from `(0, 0)` with minimum pairwise separation `>= 45` units.
  - `createWorldLandmark(THREE)` returns a `THREE.Group` (base at local `y = 0`) with `group.userData.update = (time, dt) => { ... }` (and `group.update = group.userData.update`) animating kinetic monument parts.
  - Includes `createSimulation(customParams)` returning `{ step(dt), reset(), getTelemetry(), getState(), setParam(key, value), params }` in pure JS (no DOM required) so headless Node tests can step each integrator 500+ times and verify finite state and telemetry.
  - `mountLab(canvasContainer, controlsContainer)` mounts live WebGL2/Canvas2D visualization, parameter sliders, Pause/Step/Reset buttons, and live invariant telemetry readout, returning `{ destroy(), pause(), resume(), step(), reset(), getTelemetry() }`.

### 4. Open-World Contract (`src/world/*`)
- `src/world/terrain.js`:
  - Exports `WORLD_RADIUS` (e.g. `180`), `getTerrainHeight(x, z)`, `getTerrainNormal(x, z)`, `getFieldMetrics(x, z)` (`{ elevation, slope, scalarPotential, curvature, fluxDensity }`), `createTerrainMesh(THREE, options)`, and `createGeodesicPathways(THREE, projects, getTerrainHeight)`.
- `src/world/environment.js`:
  - Exports `SKY_PRESETS` (`['Deep Vacuum', 'Cherenkov Blue', 'Solar Corona']` / preset definitions) and `createEnvironment(THREE, scene, renderer, projects)` returning `{ update(time, dt, playerPosition), cycleSkyPreset(), setSkyPreset(nameOrIndex), getSkyPreset(), getMonuments(), proximityRadius }`.
  - `environment.update(time, dt, playerPosition)` updates sky, drifting cosmic particles, kinetic monuments, and geodesic pathways, returning `{ nearestProject, nearestDistance, inRange }`.
- `src/world/player.js`:
  - Exports `createPlayerController(THREE, camera, domElement, { scene, mapContainer, getTerrainHeight, worldRadius, getProjects, onToggleSky, onOpenProject })`.
  - Controls: `WASD`/Arrows move, `Space` jump + hold to hover-glide, `Shift` boost, mouse drag or pointer-lock look, `C` toggle Follow/Orbit camera (with visible explorer probe/avatar in Follow mode), `T` cycle sky preset, `M` toggle interactive 3D topological world map in `#map-root` for fast-travel teleportation (clicking terrain teleports to `(x, z)`; clicking a monument teleports to its arrival pad and triggers `onOpenProject(project)` or offers Teleport / Enter Lab actions).
  - Returns `{ update(dt), getState(), teleportTo(x, z, lookAtTarget), setEnabled(enabled), toggleCameraMode(), toggleMap(), openMap(), closeMap(), isMapOpen() }`.

### 5. HUD & Lab Bridge Contract (`src/ui/*`, `src/main.js`)
- `src/ui/hud.js`: exports `createHUD(hudRoot, { projects, onRandomPortal, onEnterLab, onToggleMap, onCycleSky, onToggleCamera })` returning `{ update({ playerState, fieldMetrics, proximity, skyPreset }), setVisible(visible) }`.
- `src/ui/labModal.js`: exports `createLabModal(modalRoot, { onOpen, onClose })` returning `{ open(project), close(), isOpen(), getCurrentProject() }`. Ensures modal layout is visible with non-zero dimensions before invoking `project.mountLab(canvasContainer, controlsContainer)`, renders `project.equationsLatex` with KaTeX, and invokes `destroy()` on close/`Escape`.
- `src/main.js`: connects Three.js renderer, world modules, simulation registry, HUD, and Lab Overlay, handles `E` near monuments and Random Portal teleportation, and exposes `window.__AETHERIS__` for runtime diagnostics.
