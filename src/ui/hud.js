/**
 * src/ui/hud.js
 * Scientific Cosmic-Observatory HUD Overlay for AETHERIS.
 * Renders top observatory controls, live kinematic & manifold field telemetry,
 * high-DPI Canvas2D directional monument radar, proximity lab prompt, and warp flash.
 */

const HUD_STYLE_ID = 'aetheris-hud-styles';

function injectHUDStyles() {
  if (typeof document === 'undefined' || document.getElementById(HUD_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = HUD_STYLE_ID;
  style.textContent = `
    .aetheris-hud {
      position: fixed;
      inset: 0;
      z-index: 25;
      pointer-events: none;
      font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #e6f1ff;
      user-select: none;
      transition: opacity 0.28s ease, visibility 0.28s ease;
    }

    .aetheris-hud--hidden {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }

    /* Portal warp transition overlay */
    .aetheris-portal-flash {
      position: fixed;
      inset: 0;
      z-index: 29;
      pointer-events: none;
      opacity: 0;
      background:
        radial-gradient(circle at 50% 50%, rgba(125, 249, 255, 0.42) 0%, rgba(139, 92, 246, 0.22) 38%, rgba(7, 9, 15, 0) 74%);
      mix-blend-mode: screen;
      transition: opacity 0.55s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .aetheris-portal-flash.is-active {
      opacity: 1;
      transition: opacity 0.06s ease-out;
    }

    .aetheris-portal-toast {
      position: fixed;
      top: 76px;
      left: 50%;
      transform: translateX(-50%) translateY(-10px);
      z-index: 30;
      pointer-events: none;
      padding: 7px 16px;
      border-radius: 999px;
      background: rgba(7, 11, 22, 0.86);
      border: 1px solid var(--portal-accent, #38bdf8);
      box-shadow: 0 0 24px rgba(56, 189, 248, 0.32);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #f0f9ff;
      opacity: 0;
      transition: opacity 0.25s ease, transform 0.25s ease;
      white-space: nowrap;
    }

    .aetheris-portal-toast.is-visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    /* Glass panel shared base */
    .aetheris-glass {
      background: linear-gradient(160deg, rgba(11, 16, 30, 0.78) 0%, rgba(7, 9, 17, 0.86) 100%);
      border: 1px solid rgba(99, 179, 237, 0.22);
      box-shadow:
        0 10px 32px rgba(0, 0, 0, 0.52),
        inset 0 1px 0 rgba(255, 255, 255, 0.06);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
    }

    /* Top Observatory Bar */
    .aetheris-topbar {
      position: absolute;
      top: 14px;
      left: 16px;
      right: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 14px;
      border-radius: 12px;
      pointer-events: auto;
      flex-wrap: wrap;
    }

    .aetheris-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .aetheris-brand-beacon {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #38bdf8;
      box-shadow: 0 0 12px #38bdf8, 0 0 24px rgba(56, 189, 248, 0.6);
      animation: aetherisPulse 2.6s ease-in-out infinite;
      flex-shrink: 0;
    }

    @keyframes aetherisPulse {
      0%, 100% { transform: scale(1); opacity: 0.92; }
      50% { transform: scale(1.25); opacity: 1; }
    }

    .aetheris-brand-title {
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #f0f7ff;
      text-shadow: 0 0 14px rgba(56, 189, 248, 0.35);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .aetheris-brand-slash {
      color: #38bdf8;
      margin: 0 4px;
    }

    .aetheris-top-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .aetheris-pill-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid rgba(125, 211, 252, 0.26);
      background: rgba(13, 21, 38, 0.78);
      color: #dbeafe;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.05em;
      cursor: pointer;
      transition: all 0.18s ease;
      white-space: nowrap;
    }

    .aetheris-pill-btn:hover {
      background: rgba(24, 38, 68, 0.92);
      border-color: rgba(56, 189, 248, 0.68);
      color: #ffffff;
      box-shadow: 0 0 16px rgba(56, 189, 248, 0.25);
      transform: translateY(-1px);
    }

    .aetheris-pill-btn:active {
      transform: translateY(0);
    }

    .aetheris-key-tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 5px;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.38);
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 10px;
      font-weight: 700;
      color: #7dd3fc;
    }

    .aetheris-portal-btn {
      border-color: rgba(167, 139, 250, 0.65);
      background: linear-gradient(135deg, rgba(30, 27, 75, 0.88) 0%, rgba(14, 116, 144, 0.78) 100%);
      color: #f5f3ff;
      box-shadow: 0 0 18px rgba(139, 92, 246, 0.32), inset 0 0 10px rgba(56, 189, 248, 0.18);
    }

    .aetheris-portal-btn:hover {
      border-color: #c4b5fd;
      background: linear-gradient(135deg, rgba(49, 46, 129, 0.95) 0%, rgba(8, 145, 178, 0.92) 100%);
      box-shadow: 0 0 24px rgba(167, 139, 250, 0.55), 0 0 12px rgba(56, 189, 248, 0.45);
    }

    .aetheris-portal-spark {
      color: #c4b5fd;
      font-size: 12px;
      line-height: 1;
    }

    /* Left Telemetry Panel */
    .aetheris-telemetry {
      position: absolute;
      top: 74px;
      left: 16px;
      width: 266px;
      padding: 13px 14px;
      border-radius: 12px;
      pointer-events: auto;
    }

    .aetheris-panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 9px;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(99, 179, 237, 0.16);
    }

    .aetheris-panel-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #7dd3fc;
    }

    .aetheris-state-badge {
      padding: 2px 8px;
      border-radius: 999px;
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: #7dd3fc;
    }

    .aetheris-state-badge[data-mode="glide"] {
      background: rgba(167, 139, 250, 0.18);
      border-color: rgba(167, 139, 250, 0.52);
      color: #ddd6fe;
    }

    .aetheris-state-badge[data-mode="boost"] {
      background: rgba(251, 191, 36, 0.18);
      border-color: rgba(251, 191, 36, 0.55);
      color: #fde68a;
    }

    .aetheris-coords-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }

    .aetheris-coord-cell {
      padding: 6px 7px;
      border-radius: 8px;
      background: rgba(5, 8, 17, 0.65);
      border: 1px solid rgba(148, 163, 184, 0.14);
    }

    .aetheris-coord-axis {
      display: block;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #64748b;
      margin-bottom: 2px;
    }

    .aetheris-coord-val {
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: #f1f5f9;
    }

    .aetheris-metric-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .aetheris-metric-divider {
      margin: 8px 0 6px;
      padding-top: 7px;
      border-top: 1px solid rgba(99, 179, 237, 0.14);
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.13em;
      text-transform: uppercase;
      color: #94a3b8;
    }

    .aetheris-metric-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
    }

    .aetheris-metric-label {
      color: #94a3b8;
      letter-spacing: 0.02em;
    }

    .aetheris-metric-val {
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 11.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: #e2e8f0;
    }

    /* Right Mini-Radar Widget */
    .aetheris-radar-card {
      position: absolute;
      top: 74px;
      right: 16px;
      width: 224px;
      padding: 12px;
      border-radius: 12px;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .aetheris-radar-header {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .aetheris-radar-sub {
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 10px;
      color: #94a3b8;
    }

    .aetheris-radar-canvas {
      width: 184px;
      height: 184px;
      border-radius: 50%;
      cursor: pointer;
      display: block;
      background: radial-gradient(circle, rgba(12, 22, 42, 0.9) 0%, rgba(5, 8, 16, 0.96) 100%);
      box-shadow: inset 0 0 20px rgba(56, 189, 248, 0.14), 0 0 16px rgba(0, 0, 0, 0.45);
    }

    .aetheris-radar-legend {
      width: 100%;
      margin-top: 9px;
      padding-top: 7px;
      border-top: 1px solid rgba(99, 179, 237, 0.14);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .aetheris-radar-item {
      appearance: none;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: #cbd5e1;
      font-family: inherit;
      font-size: 10.5px;
      text-align: left;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }

    .aetheris-radar-item:hover,
    .aetheris-radar-item.is-selected {
      background: rgba(56, 189, 248, 0.12);
      border-color: rgba(56, 189, 248, 0.32);
      color: #ffffff;
    }

    .aetheris-radar-item-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      overflow: hidden;
    }

    .aetheris-radar-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .aetheris-radar-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .aetheris-radar-dist {
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 10px;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }

    /* Bottom-Center Proximity Banner */
    .aetheris-proximity-wrap {
      position: absolute;
      left: 50%;
      bottom: 58px;
      transform: translateX(-50%) translateY(18px);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), visibility 0.24s ease;
      z-index: 26;
    }

    .aetheris-proximity-wrap.is-visible {
      opacity: 1;
      visibility: visible;
      transform: translateX(-50%) translateY(0);
      pointer-events: auto;
    }

    .aetheris-proximity-btn {
      appearance: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 11px 22px;
      border-radius: 14px;
      border: 1px solid var(--prox-color, #38bdf8);
      background: linear-gradient(160deg, rgba(10, 16, 32, 0.92) 0%, rgba(6, 9, 19, 0.96) 100%);
      box-shadow:
        0 12px 36px rgba(0, 0, 0, 0.65),
        0 0 26px rgba(56, 189, 248, 0.28);
      color: #f8fafc;
      font-family: inherit;
      cursor: pointer;
      transition: transform 0.16s ease, box-shadow 0.16s ease;
    }

    .aetheris-proximity-btn:hover {
      transform: scale(1.02);
      box-shadow:
        0 14px 40px rgba(0, 0, 0, 0.72),
        0 0 32px rgba(56, 189, 248, 0.42);
    }

    .aetheris-prox-domain {
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--prox-color, #7dd3fc);
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }

    .aetheris-prox-main {
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: 0.03em;
      color: #ffffff;
    }

    .aetheris-prox-key {
      display: inline-block;
      padding: 1px 7px;
      margin: 0 3px;
      border-radius: 5px;
      background: rgba(56, 189, 248, 0.2);
      border: 1px solid var(--prox-color, #38bdf8);
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 12px;
      color: #e0f2fe;
    }

    .aetheris-prox-sub {
      font-size: 10.5px;
      color: #94a3b8;
    }

    /* Collapsible Controls Hint Bar */
    .aetheris-controls-bar {
      position: absolute;
      left: 50%;
      bottom: 14px;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      pointer-events: auto;
      max-width: calc(100vw - 32px);
    }

    .aetheris-controls-toggle {
      appearance: none;
      border: 1px solid rgba(125, 211, 252, 0.3);
      background: rgba(15, 23, 42, 0.8);
      color: #7dd3fc;
      border-radius: 999px;
      padding: 2px 8px;
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 10px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }

    .aetheris-controls-toggle:hover {
      background: rgba(30, 41, 59, 0.95);
      color: #ffffff;
    }

    .aetheris-controls-text {
      font-size: 11px;
      color: #cbd5e1;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .aetheris-controls-bar.is-collapsed .aetheris-controls-text {
      display: none;
    }

    @media (max-width: 900px) {
      .aetheris-telemetry {
        width: 220px;
        padding: 10px;
      }
      .aetheris-radar-card {
        width: 192px;
        padding: 10px;
      }
      .aetheris-radar-canvas {
        width: 154px;
        height: 154px;
      }
      .aetheris-controls-text {
        font-size: 10px;
      }
    }
  `;
  document.head.appendChild(style);
}

function fmtSigned(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '+0.00';
  const sign = n >= 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}`;
}

function fmtMetric(value, digits = 3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.000';
  return n.toFixed(digits);
}

export function createHUD(
  hudRoot,
  {
    projects = [],
    onRandomPortal,
    onEnterLab,
    onToggleMap,
    onCycleSky,
    onToggleCamera,
    onPortalToProject,
  } = {}
) {
  injectHUDStyles();

  hudRoot.innerHTML = '';

  const root = document.createElement('div');
  root.className = 'aetheris-hud';

  const portalFlash = document.createElement('div');
  portalFlash.className = 'aetheris-portal-flash';

  const portalToast = document.createElement('div');
  portalToast.className = 'aetheris-portal-toast';

  // 1. Top Observatory Bar
  const topbar = document.createElement('header');
  topbar.className = 'aetheris-topbar aetheris-glass';
  topbar.innerHTML = `
    <div class="aetheris-brand">
      <span class="aetheris-brand-beacon" aria-hidden="true"></span>
      <span class="aetheris-brand-title">
        AETHERIS <span class="aetheris-brand-slash">//</span> OPEN-WORLD PHYSICS OBSERVATORY
      </span>
    </div>
    <div class="aetheris-top-actions">
      <button type="button" class="aetheris-pill-btn" data-hud-btn="sky" title="Cycle Sky Preset (T)">
        <span class="aetheris-key-tag">T</span>
        <span data-hud-sky-label>Sky: Deep Vacuum</span>
      </button>
      <button type="button" class="aetheris-pill-btn" data-hud-btn="camera" title="Toggle Follow / Orbit Camera (C)">
        <span class="aetheris-key-tag">C</span>
        <span data-hud-cam-label>Cam: Follow</span>
      </button>
      <button type="button" class="aetheris-pill-btn" data-hud-btn="map" title="Toggle 3D Topological Map (M)">
        <span class="aetheris-key-tag">M</span>
        <span>Topological Map</span>
      </button>
      <button type="button" class="aetheris-pill-btn aetheris-portal-btn" id="hud-random-portal-btn" data-hud-btn="portal" title="Teleport to a Random Physics Monument">
        <span class="aetheris-portal-spark" aria-hidden="true">&#10022;</span>
        <span>Random Portal</span>
      </button>
    </div>
  `;

  // 2. Left Telemetry Readout
  const telemetryPanel = document.createElement('aside');
  telemetryPanel.className = 'aetheris-telemetry aetheris-glass';
  telemetryPanel.innerHTML = `
    <div class="aetheris-panel-header">
      <span class="aetheris-panel-title">Explorer Telemetry</span>
      <span class="aetheris-state-badge" data-hud-motion-state data-mode="grounded">GROUNDED</span>
    </div>
    <div class="aetheris-coords-grid">
      <div class="aetheris-coord-cell">
        <span class="aetheris-coord-axis">WORLD X</span>
        <span class="aetheris-coord-val" data-hud-x>+0.00</span>
      </div>
      <div class="aetheris-coord-cell">
        <span class="aetheris-coord-axis">ELEV Y</span>
        <span class="aetheris-coord-val" data-hud-y>+0.00</span>
      </div>
      <div class="aetheris-coord-cell">
        <span class="aetheris-coord-axis">WORLD Z</span>
        <span class="aetheris-coord-val" data-hud-z>+0.00</span>
      </div>
    </div>
    <div class="aetheris-metric-list">
      <div class="aetheris-metric-row">
        <span class="aetheris-metric-label">Horizontal Speed |v&#8343;|</span>
        <span class="aetheris-metric-val" data-hud-speed>0.00 u/s</span>
      </div>
      <div class="aetheris-metric-divider">Local Manifold Field</div>
      <div class="aetheris-metric-row">
        <span class="aetheris-metric-label">Terrain Elevation h</span>
        <span class="aetheris-metric-val" data-hud-elev>0.000</span>
      </div>
      <div class="aetheris-metric-row">
        <span class="aetheris-metric-label">Scalar Potential &Phi;</span>
        <span class="aetheris-metric-val" data-hud-pot>0.000</span>
      </div>
      <div class="aetheris-metric-row">
        <span class="aetheris-metric-label">Manifold Curvature &kappa;</span>
        <span class="aetheris-metric-val" data-hud-curv>0.000</span>
      </div>
      <div class="aetheris-metric-row">
        <span class="aetheris-metric-label">Flux Density |J|</span>
        <span class="aetheris-metric-val" data-hud-flux>0.000</span>
      </div>
    </div>
  `;

  // 3. Right Mini-Radar Widget
  const radarCard = document.createElement('aside');
  radarCard.className = 'aetheris-radar-card aetheris-glass';
  radarCard.innerHTML = `
    <div class="aetheris-radar-header">
      <span class="aetheris-panel-title">Monument Radar</span>
      <span class="aetheris-radar-sub" data-hud-nearest>SCANNING</span>
    </div>
    <canvas class="aetheris-radar-canvas" width="184" height="184" title="Click a monument blip to fast-portal or highlight"></canvas>
    <div class="aetheris-radar-legend" data-hud-radar-legend></div>
  `;

  // 4. Bottom-Center Proximity Banner
  const proximityWrap = document.createElement('div');
  proximityWrap.className = 'aetheris-proximity-wrap';
  proximityWrap.innerHTML = `
    <button type="button" class="aetheris-proximity-btn" data-hud-enter-lab>
      <span class="aetheris-prox-domain" data-hud-prox-domain>PHYSICS LAB</span>
      <span class="aetheris-prox-main">
        Press <span class="aetheris-prox-key">E</span> to Enter Lab &mdash; <span data-hud-prox-title>Monument</span>
      </span>
      <span class="aetheris-prox-sub" data-hud-prox-sub>Click banner or press E to launch simulation</span>
    </button>
  `;

  // 5. Collapsible Controls Hint Bar
  const controlsBar = document.createElement('div');
  controlsBar.className = 'aetheris-controls-bar aetheris-glass';
  controlsBar.innerHTML = `
    <button type="button" class="aetheris-controls-toggle" data-hud-controls-toggle title="Show / Hide Controls Hint">[?] Controls</button>
    <span class="aetheris-controls-text">
      WASD Move &middot; Shift Boost &middot; Space Jump/Glide &middot; Drag/Click Look &middot; C Camera &middot; T Sky &middot; M Map &middot; E Enter Lab
    </span>
  `;

  root.appendChild(portalFlash);
  root.appendChild(portalToast);
  root.appendChild(topbar);
  root.appendChild(telemetryPanel);
  root.appendChild(radarCard);
  root.appendChild(proximityWrap);
  root.appendChild(controlsBar);
  hudRoot.appendChild(root);

  // Element references
  const skyLabelEl = topbar.querySelector('[data-hud-sky-label]');
  const camLabelEl = topbar.querySelector('[data-hud-cam-label]');
  const motionStateEl = telemetryPanel.querySelector('[data-hud-motion-state]');
  const xEl = telemetryPanel.querySelector('[data-hud-x]');
  const yEl = telemetryPanel.querySelector('[data-hud-y]');
  const zEl = telemetryPanel.querySelector('[data-hud-z]');
  const speedEl = telemetryPanel.querySelector('[data-hud-speed]');
  const elevEl = telemetryPanel.querySelector('[data-hud-elev]');
  const potEl = telemetryPanel.querySelector('[data-hud-pot]');
  const curvEl = telemetryPanel.querySelector('[data-hud-curv]');
  const fluxEl = telemetryPanel.querySelector('[data-hud-flux]');

  const nearestEl = radarCard.querySelector('[data-hud-nearest]');
  const radarCanvas = radarCard.querySelector('.aetheris-radar-canvas');
  const radarLegendEl = radarCard.querySelector('[data-hud-radar-legend]');
  const radarCtx = radarCanvas.getContext('2d');

  const enterLabBtn = proximityWrap.querySelector('[data-hud-enter-lab]');
  const proxDomainEl = proximityWrap.querySelector('[data-hud-prox-domain]');
  const proxTitleEl = proximityWrap.querySelector('[data-hud-prox-title]');
  const proxSubEl = proximityWrap.querySelector('[data-hud-prox-sub]');
  const controlsToggleBtn = controlsBar.querySelector('[data-hud-controls-toggle]');

  let activeProximityProject = null;
  let highlightedProjectId = null;
  let lastBlipScreenPositions = [];
  let flashTimer = null;
  let toastTimer = null;
  let radarSweepPhase = 0;

  // Build radar legend items for all registered projects
  const legendItems = new Map();
  function rebuildLegend(projectList) {
    radarLegendEl.innerHTML = '';
    legendItems.clear();
    projectList.forEach((proj) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aetheris-radar-item';
      btn.title = `Fast-portal to ${proj.title}`;
      const color = proj.color || '#38bdf8';
      btn.innerHTML = `
        <span class="aetheris-radar-item-left">
          <span class="aetheris-radar-dot" style="background:${color}; box-shadow: 0 0 8px ${color};"></span>
          <span class="aetheris-radar-name">${proj.title}</span>
        </span>
        <span class="aetheris-radar-dist" data-dist>--</span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.currentTarget.blur();
        highlightedProjectId = proj.id;
        legendItems.forEach((entry, id) => {
          entry.btn.classList.toggle('is-selected', id === highlightedProjectId);
        });
        if (typeof onPortalToProject === 'function') {
          onPortalToProject(proj);
        }
      });
      radarLegendEl.appendChild(btn);
      legendItems.set(proj.id, {
        btn,
        distEl: btn.querySelector('[data-dist]'),
        project: proj,
      });
    });
  }

  rebuildLegend(projects);

  // Wire Topbar buttons (blur after click so Space key jumps instead of re-clicking focused buttons)
  topbar.querySelector('[data-hud-btn="sky"]').addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    onCycleSky?.();
  });

  topbar.querySelector('[data-hud-btn="camera"]').addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    onToggleCamera?.();
  });

  topbar.querySelector('[data-hud-btn="map"]').addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    onToggleMap?.();
  });

  topbar.querySelector('[data-hud-btn="portal"]').addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    onRandomPortal?.();
  });

  // Wire Proximity Banner click
  enterLabBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    if (activeProximityProject) {
      onEnterLab?.(activeProximityProject);
    }
  });

  // Wire Collapsible Controls Toggle
  controlsToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    const collapsed = controlsBar.classList.toggle('is-collapsed');
    controlsToggleBtn.textContent = collapsed ? '[?] Show Keys' : '[?] Controls';
  });

  // Wire Radar Canvas Click (click a monument blip to highlight & fast-portal)
  radarCanvas.addEventListener('click', (e) => {
    e.stopPropagation();
    const rect = radarCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const clickX = ((e.clientX - rect.left) / rect.width) * 184;
    const clickY = ((e.clientY - rect.top) / rect.height) * 184;

    let closest = null;
    let bestDist = 18;
    for (const blip of lastBlipScreenPositions) {
      const d = Math.hypot(clickX - blip.sx, clickY - blip.sy);
      if (d < bestDist) {
        bestDist = d;
        closest = blip.project;
      }
    }

    if (closest) {
      highlightedProjectId = closest.id;
      legendItems.forEach((entry, id) => {
        entry.btn.classList.toggle('is-selected', id === highlightedProjectId);
      });
      if (typeof onPortalToProject === 'function') {
        onPortalToProject(closest);
      }
    }
  });

  function triggerPortalFlash(project) {
    const accent = project?.color || '#38bdf8';
    portalToast.style.setProperty('--portal-accent', accent);
    portalToast.textContent = project?.title
      ? `PORTAL LOCK // ${project.title}`
      : 'QUANTUM PORTAL TRANSIT';

    portalFlash.classList.add('is-active');
    portalToast.classList.add('is-visible');

    if (flashTimer) clearTimeout(flashTimer);
    if (toastTimer) clearTimeout(toastTimer);

    flashTimer = setTimeout(() => {
      portalFlash.classList.remove('is-active');
    }, 140);

    toastTimer = setTimeout(() => {
      portalToast.classList.remove('is-visible');
    }, 1650);
  }

  function drawRadar(px, pz, forwardX, forwardZ, nearestId) {
    if (!radarCtx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = 184;
    const targetPx = Math.round(cssSize * dpr);
    if (radarCanvas.width !== targetPx || radarCanvas.height !== targetPx) {
      radarCanvas.width = targetPx;
      radarCanvas.height = targetPx;
    }

    radarCtx.save();
    radarCtx.scale(dpr, dpr);
    radarCtx.clearRect(0, 0, cssSize, cssSize);

    const cx = cssSize * 0.5;
    const cy = cssSize * 0.5;
    const maxR = cssSize * 0.5 - 10;
    const worldRange = 135; // world units mapped to radar radius

    // Rotating player-centric orientation: player forward vector points UP (0, -1) on radar!
    // Let's normalize forward vector (fx, fz); fallback to (0, -1) (-Z north).
    let fx = Number.isFinite(forwardX) ? forwardX : 0;
    let fz = Number.isFinite(forwardZ) ? forwardZ : -1;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 1e-5) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 0;
      fz = -1;
    }
    // Right vector in Three.js XZ plane (where forward=(0,-1) => right=(1,0)): right = (-fz, fx)
    const rx = -fz;
    const rz = fx;

    // Outer boundary & concentric range rings (45u, 90u, 135u)
    const rings = [0.333, 0.667, 1.0];
    rings.forEach((frac, idx) => {
      radarCtx.beginPath();
      radarCtx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
      radarCtx.strokeStyle =
        idx === 2 ? 'rgba(125, 211, 252, 0.36)' : 'rgba(99, 179, 237, 0.16)';
      radarCtx.lineWidth = idx === 2 ? 1.25 : 1;
      radarCtx.stroke();
    });

    // Crosshairs
    radarCtx.beginPath();
    radarCtx.moveTo(cx - maxR, cy);
    radarCtx.lineTo(cx + maxR, cy);
    radarCtx.moveTo(cx, cy - maxR);
    radarCtx.lineTo(cx, cy + maxR);
    radarCtx.strokeStyle = 'rgba(99, 179, 237, 0.12)';
    radarCtx.lineWidth = 1;
    radarCtx.stroke();

    // Forward FOV wedge (pointing straight up in player-aligned radar)
    const fovSpread = Math.PI / 5.5;
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.arc(cx, cy, maxR * 0.92, -Math.PI / 2 - fovSpread, -Math.PI / 2 + fovSpread);
    radarCtx.closePath();
    const wedgeGrad = radarCtx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.92);
    wedgeGrad.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
    wedgeGrad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    radarCtx.fillStyle = wedgeGrad;
    radarCtx.fill();

    // Subtle rotating sweep beam
    radarSweepPhase = (radarSweepPhase + 0.022) % (Math.PI * 2);
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.arc(cx, cy, maxR, radarSweepPhase, radarSweepPhase + 0.32);
    radarCtx.closePath();
    radarCtx.fillStyle = 'rgba(56, 189, 248, 0.06)';
    radarCtx.fill();

    // Rotating cardinal vectors (N = -Z, E = +X, S = +Z, W = -X)
    const cardinals = [
      { label: 'N', wx: 0, wz: -1, color: '#7dd3fc' },
      { label: 'E', wx: 1, wz: 0, color: 'rgba(148, 163, 184, 0.68)' },
      { label: 'S', wx: 0, wz: 1, color: 'rgba(148, 163, 184, 0.68)' },
      { label: 'W', wx: -1, wz: 0, color: 'rgba(148, 163, 184, 0.68)' },
    ];
    radarCtx.font = '700 9px "JetBrains Mono", monospace';
    radarCtx.textAlign = 'center';
    radarCtx.textBaseline = 'middle';
    cardinals.forEach((c) => {
      const localX = c.wx * rx + c.wz * rz;
      const localUp = c.wx * fx + c.wz * fz;
      const lx = cx + localX * (maxR - 9);
      const ly = cy - localUp * (maxR - 9);
      radarCtx.fillStyle = c.color;
      radarCtx.fillText(c.label, lx, ly);
    });

    // Origin (0,0) subtle marker
    {
      const dx0 = -px;
      const dz0 = -pz;
      const ox = (dx0 * rx + dz0 * rz) / worldRange;
      const oy = -(dx0 * fx + dz0 * fz) / worldRange;
      const r0 = Math.hypot(ox, oy);
      if (r0 <= 1) {
        radarCtx.beginPath();
        radarCtx.arc(cx + ox * maxR, cy + oy * maxR, 2.5, 0, Math.PI * 2);
        radarCtx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
        radarCtx.lineWidth = 1;
        radarCtx.stroke();
      }
    }

    // Plot all monuments
    lastBlipScreenPositions = [];
    for (const proj of projects) {
      const mx = Number(proj.coordinates?.x) || 0;
      const mz = Number(proj.coordinates?.z) || 0;
      const dx = mx - px;
      const dz = mz - pz;
      const dist = Math.hypot(dx, dz);

      const legendEntry = legendItems.get(proj.id);
      if (legendEntry) {
        legendEntry.distEl.textContent = `${dist.toFixed(0)}u`;
      }

      const localRight = dx * rx + dz * rz;
      const localFwd = dx * fx + dz * fz;

      let normX = localRight / worldRange;
      let normY = -localFwd / worldRange;
      const normMag = Math.hypot(normX, normY);
      const clamped = normMag > 0.94;
      if (clamped && normMag > 1e-6) {
        normX = (normX / normMag) * 0.94;
        normY = (normY / normMag) * 0.94;
      }

      const sx = cx + normX * maxR;
      const sy = cy + normY * maxR;
      const color = proj.color || '#38bdf8';
      const isFocus = proj.id === nearestId || proj.id === highlightedProjectId;

      lastBlipScreenPositions.push({ sx, sy, project: proj });

      radarCtx.save();
      radarCtx.shadowColor = color;
      radarCtx.shadowBlur = isFocus ? 12 : 7;

      if (clamped) {
        // Directional rim chevron pointing outward toward distant monument
        const ang = Math.atan2(normY, normX);
        radarCtx.translate(sx, sy);
        radarCtx.rotate(ang);
        radarCtx.beginPath();
        radarCtx.moveTo(5, 0);
        radarCtx.lineTo(-3.5, -3.5);
        radarCtx.lineTo(-1.5, 0);
        radarCtx.lineTo(-3.5, 3.5);
        radarCtx.closePath();
        radarCtx.fillStyle = color;
        radarCtx.fill();
      } else {
        // Glowing blip + focus halo
        if (isFocus) {
          radarCtx.beginPath();
          radarCtx.arc(sx, sy, 7.5, 0, Math.PI * 2);
          radarCtx.strokeStyle = color;
          radarCtx.globalAlpha = 0.55;
          radarCtx.lineWidth = 1.3;
          radarCtx.stroke();
          radarCtx.globalAlpha = 1;
        }
        radarCtx.beginPath();
        radarCtx.arc(sx, sy, isFocus ? 4.4 : 3.6, 0, Math.PI * 2);
        radarCtx.fillStyle = color;
        radarCtx.fill();
      }
      radarCtx.restore();
    }

    // Center Explorer Craft Arrow (pointing up = heading)
    radarCtx.save();
    radarCtx.translate(cx, cy);
    radarCtx.shadowColor = '#7dd3fc';
    radarCtx.shadowBlur = 8;
    radarCtx.beginPath();
    radarCtx.moveTo(0, -5.5);
    radarCtx.lineTo(4.2, 4.5);
    radarCtx.lineTo(0, 2.2);
    radarCtx.lineTo(-4.2, 4.5);
    radarCtx.closePath();
    radarCtx.fillStyle = '#f8fafc';
    radarCtx.fill();
    radarCtx.restore();

    radarCtx.restore();
  }

  function update({ playerState = {}, fieldMetrics = {}, proximity = {}, skyPreset } = {}) {
    // 1. Sky Preset label
    const skyName =
      typeof skyPreset === 'string'
        ? skyPreset
        : skyPreset?.name || skyPreset?.label || 'Deep Vacuum';
    skyLabelEl.textContent = `Sky: ${skyName}`;

    // 2. Camera mode label
    const rawCam =
      playerState.cameraMode || playerState.mode || playerState.viewMode || 'follow';
    const camFormatted =
      String(rawCam).charAt(0).toUpperCase() + String(rawCam).slice(1).toLowerCase();
    camLabelEl.textContent = `Cam: ${camFormatted}`;

    // 3. Player coordinates & kinematic state
    const pos = playerState.position || playerState;
    const px = Number(pos?.x ?? playerState.x ?? 0) || 0;
    const py = Number(pos?.y ?? playerState.y ?? 0) || 0;
    const pz = Number(pos?.z ?? playerState.z ?? 0) || 0;

    xEl.textContent = fmtSigned(px, 2);
    yEl.textContent = fmtSigned(py, 2);
    zEl.textContent = fmtSigned(pz, 2);

    let speed = Number(
      playerState.horizontalSpeed ?? playerState.speed ?? 0
    );
    if (!Number.isFinite(speed) && playerState.velocity) {
      speed = Math.hypot(
        Number(playerState.velocity.x) || 0,
        Number(playerState.velocity.z) || 0
      );
    }
    if (!Number.isFinite(speed)) speed = 0;
    speedEl.textContent = `${speed.toFixed(2)} u/s`;

    const isGliding = Boolean(
      playerState.isGliding ?? playerState.gliding ?? playerState.hoverGlide ?? (playerState.state === 'glide')
    );
    const isBoosting = Boolean(
      playerState.isBoosting ?? playerState.boosting ?? playerState.boost ?? (playerState.state === 'boost')
    );
    const isGrounded = Boolean(
      playerState.isGrounded ?? playerState.grounded ?? playerState.onGround ?? true
    );

    if (isGliding) {
      motionStateEl.textContent = 'HOVER-GLIDE';
      motionStateEl.dataset.mode = 'glide';
    } else if (isBoosting) {
      motionStateEl.textContent = 'BOOST';
      motionStateEl.dataset.mode = 'boost';
    } else if (!isGrounded) {
      motionStateEl.textContent = 'AIRBORNE';
      motionStateEl.dataset.mode = 'glide';
    } else {
      motionStateEl.textContent = 'GROUNDED';
      motionStateEl.dataset.mode = 'grounded';
    }

    // 4. Local Manifold Field Metrics
    elevEl.textContent = fmtMetric(fieldMetrics?.elevation, 3);
    potEl.textContent = fmtMetric(fieldMetrics?.scalarPotential, 3);
    curvEl.textContent = fmtMetric(fieldMetrics?.curvature, 4);
    fluxEl.textContent = fmtMetric(fieldMetrics?.fluxDensity, 3);

    // 5. Proximity Banner & Radar
    const nearestProject = proximity?.nearestProject || null;
    const nearestDist = Number(proximity?.nearestDistance);
    const inRange = Boolean(proximity?.inRange && nearestProject);

    if (nearestProject && Number.isFinite(nearestDist)) {
      nearestEl.textContent = `${nearestDist.toFixed(1)}u`;
    } else {
      nearestEl.textContent = 'SCANNING';
    }

    if (inRange) {
      activeProximityProject = nearestProject;
      const accent = nearestProject.color || '#38bdf8';
      proximityWrap.style.setProperty('--prox-color', accent);
      proxDomainEl.textContent = nearestProject.domain || 'PHYSICS LAB';
      proxTitleEl.textContent = nearestProject.title;
      proxSubEl.textContent = Number.isFinite(nearestDist)
        ? `Distance ${nearestDist.toFixed(1)}u · Click or press E to launch simulation`
        : 'Click or press E to launch simulation';
      proximityWrap.classList.add('is-visible');
    } else {
      activeProximityProject = null;
      proximityWrap.classList.remove('is-visible');
    }

    // Derive forward direction vector on XZ plane for radar alignment
    let fx = playerState.forwardX;
    let fz = playerState.forwardZ;
    if (!Number.isFinite(fx) || !Number.isFinite(fz)) {
      const yaw = Number(playerState.yaw ?? playerState.heading ?? 0) || 0;
      fx = -Math.sin(yaw);
      fz = -Math.cos(yaw);
    }
    drawRadar(px, pz, fx, fz, nearestProject?.id || null);
  }

  function setVisible(visible) {
    root.classList.toggle('aetheris-hud--hidden', !visible);
  }

  return {
    update,
    setVisible,
    triggerPortalFlash,
  };
}
