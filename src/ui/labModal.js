/**
 * src/ui/labModal.js
 * Full-Screen Cosmic Glassmorphism Simulation Lab Overlay for AETHERIS.
 * Ensures synchronous non-zero layout dimensions before invoking project.mountLab(),
 * renders governing equations with KaTeX (window.katex + ESM import('katex') fallback),
 * and cleanly tears down simulation instances on close / Escape.
 */

const LAB_MODAL_STYLE_ID = 'aetheris-lab-modal-styles';

function injectLabModalStyles() {
  if (typeof document === 'undefined' || document.getElementById(LAB_MODAL_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = LAB_MODAL_STYLE_ID;
  style.textContent = `
    .aetheris-lab-overlay {
      position: fixed;
      inset: 0;
      z-index: 120;
      display: none;
      flex-direction: column;
      background:
        radial-gradient(circle at 18% 12%, rgba(56, 189, 248, 0.09) 0%, transparent 46%),
        radial-gradient(circle at 84% 88%, rgba(139, 92, 246, 0.09) 0%, transparent 48%),
        rgba(5, 7, 14, 0.94);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      color: #e6f1ff;
      font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      pointer-events: auto;
      overflow: hidden;
    }

    .aetheris-lab-overlay.is-open {
      display: flex;
    }

    .aetheris-lab-shell {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      max-width: 1680px;
      margin: 0 auto;
      padding: 14px 18px 16px;
      box-sizing: border-box;
      gap: 12px;
      min-height: 0;
    }

    /* Header */
    .aetheris-lab-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 16px;
      border-radius: 14px;
      background: linear-gradient(160deg, rgba(12, 18, 34, 0.86) 0%, rgba(7, 10, 20, 0.92) 100%);
      border: 1px solid rgba(125, 211, 252, 0.22);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
      flex-shrink: 0;
    }

    .aetheris-lab-meta {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-width: 0;
    }

    .aetheris-lab-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .aetheris-lab-domain {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--lab-accent, #38bdf8);
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--lab-accent, #38bdf8);
      box-shadow: 0 0 14px rgba(56, 189, 248, 0.16);
    }

    .aetheris-lab-title {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: #f8fafc;
    }

    .aetheris-lab-summary {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.45;
      color: #94a3b8;
      max-width: 980px;
    }

    .aetheris-lab-exit-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid rgba(248, 113, 113, 0.42);
      background: rgba(30, 18, 28, 0.78);
      color: #fecaca;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      cursor: pointer;
      flex-shrink: 0;
      transition: all 0.16s ease;
    }

    .aetheris-lab-exit-btn:hover {
      background: rgba(127, 29, 29, 0.65);
      border-color: #f87171;
      color: #ffffff;
      box-shadow: 0 0 18px rgba(248, 113, 113, 0.3);
    }

    .aetheris-lab-esc-tag {
      padding: 2px 6px;
      border-radius: 5px;
      background: rgba(248, 113, 113, 0.18);
      border: 1px solid rgba(248, 113, 113, 0.45);
      font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      font-size: 10px;
      font-weight: 700;
      color: #fca5a5;
    }

    /* Governing Equation Strip */
    .aetheris-lab-equations {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 8px 16px;
      border-radius: 12px;
      background: rgba(8, 12, 24, 0.84);
      border: 1px solid rgba(99, 179, 237, 0.18);
      border-left: 3px solid var(--lab-accent, #38bdf8);
      overflow-x: auto;
      flex-shrink: 0;
    }

    .aetheris-lab-eq-label {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      color: #64748b;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .aetheris-lab-eq-math {
      flex: 1 1 auto;
      min-width: 0;
      max-height: 116px;
      color: #f1f5f9;
      font-size: 12.5px;
      overflow-x: auto;
      overflow-y: auto;
    }

    .aetheris-lab-eq-math .katex-display {
      margin: 0.15em 0;
      text-align: left;
    }

    /* Main Split Workspace */
    .aetheris-lab-workspace {
      flex: 1 1 auto;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 360px;
      gap: 14px;
    }

    .aetheris-lab-canvas-stage {
      position: relative;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 360px;
      border-radius: 14px;
      background: #05070e;
      border: 1px solid rgba(99, 179, 237, 0.22);
      box-shadow: inset 0 0 32px rgba(0, 0, 0, 0.72), 0 8px 28px rgba(0, 0, 0, 0.45);
      overflow: hidden;
      display: flex;
      align-items: stretch;
      justify-content: stretch;
    }

    .aetheris-lab-controls-pane {
      height: 100%;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 14px;
      box-sizing: border-box;
      border-radius: 14px;
      background: linear-gradient(165deg, rgba(11, 16, 30, 0.88) 0%, rgba(7, 10, 19, 0.94) 100%);
      border: 1px solid rgba(99, 179, 237, 0.2);
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
      color: #e2e8f0;
      font-size: 12.5px;
    }

    /* Polite default styling for unstyled simulation controls inside controlsContainer */
    .aetheris-lab-controls-pane::-webkit-scrollbar {
      width: 6px;
    }
    .aetheris-lab-controls-pane::-webkit-scrollbar-thumb {
      background: rgba(100, 116, 139, 0.45);
      border-radius: 999px;
    }

    .aetheris-lab-controls-pane button {
      font-family: inherit;
      cursor: pointer;
    }

    .aetheris-lab-controls-pane input[type="range"] {
      accent-color: var(--lab-accent, #38bdf8);
    }

    @media (max-width: 1024px) {
      .aetheris-lab-workspace {
        grid-template-columns: 1fr;
        grid-template-rows: minmax(320px, 1fr) minmax(220px, 38vh);
      }
    }
  `;
  document.head.appendChild(style);
}

export function createLabModal(modalRoot, { onOpen, onClose } = {}) {
  injectLabModalStyles();

  modalRoot.innerHTML = '';

  const overlay = document.createElement('div');
  overlay.className = 'aetheris-lab-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  overlay.innerHTML = `
    <div class="aetheris-lab-shell">
      <header class="aetheris-lab-header">
        <div class="aetheris-lab-meta">
          <div class="aetheris-lab-title-row">
            <span class="aetheris-lab-domain" data-lab-domain>DOMAIN</span>
            <h2 class="aetheris-lab-title" data-lab-title>Simulation Lab</h2>
          </div>
          <p class="aetheris-lab-summary" data-lab-summary></p>
        </div>
        <button type="button" class="aetheris-lab-exit-btn" data-lab-close title="Close Simulation Lab (Escape)">
          <span class="aetheris-lab-esc-tag">ESC</span>
          <span>Return to Observatory</span>
        </button>
      </header>
      <section class="aetheris-lab-equations" aria-label="Governing Equations">
        <span class="aetheris-lab-eq-label">Governing Law</span>
        <div class="aetheris-lab-eq-math" data-lab-equations></div>
      </section>
      <main class="aetheris-lab-workspace">
        <div class="aetheris-lab-canvas-stage" data-lab-canvas-container></div>
        <aside class="aetheris-lab-controls-pane" data-lab-controls-container></aside>
      </main>
    </div>
  `;

  modalRoot.appendChild(overlay);

  const domainEl = overlay.querySelector('[data-lab-domain]');
  const titleEl = overlay.querySelector('[data-lab-title]');
  const summaryEl = overlay.querySelector('[data-lab-summary]');
  const equationsEl = overlay.querySelector('[data-lab-equations]');
  const closeBtn = overlay.querySelector('[data-lab-close]');
  const canvasContainer = overlay.querySelector('[data-lab-canvas-container]');
  const controlsContainer = overlay.querySelector('[data-lab-controls-container]');

  let currentProject = null;
  let activeInstance = null;
  let modalOpen = false;
  let cachedKatex = null;

  function renderLatexString(katexLib, latexInput) {
    equationsEl.innerHTML = '';
    const rawList = Array.isArray(latexInput) ? latexInput : [latexInput || ''];
    rawList.filter(Boolean).forEach((tex) => {
      const block = document.createElement('div');
      equationsEl.appendChild(block);
      katexLib.render(String(tex), block, {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    });
  }

  async function renderProjectEquations(project) {
    const latex = project?.equationsLatex || '';
    if (!latex) {
      equationsEl.textContent = '';
      return;
    }

    const globalKatex = typeof window !== 'undefined' ? window.katex : null;
    if (globalKatex && typeof globalKatex.render === 'function') {
      renderLatexString(globalKatex, latex);
      return;
    }

    if (cachedKatex && typeof cachedKatex.render === 'function') {
      renderLatexString(cachedKatex, latex);
      return;
    }

    // Fallback: ESM import('katex') via importmap if defer script hasn't completed yet
    equationsEl.textContent = Array.isArray(latex) ? latex.join('   ') : String(latex);
    try {
      const mod = await import('katex');
      cachedKatex = mod?.default || mod;
      if (currentProject === project && cachedKatex && typeof cachedKatex.render === 'function') {
        renderLatexString(cachedKatex, latex);
      }
    } catch (_) {
      // Leave clean plaintext TeX fallback in place
    }
  }

  function destroyActiveSimulation() {
    if (activeInstance) {
      try {
        activeInstance.destroy?.();
      } catch (err) {
        console.warn('[AETHERIS] Error destroying simulation instance:', err);
      }
      activeInstance = null;
    }
    canvasContainer.innerHTML = '';
    controlsContainer.innerHTML = '';
  }

  function open(project) {
    if (!project) return;

    // Tear down any previously open lab cleanly first
    destroyActiveSimulation();

    currentProject = project;
    modalOpen = true;

    const accent = project.color || '#38bdf8';
    overlay.style.setProperty('--lab-accent', accent);
    domainEl.textContent = project.domain || 'PHYSICS SIMULATION';
    titleEl.textContent = project.title || project.id || 'Simulation Lab';
    summaryEl.textContent = project.summary || '';

    // Release pointer lock if active so mouse works inside the lab immediately
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch (_) {}
    }

    // Notify host BEFORE mount so world controls pause immediately
    onOpen?.(project);

    // CRITICAL: Force modalRoot and overlay visible & laid out with non-zero clientWidth/clientHeight
    // BEFORE invoking project.mountLab(canvasContainer, controlsContainer)!
    modalRoot.style.display = 'block';
    modalRoot.style.visibility = 'visible';
    modalRoot.style.opacity = '1';
    modalRoot.style.pointerEvents = 'auto';
    modalRoot.classList.add('is-open', 'active');
    overlay.classList.add('is-open');

    // Synchronous layout flush so canvasContainer.clientWidth & clientHeight are concrete
    void overlay.offsetWidth;
    void canvasContainer.getBoundingClientRect();

    renderProjectEquations(project);

    if (typeof project.mountLab === 'function') {
      activeInstance = project.mountLab(canvasContainer, controlsContainer) || null;
    }

    // Fire a post-mount resize tick in case simulation listens to window resize
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (modalOpen && currentProject === project) {
          window.dispatchEvent(new Event('resize'));
        }
      });
    }
  }

  function close() {
    if (!modalOpen) return;

    const closedProject = currentProject;
    modalOpen = false;
    currentProject = null;

    destroyActiveSimulation();

    overlay.classList.remove('is-open');
    modalRoot.classList.remove('is-open', 'active');
    modalRoot.style.display = 'none';
    modalRoot.style.pointerEvents = 'none';

    onClose?.(closedProject);
  }

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.blur();
    close();
  });

  // Global Escape handler (capture phase so Escape closes the lab cleanly without side effects)
  window.addEventListener(
    'keydown',
    (e) => {
      if (modalOpen && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    true
  );

  // Ensure modalRoot starts non-blocking until opened
  modalRoot.style.display = 'none';
  modalRoot.style.pointerEvents = 'none';

  return {
    open,
    close,
    isOpen: () => modalOpen,
    getCurrentProject: () => currentProject,
  };
}
