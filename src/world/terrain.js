/**
 * src/world/terrain.js
 * Procedural analytical heightmap, differential field metrics, custom GLSL
 * cosmic-grid terrain mesh, and animated geodesic pathways.
 *
 * NOTE: Zero top-level bare 'three' or 'katex' imports for headless Node.js compatibility.
 */

export const WORLD_RADIUS = 180;

const CRATERS = [
  { x: -48, z: 38, radius: 19, depth: 3.4, rim: 1.35 },
  { x: 52, z: 44, radius: 21, depth: 3.8, rim: 1.5 },
  { x: -12, z: -52, radius: 17, depth: 3.0, rim: 1.2 },
  { x: 44, z: -48, radius: 16, depth: 2.6, rim: 1.1 },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function safeFinite(val, fallback = 0) {
  return Number.isFinite(val) ? val : fallback;
}

/**
 * Sanitizes arbitrary coordinates (including extreme test values like ±1e9)
 * into smooth, bounded planar coordinates while remaining exact inside 2.2 * WORLD_RADIUS.
 */
function sanitizeCoords(x, z) {
  const sx = safeFinite(x, 0);
  const sz = safeFinite(z, 0);
  const rawR = Math.hypot(sx, sz);
  const maxExactR = WORLD_RADIUS * 2.2;
  if (rawR <= maxExactR || rawR === 0) {
    return { px: sx, pz: sz, r: rawR };
  }
  const effR = maxExactR + 90 * Math.tanh((rawR - maxExactR) / 200);
  const ux = sx / rawR;
  const uz = sz / rawR;
  return { px: ux * effR, pz: uz * effR, r: effR };
}

function craterContribution(px, pz) {
  let sum = 0;
  for (let i = 0; i < CRATERS.length; i++) {
    const c = CRATERS[i];
    const dx = px - c.x;
    const dz = pz - c.z;
    const q = (dx * dx + dz * dz) / (c.radius * c.radius);
    if (q < 12) {
      const bowl = -c.depth * Math.exp(-q * 2.15);
      const rim = c.rim * q * Math.exp(1 - q);
      sum += bowl + rim;
    }
  }
  return sum;
}

/**
 * Procedural multi-octave C^infinity analytical heightmap.
 * Features a smooth central spawn plateau around (0, 0), harmonic ridges,
 * scientific caldera basins, and an outer cosmic amphitheater rim.
 */
export function getTerrainHeight(x, z) {
  const { px, pz, r } = sanitizeCoords(x, z);

  // Smooth central observatory dais around (0, 0)
  const spawnMask = smoothstep(14, 35, r);

  // Octave 1: Broad tectonic harmonics
  const oct1 = 3.55 * Math.sin(0.031 * px + 0.42) * Math.cos(0.029 * pz - 0.31);

  // Octave 2: Rotated harmonic interference
  const u2 = 0.7431 * px - 0.6691 * pz;
  const v2 = 0.6691 * px + 0.7431 * pz;
  const oct2 = 2.25 * Math.sin(0.062 * u2 + 1.05) * Math.sin(0.057 * v2 - 0.68);

  // Octave 3: Smooth C^infinity ridged fold (sqrt regularization prevents sharp normal cusps)
  const foldArg = 0.082 * (0.53 * px + 0.848 * pz) + 0.65 * Math.cos(0.045 * px - 0.038 * pz);
  const s3 = Math.sin(foldArg);
  const ridge3 = 2.05 * (0.85 - Math.sqrt(s3 * s3 + 0.045));

  // Octave 4: Meso-scale interference ripples
  const oct4 = 0.68 * Math.cos(0.135 * px - 0.112 * pz) * Math.sin(0.128 * px + 0.146 * pz);

  // Radial observatory standing wave
  const radialWave = 1.1 * Math.cos(0.092 * r) * Math.exp(-r / 155);

  // Cosmic basins / craters
  const craters = craterContribution(px, pz);

  // Outer perimeter amphitheater rim (r > 134 -> WORLD_RADIUS)
  const rimBlend = smoothstep(134, 178, r);
  const theta = Math.atan2(pz, px);
  const rimMod = 0.84 + 0.16 * Math.sin(5 * theta + 0.035 * r);
  const rimHeight = 15.8 * rimBlend * rimBlend * rimMod;

  const height = 0.5 + spawnMask * (oct1 + oct2 + ridge3 + oct4 + radialWave + craters) + rimHeight;
  return safeFinite(height, 0.5);
}

/**
 * Computes unit surface normal { x, y, z } (also iterable as [nx, ny, nz])
 * via central finite differences on getTerrainHeight.
 */
export function getTerrainNormal(x, z) {
  const sx = safeFinite(x, 0);
  const sz = safeFinite(z, 0);
  const eps = 0.25;

  const hL = getTerrainHeight(sx - eps, sz);
  const hR = getTerrainHeight(sx + eps, sz);
  const hD = getTerrainHeight(sx, sz - eps);
  const hU = getTerrainHeight(sx, sz + eps);

  const dhdx = safeFinite((hR - hL) / (2 * eps), 0);
  const dhdz = safeFinite((hU - hD) / (2 * eps), 0);

  const invLen = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
  const nx = safeFinite(-dhdx * invLen, 0);
  const ny = safeFinite(invLen, 1);
  const nz = safeFinite(-dhdz * invLen, 0);

  const normal = { x: nx, y: ny, z: nz };
  Object.defineProperty(normal, Symbol.iterator, {
    enumerable: false,
    value: function* iterateNormal() {
      yield nx;
      yield ny;
      yield nz;
    },
  });
  return normal;
}

function evaluateScalarPotential(px, pz, r, elevation) {
  const gravWell = -4.6 * Math.exp(-(r * r) / (86 * 86));
  const multipole =
    1.15 * Math.cos(0.048 * px) * Math.sin(0.048 * pz) +
    0.55 * Math.cos(3 * Math.atan2(pz, px) - 0.04 * r) * smoothstep(8, 45, r);
  return safeFinite(0.38 * elevation + gravWell + multipole, 0);
}

/**
 * Computes local differential-geometry & observatory field observables at (x, z).
 * Returns { elevation, slope, scalarPotential, curvature, fluxDensity } — all finite numbers.
 */
export function getFieldMetrics(x, z) {
  const { px, pz, r } = sanitizeCoords(x, z);
  const eps = 0.35;

  const hC = getTerrainHeight(px, pz);
  const hR = getTerrainHeight(px + eps, pz);
  const hL = getTerrainHeight(px - eps, pz);
  const hU = getTerrainHeight(px, pz + eps);
  const hD = getTerrainHeight(px, pz - eps);
  const hPP = getTerrainHeight(px + eps, pz + eps);
  const hPM = getTerrainHeight(px + eps, pz - eps);
  const hMP = getTerrainHeight(px - eps, pz + eps);
  const hMM = getTerrainHeight(px - eps, pz - eps);

  const dhdx = (hR - hL) / (2 * eps);
  const dhdz = (hU - hD) / (2 * eps);
  const d2hdx2 = (hR - 2 * hC + hL) / (eps * eps);
  const d2hdz2 = (hU - 2 * hC + hD) / (eps * eps);
  const d2hdxdz = (hPP - hPM - hMP + hMM) / (4 * eps * eps);

  const gradSq = dhdx * dhdx + dhdz * dhdz;
  const slope = Math.sqrt(gradSq);

  // Exact mean curvature H of surface y = h(x, z)
  const denom = 2 * Math.pow(1 + gradSq, 1.5);
  const meanCurvature =
    ((1 + dhdz * dhdz) * d2hdx2 - 2 * dhdx * dhdz * d2hdxdz + (1 + dhdx * dhdx) * d2hdz2) /
    denom;

  const phiC = evaluateScalarPotential(px, pz, r, hC);
  const phiR = evaluateScalarPotential(px + eps, pz, Math.hypot(px + eps, pz), hR);
  const phiL = evaluateScalarPotential(px - eps, pz, Math.hypot(px - eps, pz), hL);
  const phiU = evaluateScalarPotential(px, pz + eps, Math.hypot(px, pz + eps), hU);
  const phiD = evaluateScalarPotential(px, pz - eps, Math.hypot(px, pz - eps), hD);

  const dPhidx = (phiR - phiL) / (2 * eps);
  const dPhidz = (phiU - phiD) / (2 * eps);
  const backgroundFlux = 0.42 + 0.28 * Math.exp(-r / 120);
  const fluxDensity = Math.sqrt(
    dPhidx * dPhidx + dPhidz * dPhidz + meanCurvature * meanCurvature * 4 + backgroundFlux * backgroundFlux
  );

  return {
    elevation: safeFinite(hC, 0),
    slope: safeFinite(slope, 0),
    scalarPotential: safeFinite(phiC, 0),
    curvature: safeFinite(meanCurvature, 0),
    fluxDensity: safeFinite(fluxDensity, 0.42),
  };
}

/**
 * Builds the 3D cosmic obsidian terrain mesh with custom GLSL anti-aliased
 * Cartesian grid lines, polar observatory range rings, and elevation contour glow.
 */
export function createTerrainMesh(THREE, options = {}) {
  const radius = options.radius || WORLD_RADIUS;
  const size = radius * 2.18;
  const segments = options.segments || 224;

  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position;
  const normAttr = geometry.attributes.normal;

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getTerrainHeight(vx, vz);
    posAttr.setY(i, vy);

    const n = getTerrainNormal(vx, vz);
    normAttr.setXYZ(i, n.x, n.y, n.z);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geometry.computeBoundingSphere();

  const uniforms = {
    uTime: { value: 0 },
    uWorldRadius: { value: radius },
    uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
    uFogColor: { value: new THREE.Color(options.fogColor ?? 0x07090f) },
    uFogDensity: { value: options.fogDensity ?? 0.0034 },
    uAccentCyan: { value: new THREE.Color(0x38bdf8) },
    uAccentViolet: { value: new THREE.Color(0xa855f7) },
    uAccentGold: { value: new THREE.Color(0xfbbf24) },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;

    void main() {
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      vWorldNormal = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform float uWorldRadius;
    uniform vec3 uPlayerPos;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform vec3 uAccentCyan;
    uniform vec3 uAccentViolet;
    uniform vec3 uAccentGold;

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;

    void main() {
      vec3 N = normalize(vWorldNormal);
      vec3 V = normalize(cameraPosition - vWorldPos);
      float radialDist = length(vWorldPos.xz);

      // Deep cosmic obsidian base shading
      vec3 lightDir = normalize(vec3(0.45, 0.82, 0.34));
      float diff = max(dot(N, lightDir), 0.0);
      float hemi = 0.5 + 0.5 * N.y;
      float slopeFactor = clamp(1.0 - N.y, 0.0, 1.0);

      vec3 deepVoid = vec3(0.028, 0.038, 0.068);
      vec3 ridgeTint = vec3(0.068, 0.105, 0.185);
      vec3 baseCol = mix(deepVoid, ridgeTint, clamp((vWorldPos.y + 4.0) / 18.0, 0.0, 1.0));
      baseCol += vec3(0.035, 0.055, 0.095) * diff + vec3(0.015, 0.022, 0.04) * hemi;
      baseCol += uAccentViolet * slopeFactor * 0.14;

      // Specular obsidian sheen
      vec3 H = normalize(lightDir + V);
      float spec = pow(max(dot(N, H), 0.0), 42.0);
      baseCol += vec3(0.12, 0.22, 0.36) * spec * 0.45;

      // Anti-aliased minor Cartesian grid (5m)
      vec2 minorCoord = vWorldPos.xz / 5.0;
      vec2 minorDeriv = max(fwidth(minorCoord), vec2(1e-4));
      vec2 minorDist = abs(fract(minorCoord - 0.5) - 0.5) / minorDeriv;
      float minorGrid = 1.0 - clamp(min(minorDist.x, minorDist.y), 0.0, 1.0);

      // Anti-aliased major Cartesian grid (25m)
      vec2 majorCoord = vWorldPos.xz / 25.0;
      vec2 majorDeriv = max(fwidth(majorCoord), vec2(1e-4));
      vec2 majorDist = abs(fract(majorCoord - 0.5) - 0.5) / majorDeriv;
      float majorGrid = 1.0 - clamp(min(majorDist.x, majorDist.y) * 0.78, 0.0, 1.0);

      // Anti-aliased elevation contour glow (every 2.0m)
      float elevCoord = vWorldPos.y / 2.0;
      float elevDeriv = max(fwidth(elevCoord), 1e-4);
      float elevDist = abs(fract(elevCoord - 0.5) - 0.5) / elevDeriv;
      float contourLine = 1.0 - clamp(elevDist * 0.82, 0.0, 1.0);
      // Suppress noisy contours on near-flat horizontal areas where fwidth is tiny
      float contourMask = smoothstep(0.02, 0.14, slopeFactor);
      contourLine *= contourMask;

      // Polar observatory range rings around (0, 0) every 30m
      float ringCoord = radialDist / 30.0;
      float ringDeriv = max(fwidth(ringCoord), 1e-4);
      float ringDist = abs(fract(ringCoord - 0.5) - 0.5) / ringDeriv;
      float polarRing = 1.0 - clamp(ringDist * 0.85, 0.0, 1.0);

      // Distance fade so distant grid lines never shimmer
      float camDist = length(cameraPosition - vWorldPos);
      float gridFade = exp(-camDist * 0.0085);

      // Subtle animated harmonic scan pulse from origin
      float scanPhase = fract(radialDist / 90.0 - uTime * 0.06);
      float scanPulse = smoothstep(0.06, 0.0, abs(scanPhase - 0.5)) * exp(-radialDist / 190.0);

      // Explorer local aura on terrain
      float playerDist = length(vWorldPos.xz - uPlayerPos.xz);
      float playerAura = exp(-playerDist * playerDist / 72.0);

      vec3 glow = vec3(0.0);
      glow += uAccentCyan * minorGrid * 0.14 * gridFade;
      glow += uAccentCyan * majorGrid * 0.36 * gridFade;
      glow += mix(uAccentViolet, uAccentCyan, 0.45) * contourLine * 0.34 * gridFade;
      glow += uAccentGold * polarRing * 0.22 * gridFade;
      glow += uAccentCyan * scanPulse * 0.16;
      glow += uAccentCyan * playerAura * (0.12 + 0.28 * minorGrid);

      // Soft radial boundary vignette outside WORLD_RADIUS
      float rimFade = 1.0 - smoothstep(uWorldRadius * 0.92, uWorldRadius * 1.08, radialDist);
      vec3 col = (baseCol + glow) * mix(0.25, 1.0, rimFade);

      // Exponential-squared atmospheric fog
      float fogAmt = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
      col = mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'AetherisTerrain';
  mesh.receiveShadow = true;
  mesh.userData.isTerrainMesh = true;
  mesh.userData.uniforms = uniforms;

  const updateTerrain = (time, dt, playerPosition, fogColor, fogDensity) => {
    uniforms.uTime.value = time;
    if (playerPosition) {
      uniforms.uPlayerPos.value.set(
        playerPosition.x || 0,
        playerPosition.y || 0,
        playerPosition.z || 0
      );
    }
    if (fogColor) {
      uniforms.uFogColor.value.copy(fogColor);
    }
    if (typeof fogDensity === 'number' && Number.isFinite(fogDensity)) {
      uniforms.uFogDensity.value = fogDensity;
    }
  };

  mesh.userData.update = updateTerrain;
  mesh.update = updateTerrain;

  return mesh;
}

/**
 * Builds luminous animated geodesic pathways across the terrain linking (0, 0)
 * to every project's coordinates, plus an outer harmonic ring linking monuments.
 */
export function createGeodesicPathways(THREE, projects = [], heightFn = getTerrainHeight) {
  const group = new THREE.Group();
  group.name = 'GeodesicPathways';

  const pulseNodes = [];
  const shaderUniforms = [];

  if (!Array.isArray(projects) || projects.length === 0) {
    const noop = () => {};
    group.userData.update = noop;
    group.update = noop;
    return group;
  }

  const pathwayVertexShader = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const pathwayFragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColorStart;
    uniform vec3 uColorEnd;
    uniform float uOpacity;
    varying vec2 vUv;

    void main() {
      vec3 baseGrad = mix(uColorStart, uColorEnd, vUv.x);
      float wave1 = pow(0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 3.2), 4.0);
      float wave2 = pow(0.5 + 0.5 * sin(vUv.x * 11.0 - uTime * 1.7 + 1.4), 3.0);
      float core = 1.0 - abs(vUv.y - 0.5) * 1.4;
      vec3 col = baseGrad * (0.65 + 0.85 * wave1 + 0.45 * wave2);
      float alpha = clamp(core, 0.15, 1.0) * uOpacity * (0.55 + 0.45 * wave1);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const pulseGeom = new THREE.SphereGeometry(0.32, 12, 12);
  const hubColor = new THREE.Color(0x38bdf8);

  const buildCurvePoints = (x0, z0, x1, z1, steps = 72, lateralArc = 3.2, yOffset = 0.24) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Subtle sinusoidal geodesic curvature across the landscape
      const arc = Math.sin(t * Math.PI) * lateralArc;
      const cx = x0 + dx * t + nx * arc;
      const cz = z0 + dz * t + nz * arc;
      const cy = heightFn(cx, cz) + yOffset;
      pts.push(new THREE.Vector3(cx, cy, cz));
    }
    return new THREE.CatmullRomCurve3(pts);
  };

  // 1. Radial hub-to-monument primary geodesics
  projects.forEach((proj, idx) => {
    const coords = proj?.coordinates || { x: 0, z: 0 };
    const targetColor = new THREE.Color(proj?.color || 0x38bdf8);
    const curve = buildCurvePoints(0, 0, coords.x, coords.z, 76, (idx % 2 === 0 ? 1 : -1) * 3.4, 0.25);

    const tubeGeom = new THREE.TubeGeometry(curve, 96, 0.14, 6, false);
    const uniforms = {
      uTime: { value: idx * 0.8 },
      uColorStart: { value: hubColor.clone() },
      uColorEnd: { value: targetColor.clone() },
      uOpacity: { value: 0.88 },
    };
    shaderUniforms.push(uniforms);

    const tubeMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: pathwayVertexShader,
      fragmentShader: pathwayFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const tubeMesh = new THREE.Mesh(tubeGeom, tubeMat);
    group.add(tubeMesh);

    // Travelling photon packet spheres along each primary geodesic
    for (let p = 0; p < 2; p++) {
      const packetMat = new THREE.MeshBasicMaterial({
        color: targetColor,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const packet = new THREE.Mesh(pulseGeom, packetMat);
      group.add(packet);
      pulseNodes.push({
        mesh: packet,
        curve,
        speed: 0.11 + (idx % 3) * 0.02,
        offset: p * 0.5 + idx * 0.17,
      });
    }
  });

  // 2. Outer polygonal harmonic ring connecting neighboring monuments
  if (projects.length >= 3) {
    const sorted = [...projects].sort((a, b) => {
      const angA = Math.atan2(a.coordinates?.z || 0, a.coordinates?.x || 0);
      const angB = Math.atan2(b.coordinates?.z || 0, b.coordinates?.x || 0);
      return angA - angB;
    });

    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const b = sorted[(i + 1) % sorted.length];
      const curve = buildCurvePoints(
        a.coordinates.x,
        a.coordinates.z,
        b.coordinates.x,
        b.coordinates.z,
        64,
        2.0,
        0.18
      );
      const ringGeom = new THREE.TubeGeometry(curve, 64, 0.075, 5, false);
      const uniforms = {
        uTime: { value: i * 1.1 },
        uColorStart: { value: new THREE.Color(a.color || 0x38bdf8) },
        uColorEnd: { value: new THREE.Color(b.color || 0xa855f7) },
        uOpacity: { value: 0.42 },
      };
      shaderUniforms.push(uniforms);

      const ringMat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: pathwayVertexShader,
        fragmentShader: pathwayFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      group.add(new THREE.Mesh(ringGeom, ringMat));
    }
  }

  const updatePathways = (time) => {
    for (let i = 0; i < shaderUniforms.length; i++) {
      shaderUniforms[i].uTime.value = time;
    }
    for (let i = 0; i < pulseNodes.length; i++) {
      const node = pulseNodes[i];
      const t = (time * node.speed + node.offset) % 1;
      const pos = node.curve.getPointAt(t < 0 ? t + 1 : t);
      node.mesh.position.copy(pos);
      const scale = 0.85 + 0.3 * Math.sin(time * 6 + i);
      node.mesh.scale.setScalar(scale);
    }
  };

  group.userData.update = updatePathways;
  group.update = updatePathways;

  return group;
}
