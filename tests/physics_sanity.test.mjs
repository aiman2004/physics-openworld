import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WORLD_RADIUS,
  getTerrainHeight,
  getTerrainNormal,
  getFieldMetrics,
  createTerrainMesh,
  createGeodesicPathways,
} from '../src/world/terrain.js';

import {
  registerProject,
  getProjects,
  getProjectById,
  PROJECTS,
} from '../src/projects/registry.js';

import kerrDefaultProject, {
  project as kerrNamedProject,
  computeKerrMetrics,
  evaluateEffectivePotential,
  KERR_PRESETS,
  createSimulation as createKerrSimulation,
} from '../src/projects/kerr-black-hole.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Recursively asserts that all numbers inside primitives, arrays, TypedArrays,
 * Maps, Sets, and plain objects are strictly finite (neither NaN nor +/-Infinity).
 */
function assertDeepFinite(value, label = 'root', seen = new WeakSet()) {
  if (value === null || value === undefined) return;

  const t = typeof value;
  if (t === 'number') {
    assert.ok(
      Number.isFinite(value),
      `Expected finite number at ${label}, got ${value}`
    );
    return;
  }
  if (
    t === 'string' ||
    t === 'boolean' ||
    t === 'function' ||
    t === 'symbol' ||
    t === 'bigint'
  ) {
    return;
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return;
    seen.add(value);

    if (ArrayBuffer.isView(value)) {
      if (!(value instanceof DataView)) {
        for (let i = 0; i < value.length; i++) {
          const elem = value[i];
          if (typeof elem === 'number') {
            assert.ok(
              Number.isFinite(elem),
              `Expected finite TypedArray element at ${label}[${i}], got ${elem}`
            );
          }
        }
      }
      return;
    }

    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        assertDeepFinite(value[i], `${label}[${i}]`, seen);
      }
      return;
    }

    if (value instanceof Map) {
      for (const [k, v] of value.entries()) {
        assertDeepFinite(v, `${label}.get(${String(k)})`, seen);
      }
      return;
    }

    if (value instanceof Set) {
      let idx = 0;
      for (const v of value.values()) {
        assertDeepFinite(v, `${label}[set:${idx++}]`, seen);
      }
      return;
    }

    for (const key of Object.keys(value)) {
      assertDeepFinite(value[key], `${label}.${key}`, seen);
    }
  }
}

/**
 * Extracts normal components [nx, ny, nz] whether returned as { x, y, z } or [x, y, z].
 */
function unpackNormal(normal) {
  if (normal && typeof normal === 'object') {
    if (
      typeof normal.x === 'number' &&
      typeof normal.y === 'number' &&
      typeof normal.z === 'number'
    ) {
      return [normal.x, normal.y, normal.z];
    }
    if (Array.isArray(normal) || ArrayBuffer.isView(normal)) {
      return [normal[0], normal[1], normal[2]];
    }
  }
  assert.fail(`Unexpected normal format: ${JSON.stringify(normal)}`);
}

/**
 * Lightweight mock THREE namespace for headless verification of createWorldLandmark(THREE).
 */
function createStubTHREE() {
  class MockVec3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
    copy(v) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    }
    setScalar(s) {
      this.x = s;
      this.y = s;
      this.z = s;
      return this;
    }
  }

  class MockColor {
    constructor(c = 0xffffff) {
      this.value = c;
      this.r = 1;
      this.g = 1;
      this.b = 1;
    }
    set(c) {
      this.value = c;
      return this;
    }
    setHSL() {
      return this;
    }
    clone() {
      return new MockColor(this.value);
    }
    lerp() {
      return this;
    }
  }

  class MockObject3D {
    constructor(...args) {
      this.args = args;
      this.position = new MockVec3(0, 0, 0);
      this.rotation = new MockVec3(0, 0, 0);
      this.scale = new MockVec3(1, 1, 1);
      this.children = [];
      this.userData = {};
      this.visible = true;
      this.castShadow = false;
      this.receiveShadow = false;
    }
    add(...objs) {
      for (const o of objs) {
        if (o) this.children.push(o);
      }
      return this;
    }
    remove(o) {
      const idx = this.children.indexOf(o);
      if (idx >= 0) this.children.splice(idx, 1);
      return this;
    }
    traverse(fn) {
      fn(this);
      for (const c of this.children) {
        if (c && typeof c.traverse === 'function') c.traverse(fn);
      }
    }
    lookAt() {
      return this;
    }
  }

  class MockGeometry {
    constructor(...args) {
      this.args = args;
      this.attributes = {
        position: {
          count: 32,
          array: new Float32Array(96),
          needsUpdate: false,
          getX: () => 0,
          getY: () => 0,
          getZ: () => 0,
          setXYZ: () => {},
        },
      };
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
      return this;
    }
    setFromPoints() {
      return this;
    }
    computeVertexNormals() {
      return this;
    }
    rotateX() {
      return this;
    }
    rotateY() {
      return this;
    }
    rotateZ() {
      return this;
    }
    translate() {
      return this;
    }
    scale() {
      return this;
    }
    dispose() {}
  }

  class MockMaterial {
    constructor(opts = {}) {
      Object.assign(this, opts);
      this.color = new MockColor(opts.color ?? 0xffffff);
      this.emissive = new MockColor(opts.emissive ?? 0x000000);
      this.uniforms = opts.uniforms || {};
    }
    dispose() {}
  }

  class MockMesh extends MockObject3D {
    constructor(geometry = new MockGeometry(), material = new MockMaterial()) {
      super();
      this.geometry = geometry;
      this.material = material;
    }
  }

  class MockLight extends MockObject3D {
    constructor(color = 0xffffff, intensity = 1, distance = 0, decay = 2) {
      super();
      this.color = new MockColor(color);
      this.intensity = intensity;
      this.distance = distance;
      this.decay = decay;
    }
  }

  class MockBufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = array ? Math.floor(array.length / itemSize) : 0;
      this.needsUpdate = false;
    }
  }

  const base = {
    Group: MockObject3D,
    Object3D: MockObject3D,
    Mesh: MockMesh,
    Line: MockMesh,
    LineLoop: MockMesh,
    LineSegments: MockMesh,
    Points: MockMesh,
    PointLight: MockLight,
    SpotLight: MockLight,
    DirectionalLight: MockLight,
    Vector2: MockVec3,
    Vector3: MockVec3,
    Euler: MockVec3,
    Color: MockColor,
    BufferGeometry: MockGeometry,
    BufferAttribute: MockBufferAttribute,
    Float32BufferAttribute: class extends MockBufferAttribute {
      constructor(arr, size) {
        super(arr instanceof Float32Array ? arr : new Float32Array(arr), size);
      }
    },
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    AdditiveBlending: 2,
    NormalBlending: 1,
    MathUtils: {
      clamp: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
      lerp: (a, b, t) => a + (b - a) * t,
      degToRad: (d) => (d * Math.PI) / 180,
    },
  };

  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string') {
        if (prop.endsWith('Geometry')) return MockGeometry;
        if (prop.endsWith('Material')) return MockMaterial;
        if (prop.endsWith('Light')) return MockLight;
        if (prop.endsWith('Curve') || prop.endsWith('Curve3')) {
          return class {
            getPoints(n = 16) {
              return Array.from({ length: n + 1 }, () => new MockVec3());
            }
          };
        }
      }
      return undefined;
    },
  });
}

test('Headless Node compatibility: zero bare three or katex top-level imports in decoupled modules', () => {
  const filesToCheck = [
    path.join(ROOT_DIR, 'src', 'world', 'terrain.js'),
    path.join(ROOT_DIR, 'src', 'projects', 'registry.js'),
  ];
  const projectsDir = path.join(ROOT_DIR, 'src', 'projects');
  for (const entry of fs.readdirSync(projectsDir)) {
    if (entry.endsWith('.js')) {
      filesToCheck.push(path.join(projectsDir, entry));
    }
  }

  const forbiddenImportRegex = /^\s*import\s+.*from\s+['"](three(?:\/[^'"]*)?|katex)['"]/m;
  for (const filePath of filesToCheck) {
    const src = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !forbiddenImportRegex.test(src),
      `Forbidden top-level bare 'three' or 'katex' import found in ${path.relative(ROOT_DIR, filePath)}`
    );
  }
});

test('Finite terrain math: height, unit normal, and field metrics across grid, boundaries, and extremes', () => {
  assert.equal(typeof WORLD_RADIUS, 'number');
  assert.ok(
    Number.isFinite(WORLD_RADIUS) && WORLD_RADIUS > 0,
    'WORLD_RADIUS must be a positive finite number'
  );
  assert.equal(typeof createTerrainMesh, 'function');
  assert.equal(typeof createGeodesicPathways, 'function');

  const coords = [
    [0, 0],
    [WORLD_RADIUS, 0],
    [-WORLD_RADIUS, 0],
    [0, WORLD_RADIUS],
    [0, -WORLD_RADIUS],
    [WORLD_RADIUS, WORLD_RADIUS],
    [-WORLD_RADIUS, -WORLD_RADIUS],
    [WORLD_RADIUS, -WORLD_RADIUS],
    [-WORLD_RADIUS, WORLD_RADIUS],
    [500, -500],
    [-2500, 2500],
    [1e5, -1e5],
  ];

  const limit = WORLD_RADIUS * 1.25;
  for (let x = -limit; x <= limit; x += 25) {
    for (let z = -limit; z <= limit; z += 25) {
      coords.push([x, z]);
    }
  }

  const requiredMetricKeys = [
    'elevation',
    'slope',
    'scalarPotential',
    'curvature',
    'fluxDensity',
  ];

  for (const [x, z] of coords) {
    const h = getTerrainHeight(x, z);
    assert.equal(typeof h, 'number', `Height at (${x}, ${z}) must be a number`);
    assert.ok(Number.isFinite(h), `Height at (${x}, ${z}) must be finite, got ${h}`);

    const n = getTerrainNormal(x, z);
    const [nx, ny, nz] = unpackNormal(n);
    assert.ok(
      Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz),
      `Normal components at (${x}, ${z}) must be finite, got (${nx}, ${ny}, ${nz})`
    );
    const len = Math.hypot(nx, ny, nz);
    assert.ok(
      Math.abs(len - 1) < 1e-3,
      `Normal at (${x}, ${z}) must have unit length ~1, got ${len}`
    );
    assert.ok(
      ny > 0,
      `Terrain normal y-component at (${x}, ${z}) must point upward (>0), got ${ny}`
    );

    const metrics = getFieldMetrics(x, z);
    assert.ok(
      metrics && typeof metrics === 'object',
      `getFieldMetrics(${x}, ${z}) must return an object`
    );
    for (const key of requiredMetricKeys) {
      assert.equal(
        typeof metrics[key],
        'number',
        `Metric "${key}" at (${x}, ${z}) must be a number`
      );
      assert.ok(
        Number.isFinite(metrics[key]),
        `Metric "${key}" at (${x}, ${z}) must be finite, got ${metrics[key]}`
      );
    }
  }
});

test('Registry schema compliance, spatial layout, and createWorldLandmark(THREE) kinetic contract', () => {
  assert.equal(typeof registerProject, 'function');
  assert.equal(typeof getProjects, 'function');
  assert.equal(typeof getProjectById, 'function');

  const projects = getProjects();
  assert.ok(Array.isArray(projects), 'getProjects() must return an array');
  assert.equal(projects.length, 6, `Expected 6 registered projects, got ${projects.length}`);
  assert.ok(Array.isArray(PROJECTS), 'PROJECTS export must be an array');
  assert.equal(PROJECTS.length, 6, `Expected PROJECTS.length === 6, got ${PROJECTS.length}`);

  const kerrEntry = getProjectById('kerr-black-hole');
  assert.ok(kerrEntry, 'kerr-black-hole must be registered in registry.js');
  assert.strictEqual(kerrEntry, kerrNamedProject, 'Named project export must match registry entry');
  assert.strictEqual(kerrEntry, kerrDefaultProject, 'Default project export must match registry entry');

  const stubTHREE = createStubTHREE();
  const seenIds = new Set();

  for (const proj of projects) {
    assert.ok(proj && typeof proj === 'object');
    assert.equal(typeof proj.id, 'string');
    assert.ok(proj.id.trim().length > 0, 'Project id must be non-empty');
    assert.ok(!seenIds.has(proj.id), `Duplicate project id: ${proj.id}`);
    seenIds.add(proj.id);

    assert.strictEqual(
      getProjectById(proj.id),
      proj,
      `getProjectById("${proj.id}") must return the registered project object`
    );

    for (const strField of ['title', 'domain', 'color', 'equationsLatex', 'summary']) {
      assert.equal(
        typeof proj[strField],
        'string',
        `Project "${proj.id}" field "${strField}" must be a string`
      );
      assert.ok(
        proj[strField].trim().length > 0,
        `Project "${proj.id}" field "${strField}" must be non-empty`
      );
    }

    assert.ok(
      proj.coordinates && typeof proj.coordinates === 'object',
      `Project "${proj.id}" missing coordinates`
    );
    const { x, z } = proj.coordinates;
    assert.ok(
      Number.isFinite(x) && Number.isFinite(z),
      `Project "${proj.id}" coordinates must be finite`
    );

    const r = Math.hypot(x, z);
    assert.ok(
      r >= 55 && r <= 105,
      `Project "${proj.id}" radial distance ${r.toFixed(2)} outside [55, 105]`
    );

    assert.equal(typeof proj.createWorldLandmark, 'function', `${proj.id} missing createWorldLandmark`);
    assert.equal(typeof proj.createSimulation, 'function', `${proj.id} missing createSimulation`);
    assert.equal(typeof proj.mountLab, 'function', `${proj.id} missing mountLab`);

    // Verify createWorldLandmark(THREE) builds a kinetic monument group whose update() stays finite
    const landmark = proj.createWorldLandmark(stubTHREE);
    assert.ok(landmark && typeof landmark === 'object', `${proj.id} landmark must be a group object`);
    assert.ok(landmark.children.length > 0, `${proj.id} landmark should contain child meshes`);
    const updateFn = landmark.userData?.update || landmark.update;
    assert.equal(
      typeof updateFn,
      'function',
      `${proj.id} landmark must expose userData.update / update(time, dt)`
    );
    for (let f = 1; f <= 30; f++) {
      updateFn(f * 0.05, 0.016);
    }
    landmark.traverse((node) => {
      assertDeepFinite(node.position, `${proj.id}.landmark.position`);
      assertDeepFinite(node.rotation, `${proj.id}.landmark.rotation`);
      assertDeepFinite(node.scale, `${proj.id}.landmark.scale`);
    });
  }

  // Pairwise separation >= 45 units
  for (let i = 0; i < projects.length; i++) {
    for (let j = i + 1; j < projects.length; j++) {
      const a = projects[i];
      const b = projects[j];
      const dist = Math.hypot(
        a.coordinates.x - b.coordinates.x,
        a.coordinates.z - b.coordinates.z
      );
      assert.ok(
        dist >= 45,
        `Projects "${a.id}" and "${b.id}" are too close: ${dist.toFixed(2)} < 45`
      );
    }
  }
});

test('500-step numerical stability and conserved-quantity invariants across all 5 physics simulations', () => {
  const projects = getProjects();
  assert.equal(projects.length, 5);

  for (const proj of projects) {
    const sim = proj.createSimulation();
    assert.ok(sim && typeof sim === 'object', `${proj.id}.createSimulation() must return an object`);
    assert.equal(typeof sim.step, 'function', `${proj.id} missing step()`);
    assert.equal(typeof sim.reset, 'function', `${proj.id} missing reset()`);
    assert.equal(typeof sim.getTelemetry, 'function', `${proj.id} missing getTelemetry()`);
    assert.equal(typeof sim.getState, 'function', `${proj.id} missing getState()`);
    assert.equal(typeof sim.setParam, 'function', `${proj.id} missing setParam()`);

    // Initial state & telemetry must be finite
    const initState = sim.getState();
    const initTelemetry = sim.getTelemetry();
    assert.ok(
      initTelemetry && typeof initTelemetry === 'object' && Object.keys(initTelemetry).length > 0,
      `${proj.id} initial telemetry must be a non-empty object`
    );
    assertDeepFinite(initState, `${proj.id}.initialState`);
    assertDeepFinite(initTelemetry, `${proj.id}.initialTelemetry`);

    // Integrate 500 steps
    for (let s = 1; s <= 500; s++) {
      sim.step();
      if (s === 100 || s === 250 || s === 500) {
        assertDeepFinite(sim.getState(), `${proj.id}.state@step${s}`);
        assertDeepFinite(sim.getTelemetry(), `${proj.id}.telemetry@step${s}`);
      }
    }

    const t = sim.getTelemetry();

    // Domain-specific physical invariant bounds after 500 steps
    switch (proj.id) {
      case 'lienard-wiechert': {
        assert.ok(t.beta >= 0 && t.beta < 1, `Relativistic beta must stay in [0, 1), got ${t.beta}`);
        assert.ok(t.gamma >= 1, `Lorentz gamma must stay >= 1, got ${t.gamma}`);
        assert.ok(t.larmorPower >= 0, `Larmor power must be non-negative, got ${t.larmorPower}`);
        break;
      }
      case 'conical-wavepacket': {
        assert.ok(
          Math.abs(t.norm - 1.0) < 0.02,
          `Split-step Fourier wavefunction norm must stay ~1.0, got ${t.norm}`
        );
        const popSum = t.lowerAdiabaticPop + t.upperAdiabaticPop;
        assert.ok(
          Math.abs(popSum - t.norm) < 0.05,
          `Adiabatic populations (${popSum}) should sum to total norm (${t.norm})`
        );
        break;
      }
      case 'symplectic-lensing': {
        assert.ok(
          t.fractionalEnergyDrift >= 0 && t.fractionalEnergyDrift < 0.1,
          `Symplectic N-body fractional energy drift must remain small (< 0.1), got ${t.fractionalEnergyDrift}`
        );
        assert.ok(
          t.lensingMagnification >= 1.0,
          `Gravitational lensing magnification must be >= 1, got ${t.lensingMagnification}`
        );
        break;
      }
      case 'chirikov-chaos': {
        assert.ok(
          Math.abs(t.jacobianDet - 1.0) < 1e-6,
          `Chirikov standard map Jacobian determinant must equal 1.0, got ${t.jacobianDet}`
        );
        assert.ok(
          t.chaoticFraction >= 0 && t.chaoticFraction <= 1,
          `Chaotic fraction must lie in [0, 1], got ${t.chaoticFraction}`
        );
        break;
      }
      case 'mhd-turbulence': {
        assert.ok(t.kineticEnergy >= 0, `MHD kinetic energy must be >= 0, got ${t.kineticEnergy}`);
        assert.ok(t.magneticEnergy >= 0, `MHD magnetic energy must be >= 0, got ${t.magneticEnergy}`);
        assert.ok(
          t.totalEnergy > 0 && t.totalEnergy <= initTelemetry.totalEnergy * 1.05,
          `Viscous/resistive 2D MHD total energy (${t.totalEnergy}) must stay positive and bounded by initial energy (${initTelemetry.totalEnergy})`
        );
        break;
      }
      default:
        break;
    }

    // Verify reset() restores clean finite state
    sim.reset();
    assertDeepFinite(sim.getState(), `${proj.id}.postResetState`);
    assertDeepFinite(sim.getTelemetry(), `${proj.id}.postResetTelemetry`);
  }
});
