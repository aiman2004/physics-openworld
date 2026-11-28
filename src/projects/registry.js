/**
 * Self-Registering Physics Simulation Registry
 *
 * Uses hoisted `var` and `function` declarations (with lazy initialization and
 * zero top-level variable overwrite) so circular ES module imports between
 * `registry.js` and `src/projects/<slug>.js` NEVER hit a Temporal Dead Zone
 * (`ReferenceError`) regardless of entry order.
 *
 * Headless Node.js safe: zero top-level `'three'` or `'katex'` imports.
 */

var __projectsList;
var __projectsById;

function ensureRegistryStore() {
  if (!__projectsList) {
    __projectsList = [];
    __projectsById = Object.create(null);
  }
}

export function registerProject(project) {
  ensureRegistryStore();
  if (!project || typeof project.id !== 'string' || project.id.trim() === '') {
    throw new Error('registerProject(project) requires a valid non-empty project.id');
  }
  var existingIndex = -1;
  for (var i = 0; i < __projectsList.length; i++) {
    if (__projectsList[i].id === project.id) {
      existingIndex = i;
      break;
    }
  }
  if (existingIndex >= 0) {
    __projectsList[existingIndex] = project;
  } else {
    __projectsList.push(project);
  }
  __projectsById[project.id] = project;
  return project;
}

export function getProjects() {
  ensureRegistryStore();
  return __projectsList.slice();
}

export function getProjectById(id) {
  ensureRegistryStore();
  if (typeof id !== 'string') return null;
  return __projectsById[id] || null;
}

// Import all 6 physics modules so importing `registry.js` guarantees every simulation is registered.
import './lienard-wiechert.js';
import './conical-wavepacket.js';
import './symplectic-lensing.js';
import './chirikov-chaos.js';
import './mhd-turbulence.js';
import './kerr-black-hole.js';

ensureRegistryStore();
export var PROJECTS = __projectsList;
