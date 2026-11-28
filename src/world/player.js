/**
 * src/world/player.js
 * Open-world explorer physics, geometric telemetry probe craft, dual Follow/Orbit
 * camera controller, and interactive 3D topological world map overlay (#map-root).
 */

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function buildExplorerProbe(THREE) {
  const probe = new THREE.Group();
  probe.name = 'ExplorerProbeCraft';

  // Faceted obsidian-titanium core hull
  const hullGeom = new THREE.OctahedronGeometry(0.68, 1);
  hullGeom.scale(0.85, 0.55, 1.35);
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.88,
    roughness: 0.2,
    emissive: 0x082f49,
    emissiveIntensity: 0.45,
  });
  const hull = new THREE.Mesh(hullGeom, hullMat);
  probe.add(hull);

  // Luminous crystalline core
  const coreGeom = new THREE.OctahedronGeometry(0.32, 0);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
  });
  const core = new THREE.Mesh(coreGeom, coreMat);
  core.position.set(0, 0.06, -0.15);
  probe.add(core);

  // Gimbaled counter-rotating gyroscope rings
  const outerRingGeom = new THREE.TorusGeometry(0.95, 0.032, 10, 48);
  outerRingGeom.rotateX(Math.PI / 2);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(outerRingGeom, outerRingMat);
  probe.add(outerRing);

  const innerRingGeom = new THREE.TorusGeometry(0.76, 0.026, 10, 40);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerRing = new THREE.Mesh(innerRingGeom, innerRingMat);
  probe.add(innerRing);

  // Underbelly hover-glide thruster plume
  const thrusterGeom = new THREE.ConeGeometry(0.42, 1.15, 20, 1, true);
  thrusterGeom.rotateX(Math.PI);
  const thrusterMat = new THREE.MeshBasicMaterial({
    color: 0x00f0ff,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const thrusterPlume = new THREE.Mesh(thrusterGeom, thrusterMat);
  thrusterPlume.position.y = -0.62;
  probe.add(thrusterPlume);

  // Rear boost plasma jet
  const boostJetGeom = new THREE.ConeGeometry(0.24, 1.3, 16, 1, true);
  boostJetGeom.rotateX(-Math.PI / 2);
  const boostJetMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const boostJet = new THREE.Mesh(boostJetGeom, boostJetMat);
  boostJet.position.set(0, 0, 1.15);
  probe.add(boostJet);

  // Subtle local probe ground illumination
  const probeLight = new THREE.PointLight(0x38bdf8, 1.6, 14, 1.8);
  probeLight.position.set(0, -0.3, 0);
  probe.add(probeLight);

  probe.userData.parts = {
    outerRing,
    innerRing,
    thrusterPlume,
    thrusterMat,
    boostJet,
    boostJetMat,
    probeLight,
  };

  return probe;
}

export function createPlayerController(
  THREE,
  camera,
  domElement,
  {
    scene,
    mapContainer,
    getTerrainHeight = () => 0,
    worldRadius = 180,
    getProjects = () => [],
    onToggleSky,
    onOpenProject,
  } = {}
) {
  const hoverClearance = 1.25;
  const maxPlayableRadius = Math.max(20, worldRadius - 5);

  const position = new THREE.Vector3(0, getTerrainHeight(0, 0) + hoverClearance, 0);
  const velocity = new THREE.Vector3(0, 0, 0);

  let yaw = 0;
  let pitch = -0.18;
  let orbitDistance = 26;
  let cameraMode = 'follow'; // 'follow' | 'orbit'
  let enabled = true;
  let mapOpen = false;
  let isGrounded = true;
  let isGliding = false;
  let isBoosting = false;
  let coyoteTimer = 0;
  let elapsed = 0;

  // Explorer Probe Mesh in 3D Scene
  const probeMesh = buildExplorerProbe(THREE);
  probeMesh.position.copy(position);
  if (scene) {
    scene.add(probeMesh);
  }

  // Smooth camera tracking state
  const camCurrentPos = new THREE.Vector3();
  const camCurrentLook = new THREE.Vector3();
  let cameraInitialized = false;

  const keys = new Set();
  let isDraggingLook = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  function computeArrivalOffset(project) {
    const px = project?.coordinates?.x ?? 0;
    const pz = project?.coordinates?.z ?? 0;
    const r = Math.hypot(px, pz);
    // Place explorer ~9.5 units radially inward from monument (facing the monument)
    const offsetDist = 9.5;
    const ux = r > 1e-3 ? px / r : 0;
    const uz = r > 1e-3 ? pz / r : 1;
    const tx = px - ux * offsetDist;
    const tz = pz - uz * offsetDist;
    return { x: tx, z: tz, lookAt: { x: px, z: pz } };
  }

  function syncCameraImmediate() {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    if (cameraMode === 'follow') {
      const dist = 9.2;
      const desiredX = position.x + sinY * cosP * dist;
      const desiredZ = position.z + cosY * cosP * dist;
      const desiredY = position.y - sinP * dist + 2.35;
      const groundAtCam = getTerrainHeight(desiredX, desiredZ) + 1.1;
      camCurrentPos.set(desiredX, Math.max(desiredY, groundAtCam), desiredZ);
      camCurrentLook.set(
        position.x - sinY * 4.5,
        position.y + 0.85 + sinP * 2.2,
        position.z - cosY * 4.5
      );
    } else {
      const elevPitch = clamp(-pitch + 0.35, 0.18, 1.32);
      const horiz = Math.cos(elevPitch) * orbitDistance;
      const vert = Math.sin(elevPitch) * orbitDistance;
      const desiredX = position.x + sinY * horiz;
      const desiredZ = position.z + cosY * horiz;
      const desiredY = Math.max(position.y + vert, getTerrainHeight(desiredX, desiredZ) + 1.5);
      camCurrentPos.set(desiredX, desiredY, desiredZ);
      camCurrentLook.set(position.x, position.y + 0.8, position.z);
    }

    camera.position.copy(camCurrentPos);
    camera.lookAt(camCurrentLook);
    cameraInitialized = true;
  }

  function teleportTo(x, z, lookAtTarget) {
    let tx = Number.isFinite(x) ? x : 0;
    let tz = Number.isFinite(z) ? z : 0;
    const r = Math.hypot(tx, tz);
    if (r > maxPlayableRadius) {
      tx = (tx / r) * maxPlayableRadius;
      tz = (tz / r) * maxPlayableRadius;
    }

    position.set(tx, getTerrainHeight(tx, tz) + hoverClearance, tz);
    velocity.set(0, 0, 0);
    isGrounded = true;
    isGliding = false;

    if (lookAtTarget) {
      const lx = Array.isArray(lookAtTarget) ? lookAtTarget[0] : lookAtTarget.x;
      const lz = Array.isArray(lookAtTarget) ? lookAtTarget[1] : lookAtTarget.z;
      if (Number.isFinite(lx) && Number.isFinite(lz)) {
        const dx = lx - tx;
        const dz = lz - tz;
        if (Math.hypot(dx, dz) > 1e-4) {
          yaw = Math.atan2(-dx, -dz);
          pitch = -0.12;
        }
      }
    }

    probeMesh.position.copy(position);
    probeMesh.rotation.set(0, yaw, 0);
    syncCameraImmediate();
  }

  function toggleCameraMode() {
    cameraMode = cameraMode === 'follow' ? 'orbit' : 'follow';
    if (cameraMode === 'orbit' && pitch > -0.25) {
      pitch = -0.45;
    }
    return cameraMode;
  }

  // =========================================================================
  // Interactive 3D Topological World Map (#map-root)
  // =========================================================================
  const resolvedMapRoot =
    mapContainer || (typeof document !== 'undefined' ? document.getElementById('map-root') : null);

  let mapOverlayEl = null;
  let mapCanvas = null;
  let mapCtx = null;
  let mapSidebarListEl = null;
  let mapReadoutEl = null;
  let mapYaw = 0.58;
  let mapPitch = 0.78;
  let mapZoom = 1.0;
  let mapDragging = false;
  let mapPointerDownPos = { x: 0, y: 0 };
  let mapLastPointer = { x: 0, y: 0 };
  let hoveredProjectId = null;
  let hoveredTerrainPoint = null;
  let projectedPins = [];
  let projectedGridNodes = [];

  // Precompute 3D topological grid samples once for crisp 60fps map rendering
  const GRID_N = 40;
  const topoSamples = [];
  for (let iz = 0; iz <= GRID_N; iz++) {
    const row = [];
    const zNorm = (iz / GRID_N) * 2 - 1;
    const wz = zNorm * worldRadius;
    for (let ix = 0; ix <= GRID_N; ix++) {
      const xNorm = (ix / GRID_N) * 2 - 1;
      const wx = xNorm * worldRadius;
      const wr = Math.hypot(wx, wz);
      const wy = getTerrainHeight(wx, wz);
      row.push({ x: wx, y: wy, z: wz, r: wr, inside: wr <= worldRadius * 1.02 });
    }
    topoSamples.push(row);
  }

  function projectMap3D(wx, wy, wz, width, height) {
    const cosA = Math.cos(mapYaw);
    const sinA = Math.sin(mapYaw);
    const rx = wx * cosA - wz * sinA;
    const rz = wx * sinA + wz * cosA;

    const elevY = wy * 2.15; // Vertical exaggeration for clear topological relief
    const cosP = Math.cos(mapPitch);
    const sinP = Math.sin(mapPitch);

    const cy = elevY * cosP - rz * sinP;
    const cz = elevY * sinP + rz * cosP;

    const camDist = worldRadius * 3.1;
    const depth = Math.max(40, camDist + cz);
    const scale = (Math.min(width, height) * 0.44 * mapZoom * camDist) / (depth * worldRadius);

    return {
      sx: width * 0.5 + rx * scale,
      sy: height * 0.52 - cy * scale,
      depth,
      scale,
    };
  }

  function refreshMapSidebar() {
    if (!mapSidebarListEl) return;
    const projs = getProjects() || [];
    mapSidebarListEl.innerHTML = '';

    // Origin Plaza Card
    const originCard = document.createElement('div');
    originCard.className = 'topo-waypoint-card';
    originCard.style.setProperty('--waypoint-color', '#38bdf8');
    originCard.innerHTML = `
      <div class="topo-waypoint-top">
        <span class="topo-waypoint-domain"><span class="topo-waypoint-dot"></span>ORIGIN NEXUS</span>
        <span class="topo-waypoint-coords">(0, 0)</span>
      </div>
      <div class="topo-waypoint-name">Central Observatory Plaza</div>
      <div class="topo-waypoint-btns">
        <button type="button" class="topo-waypoint-btn" data-action="origin">Fast-Travel</button>
      </div>
    `;
    originCard.querySelector('[data-action="origin"]').addEventListener('click', () => {
      teleportTo(0, 0);
      closeMap();
    });
    mapSidebarListEl.appendChild(originCard);

    // Monument Cards
    projs.forEach((proj) => {
      const card = document.createElement('div');
      card.className = 'topo-waypoint-card';
      card.dataset.projectId = proj.id;
      card.style.setProperty('--waypoint-color', proj.color || '#38bdf8');

      const cx = Math.round(proj.coordinates?.x || 0);
      const cz = Math.round(proj.coordinates?.z || 0);

      card.innerHTML = `
        <div class="topo-waypoint-top">
          <span class="topo-waypoint-domain"><span class="topo-waypoint-dot"></span>${proj.domain || 'LAB'}</span>
          <span class="topo-waypoint-coords">(${cx}, ${cz})</span>
        </div>
        <div class="topo-waypoint-name">${proj.title || proj.id}</div>
        <div class="topo-waypoint-btns">
          <button type="button" class="topo-waypoint-btn" data-action="teleport">Fast-Travel</button>
          <button type="button" class="topo-waypoint-btn topo-waypoint-btn--primary" data-action="lab">Enter Lab</button>
        </div>
      `;

      card.addEventListener('mouseenter', () => {
        hoveredProjectId = proj.id;
      });
      card.addEventListener('mouseleave', () => {
        if (hoveredProjectId === proj.id) hoveredProjectId = null;
      });

      card.querySelector('[data-action="teleport"]').addEventListener('click', () => {
        const dest = computeArrivalOffset(proj);
        teleportTo(dest.x, dest.z, dest.lookAt);
        closeMap();
      });

      card.querySelector('[data-action="lab"]').addEventListener('click', () => {
        const dest = computeArrivalOffset(proj);
        teleportTo(dest.x, dest.z, dest.lookAt);
        closeMap();
        onOpenProject?.(proj);
      });

      mapSidebarListEl.appendChild(card);
    });
  }

  function ensureMapDOM() {
    if (mapOverlayEl || !resolvedMapRoot || typeof document === 'undefined') return;

    mapOverlayEl = document.createElement('div');
    mapOverlayEl.className = 'topo-map-overlay';
    mapOverlayEl.innerHTML = `
      <header class="topo-map-header">
        <div class="topo-map-title-group">
          <span class="topo-map-eyebrow">AETHERIS // TOPOLOGICAL FIELD CARTOGRAPHY</span>
          <h2 class="topo-map-title">3D Observatory World Map &amp; Fast-Travel Nexus</h2>
        </div>
        <div class="topo-map-actions">
          <button type="button" class="cosmic-btn" data-map-reset>Reset 3D View</button>
          <button type="button" class="cosmic-btn cosmic-btn--accent" data-map-close>
            <span class="kbd-tag">M</span> Close Map
          </button>
        </div>
      </header>
      <div class="topo-map-body">
        <div class="topo-map-stage">
          <canvas class="topo-map-canvas"></canvas>
          <div class="topo-map-stage-hud">
            <span>Drag: Rotate 3D &middot; Scroll: Zoom &middot; Click Terrain: Fast-Travel &middot; Click Monument Pin: Open Lab</span>
            <span class="topo-map-readout" data-map-readout>READY</span>
          </div>
        </div>
        <aside class="topo-map-sidebar">
          <div class="topo-map-sidebar-heading">Monument Fast-Travel Directory</div>
          <div data-map-waypoints style="display:flex;flex-direction:column;gap:10px;"></div>
        </aside>
      </div>
    `;

    resolvedMapRoot.appendChild(mapOverlayEl);

    mapCanvas = mapOverlayEl.querySelector('.topo-map-canvas');
    mapCtx = mapCanvas.getContext('2d');
    mapSidebarListEl = mapOverlayEl.querySelector('[data-map-waypoints]');
    mapReadoutEl = mapOverlayEl.querySelector('[data-map-readout]');

    mapOverlayEl.querySelector('[data-map-reset]').addEventListener('click', () => {
      mapYaw = 0.58;
      mapPitch = 0.78;
      mapZoom = 1.0;
    });
    mapOverlayEl.querySelector('[data-map-close]').addEventListener('click', () => {
      closeMap();
    });

    const updateHoverAt = (clientX, clientY) => {
      if (!mapCanvas) return;
      const rect = mapCanvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      // 1. Check monument pins first
      let bestPin = null;
      let bestPinDist = 24;
      for (let i = 0; i < projectedPins.length; i++) {
        const pin = projectedPins[i];
        const d = Math.hypot(mx - pin.sx, my - pin.sy);
        if (d < bestPinDist) {
          bestPinDist = d;
          bestPin = pin;
        }
      }

      if (bestPin) {
        hoveredProjectId = bestPin.project.id;
        hoveredTerrainPoint = null;
        if (mapReadoutEl) {
          mapReadoutEl.textContent = `MONUMENT: ${bestPin.project.title} [Click Pin to Teleport & Enter Lab]`;
        }
        syncSidebarHoverState();
        return;
      }

      hoveredProjectId = null;
      syncSidebarHoverState();

      // 2. Nearest projected 3D terrain surface node inside playable world radius
      let bestNode = null;
      let bestNodeDist = 28;
      for (let i = 0; i < projectedGridNodes.length; i++) {
        const n = projectedGridNodes[i];
        const d = Math.hypot(mx - n.sx, my - n.sy);
        if (d < bestNodeDist) {
          bestNodeDist = d;
          bestNode = n;
        }
      }

      if (bestNode && bestNode.r <= maxPlayableRadius) {
        hoveredTerrainPoint = bestNode;
        if (mapReadoutEl) {
          mapReadoutEl.textContent = `TARGET (${ bestNode.x.toFixed(1) }, ${ bestNode.z.toFixed(1) }) · ELEV ${ bestNode.y.toFixed(1) }m [Click to Fast-Travel]`;
        }
      } else {
        hoveredTerrainPoint = null;
        if (mapReadoutEl) {
          mapReadoutEl.textContent = `EXPLORER (${ position.x.toFixed(1) }, ${ position.z.toFixed(1) })`;
        }
      }
    };

    const syncSidebarHoverState = () => {
      if (!mapSidebarListEl) return;
      const cards = mapSidebarListEl.querySelectorAll('.topo-waypoint-card');
      cards.forEach((c) => {
        c.classList.toggle('is-hovered', c.dataset.projectId === hoveredProjectId);
      });
    };

    mapCanvas.addEventListener('pointerdown', (e) => {
      mapDragging = true;
      mapCanvas.classList.add('is-dragging');
      mapPointerDownPos = { x: e.clientX, y: e.clientY };
      mapLastPointer = { x: e.clientX, y: e.clientY };
      mapCanvas.setPointerCapture?.(e.pointerId);
    });

    mapCanvas.addEventListener('pointermove', (e) => {
      if (mapDragging) {
        const dx = e.clientX - mapLastPointer.x;
        const dy = e.clientY - mapLastPointer.y;
        mapLastPointer = { x: e.clientX, y: e.clientY };
        mapYaw += dx * 0.0075;
        mapPitch = clamp(mapPitch + dy * 0.006, 0.3, 1.36);
      } else {
        updateHoverAt(e.clientX, e.clientY);
      }
    });

    mapCanvas.addEventListener('pointerup', (e) => {
      if (!mapDragging) return;
      mapDragging = false;
      mapCanvas.classList.remove('is-dragging');
      mapCanvas.releasePointerCapture?.(e.pointerId);

      const moved = Math.hypot(
        e.clientX - mapPointerDownPos.x,
        e.clientY - mapPointerDownPos.y
      );
      if (moved < 6) {
        updateHoverAt(e.clientX, e.clientY);
        if (hoveredProjectId) {
          const projs = getProjects() || [];
          const proj = projs.find((p) => p.id === hoveredProjectId);
          if (proj) {
            const dest = computeArrivalOffset(proj);
            teleportTo(dest.x, dest.z, dest.lookAt);
            closeMap();
            onOpenProject?.(proj);
          }
        } else if (hoveredTerrainPoint) {
          teleportTo(hoveredTerrainPoint.x, hoveredTerrainPoint.z);
          closeMap();
        }
      }
    });

    mapCanvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        mapZoom = clamp(mapZoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.65, 1.9);
      },
      { passive: false }
    );
  }

  function renderTopologicalMap() {
    if (!mapOpen || !mapCanvas || !mapCtx) return;

    const rect = mapCanvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width || 800));
    const height = Math.max(240, Math.floor(rect.height || 520));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (mapCanvas.width !== Math.floor(width * dpr) || mapCanvas.height !== Math.floor(height * dpr)) {
      mapCanvas.width = Math.floor(width * dpr);
      mapCanvas.height = Math.floor(height * dpr);
    }

    const ctx = mapCtx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Project 3D terrain wireframe grid
    projectedGridNodes = [];
    const projGrid = [];

    for (let iz = 0; iz <= GRID_N; iz++) {
      const pRow = [];
      for (let ix = 0; ix <= GRID_N; ix++) {
        const s = topoSamples[iz][ix];
        const p = projectMap3D(s.x, s.y, s.z, width, height);
        const node = { ...s, sx: p.sx, sy: p.sy, depth: p.depth };
        pRow.push(node);
        if (s.inside) {
          projectedGridNodes.push(node);
        }
      }
      projGrid.push(pRow);
    }

    // Draw concentric polar observatory rings
    const ringRadii = [45, 90, 135, worldRadius];
    ringRadii.forEach((rad, rIdx) => {
      ctx.beginPath();
      const segs = 96;
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const rx = Math.cos(th) * rad;
        const rz = Math.sin(th) * rad;
        const ry = getTerrainHeight(rx, rz);
        const pt = projectMap3D(rx, ry, rz, width, height);
        if (s === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.strokeStyle =
        rIdx === ringRadii.length - 1
          ? 'rgba(251, 191, 36, 0.42)'
          : 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = rIdx === ringRadii.length - 1 ? 1.6 : 1.0;
      ctx.stroke();
    });

    // Draw X & Z topological wireframe lines colored by elevation
    const colorForElev = (y) => {
      const t = clamp((y + 4) / 18, 0, 1);
      const r = Math.round(32 + t * 145);
      const g = Math.round(145 + (1 - Math.abs(t - 0.45)) * 75);
      const b = Math.round(235 - t * 40);
      return `rgba(${r}, ${g}, ${b}, ${0.22 + t * 0.34})`;
    };

    ctx.lineWidth = 1;
    for (let iz = 0; iz <= GRID_N; iz++) {
      for (let ix = 0; ix < GRID_N; ix++) {
        const a = projGrid[iz][ix];
        const b = projGrid[iz][ix + 1];
        if (!a.inside || !b.inside) continue;
        ctx.strokeStyle = colorForElev((a.y + b.y) * 0.5);
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }
    }
    for (let ix = 0; ix <= GRID_N; ix++) {
      for (let iz = 0; iz < GRID_N; iz++) {
        const a = projGrid[iz][ix];
        const b = projGrid[iz + 1][ix];
        if (!a.inside || !b.inside) continue;
        ctx.strokeStyle = colorForElev((a.y + b.y) * 0.5);
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }
    }

    // Draw Geodesic Pathways from (0, 0) to every monument
    const projs = getProjects() || [];
    projs.forEach((proj, idx) => {
      const mx = proj.coordinates?.x || 0;
      const mz = proj.coordinates?.z || 0;
      const dx = mx;
      const dz = mz;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const arcSign = idx % 2 === 0 ? 1 : -1;

      ctx.save();
      ctx.beginPath();
      const steps = 36;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const arc = Math.sin(t * Math.PI) * 3.4 * arcSign;
        const gx = dx * t + nx * arc;
        const gz = dz * t + nz * arc;
        const gy = getTerrainHeight(gx, gz) + 0.4;
        const pt = projectMap3D(gx, gy, gz, width, height);
        if (i === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.strokeStyle = proj.color || '#38bdf8';
      ctx.shadowColor = proj.color || '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.restore();
    });

    // Draw Hovered Terrain Fast-Travel Reticle
    if (hoveredTerrainPoint) {
      const hp = projectMap3D(
        hoveredTerrainPoint.x,
        hoveredTerrainPoint.y + 0.5,
        hoveredTerrainPoint.z,
        width,
        height
      );
      ctx.save();
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(hp.sx, hp.sy, 9 + Math.sin(elapsed * 6) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hp.sx - 13, hp.sy);
      ctx.lineTo(hp.sx + 13, hp.sy);
      ctx.moveTo(hp.sx, hp.sy - 13);
      ctx.lineTo(hp.sx, hp.sy + 13);
      ctx.stroke();
      ctx.restore();
    }

    // Origin Hub Pin
    const originBase = projectMap3D(0, getTerrainHeight(0, 0), 0, width, height);
    ctx.save();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(originBase.sx, originBase.sy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(226, 240, 255, 0.82)';
    ctx.textAlign = 'center';
    ctx.fillText('ORIGIN (0,0)', originBase.sx, originBase.sy - 10);
    ctx.restore();

    // Draw Monument Beacon Pins (depth-sorted back-to-front)
    projectedPins = projs
      .map((proj) => {
        const mx = proj.coordinates?.x || 0;
        const mz = proj.coordinates?.z || 0;
        const my = getTerrainHeight(mx, mz);
        const basePt = projectMap3D(mx, my, mz, width, height);
        const topPt = projectMap3D(mx, my + 12, mz, width, height);
        return {
          project: proj,
          sx: topPt.sx,
          sy: topPt.sy,
          baseSx: basePt.sx,
          baseSy: basePt.sy,
          depth: topPt.depth,
        };
      })
      .sort((a, b) => b.depth - a.depth);

    projectedPins.forEach((pin) => {
      const accent = pin.project.color || '#38bdf8';
      const isHovered = hoveredProjectId === pin.project.id;

      ctx.save();
      // Vertical stalk from ground to floating pin head
      ctx.strokeStyle = accent;
      ctx.lineWidth = isHovered ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(pin.baseSx, pin.baseSy);
      ctx.lineTo(pin.sx, pin.sy);
      ctx.stroke();

      // Ground pad ellipse glow
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(pin.baseSx, pin.baseSy, isHovered ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Glowing diamond/orb pin head
      ctx.shadowColor = accent;
      ctx.shadowBlur = isHovered ? 20 : 12;
      ctx.fillStyle = '#07090f';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pin.sx, pin.sy, isHovered ? 10.5 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(pin.sx, pin.sy, isHovered ? 4.8 : 3.4, 0, Math.PI * 2);
      ctx.fill();

      // Crisp title badge above pin
      const shortTitle = String(pin.project.title || pin.project.id).split('&')[0].trim();
      ctx.font = isHovered
        ? '700 12px "Space Grotesk", "Inter", sans-serif'
        : '600 11px "Space Grotesk", "Inter", sans-serif';
      const textW = ctx.measureText(shortTitle).width + 14;
      ctx.shadowBlur = 0;
      ctx.fillStyle = isHovered ? 'rgba(12, 22, 44, 0.95)' : 'rgba(7, 11, 20, 0.84)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = isHovered ? 1.6 : 1;
      ctx.beginPath();
      ctx.roundRect(pin.sx - textW / 2, pin.sy - 32, textW, 20, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fbff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortTitle, pin.sx, pin.sy - 22);
      ctx.restore();
    });

    // Draw Live Explorer Position & Heading Vector Cone
    const pPt = projectMap3D(position.x, position.y, position.z, width, height);
    const headingX = position.x - Math.sin(yaw) * 14;
    const headingZ = position.z - Math.cos(yaw) * 14;
    const hPt = projectMap3D(headingX, position.y, headingZ, width, height);

    ctx.save();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(pPt.sx, pPt.sy);
    ctx.lineTo(hPt.sx, hPt.sy);
    ctx.stroke();

    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(pPt.sx, pPt.sy, 6 + Math.sin(elapsed * 5) * 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.fillText('YOU', pPt.sx, pPt.sy + 16);
    ctx.restore();

    ctx.restore();
  }

  function openMap() {
    ensureMapDOM();
    if (!mapOverlayEl) return;
    mapOpen = true;
    keys.clear();
    isDraggingLook = false;
    if (typeof document !== 'undefined' && document.pointerLockElement === domElement) {
      document.exitPointerLock?.();
    }
    refreshMapSidebar();
    mapOverlayEl.classList.add('is-open');
    renderTopologicalMap();
  }

  function closeMap() {
    mapOpen = false;
    if (mapOverlayEl) {
      mapOverlayEl.classList.remove('is-open');
    }
  }

  function toggleMap() {
    if (mapOpen) closeMap();
    else openMap();
    return mapOpen;
  }

  function isMapOpen() {
    return mapOpen;
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    if (!enabled) {
      keys.clear();
      isDraggingLook = false;
      if (typeof document !== 'undefined' && document.pointerLockElement === domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  // =========================================================================
  // Keyboard & Pointer Input Listeners
  // =========================================================================
  function isEditableTarget(target) {
    if (!target || !target.tagName) return false;
    const tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  const onKeyDown = (e) => {
    if (!enabled) return;
    if (isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.code === 'KeyM' && !e.repeat) {
      e.preventDefault();
      toggleMap();
      return;
    }

    if (e.code === 'Escape' && mapOpen && !e.repeat) {
      e.preventDefault();
      closeMap();
      return;
    }

    if (mapOpen) return;

    if (e.code === 'KeyC' && !e.repeat) {
      toggleCameraMode();
      return;
    }

    if (e.code === 'KeyT' && !e.repeat) {
      onToggleSky?.();
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
    }

    keys.add(e.code);
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
  };

  const onWindowBlur = () => {
    keys.clear();
    isDraggingLook = false;
  };

  const onPointerDown = (e) => {
    if (!enabled || mapOpen) return;
    if (e.button !== 0 && e.button !== 2) return;
    isDraggingLook = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  };

  const onPointerMove = (e) => {
    if (!enabled || mapOpen) return;
    const isLocked =
      typeof document !== 'undefined' && document.pointerLockElement === domElement;

    if (isLocked) {
      yaw -= (e.movementX || 0) * 0.0026;
      pitch = clamp(pitch - (e.movementY || 0) * 0.0024, -1.25, 0.85);
      return;
    }

    if (!isDraggingLook) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    yaw -= dx * 0.0045;
    pitch = clamp(pitch - dy * 0.0038, -1.25, 0.85);
  };

  const onPointerUp = () => {
    isDraggingLook = false;
  };

  const onDblClick = () => {
    if (!enabled || mapOpen || !domElement?.requestPointerLock) return;
    try {
      const res = domElement.requestPointerLock();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch (_) {
      // Ignore pointer lock restrictions in headless/automated browsers
    }
  };

  const onWheel = (e) => {
    if (!enabled || mapOpen) return;
    if (cameraMode === 'orbit') {
      orbitDistance = clamp(orbitDistance + (e.deltaY > 0 ? 2.4 : -2.4), 9, 68);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }
  if (domElement && typeof domElement.addEventListener === 'function') {
    domElement.addEventListener('pointerdown', onPointerDown);
    domElement.addEventListener('dblclick', onDblClick);
    domElement.addEventListener('wheel', onWheel, { passive: true });
    domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Initialize camera cleanly at spawn
  syncCameraImmediate();

  // =========================================================================
  // Frame Physics & Probe / Camera / Map Update
  // =========================================================================
  function update(dt) {
    const safeDt = clamp(dt || 0.016, 0.0005, 0.08);
    elapsed += safeDt;

    if (mapOpen) {
      renderTopologicalMap();
    }

    // Movement input vector
    let moveForward = 0;
    let moveRight = 0;
    if (enabled && !mapOpen) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) moveForward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveForward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveRight += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveRight -= 1;
    }

    const hasMoveInput = moveForward !== 0 || moveRight !== 0;
    const shiftHeld = enabled && !mapOpen && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const spaceHeld = enabled && !mapOpen && keys.has('Space');
    isBoosting = hasMoveInput && shiftHeld;

    // Right-handed horizontal basis for current yaw
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    let wishX = fwdX * moveForward + rightX * moveRight;
    let wishZ = fwdZ * moveForward + rightZ * moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-5) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const maxSpeed = isBoosting ? 36.0 : 18.5;
    const targetVx = wishX * maxSpeed;
    const targetVz = wishZ * maxSpeed;
    const accel = isGrounded ? 12.5 : 7.5;
    const blend = 1 - Math.exp(-accel * safeDt);

    velocity.x += (targetVx - velocity.x) * blend;
    velocity.z += (targetVz - velocity.z) * blend;

    // Jump & Damped Hover-Glide Physics
    if (isGrounded) {
      coyoteTimer = 0.12;
    } else {
      coyoteTimer = Math.max(0, coyoteTimer - safeDt);
    }

    if (spaceHeld && coyoteTimer > 0) {
      velocity.y = 15.2;
      isGrounded = false;
      coyoteTimer = 0;
    }

    isGliding = !isGrounded && spaceHeld && velocity.y <= 2.2;
    if (isGliding) {
      // Damped anti-gravity hover-glide
      velocity.y -= 5.2 * safeDt;
      if (velocity.y < -2.35) {
        velocity.y += (-2.35 - velocity.y) * (1 - Math.exp(-10 * safeDt));
      }
    } else {
      velocity.y -= 28.0 * safeDt;
    }

    // Integrate planar position & clamp gently inside world boundary
    position.x += velocity.x * safeDt;
    position.z += velocity.z * safeDt;

    const r = Math.hypot(position.x, position.z);
    if (r > maxPlayableRadius) {
      const nx = position.x / r;
      const nz = position.z / r;
      position.x = nx * maxPlayableRadius;
      position.z = nz * maxPlayableRadius;
      const radialOut = velocity.x * nx + velocity.z * nz;
      if (radialOut > 0) {
        velocity.x -= nx * radialOut;
        velocity.z -= nz * radialOut;
      }
    }

    // Integrate vertical position & terrain floor contact
    position.y += velocity.y * safeDt;
    const floorY = getTerrainHeight(position.x, position.z) + hoverClearance;
    if (position.y <= floorY) {
      position.y = floorY;
      if (velocity.y < 0) velocity.y = 0;
      isGrounded = true;
      isGliding = false;
    } else {
      isGrounded = false;
    }

    // Animate Explorer Probe Craft
    const bob = isGrounded ? Math.sin(elapsed * 3.4) * 0.08 : 0;
    probeMesh.position.set(position.x, position.y + bob, position.z);

    // Subtle velocity bank & pitch tilt
    const localForwardSpeed = velocity.x * fwdX + velocity.z * fwdZ;
    const localRightSpeed = velocity.x * rightX + velocity.z * rightZ;
    const targetPitchTilt = clamp(-localForwardSpeed * 0.0085, -0.28, 0.22);
    const targetRollTilt = clamp(-localRightSpeed * 0.011, -0.34, 0.34);

    probeMesh.rotation.order = 'YXZ';
    probeMesh.rotation.y = yaw;
    probeMesh.rotation.x += (targetPitchTilt - probeMesh.rotation.x) * (1 - Math.exp(-10 * safeDt));
    probeMesh.rotation.z += (targetRollTilt - probeMesh.rotation.z) * (1 - Math.exp(-10 * safeDt));

    const parts = probeMesh.userData.parts;
    parts.outerRing.rotation.z = elapsed * 1.4;
    parts.innerRing.rotation.x = elapsed * 1.9;
    parts.innerRing.rotation.y = elapsed * 1.1;

    // Thruster glow intensifies on hover-glide or jump
    const glideStrength = isGliding ? 0.92 : isGrounded ? 0.34 : 0.55;
    parts.thrusterMat.opacity = glideStrength;
    parts.thrusterMat.color.setHex(isGliding ? 0xc084fc : 0x00f0ff);
    parts.thrusterPlume.scale.set(
      isGliding ? 1.35 : 0.95,
      (isGliding ? 1.45 : 0.8) + 0.15 * Math.sin(elapsed * 22),
      isGliding ? 1.35 : 0.95
    );

    // Boost rear plasma jet
    const targetBoostOpacity = isBoosting ? 0.88 : 0.0;
    parts.boostJetMat.opacity += (targetBoostOpacity - parts.boostJetMat.opacity) * (1 - Math.exp(-14 * safeDt));
    parts.boostJet.scale.set(1, 0.85 + 0.3 * Math.sin(elapsed * 28), 1);
    parts.probeLight.intensity = isBoosting ? 2.8 : isGliding ? 2.4 : 1.5;

    // Smooth Camera Rig Follow / Orbit
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    let desiredCamX;
    let desiredCamY;
    let desiredCamZ;
    let desiredLookX;
    let desiredLookY;
    let desiredLookZ;

    if (cameraMode === 'follow') {
      const dist = isBoosting ? 10.4 : 9.2;
      desiredCamX = position.x + sinY * cosP * dist;
      desiredCamZ = position.z + cosY * cosP * dist;
      desiredCamY = position.y - sinP * dist + 2.35;
      const minCamY = getTerrainHeight(desiredCamX, desiredCamZ) + 1.05;
      if (desiredCamY < minCamY) desiredCamY = minCamY;

      desiredLookX = position.x - sinY * 4.5;
      desiredLookY = position.y + 0.85 + sinP * 2.2;
      desiredLookZ = position.z - cosY * 4.5;
    } else {
      const elevPitch = clamp(-pitch + 0.35, 0.18, 1.32);
      const horiz = Math.cos(elevPitch) * orbitDistance;
      const vert = Math.sin(elevPitch) * orbitDistance;
      desiredCamX = position.x + sinY * horiz;
      desiredCamZ = position.z + cosY * horiz;
      desiredCamY = Math.max(position.y + vert, getTerrainHeight(desiredCamX, desiredCamZ) + 1.5);

      desiredLookX = position.x;
      desiredLookY = position.y + 0.8;
      desiredLookZ = position.z;
    }

    if (!cameraInitialized) {
      camCurrentPos.set(desiredCamX, desiredCamY, desiredCamZ);
      camCurrentLook.set(desiredLookX, desiredLookY, desiredLookZ);
      cameraInitialized = true;
    } else {
      const camSmooth = 1 - Math.exp(-14 * safeDt);
      camCurrentPos.x += (desiredCamX - camCurrentPos.x) * camSmooth;
      camCurrentPos.y += (desiredCamY - camCurrentPos.y) * camSmooth;
      camCurrentPos.z += (desiredCamZ - camCurrentPos.z) * camSmooth;

      camCurrentLook.x += (desiredLookX - camCurrentLook.x) * camSmooth;
      camCurrentLook.y += (desiredLookY - camCurrentLook.y) * camSmooth;
      camCurrentLook.z += (desiredLookZ - camCurrentLook.z) * camSmooth;
    }

    camera.position.copy(camCurrentPos);
    camera.lookAt(camCurrentLook);

    return getState();
  }

  function getState() {
    const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
    let modeLabel = 'Grounded';
    if (isGliding) modeLabel = 'Hover-Glide';
    else if (isBoosting) modeLabel = 'Boost';
    else if (!isGrounded) modeLabel = 'Airborne';

    return {
      position: position.clone(),
      velocity: velocity.clone(),
      speed: horizontalSpeed,
      totalSpeed: velocity.length(),
      yaw,
      pitch,
      heading: yaw,
      grounded: isGrounded,
      isGrounded,
      gliding: isGliding,
      isGliding,
      hovering: isGliding,
      boosting: isBoosting,
      isBoosting,
      modeLabel,
      movementState: modeLabel,
      cameraMode,
      mapOpen,
      enabled,
    };
  }

  return {
    update,
    getState,
    teleportTo,
    setEnabled,
    toggleCameraMode,
    toggleMap,
    openMap,
    closeMap,
    isMapOpen,
  };
}
