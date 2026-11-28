/**
 * src/world/environment.js
 * Dynamic sky dome shader, atmospheric cosmic presets, drifting quantum-field
 * particles, central origin nexus, kinetic simulation monuments, holographic
 * title beacons, geodesic pathways, and real-time proximity detection.
 */

import {
  WORLD_RADIUS,
  getTerrainHeight,
  createTerrainMesh,
  createGeodesicPathways,
} from './terrain.js';
import { getProjects } from '../projects/registry.js';

export const SKY_PRESETS = ['Deep Vacuum', 'Cherenkov Blue', 'Solar Corona'];

export const SKY_PRESET_CONFIGS = [
  {
    name: 'Deep Vacuum',
    zenith: 0x03050b,
    horizon: 0x0b1328,
    nebulaA: 0x1e1b4b,
    nebulaB: 0x0c4a6e,
    fogColor: 0x07090f,
    fogDensity: 0.0032,
    sunColor: 0x93c5fd,
    sunIntensity: 1.35,
    hemiSky: 0x38bdf8,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.65,
    particleColor: 0x7dd3fc,
  },
  {
    name: 'Cherenkov Blue',
    zenith: 0x020b1c,
    horizon: 0x074173,
    nebulaA: 0x0284c7,
    nebulaB: 0x38bdf8,
    fogColor: 0x05182e,
    fogDensity: 0.0036,
    sunColor: 0x38bdf8,
    sunIntensity: 1.65,
    hemiSky: 0x00f0ff,
    hemiGround: 0x082f49,
    hemiIntensity: 0.85,
    particleColor: 0x00f0ff,
  },
  {
    name: 'Solar Corona',
    zenith: 0x0c0508,
    horizon: 0x3d160b,
    nebulaA: 0x9a3412,
    nebulaB: 0xf59e0b,
    fogColor: 0x180a07,
    fogDensity: 0.0034,
    sunColor: 0xfbbf24,
    sunIntensity: 1.8,
    hemiSky: 0xf59e0b,
    hemiGround: 0x1c0f0a,
    hemiIntensity: 0.78,
    particleColor: 0xfde68a,
  },
];

function createHolographicLabelSprite(THREE, project) {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const accent = project.color || '#38bdf8';

  // Translucent rounded glass plaque
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const pad = 14;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;
  const r = 22;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, r);
  ctx.fillStyle = 'rgba(7, 11, 22, 0.82)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 16;
  ctx.stroke();
  ctx.restore();

  // Domain eyebrow
  ctx.font = '600 20px "JetBrains Mono", Consolas, monospace';
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.fillText(String(project.domain || 'PHYSICS LAB').toUpperCase(), canvas.width / 2, 62);

  // Project Title (fit cleanly)
  const titleText = String(project.title || project.id || 'Simulation Lab');
  ctx.font = titleText.length > 34
    ? '700 24px "Space Grotesk", "Inter", sans-serif'
    : '700 28px "Space Grotesk", "Inter", sans-serif';
  ctx.fillStyle = '#f1f6ff';
  ctx.fillText(titleText, canvas.width / 2, 106, w - 36);

  // Sub-caption
  ctx.font = '500 17px "JetBrains Mono", Consolas, monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `(${Math.round(project.coordinates?.x || 0)}, ${Math.round(project.coordinates?.z || 0)}) · [E] ENTER LAB`,
    canvas.width / 2,
    140
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(13.5, 3.7, 1);
  return sprite;
}

function createCentralOriginNexus(THREE) {
  const originY = getTerrainHeight(0, 0);
  const nexus = new THREE.Group();
  nexus.name = 'CentralOriginNexus';
  nexus.position.set(0, originY, 0);

  const baseGeom = new THREE.CylinderGeometry(5.6, 6.4, 0.45, 32);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x0b1324,
    metalness: 0.78,
    roughness: 0.28,
  });
  const baseMesh = new THREE.Mesh(baseGeom, baseMat);
  baseMesh.position.y = 0.05;
  nexus.add(baseMesh);

  const ringOuterGeom = new THREE.RingGeometry(5.1, 5.45, 64);
  ringOuterGeom.rotateX(-Math.PI / 2);
  const ringOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringOuter = new THREE.Mesh(ringOuterGeom, ringOuterMat);
  ringOuter.position.y = 0.3;
  nexus.add(ringOuter);

  const ringInnerGeom = new THREE.TorusGeometry(3.2, 0.06, 12, 64);
  ringInnerGeom.rotateX(Math.PI / 2);
  const ringInnerMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringInner = new THREE.Mesh(ringInnerGeom, ringInnerMat);
  ringInner.position.y = 0.36;
  nexus.add(ringInner);

  nexus.userData.update = (time) => {
    ringInner.rotation.z = time * 0.35;
    ringInner.position.y = 0.38 + Math.sin(time * 1.8) * 0.06;
    ringOuterMat.opacity = 0.68 + 0.2 * Math.sin(time * 2.2);
  };

  return nexus;
}

export function createEnvironment(THREE, scene, renderer, projects) {
  const proximityRadius = 14;
  const resolvedProjects =
    Array.isArray(projects) && projects.length > 0 ? projects : getProjects();

  let activePresetIndex = 0;
  const initialCfg = SKY_PRESET_CONFIGS[0];

  // Adopt existing terrain mesh in scene if already added, otherwise create and add it
  let terrainMesh = null;
  scene.traverse((obj) => {
    if (!terrainMesh && obj?.userData?.isTerrainMesh) {
      terrainMesh = obj;
    }
  });
  if (!terrainMesh) {
    terrainMesh = createTerrainMesh(THREE, {
      fogColor: initialCfg.fogColor,
      fogDensity: initialCfg.fogDensity,
    });
    scene.add(terrainMesh);
  }

  // Scene Fog & Renderer Clear Color
  const currentFogColor = new THREE.Color(initialCfg.fogColor);
  const targetFogColor = new THREE.Color(initialCfg.fogColor);
  let currentFogDensity = initialCfg.fogDensity;
  let targetFogDensity = initialCfg.fogDensity;

  scene.fog = new THREE.FogExp2(initialCfg.fogColor, initialCfg.fogDensity);
  if (renderer && typeof renderer.setClearColor === 'function') {
    renderer.setClearColor(initialCfg.fogColor, 1);
  }

  // Sky Dome Shader
  const skyUniforms = {
    uTime: { value: 0 },
    uZenith: { value: new THREE.Color(initialCfg.zenith) },
    uHorizon: { value: new THREE.Color(initialCfg.horizon) },
    uNebulaA: { value: new THREE.Color(initialCfg.nebulaA) },
    uNebulaB: { value: new THREE.Color(initialCfg.nebulaB) },
  };
  const targetZenith = new THREE.Color(initialCfg.zenith);
  const targetHorizon = new THREE.Color(initialCfg.horizon);
  const targetNebulaA = new THREE.Color(initialCfg.nebulaA);
  const targetNebulaB = new THREE.Color(initialCfg.nebulaB);

  const skyVertexShader = /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  const skyFragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uZenith;
    uniform vec3 uHorizon;
    uniform vec3 uNebulaA;
    uniform vec3 uNebulaB;
    varying vec3 vDir;

    float hash31(vec3 p) {
      p = fract(p * vec3(443.897, 441.423, 437.195));
      p += dot(p, p.yzx + 19.19);
      return fract((p.x + p.y) * p.z);
    }

    void main() {
      vec3 d = normalize(vDir);
      float elev = clamp(d.y, -0.2, 1.0);
      float horizonFactor = pow(1.0 - max(elev, 0.0), 3.2);

      vec3 sky = mix(uZenith, uHorizon, horizonFactor);

      // Procedural cosmic nebula & aurora ribbon
      float wave1 = sin(d.x * 3.4 + d.z * 2.7 + uTime * 0.05);
      float wave2 = cos(d.x * 6.1 - d.y * 4.8 - uTime * 0.035);
      float band = smoothstep(-0.2, 0.75, wave1 * 0.55 + wave2 * 0.45) * smoothstep(0.02, 0.55, d.y);
      sky += mix(uNebulaA, uNebulaB, 0.5 + 0.5 * wave2) * band * 0.34;

      // Crisp procedural starfield above the horizon
      if (d.y > -0.02) {
        vec3 starCell = floor(d * 260.0);
        float rnd = hash31(starCell);
        if (rnd > 0.9925) {
          vec3 cellCenter = normalize(starCell + 0.5);
          float ang = length(d - cellCenter) * 260.0;
          float twinkle = 0.68 + 0.32 * sin(uTime * (1.8 + rnd * 4.0) + rnd * 60.0);
          float star = smoothstep(0.48, 0.04, ang) * twinkle * smoothstep(-0.02, 0.16, d.y);
          vec3 starCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.92, 0.78), fract(rnd * 37.0));
          sky += starCol * star * 1.35;
        }
      }

      gl_FragColor = vec4(sky, 1.0);
    }
  `;

  const skyGeom = new THREE.SphereGeometry(WORLD_RADIUS * 2.65, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: skyVertexShader,
    fragmentShader: skyFragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyGeom, skyMat);
  skyDome.name = 'CosmicSkyDome';
  scene.add(skyDome);

  // Observatory Cosmic Lighting
  const hemiLight = new THREE.HemisphereLight(
    initialCfg.hemiSky,
    initialCfg.hemiGround,
    initialCfg.hemiIntensity
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(initialCfg.sunColor, initialCfg.sunIntensity);
  sunLight.position.set(75, 130, 55);
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0xa855f7, 0.55);
  rimLight.position.set(-85, 65, -75);
  scene.add(rimLight);

  const targetSunColor = new THREE.Color(initialCfg.sunColor);
  const targetHemiSky = new THREE.Color(initialCfg.hemiSky);
  const targetHemiGround = new THREE.Color(initialCfg.hemiGround);
  let targetSunIntensity = initialCfg.sunIntensity;
  let targetHemiIntensity = initialCfg.hemiIntensity;

  // Ambient Drifting Quantum-Field Particles
  const particleCount = 1500;
  const particlePositions = new Float32Array(particleCount * 3);
  const particleSeeds = new Float32Array(particleCount);
  for (let i = 0; i < particleCount; i++) {
    const r = Math.sqrt(Math.random()) * (WORLD_RADIUS * 1.05);
    const theta = Math.random() * Math.PI * 2;
    const px = Math.cos(theta) * r;
    const pz = Math.sin(theta) * r;
    const py = getTerrainHeight(px, pz) + 1.2 + Math.random() * 44;
    particlePositions[i * 3] = px;
    particlePositions[i * 3 + 1] = py;
    particlePositions[i * 3 + 2] = pz;
    particleSeeds[i] = Math.random() * Math.PI * 2;
  }

  const particleGeom = new THREE.BufferGeometry();
  particleGeom.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  particleGeom.setAttribute('aSeed', new THREE.BufferAttribute(particleSeeds, 1));

  const particleUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(initialCfg.particleColor) },
  };
  const targetParticleColor = new THREE.Color(initialCfg.particleColor);

  const particleVertexShader = /* glsl */ `
    attribute float aSeed;
    uniform float uTime;
    varying float vAlpha;

    void main() {
      vec3 pos = position;
      pos.x += sin(uTime * 0.28 + aSeed) * 1.4;
      pos.y += sin(uTime * 0.42 + aSeed * 1.7) * 0.95;
      pos.z += cos(uTime * 0.25 + aSeed * 1.3) * 1.4;

      vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
      float dist = max(-mvPos.z, 1.0);
      gl_PointSize = clamp(150.0 / dist, 1.5, 6.5);
      vAlpha = (0.45 + 0.45 * sin(uTime * 1.6 + aSeed * 3.0)) * smoothstep(260.0, 40.0, dist);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const particleFragmentShader = /* glsl */ `
    uniform vec3 uColor;
    varying float vAlpha;

    void main() {
      float d = length(gl_PointCoord - vec2(0.5));
      if (d > 0.5) discard;
      float glow = pow(1.0 - d * 2.0, 2.0);
      gl_FragColor = vec4(uColor, glow * vAlpha);
    }
  `;

  const particleMat = new THREE.ShaderMaterial({
    uniforms: particleUniforms,
    vertexShader: particleVertexShader,
    fragmentShader: particleFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const quantumParticles = new THREE.Points(particleGeom, particleMat);
  quantumParticles.name = 'QuantumFieldParticles';
  quantumParticles.frustumCulled = false;
  scene.add(quantumParticles);

  // Central Spawn Origin Nexus & Geodesic Pathways
  const originNexus = createCentralOriginNexus(THREE);
  scene.add(originNexus);

  const pathways = createGeodesicPathways(THREE, resolvedProjects, getTerrainHeight);
  scene.add(pathways);

  // Spawn Kinetic 3D Monuments on Glowing Arrival Pads
  const monumentsRoot = new THREE.Group();
  monumentsRoot.name = 'SimulationMonuments';
  scene.add(monumentsRoot);

  const monuments = [];

  resolvedProjects.forEach((project, idx) => {
    const px = project?.coordinates?.x ?? 0;
    const pz = project?.coordinates?.z ?? 0;
    const py = getTerrainHeight(px, pz);
    const accentColor = new THREE.Color(project?.color || 0x38bdf8);

    const anchor = new THREE.Group();
    anchor.name = `Monument_${project.id || idx}`;
    anchor.position.set(px, py, pz);

    // Deep foundation pedestal (extends below terrain so sloped ground never leaves a gap)
    const pedestalGeom = new THREE.CylinderGeometry(5.8, 6.8, 4.2, 32);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x090f1e,
      metalness: 0.82,
      roughness: 0.26,
    });
    const pedestal = new THREE.Mesh(pedestalGeom, pedestalMat);
    pedestal.position.y = -1.75; // Top surface sits cleanly at y = +0.35
    anchor.add(pedestal);

    // Glowing concentric arrival pad rings
    const padRingGeom = new THREE.RingGeometry(5.15, 5.58, 64);
    padRingGeom.rotateX(-Math.PI / 2);
    const padRingMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const padRing = new THREE.Mesh(padRingGeom, padRingMat);
    padRing.position.y = 0.37;
    anchor.add(padRing);

    const innerRingGeom = new THREE.RingGeometry(3.4, 3.62, 48);
    innerRingGeom.rotateX(-Math.PI / 2);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(innerRingGeom, innerRingMat);
    innerRing.position.y = 0.37;
    anchor.add(innerRing);

    // Overhead holographic beacon ring & subtle vertical light column
    const beaconRingGeom = new THREE.TorusGeometry(2.6, 0.06, 12, 48);
    beaconRingGeom.rotateX(Math.PI / 2);
    const beaconRingMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beaconRing = new THREE.Mesh(beaconRingGeom, beaconRingMat);
    beaconRing.position.y = 14.2;
    anchor.add(beaconRing);

    const beamGeom = new THREE.CylinderGeometry(0.18, 1.8, 26, 20, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 13.35;
    anchor.add(beam);

    // Local point light tinting the monument sculpture
    const pointLight = new THREE.PointLight(accentColor, 2.2, 26, 1.6);
    pointLight.position.set(0, 5.5, 0);
    anchor.add(pointLight);

    // Floating holographic title sprite
    const labelSprite = createHolographicLabelSprite(THREE, project);
    if (labelSprite) {
      labelSprite.position.set(0, 16.4, 0);
      anchor.add(labelSprite);
    }

    // Project's custom 3D kinetic landmark sculpture
    let landmark = null;
    if (typeof project?.createWorldLandmark === 'function') {
      try {
        landmark = project.createWorldLandmark(THREE);
        if (landmark) {
          landmark.position.y += 0.35;
          anchor.add(landmark);
        }
      } catch (err) {
        console.warn(`Failed to build landmark for ${project.id}:`, err);
      }
    }

    monumentsRoot.add(anchor);

    monuments.push({
      project,
      group: anchor,
      landmark,
      position: { x: px, y: py, z: pz },
      padRingMat,
      beaconRing,
      beamMat,
      labelSprite,
      phase: idx * 1.25,
    });
  });

  function applySkyPresetTargets(index) {
    const safeIdx = ((index % SKY_PRESET_CONFIGS.length) + SKY_PRESET_CONFIGS.length) % SKY_PRESET_CONFIGS.length;
    activePresetIndex = safeIdx;
    const cfg = SKY_PRESET_CONFIGS[safeIdx];

    targetZenith.setHex(cfg.zenith);
    targetHorizon.setHex(cfg.horizon);
    targetNebulaA.setHex(cfg.nebulaA);
    targetNebulaB.setHex(cfg.nebulaB);
    targetFogColor.setHex(cfg.fogColor);
    targetFogDensity = cfg.fogDensity;
    targetSunColor.setHex(cfg.sunColor);
    targetSunIntensity = cfg.sunIntensity;
    targetHemiSky.setHex(cfg.hemiSky);
    targetHemiGround.setHex(cfg.hemiGround);
    targetHemiIntensity = cfg.hemiIntensity;
    targetParticleColor.setHex(cfg.particleColor);

    return cfg.name;
  }

  function setSkyPreset(nameOrIndex) {
    if (typeof nameOrIndex === 'number' && Number.isFinite(nameOrIndex)) {
      return applySkyPresetTargets(Math.trunc(nameOrIndex));
    }
    const query = String(nameOrIndex || '').trim().toLowerCase();
    const found = SKY_PRESET_CONFIGS.findIndex((c) => c.name.toLowerCase() === query);
    return applySkyPresetTargets(found >= 0 ? found : 0);
  }

  function cycleSkyPreset() {
    return applySkyPresetTargets(activePresetIndex + 1);
  }

  function getSkyPreset() {
    return SKY_PRESET_CONFIGS[activePresetIndex].name;
  }

  function getMonuments() {
    return monuments;
  }

  function update(time, dt, playerPosition) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.1);
    const lerpAlpha = 1 - Math.exp(-safeDt * 3.5);

    // Smoothly transition sky, fog, lighting, and particle colors
    skyUniforms.uTime.value = time;
    skyUniforms.uZenith.value.lerp(targetZenith, lerpAlpha);
    skyUniforms.uHorizon.value.lerp(targetHorizon, lerpAlpha);
    skyUniforms.uNebulaA.value.lerp(targetNebulaA, lerpAlpha);
    skyUniforms.uNebulaB.value.lerp(targetNebulaB, lerpAlpha);

    currentFogColor.lerp(targetFogColor, lerpAlpha);
    currentFogDensity += (targetFogDensity - currentFogDensity) * lerpAlpha;
    if (scene.fog) {
      scene.fog.color.copy(currentFogColor);
      scene.fog.density = currentFogDensity;
    }
    if (renderer && typeof renderer.setClearColor === 'function') {
      renderer.setClearColor(currentFogColor, 1);
    }

    sunLight.color.lerp(targetSunColor, lerpAlpha);
    sunLight.intensity += (targetSunIntensity - sunLight.intensity) * lerpAlpha;
    hemiLight.color.lerp(targetHemiSky, lerpAlpha);
    hemiLight.groundColor.lerp(targetHemiGround, lerpAlpha);
    hemiLight.intensity += (targetHemiIntensity - hemiLight.intensity) * lerpAlpha;

    particleUniforms.uTime.value = time;
    particleUniforms.uColor.value.lerp(targetParticleColor, lerpAlpha);

    if (playerPosition) {
      skyDome.position.set(playerPosition.x || 0, 0, playerPosition.z || 0);
    }

    // Update terrain shader uniforms, origin nexus, and geodesic pathways
    terrainMesh?.userData?.update?.(time, safeDt, playerPosition, currentFogColor, currentFogDensity);
    originNexus.userData.update(time, safeDt);
    pathways.userData.update(time, safeDt);

    // Animate kinetic monuments & evaluate proximity
    const px = playerPosition?.x ?? 0;
    const pz = playerPosition?.z ?? 0;
    let nearestProject = null;
    let nearestDistance = Infinity;

    for (let i = 0; i < monuments.length; i++) {
      const m = monuments[i];
      const updateFn = m.landmark?.userData?.update || m.landmark?.update;
      if (typeof updateFn === 'function') {
        updateFn(time, safeDt);
      }

      const dist = Math.hypot(px - m.position.x, pz - m.position.z);
      if (dist < nearestDistance) {
        nearestDistance = dist;
        nearestProject = m.project;
      }

      const isClose = dist <= proximityRadius;
      m.beaconRing.rotation.z = time * 0.65 + m.phase;
      m.beaconRing.scale.setScalar(isClose ? 1.15 + 0.08 * Math.sin(time * 4) : 1.0);
      m.padRingMat.opacity = isClose
        ? 0.95
        : 0.62 + 0.18 * Math.sin(time * 2.2 + m.phase);
      m.beamMat.opacity = isClose ? 0.16 : 0.075;

      if (m.labelSprite) {
        m.labelSprite.position.y = 16.4 + Math.sin(time * 1.7 + m.phase) * 0.35;
      }
    }

    return {
      nearestProject,
      nearestDistance,
      inRange: nearestProject !== null && nearestDistance <= proximityRadius,
    };
  }

  return {
    update,
    cycleSkyPreset,
    setSkyPreset,
    getSkyPreset,
    getMonuments,
    proximityRadius,
    terrainMesh,
    pathways,
  };
}
