/**
 * src/main.js
 * AETHERIS — Open-World Physics Observatory Main Runtime Bridge.
 * Connects the Three.js WebGL renderer, procedural terrain & cosmic environment,
 * explorer controller & 3D topological map, self-registering simulation registry,
 * scientific HUD, and full-screen interactive Simulation Lab Modal.
 */

import * as THREE from 'three';
import { getProjects, getProjectById } from './projects/registry.js';
import {
  WORLD_RADIUS,
  getTerrainHeight,
  getFieldMetrics,
} from './world/terrain.js';
import { createEnvironment } from './world/environment.js';
import { createPlayerController } from './world/player.js';
import { createHUD } from './ui/hud.js';
import { createLabModal } from './ui/labModal.js';

function isEditableElement(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(target.isContentEditable)
  );
}

function computeMonumentArrivalPose(project) {
  const mx = Number(project?.coordinates?.x) || 0;
  const mz = Number(project?.coordinates?.z) || 0;
  const radialDist = Math.hypot(mx, mz);
  // Arrive ~9.2 units radially inward from monument center, facing the monument
  const arrivalOffset = 9.2;
  const ux = radialDist > 1e-3 ? mx / radialDist : 0;
  const uz = radialDist > 1e-3 ? mz / radialDist : 1;

  return {
    x: mx - ux * arrivalOffset,
    z: mz - uz * arrivalOffset,
    lookAt: { x: mx, z: mz },
  };
}

function initAetherisObservatory() {
  const worldContainer = document.getElementById('world-container');
  const hudRoot = document.getElementById('hud-root');
  const mapRoot = document.getElementById('map-root');
  const labModalRoot = document.getElementById('lab-modal-root');

  if (!worldContainer || !hudRoot || !mapRoot || !labModalRoot) {
    throw new Error(
      '[AETHERIS] Missing required root mount containers (#world-container, #hud-root, #map-root, #lab-modal-root).'
    );
  }

  // 1. WebGL Renderer, Scene & Camera
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x07090f, 1);

  worldContainer.innerHTML = '';
  worldContainer.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.25,
    WORLD_RADIUS * 6
  );

  // 2. Registered Physics Simulations & Cosmic Environment (creates single terrainMesh + monuments)
  const projects = getProjects();
  const environment = createEnvironment(THREE, scene, renderer, projects);
  const terrain = environment.terrainMesh;

  let player = null;
  let hud = null;
  let lastPortalProjectId = null;
  let elapsedTime = 0;
  let lastFrameTime = performance.now();
  let currentProximity = {
    nearestProject: null,
    nearestDistance: Infinity,
    inRange: false,
  };

  function resolveProject(idOrProj) {
    if (!idOrProj) return null;
    if (typeof idOrProj === 'object' && typeof idOrProj.id === 'string') {
      return idOrProj;
    }
    if (typeof idOrProj === 'string') {
      const exact = getProjectById(idOrProj);
      if (exact) return exact;
      const needle = idOrProj.trim().toLowerCase();
      return (
        getProjects().find(
          (p) =>
            p.id.toLowerCase() === needle ||
            String(p.title || '').toLowerCase() === needle
        ) || null
      );
    }
    return null;
  }

  // 3. Full-Screen Simulation Lab Modal
  const labModal = createLabModal(labModalRoot, {
    onOpen: () => {
      if (player?.isMapOpen()) {
        player.closeMap();
      }
      player?.setEnabled(false);
      hud?.setVisible(false);
    },
    onClose: () => {
      player?.setEnabled(true);
      hud?.setVisible(true);
      lastFrameTime = performance.now();
    },
  });

  function openLab(idOrProj) {
    const targetProject = resolveProject(idOrProj);
    if (!targetProject) return false;
    if (player?.isMapOpen()) {
      player.closeMap();
    }
    labModal.open(targetProject);
    return true;
  }

  // 4. Explorer Controller & 3D Topological World Map (#map-root)
  player = createPlayerController(THREE, camera, renderer.domElement, {
    scene,
    mapContainer: mapRoot,
    getTerrainHeight,
    worldRadius: WORLD_RADIUS,
    getProjects,
    onToggleSky: () => {
      environment.cycleSkyPreset();
    },
    onOpenProject: (project) => {
      openLab(project);
    },
  });

  function syncTelemetryImmediate() {
    const playerState = player.getState();
    currentProximity = environment.update(elapsedTime, 0.016, playerState.position);
    const fieldMetrics = getFieldMetrics(
      playerState.position.x,
      playerState.position.z
    );
    hud?.update({
      playerState,
      fieldMetrics,
      proximity: currentProximity,
      skyPreset: environment.getSkyPreset(),
    });
  }

  function portalToProject(project) {
    const resolved = resolveProject(project);
    if (!resolved) return null;

    if (labModal.isOpen()) {
      labModal.close();
    }
    if (player.isMapOpen()) {
      player.closeMap();
    }

    const pose = computeMonumentArrivalPose(resolved);
    player.teleportTo(pose.x, pose.z, pose.lookAt);
    lastPortalProjectId = resolved.id;
    hud?.triggerPortalFlash(resolved);
    syncTelemetryImmediate();
    renderer.render(scene, camera);
    return resolved;
  }

  function handleRandomPortal() {
    const allProjects = getProjects();
    if (!allProjects.length) return null;

    const currentNearestId = currentProximity?.inRange
      ? currentProximity.nearestProject?.id
      : null;

    let candidates = allProjects.filter(
      (p) => p.id !== lastPortalProjectId && p.id !== currentNearestId
    );
    if (!candidates.length) {
      candidates = allProjects.filter((p) => p.id !== lastPortalProjectId);
    }
    if (!candidates.length) {
      candidates = allProjects;
    }

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    return portalToProject(chosen);
  }

  // 5. Scientific HUD Overlay (#hud-root)
  hud = createHUD(hudRoot, {
    projects,
    onRandomPortal: handleRandomPortal,
    onEnterLab: (project) => openLab(project),
    onToggleMap: () => player.toggleMap(),
    onCycleSky: () => environment.cycleSkyPreset(),
    onToggleCamera: () => player.toggleCameraMode(),
    onPortalToProject: (project) => portalToProject(project),
  });

  // 6. Proximity [E] Key Handler
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableElement(e.target)) return;

    if (e.code === 'KeyE' && !labModal.isOpen() && !player.isMapOpen()) {
      if (currentProximity?.inRange && currentProximity?.nearestProject) {
        e.preventDefault();
        openLab(currentProximity.nearestProject);
      }
    }
  });

  // 7. Viewport Resize Handler
  window.addEventListener('resize', () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    if (!labModal.isOpen()) {
      renderer.render(scene, camera);
    }
  });

  // Initial synchronous frame & telemetry prime
  syncTelemetryImmediate();
  renderer.render(scene, camera);

  // 8. Main Observatory Render Loop
  function animate(now) {
    requestAnimationFrame(animate);

    const rawDt = (now - lastFrameTime) * 0.001;
    lastFrameTime = now;

    // Pause 3D world integration & rendering while full-screen Lab Modal is active
    if (labModal.isOpen()) {
      return;
    }

    const dt = Math.min(Math.max(rawDt || 0.016, 0.0005), 0.05);
    elapsedTime += dt;

    const playerState = player.update(dt);
    currentProximity = environment.update(elapsedTime, dt, playerState.position);
    const fieldMetrics = getFieldMetrics(
      playerState.position.x,
      playerState.position.z
    );

    hud.update({
      playerState,
      fieldMetrics,
      proximity: currentProximity,
      skyPreset: environment.getSkyPreset(),
    });

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);

  // 9. Runtime Diagnostics Handle
  const diagnostics = {
    THREE,
    scene,
    camera,
    renderer,
    terrain,
    environment,
    player,
    hud,
    labModal,
    getProjects,
    openLab,
    portalToProject,
  };
  window.__AETHERIS__ = diagnostics;

  return diagnostics;
}

initAetherisObservatory();
