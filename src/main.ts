import './styles.css';
import { evaluateComboFit, evaluateProductFit } from './core/fitEngine';
import { SPACE_PRESETS } from './core/presets';
import {
  ALLOWANCE_PRESETS,
  formatDimension,
  formatInputValue,
  getDefaultAllowance,
  makeMeasurement,
  mmOf,
} from './core/units';
import {
  downloadStateJson,
  hasSavedState,
  loadState,
  parseStateJsonFile,
  saveState,
} from './storage/localStore';
import type {
  AppState,
  DisplayUnit,
  MountType,
  PaperSize,
  PlacementZone,
  ProductFitResult,
  ProductSpec,
  ProductType,
  SpaceSpec,
  VerdictCode,
} from './types/schema';
import { exportDiagramPng, renderDiagramSvg } from './ui/diagramSvg';
import { HELP_TOPICS, renderHelpButton, type HelpTopicId } from './ui/measureHelp';
import { renderPrintCard } from './ui/printCard';
import { icon } from './ui/icons';
import { FEATURES } from './config';
import { countSectionIssues, validateStateFields, type FieldErrorMap } from './ui/validation';

let state: AppState = loadState();
let showOnboarding = !hasSavedState();
let diagramMode: 'selected' | 'combo' = 'combo';
let storageWarning = false;
let highlightedObstacleId: string | null = null;
let mobileMenuOpen = false;
let diagramModalOpen = false;
let previousSpaceBackup: SpaceSpec | null = null;

const collapsedSections: Record<'space' | 'obstacles' | 'products', boolean> = {
  space: false,
  obstacles: false,
  products: false,
};

const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  bin: 'Bin or basket',
  lazy_susan: 'Turntable (round)',
  stackable_drawer: 'Stacking drawer',
  expandable_shelf: 'Expandable shelf',
  multi_tier_shelf: 'Shelf with tiers',
  l_shaped: 'L-shaped shelf',
};

const VERDICT_ICON: Record<VerdictCode, string> = {
  LIKELY_FIT: icon('check', 15),
  TIGHT_FIT: icon('alert', 15),
  WONT_FIT: icon('x', 15),
  NEED_MORE_INFO: icon('help', 15),
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseNum(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isNaN(n) ? null : n;
}

function updatePagePrintRule(paper: PaperSize): void {
  let styleEl = document.getElementById('dynamic-page-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'dynamic-page-style';
    document.head.appendChild(styleEl);
  }
  const size = paper === 'a4' ? 'A4 portrait' : 'letter portrait';
  styleEl.textContent = `@media print { @page { size: ${size}; margin: 10mm; } }`;
}

function isSpaceModified(space: SpaceSpec): boolean {
  const factory = SPACE_PRESETS[space.id];
  if (!factory) return true;
  return JSON.stringify(space) !== JSON.stringify(factory());
}

function computeAllResults() {
  const allowanceMm =
    mmOf(state.allowance) ?? getDefaultAllowance(state.displayUnit).mm!;
  const results: Record<string, ProductFitResult> = {};
  for (const prod of state.products) {
    results[prod.id] = evaluateProductFit(
      state.space,
      prod,
      allowanceMm,
      state.displayUnit
    );
  }
  const combo = evaluateComboFit(
    state.space,
    state.products,
    results,
    allowanceMm,
    state.displayUnit
  );
  const errors = validateStateFields(state);
  return { results, combo, errors };
}

function persist(): void {
  const ok = saveState(state);
  if (storageWarning !== !ok) {
    storageWarning = !ok;
    renderStorageBanner();
  }
}

/* ---------- Toast Notifications (replaces alert(), supports Undo) ---------- */
function showToast(
  message: string,
  opts: { isError?: boolean; undoAction?: () => void; durationMs?: number } = {}
): void {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;

  const toast = document.createElement('div');
  toast.className = opts.isError ? 'toast toast-error' : 'toast';
  toast.setAttribute('role', opts.isError ? 'alert' : 'status');

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  if (opts.undoAction) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo-btn';
    undoBtn.textContent = 'Undo';
    undoBtn.addEventListener('click', () => {
      opts.undoAction?.();
      toast.remove();
    });
    toast.appendChild(undoBtn);
  }

  stack.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, opts.durationMs ?? 4000);
}

/* ---------- Reusable Input Field with Inline Unit Suffix & Error Slot ---------- */
function renderUnitField(opts: {
  label: string;
  value: string;
  unit: string;
  errorKey: string;
  errors: FieldErrorMap;
  attrs: string;
  step?: string;
  helpTopic?: HelpTopicId;
}): string {
  const err = opts.errors[opts.errorKey];
  const invalidClass = err ? 'input-invalid' : '';
  const helpHtml = opts.helpTopic ? renderHelpButton(opts.helpTopic, opts.label) : '';
  return `
    <div class="field">
      <label class="field-label">${esc(opts.label)}${helpHtml}</label>
      <div class="input-unit-wrap">
        <input type="number" inputmode="decimal" step="${opts.step ?? '0.25'}"
          class="${invalidClass}" data-err-key="${esc(opts.errorKey)}" ${opts.attrs} value="${esc(opts.value)}">
        <span class="input-unit-suffix">${esc(opts.unit)}</span>
      </div>
      <span class="field-error" data-err-msg="${esc(opts.errorKey)}" role="alert">${err ? esc(err) : ''}</span>
    </div>
  `;
}

/* ---------- Initial Shell Mount (called ONCE) ---------- */
function mountShell(): void {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <header class="topbar" id="topbar-slot"></header>
    <div class="onboarding-wrap" id="onboarding-slot"></div>

    <main class="main-grid">
      <div class="form-col">
        <section class="section-card" id="section-space"></section>
        <section class="section-card" id="section-obstacles"></section>
        <section class="section-card" id="section-products"></section>
        <div id="storage-slot"></div>
      </div>

      <aside class="preview-col" aria-label="Live fit results and diagram">
        <div id="combo-slot" aria-live="polite"></div>

        <div class="card">
          <div class="preview-head">
            <h2 class="preview-title">Your cabinet, to scale</h2>
            <div class="segmented" role="group" aria-label="Diagram view mode" id="dmode-slot"></div>
          </div>

          <div class="diagram-wrap" id="diagram-slot"></div>

          <div class="preview-actions">
            <div class="preview-actions-group">
              <button type="button" class="btn" data-action="export-png">${icon('image')} Save as image</button>
              <select class="select-control" id="paper-select-desktop" data-action="paper-size" aria-label="Print paper size">
                <option value="letter">US Letter</option>
                <option value="a4">A4</option>
              </select>
            </div>
            <button type="button" class="btn btn-primary" data-action="print-card">${icon('print')} Print shopping list</button>
          </div>

          <div class="disclaimer-box">
            <strong>This is an estimate.</strong> It treats everything as boxes, so curved sink bowls, bendy pipes and doors that don’t open all the way aren’t counted. If it says tight, measure again.
          </div>
        </div>
      </aside>
    </main>

    <div class="mobile-bottom-bar" id="mobile-bottom-bar" aria-live="polite"></div>

    <div class="diagram-modal" id="diagram-modal" hidden role="dialog" aria-modal="true" aria-label="Full-screen fit diagram">
      <div class="diagram-modal-card">
        <div class="diagram-modal-head">
          <h2 class="preview-title">Your cabinet, to scale</h2>
          <button type="button" class="btn btn-sm" data-action="close-diagram-modal" aria-label="Close diagram">Close</button>
        </div>
        <div class="diagram-wrap" id="modal-diagram-slot"></div>
        <div class="preview-actions">
          <button type="button" class="btn" data-action="export-png">${icon('image')} Save image</button>
          <button type="button" class="btn btn-primary" data-action="print-card">Print list</button>
        </div>
      </div>
    </div>

    <div class="help-popover" id="help-popover" hidden role="dialog" aria-label="Measurement guide"></div>
    <div class="toast-stack" id="toast-stack" aria-live="polite"></div>
    <input type="file" id="file-load-json" accept="application/json" hidden />
  `;

  attachDelegatedEvents(app);
  renderAllSections();
}

function renderAllSections(): void {
  renderToolbar();
  renderOnboarding();
  renderSpaceSection();
  renderObstaclesSection();
  renderProductsSection();
  renderStorageBanner();
  renderResultsAndDiagram();
}

/* ---------- Scoped Region Renderers ---------- */
function renderToolbar(): void {
  const slot = document.getElementById('topbar-slot');
  if (!slot) return;

  const u = state.displayUnit;
  const allowancePresets = ALLOWANCE_PRESETS[u];
  const currentAllowMm = mmOf(state.allowance) ?? allowancePresets[1]!.mm;

  const presetOptions = Object.entries(SPACE_PRESETS)
    .map(
      ([key, fn]) =>
        `<option value="${key}" ${state.space.id === key ? 'selected' : ''}>${esc(fn().name)}</option>`
    )
    .join('');

  const allowButtons = allowancePresets
    .map((p) => {
      const active = Math.abs(currentAllowMm - p.mm) < 0.2;
      const shortLabel = u === 'in' ? `${p.value}"` : `${p.value} cm`;
      return `<button type="button" data-action="set-allow" data-allow="${p.id}" aria-pressed="${active}">${esc(shortLabel)}</button>`;
    })
    .join('');

  slot.innerHTML = `
    <div class="topbar-inner">
      <div>
        <h1 class="brand-title">Small Space Fit Kit</h1>
        <p class="brand-sub">Check it fits before you buy it.</p>
      </div>

      <div class="toolbar">
        <div class="toolbar-desktop">
          <select class="select-control" data-action="change-preset" aria-label="Choose space preset">${presetOptions}</select>

          <span class="toolbar-label">Wiggle room</span>
          <div class="segmented" role="group" aria-label="Wiggle room">${allowButtons}</div>

          <button type="button" class="btn" data-action="save-json">Save my measurements</button>
          <button type="button" class="btn" data-action="load-json">Open a saved file</button>
        </div>

        <div class="segmented" role="group" aria-label="Display units">
          <button type="button" data-action="set-unit" data-unit="in" aria-pressed="${u === 'in'}">in</button>
          <button type="button" data-action="set-unit" data-unit="cm" aria-pressed="${u === 'cm'}">cm</button>
        </div>

        <div class="mobile-menu-wrap">
          <button type="button" class="btn" data-action="toggle-mobile-menu" aria-expanded="${mobileMenuOpen}" aria-label="More options">${icon('dots', 18)}</button>
          <div class="mobile-menu-pop" id="mobile-menu-pop" ${mobileMenuOpen ? '' : 'hidden'}>
            <div class="mobile-menu-group">
              <span class="mobile-menu-label">Start from</span>
              <select class="select-control" data-action="change-preset" aria-label="Choose space preset">${presetOptions}</select>
            </div>
            <div class="mobile-menu-group">
              <span class="mobile-menu-label">Wiggle room</span>
              <div class="segmented" role="group" aria-label="Wiggle room">${allowButtons}</div>
            </div>
            <div class="mobile-menu-group">
              <span class="mobile-menu-label">Paper size</span>
              <select class="select-control" data-action="paper-size" aria-label="Print paper size">
                <option value="letter" ${state.paperSize === 'letter' ? 'selected' : ''}>US Letter</option>
                <option value="a4" ${state.paperSize === 'a4' ? 'selected' : ''}>A4</option>
              </select>
            </div>
            <div class="mobile-menu-actions">
              <button type="button" class="btn" data-action="save-json">Save my measurements</button>
              <button type="button" class="btn" data-action="load-json">Open a saved file</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const paperDesk = document.getElementById('paper-select-desktop') as HTMLSelectElement | null;
  if (paperDesk) paperDesk.value = state.paperSize;
}

function renderOnboarding(): void {
  const slot = document.getElementById('onboarding-slot');
  if (!slot) return;
  if (!showOnboarding) {
    slot.innerHTML = '';
    return;
  }
  slot.innerHTML = `
    <div class="onboarding-banner">
      <div class="onboarding-steps">
        <span class="step-chip"><span class="step-num">1</span> Measure your cabinet</span>
        <span class="step-arrow">${icon('arrowRight', 14)}</span>
        <span class="step-chip"><span class="step-num">2</span> Add what you want to buy</span>
        <span class="step-arrow">${icon('arrowRight', 14)}</span>
        <span class="step-chip"><span class="step-num">3</span> See what fits</span>
      </div>
      <div class="onboarding-actions">
        <button type="button" class="btn" data-action="try-demo">Show me an example</button>
        <button type="button" class="btn" data-action="dismiss-onboarding">Measure my own</button>
      </div>
    </div>
  `;
}

function renderSpaceSection(): void {
  const slot = document.getElementById('section-space');
  if (!slot) return;

  const u = state.displayUnit;
  const op = state.space.openings[0]!;
  const errors = validateStateFields(state);
  const issueCount =
    countSectionIssues(errors, 'interior.') + countSectionIssues(errors, 'opening.');
  const collapsed = collapsedSections.space;

  const badgeClass = issueCount === 0 ? 'ok' : 'warn';
  const badgeText =
    issueCount === 0
      ? 'Done'
      : `${issueCount} to fill in`;

  slot.innerHTML = `
    <button type="button" class="section-toggle" data-action="toggle-section" data-section="space" aria-expanded="${!collapsed}">
      <span class="section-title-group">
        <span class="section-num">1</span>
        <h2 class="section-heading">Your cabinet</h2>
      </span>
      <span class="section-meta">
        <span class="section-badge ${badgeClass}" id="badge-space">${badgeText}</span>
        <span class="section-chevron" aria-hidden="true">${collapsed ? icon('chevronRight') : icon('chevronDown')}</span>
      </span>
    </button>

    <div class="section-body" ${collapsed ? 'hidden' : ''}>
      <div class="sub-heading">Inside the cabinet</div>
      <div class="field-grid-3">
        ${renderUnitField({ label: 'Width', value: formatInputValue(state.space.interior.w, u), unit: u, errorKey: 'interior.w', errors, attrs: 'data-space="interior.w"' })}
        ${renderUnitField({ label: 'Depth', value: formatInputValue(state.space.interior.d, u), unit: u, errorKey: 'interior.d', errors, attrs: 'data-space="interior.d"' })}
        ${renderUnitField({ label: 'Height', value: formatInputValue(state.space.interior.h, u), unit: u, errorKey: 'interior.h', errors, attrs: 'data-space="interior.h"' })}
      </div>

      <div class="sub-heading">The door opening ${renderHelpButton('opening', 'the door opening')}</div>
      <div class="field-grid-2">
        <div class="field">
          <label class="field-label">Doors</label>
          <select data-action="door-type">
            <option value="none" ${op.doorType === 'none' ? 'selected' : ''}>No door</option>
            <option value="single" ${op.doorType === 'single' ? 'selected' : ''}>One door</option>
            <option value="double" ${op.doorType === 'double' ? 'selected' : ''}>Two doors</option>
          </select>
        </div>
        ${renderUnitField({ label: 'Door sticks in by', value: formatInputValue(op.doorIntrusion, u), unit: u, errorKey: 'opening.doorIntrusion', errors, attrs: 'data-opening="doorIntrusion"', helpTopic: 'doorIntrusion' })}
        ${renderUnitField({ label: 'Opening width', value: formatInputValue(op.openingW, u), unit: u, errorKey: 'opening.openingW', errors, attrs: 'data-opening="openingW"' })}
        ${renderUnitField({ label: 'Opening height', value: formatInputValue(op.openingH, u), unit: u, errorKey: 'opening.openingH', errors, attrs: 'data-opening="openingH"' })}
        ${renderUnitField({ label: 'Left hinge sticks out', value: formatInputValue(op.hingeLeft, u), unit: u, errorKey: 'opening.hingeLeft', errors, attrs: 'data-opening="hingeLeft"', helpTopic: 'hingeDepth' })}
        ${renderUnitField({ label: 'Right hinge sticks out', value: formatInputValue(op.hingeRight, u), unit: u, errorKey: 'opening.hingeRight', errors, attrs: 'data-opening="hingeRight"' })}
      </div>

      <label class="check-row">
        <input type="checkbox" data-action="toggle-center-stile" ${op.hasCenterStile ? 'checked' : ''} />
        There’s a post between the two doors
      </label>
      ${
        op.hasCenterStile
          ? `<div class="field-grid-2 mt-2">${renderUnitField({ label: 'Middle post width', value: formatInputValue(op.stileW, u), unit: u, errorKey: 'opening.stileW', errors, attrs: 'data-opening="stileW"' })}</div>`
          : ''
      }

      <label class="check-row">
        <input type="checkbox" data-action="toggle-no-drill" ${state.space.noDrillOnly ? 'checked' : ''} />
        <strong>I rent</strong> — skip anything that needs drilling
      </label>
    </div>
  `;
}

function renderObstaclesSection(): void {
  const slot = document.getElementById('section-obstacles');
  if (!slot) return;

  const u = state.displayUnit;
  const errors = validateStateFields(state);
  const obsCount = state.space.obstacles.length;
  const issueCount = countSectionIssues(errors, 'obs.');
  const collapsed = collapsedSections.obstacles;

  const confirmedNone = obsCount === 0 && !!state.space.noObstaclesConfirmed;
  const badgeClass = issueCount > 0 || (obsCount === 0 && !confirmedNone) ? 'warn' : 'ok';
  const badgeText =
    issueCount > 0
      ? `${issueCount} ${issueCount === 1 ? 'to fill in' : 'to fill in'}`
      : obsCount === 0
        ? confirmedNone
          ? 'Nothing in the way'
          : 'Not checked yet'
        : `${obsCount} added`;

  const emptyStateHtml = `
    <div class="obs-empty-grid">
      <button type="button" class="obs-empty-btn" data-action="add-pipe">
        ${icon('pipe', 22)}
        <span class="obs-empty-title">+ Pipe</span>
        <span class="obs-empty-desc">The curved drain</span>
      </button>
      <button type="button" class="obs-empty-btn" data-action="add-disposal">
        ${icon('disposal', 22)}
        <span class="obs-empty-title">+ Disposal</span>
        <span class="obs-empty-desc">Box under the drain</span>
      </button>
      <button type="button" class="obs-empty-btn" data-action="add-valve">
        ${icon('valve', 22)}
        <span class="obs-empty-title">+ Valve</span>
        <span class="obs-empty-desc">Keep it reachable</span>
      </button>
    </div>
  `;

  const listHtml = state.space.obstacles
    .map((obs, idx) => {
      if (obs.kind === 'pipe') {
        return `
          <div class="obstacle-item" data-obs-id="${esc(obs.id)}">
            <div class="obstacle-head">
              <span>Pipe: ${esc(obs.label)}</span>
              <button type="button" class="btn btn-sm btn-ghost" data-action="remove-obs" data-obs-idx="${idx}" aria-label="Remove pipe: ${esc(obs.label)}">Remove</button>
            </div>
            <div class="field-grid-2">
              ${renderUnitField({ label: 'From left wall', value: formatInputValue(obs.xFromLeft, u), unit: u, errorKey: `obs.${idx}.xFromLeft`, errors, attrs: `data-obs="${idx}" data-key="xFromLeft"` })}
              ${renderUnitField({ label: 'From back wall', value: formatInputValue(obs.yFromBack, u), unit: u, errorKey: `obs.${idx}.yFromBack`, errors, attrs: `data-obs="${idx}" data-key="yFromBack"` })}
              ${renderUnitField({ label: 'Pipe thickness', value: formatInputValue(obs.diameter, u), unit: u, errorKey: `obs.${idx}.diameter`, errors, attrs: `data-obs="${idx}" data-key="diameter"` })}
              ${renderUnitField({ label: 'Lowest point, from floor', value: formatInputValue(obs.lowestH, u), unit: u, errorKey: `obs.${idx}.lowestH`, errors, attrs: `data-obs="${idx}" data-key="lowestH"`, helpTopic: 'pipeLowestH' })}
            </div>
          </div>`;
      }
      if (obs.kind === 'disposal') {
        return `
          <div class="obstacle-item" data-obs-id="${esc(obs.id)}">
            <div class="obstacle-head">
              <span>Garbage disposal</span>
              <button type="button" class="btn btn-sm btn-ghost" data-action="remove-obs" data-obs-idx="${idx}" aria-label="Remove garbage disposal">Remove</button>
            </div>
            <div class="field-grid-2">
              ${renderUnitField({ label: 'From left wall', value: formatInputValue(obs.xFromLeft, u), unit: u, errorKey: `obs.${idx}.xFromLeft`, errors, attrs: `data-obs="${idx}" data-key="xFromLeft"` })}
              ${renderUnitField({ label: 'From back wall', value: formatInputValue(obs.yFromBack, u), unit: u, errorKey: `obs.${idx}.yFromBack`, errors, attrs: `data-obs="${idx}" data-key="yFromBack"` })}
              ${renderUnitField({ label: 'Width', value: formatInputValue(obs.width, u), unit: u, errorKey: `obs.${idx}.width`, errors, attrs: `data-obs="${idx}" data-key="width"` })}
              ${renderUnitField({ label: 'Depth', value: formatInputValue(obs.depth, u), unit: u, errorKey: `obs.${idx}.depth`, errors, attrs: `data-obs="${idx}" data-key="depth"` })}
              ${renderUnitField({ label: 'Bottom, from floor', value: formatInputValue(obs.bottomH, u), unit: u, errorKey: `obs.${idx}.bottomH`, errors, attrs: `data-obs="${idx}" data-key="bottomH"` })}
            </div>
          </div>`;
      }
      return `
        <div class="obstacle-item" data-obs-id="${esc(obs.id)}">
          <div class="obstacle-head">
            <span>Water shutoff</span>
            <button type="button" class="btn btn-sm btn-ghost" data-action="remove-obs" data-obs-idx="${idx}" aria-label="Remove shutoff valve">Remove</button>
          </div>
          <div class="field-grid-2">
            ${renderUnitField({ label: 'From left wall', value: formatInputValue(obs.x, u), unit: u, errorKey: `obs.${idx}.x`, errors, attrs: `data-obs="${idx}" data-key="x"` })}
            ${renderUnitField({ label: 'From back wall', value: formatInputValue(obs.y, u), unit: u, errorKey: `obs.${idx}.y`, errors, attrs: `data-obs="${idx}" data-key="y"` })}
            ${renderUnitField({ label: 'Height', value: formatInputValue(obs.h, u), unit: u, errorKey: `obs.${idx}.h`, errors, attrs: `data-obs="${idx}" data-key="h"` })}
            ${renderUnitField({ label: 'Room for your hand', value: formatInputValue(obs.r, u), unit: u, errorKey: `obs.${idx}.r`, errors, attrs: `data-obs="${idx}" data-key="r"`, helpTopic: 'valveRadius' })}
          </div>
        </div>`;
    })
    .join('');

  slot.innerHTML = `
    <button type="button" class="section-toggle" data-action="toggle-section" data-section="obstacles" aria-expanded="${!collapsed}">
      <span class="section-title-group">
        <span class="section-num">2</span>
        <h2 class="section-heading">What’s in the way</h2>
      </span>
      <span class="section-meta">
        <span class="section-badge ${badgeClass}" id="badge-obstacles">${badgeText}</span>
        <span class="section-chevron" aria-hidden="true">${collapsed ? icon('chevronRight') : icon('chevronDown')}</span>
      </span>
    </button>

    <div class="section-body" ${collapsed ? 'hidden' : ''}>
      ${
        obsCount === 0
          ? `${emptyStateHtml}
            <label class="check-row confirm-none">
              <input type="checkbox" data-action="toggle-no-obstacles" ${confirmedNone ? 'checked' : ''} />
              <span><strong>Nothing in the way</strong> — I looked, there are no pipes, disposal or valves</span>
            </label>`
          : `
            <div class="obs-add-bar">
              <button type="button" class="btn btn-sm" data-action="add-pipe">+ Pipe</button>
              <button type="button" class="btn btn-sm" data-action="add-disposal">+ Disposal</button>
              <button type="button" class="btn btn-sm" data-action="add-valve">+ Valve</button>
            </div>
            ${listHtml}
          `
      }
    </div>
  `;
}

function renderProductsSection(): void {
  const slot = document.getElementById('section-products');
  if (!slot) return;

  const { results, errors } = computeAllResults();
  const issueCount =
    countSectionIssues(errors, 'prod.') + state.products.filter((p) => p.sizeSource !== 'assembled').length;
  const collapsed = collapsedSections.products;
  const badgeClass = issueCount === 0 ? 'ok' : 'warn';
  const badgeText =
    issueCount === 0
      ? `${state.products.length} items`
      : `${issueCount} to fill in`;

  slot.innerHTML = `
    <button type="button" class="section-toggle" data-action="toggle-section" data-section="products" aria-expanded="${!collapsed}">
      <span class="section-title-group">
        <span class="section-num">3</span>
        <h2 class="section-heading">What you’re thinking of buying</h2>
      </span>
      <span class="section-meta">
        <span class="section-badge ${badgeClass}" id="badge-products">${badgeText}</span>
        <span class="section-chevron" aria-hidden="true">${collapsed ? icon('chevronRight') : icon('chevronDown')}</span>
      </span>
    </button>

    <div class="section-body" ${collapsed ? 'hidden' : ''}>
      <div class="products-stack">
        ${state.products.map((p) => renderProductCard(p, results[p.id]!, errors)).join('')}
      </div>
    </div>
  `;
}

function renderProductCard(
  prod: ProductSpec,
  res: ProductFitResult,
  errors: FieldErrorMap
): string {
  const u = state.displayUnit;
  const isSelected = prod.id === state.selectedProductId;

  const typeOptions = (Object.keys(PRODUCT_TYPE_LABELS) as ProductType[])
    .map(
      (t) =>
        `<option value="${t}" ${prod.productType === t ? 'selected' : ''}>${PRODUCT_TYPE_LABELS[t]}</option>`
    )
    .join('');

  const dimFields =
    prod.productType === 'lazy_susan'
      ? `<div class="field-grid-2">
          ${renderUnitField({ label: 'Diameter', value: formatInputValue(prod.w, u), unit: u, errorKey: `prod.${prod.id}.w`, errors, attrs: `data-prod="${prod.id}" data-pkey="w"`, step: '0.1' })}
          ${renderUnitField({ label: 'Height', value: formatInputValue(prod.h, u), unit: u, errorKey: `prod.${prod.id}.h`, errors, attrs: `data-prod="${prod.id}" data-pkey="h"`, step: '0.1' })}
        </div>`
      : prod.productType === 'expandable_shelf'
        ? `<div class="field-grid-2">
            ${renderUnitField({ label: 'Narrowest', value: formatInputValue(prod.wMin, u), unit: u, errorKey: `prod.${prod.id}.wMin`, errors, attrs: `data-prod="${prod.id}" data-pkey="wMin"`, step: '0.1' })}
            ${renderUnitField({ label: 'Widest', value: formatInputValue(prod.wMax, u), unit: u, errorKey: `prod.${prod.id}.wMax`, errors, attrs: `data-prod="${prod.id}" data-pkey="wMax"`, step: '0.1' })}
            ${renderUnitField({ label: 'Depth', value: formatInputValue(prod.d, u), unit: u, errorKey: `prod.${prod.id}.d`, errors, attrs: `data-prod="${prod.id}" data-pkey="d"`, step: '0.1' })}
            ${renderUnitField({ label: 'Height (built)', value: formatInputValue(prod.h, u), unit: u, errorKey: `prod.${prod.id}.h`, errors, attrs: `data-prod="${prod.id}" data-pkey="h"`, step: '0.1' })}
          </div>`
        : `<div class="field-grid-3">
            ${renderUnitField({ label: 'Width', value: formatInputValue(prod.w, u), unit: u, errorKey: `prod.${prod.id}.w`, errors, attrs: `data-prod="${prod.id}" data-pkey="w"`, step: '0.1' })}
            ${renderUnitField({ label: 'Depth', value: formatInputValue(prod.d, u), unit: u, errorKey: `prod.${prod.id}.d`, errors, attrs: `data-prod="${prod.id}" data-pkey="d"`, step: '0.1' })}
            ${renderUnitField({ label: 'Height', value: formatInputValue(prod.h, u), unit: u, errorKey: `prod.${prod.id}.h`, errors, attrs: `data-prod="${prod.id}" data-pkey="h"`, step: '0.1' })}
          </div>`;

  const lShapeFields =
    prod.productType === 'l_shaped'
      ? `<div class="field-grid-3">
          ${renderUnitField({ label: 'Top shelf width', value: formatInputValue(prod.topTierW, u), unit: u, errorKey: `prod.${prod.id}.topTierW`, errors, attrs: `data-prod="${prod.id}" data-pkey="topTierW"`, step: '0.1' })}
          ${renderUnitField({ label: 'Top shelf starts at', value: formatInputValue(prod.tierSplitH, u), unit: u, errorKey: `prod.${prod.id}.tierSplitH`, errors, attrs: `data-prod="${prod.id}" data-pkey="tierSplitH"`, step: '0.1', helpTopic: 'tierSplitH' })}
          <div class="field">
            <label class="field-label">Taller side</label>
            <select data-prod="${prod.id}" data-pselect="topTierX">
              <option value="left" ${prod.topTierX !== 'right' ? 'selected' : ''}>Left</option>
              <option value="right" ${prod.topTierX === 'right' ? 'selected' : ''}>Right</option>
            </select>
          </div>
        </div>`
      : '';

  return `
    <div class="prod-card ${isSelected ? 'selected' : ''}" data-card-id="${prod.id}">
      <div class="prod-head">
        <span class="prod-tag">${prod.id === 'prod_a' ? 'A' : prod.id === 'prod_b' ? 'B' : 'C'}</span>
        <input type="text" class="prod-name-input" data-prod="${prod.id}" data-ptext="name" value="${esc(prod.name)}" aria-label="Item name" />
        <button type="button" class="btn btn-sm" data-action="focus-prod" data-prod-id="${prod.id}" aria-pressed="${isSelected}">${isSelected ? 'Showing' : 'Show'}</button>
      </div>

      <div class="field-grid-2">
        <div class="field">
          <label class="field-label">What kind</label>
          <select data-prod="${prod.id}" data-pselect="productType">${typeOptions}</select>
        </div>
        <div class="field">
          <label class="field-label">Price</label>
          <input type="number" inputmode="decimal" step="0.01" data-prod="${prod.id}" data-pnum="price" value="${prod.price ?? ''}" />
        </div>
      </div>

      ${dimFields}
      ${lShapeFields}

      <div class="field">
        <label class="field-label">These sizes are…</label>
        <select data-prod="${prod.id}" data-pselect="sizeSource" class="${prod.sizeSource === 'assembled' ? '' : 'input-invalid'}">
          <option value="" ${!prod.sizeSource ? 'selected' : ''} disabled>Choose one</option>
          <option value="assembled" ${prod.sizeSource === 'assembled' ? 'selected' : ''}>The built (assembled) size</option>
          <option value="package" ${prod.sizeSource === 'package' ? 'selected' : ''}>The box / package size</option>
          <option value="unsure" ${prod.sizeSource === 'unsure' ? 'selected' : ''}>Not sure — the listing shows different numbers</option>
        </select>
      </div>

      <div class="field-grid-2">
        <div class="field">
          <label class="field-label">Where it goes</label>
          <select data-prod="${prod.id}" data-pselect="placement">
            <option value="left" ${prod.placement === 'left' ? 'selected' : ''}>Left</option>
            <option value="right" ${prod.placement === 'right' ? 'selected' : ''}>Right</option>
            <option value="center" ${prod.placement === 'center' ? 'selected' : ''}>Center</option>
          </select>
        </div>
        <div class="field">
          <label class="field-label">How it stays put</label>
          <select data-prod="${prod.id}" data-pselect="mount">
            <option value="freestanding" ${prod.mount === 'freestanding' ? 'selected' : ''}>Just sits there</option>
            <option value="adhesive" ${prod.mount === 'adhesive' ? 'selected' : ''}>Sticky pads</option>
            <option value="screw" ${prod.mount === 'screw' ? 'selected' : ''}>Screws (needs drilling)</option>
          </select>
        </div>
      </div>

      <div class="prod-toggles">
        <label class="prod-toggle-label">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="isPullOut" ${prod.isPullOut ? 'checked' : ''} /> Slides out
        </label>
        <label class="prod-toggle-label">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="allowRotate90" ${prod.allowRotate90 ? 'checked' : ''} /> Can go in sideways
        </label>
        ${
          FEATURES.together
            ? `<label class="prod-toggle-label prod-toggle-combo">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="includeInCombo" ${prod.includeInCombo ? 'checked' : ''} /> Check with the others
        </label>`
            : ''
        }
      </div>

      <hr class="prod-divider" />
      <div id="result-${prod.id}" aria-live="polite">${renderProductVerdictBlock(res)}</div>
    </div>
  `;
}

function renderProductVerdictBlock(res: ProductFitResult): string {
  const vIcon = VERDICT_ICON[res.verdict];
  const checksHtml = res.bestOrientation
    ? `<ul class="checks-list">
        ${res.bestOrientation.checks
          .map(
            (c) => `
          <li class="${c.passed ? '' : 'fail'}">
            <span>${c.passed ? icon('check', 14) : icon('x', 14)} ${esc(c.label)}</span>
            <strong>${
              c.marginMm !== null
                ? formatDimension(c.marginMm, state.displayUnit, true)
                : c.passed
                  ? 'Yes'
                  : 'No'
            }</strong>
          </li>`
          )
          .join('')}
      </ul>`
    : '';

  const warningsHtml = [
    ...res.decoderIssues.map((i) => i.message),
    ...res.warnings,
  ]
    .filter((w, i, all) => w !== res.verdictSubtitle && all.indexOf(w) === i)
    .map((w) => `<div class="warning-note">${esc(w)}</div>`)
    .join('');

  return `
    <div>
      <span class="verdict-pill ${res.verdict}"><span class="v-ico">${vIcon}</span> ${esc(res.verdictTitle)}</span>
      <p class="verdict-sub">${esc(res.verdictSubtitle)}</p>
      ${
        res.missing && res.missing.length > 3
          ? `<ul class="missing-list">${res.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
          : ''
      }
      ${warningsHtml}
      ${checksHtml}
    </div>
  `;
}

function renderComboBanner(combo: ReturnType<typeof evaluateComboFit>): string {
  const vIcon = VERDICT_ICON[combo.verdict];
  const usedStr = formatDimension(combo.totalUsedWidthMm, state.displayUnit);
  const availStr = formatDimension(combo.availableWidthMm, state.displayUnit);
  const remStr = formatDimension(combo.remainingWidthMm, state.displayUnit, true);
  return `
    <div class="combo-banner ${combo.verdict}">
      <div>
        <div class="combo-title"><span class="v-ico">${vIcon}</span> ${esc(combo.verdictTitle)}</div>
        <div class="combo-sub">${esc(combo.verdictSubtitle)}</div>
      </div>
      ${
        combo.verdict !== 'NEED_MORE_INFO' && combo.productIds.length >= 2 && combo.availableWidthMm > 0
          ? `<div class="combo-metrics">
               <div>Taken: <strong>${usedStr}</strong> / ${availStr}</div>
               <div>Left over: <strong>${remStr}</strong></div>
             </div>`
          : ''
      }
    </div>
  `;
}

function renderStorageBanner(): void {
  const slot = document.getElementById('storage-slot');
  if (!slot) return;
  if (!storageWarning) {
    slot.innerHTML = '';
    return;
  }
  slot.innerHTML = `
    <div class="storage-warning" role="alert">
      Auto-save is restricted by this browser. Use <strong>Save my measurements</strong> to keep a backup file.
    </div>
  `;
}

function updateInlineFieldErrors(errors: FieldErrorMap): void {
  document.querySelectorAll<HTMLInputElement>('[data-err-key]').forEach((input) => {
    const key = input.dataset.errKey!;
    const msg = errors[key];
    input.classList.toggle('input-invalid', Boolean(msg));
    const msgEl = document.querySelector<HTMLElement>(`[data-err-msg="${CSS.escape(key)}"]`);
    if (msgEl) msgEl.textContent = msg ?? '';
  });

  const spaceIssues =
    countSectionIssues(errors, 'interior.') + countSectionIssues(errors, 'opening.');
  const badgeSpace = document.getElementById('badge-space');
  if (badgeSpace) {
    badgeSpace.className = `section-badge ${spaceIssues === 0 ? 'ok' : 'warn'}`;
    badgeSpace.textContent =
      spaceIssues === 0 ? 'Done' : `${spaceIssues} to fill in`;
  }

  const obsIssues = countSectionIssues(errors, 'obs.');
  const badgeObs = document.getElementById('badge-obstacles');
  if (badgeObs) {
    const none = state.space.obstacles.length === 0;
    const confirmed = none && !!state.space.noObstaclesConfirmed;
    badgeObs.className = `section-badge ${obsIssues > 0 || (none && !confirmed) ? 'warn' : 'ok'}`;
    badgeObs.textContent =
      obsIssues > 0
        ? `${obsIssues} to fill in`
        : none
          ? confirmed
            ? 'Nothing in the way'
            : 'Not checked yet'
          : `${state.space.obstacles.length} added`;
  }

  const prodIssues = countSectionIssues(errors, 'prod.');
  const badgeProd = document.getElementById('badge-products');
  if (badgeProd) {
    const prodTodo = prodIssues + state.products.filter((p) => p.sizeSource !== 'assembled').length;
    badgeProd.className = `section-badge ${prodTodo === 0 ? 'ok' : 'warn'}`;
    badgeProd.textContent = prodTodo === 0 ? `${state.products.length} items` : `${prodTodo} to fill in`;
  }
}

function updateProductCardSelectionUI(): void {
  document.querySelectorAll<HTMLElement>('[data-card-id]').forEach((card) => {
    const isSel = card.dataset.cardId === state.selectedProductId;
    card.classList.toggle('selected', isSel);
    const btn = card.querySelector<HTMLButtonElement>('[data-action="focus-prod"]');
    if (btn) {
      btn.setAttribute('aria-pressed', String(isSel));
      btn.textContent = isSel ? 'Viewing' : 'View';
    }
  });
}

function renderResultsAndDiagram(): void {
  persist();
  updatePagePrintRule(state.paperSize);
  const { results, combo, errors } = computeAllResults();

  updateInlineFieldErrors(errors);

  const dmodeSlot = document.getElementById('dmode-slot');
  if (dmodeSlot && !FEATURES.together) dmodeSlot.innerHTML = '';
  else if (dmodeSlot) {
    dmodeSlot.innerHTML = `
      <button type="button" data-action="set-dmode" data-dmode="combo" aria-pressed="${diagramMode === 'combo'}">Together</button>
      <button type="button" data-action="set-dmode" data-dmode="selected" aria-pressed="${diagramMode === 'selected'}">One at a time</button>
    `;
  }

  const svgMarkup = renderDiagramSvg({
    space: state.space,
    products: state.products,
    results,
    displayUnit: state.displayUnit,
    mode: FEATURES.together ? diagramMode : 'selected',
    selectedProductId: state.selectedProductId,
    comboLayout: combo.layout,
    highlightedObstacleId,
  });

  const diagramSlot = document.getElementById('diagram-slot');
  if (diagramSlot) diagramSlot.innerHTML = svgMarkup;

  if (diagramModalOpen) {
    const modalSlot = document.getElementById('modal-diagram-slot');
    if (modalSlot)
      modalSlot.innerHTML = renderDiagramSvg({
        space: state.space,
        products: state.products,
        results,
        displayUnit: state.displayUnit,
        mode: FEATURES.together ? diagramMode : 'selected',
        selectedProductId: state.selectedProductId,
    comboLayout: combo.layout,
        highlightedObstacleId,
        idPrefix: 'modal',
      });
  }

  const comboSlot = document.getElementById('combo-slot');
  if (comboSlot) comboSlot.innerHTML = FEATURES.together ? renderComboBanner(combo) : '';

  for (const prod of state.products) {
    const resEl = document.getElementById(`result-${prod.id}`);
    if (resEl) resEl.innerHTML = renderProductVerdictBlock(results[prod.id]!);
  }

  // Mobile sticky bottom bar
  const mobileBar = document.getElementById('mobile-bottom-bar');
  if (mobileBar) {
    const selProd = state.products.find((p) => p.id === state.selectedProductId) ?? state.products[0];
    const selTag = selProd.id === 'prod_a' ? 'A' : selProd.id === 'prod_b' ? 'B' : 'C';
    const selRes = results[selProd.id]!;
    const summaryText = FEATURES.together ? `${selTag}: ${selRes.verdictTitle} · ${combo.verdictTitle}` : `${selTag}: ${selRes.verdictTitle}`;
    mobileBar.innerHTML = `
      <span class="mobile-bar-summary">${esc(summaryText)}</span>
      <div class="mobile-bar-actions">
        <button type="button" class="btn btn-sm" data-action="open-diagram-modal">Diagram</button>
        <button type="button" class="btn btn-sm btn-primary" data-action="print-card">Print</button>
      </div>
    `;
  }

  const printRoot = document.getElementById('print-root');
  if (printRoot) {
    printRoot.innerHTML = renderPrintCard(state, results, combo);
  }
}

/* ---------- Help Popover ---------- */
function openHelpPopover(topicId: HelpTopicId, anchor: HTMLElement): void {
  const pop = document.getElementById('help-popover');
  if (!pop) return;
  const topic = HELP_TOPICS[topicId];
  pop.innerHTML = `
    <div class="help-pop-head">
      <span class="help-pop-title">${esc(topic.title)}</span>
      <button type="button" class="btn btn-sm btn-ghost" data-action="close-help" aria-label="Close help">✕</button>
    </div>
    <div class="help-pop-svg">${topic.svg}</div>
    <p class="help-pop-tip">${esc(topic.tip)}</p>
  `;
  pop.hidden = false;

  const rect = anchor.getBoundingClientRect();
  const top = Math.min(window.innerHeight - 230, rect.bottom + 8);
  const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left - 80));
  pop.style.top = `${Math.max(12, top)}px`;
  pop.style.left = `${left}px`;
}

function closeHelpPopover(): void {
  const pop = document.getElementById('help-popover');
  if (pop) pop.hidden = true;
}

/* ---------- Single Event Delegation on #app ---------- */
function attachDelegatedEvents(root: HTMLElement): void {
  const fileInput = document.getElementById('file-load-json') as HTMLInputElement | null;
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      state = await parseStateJsonFile(file);
      showOnboarding = false;
      persist();
      renderAllSections();
      showToast('Saved measurements loaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load that file.', {
        isError: true,
        durationMs: 6000,
      });
    } finally {
      fileInput.value = '';
    }
  });

  // Global Escape key closes modals/popovers
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (diagramModalOpen) {
      diagramModalOpen = false;
      const modal = document.getElementById('diagram-modal');
      if (modal) modal.hidden = true;
    }
    if (mobileMenuOpen) {
      mobileMenuOpen = false;
      renderToolbar();
    }
    closeHelpPopover();
  });

  // Highlight obstacle on SVG when focusing any field inside an obstacle card
  root.addEventListener('focusin', (e) => {
    const obsCard = (e.target as HTMLElement).closest<HTMLElement>('[data-obs-id]');
    const nextId = obsCard?.dataset.obsId ?? null;
    if (nextId !== highlightedObstacleId) {
      highlightedObstacleId = nextId;
      renderResultsAndDiagram();
    }
  });

  root.addEventListener('focusout', (e) => {
    const nextTarget = e.relatedTarget as HTMLElement | null;
    if (!nextTarget?.closest('[data-obs-id]') && highlightedObstacleId !== null) {
      highlightedObstacleId = null;
      renderResultsAndDiagram();
    }
  });

  // Delegated clicks
  root.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;

    // Close help popover if clicking outside it and outside help buttons
    if (!target.closest('#help-popover') && !target.closest('[data-help]')) {
      closeHelpPopover();
    }

    const helpBtn = target.closest<HTMLButtonElement>('[data-help]');
    if (helpBtn) {
      openHelpPopover(helpBtn.dataset.help as HelpTopicId, helpBtn);
      return;
    }

    const actionEl = target.closest<HTMLElement>('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'close-help') {
      closeHelpPopover();
      return;
    }

    if (action === 'toggle-mobile-menu') {
      mobileMenuOpen = !mobileMenuOpen;
      renderToolbar();
      return;
    }

    if (action === 'dismiss-onboarding') {
      showOnboarding = false;
      persist();
      renderOnboarding();
      return;
    }

    if (action === 'try-demo') {
      state.space = SPACE_PRESETS.bathroom_vanity_24!();
      state.displayUnit = 'in';
      state.allowance = getDefaultAllowance('in');
      state.products[0] = {
        ...state.products[0],
        name: '2-tier vanity shelf',
        productType: 'l_shaped',
        w: makeMeasurement(8.5, 'in'),
        d: makeMeasurement(13.5, 'in'),
        h: makeMeasurement(13.5, 'in'),
        topTierW: makeMeasurement(4.5, 'in'),
        tierSplitH: makeMeasurement(9, 'in'),
        topTierX: 'left',
        placement: 'left',
        isPullOut: true,
        includeInCombo: true,
      };
      state.products[1] = {
        ...state.products[1],
        name: 'Clear vanity bin',
        productType: 'bin',
        w: makeMeasurement(8, 'in'),
        d: makeMeasurement(13, 'in'),
        h: makeMeasurement(5.5, 'in'),
        placement: 'right',
        isPullOut: false,
        includeInCombo: true,
      };
      state.products[2].includeInCombo = false;
      state.products[0].sizeSource = 'assembled';
      state.products[1].sizeSource = 'assembled';
      state.products[2].sizeSource = 'assembled';
      showOnboarding = false;
      persist();
      renderAllSections();
      showToast('Loaded 24" Bathroom Vanity demo with 2 organizers.');
      return;
    }

    if (action === 'toggle-section') {
      const sec = actionEl.dataset.section as 'space' | 'obstacles' | 'products';
      collapsedSections[sec] = !collapsedSections[sec];
      if (sec === 'space') renderSpaceSection();
      if (sec === 'obstacles') renderObstaclesSection();
      if (sec === 'products') renderProductsSection();
      return;
    }

    if (action === 'set-unit') {
      const nextUnit = actionEl.dataset.unit as DisplayUnit;
      if (nextUnit === state.displayUnit) return;
      state.displayUnit = nextUnit;
      state.allowance = getDefaultAllowance(nextUnit);
      persist();
      renderAllSections();
      document.querySelectorAll<HTMLInputElement>('.input-unit-wrap input').forEach((inp) => {
        inp.classList.add('unit-flash');
        window.setTimeout(() => inp.classList.remove('unit-flash'), 450);
      });
      showToast(`Converted to ${nextUnit} — verdicts unchanged.`);
      return;
    }

    if (action === 'set-allow') {
      const preset = ALLOWANCE_PRESETS[state.displayUnit].find(
        (p) => p.id === actionEl.dataset.allow
      );
      if (preset) {
        state.allowance = { value: preset.value, unit: preset.unit, mm: preset.mm };
        renderToolbar();
        renderResultsAndDiagram();
      }
      return;
    }

    if (action === 'set-dmode') {
      diagramMode = actionEl.dataset.dmode as 'selected' | 'combo';
      renderResultsAndDiagram();
      return;
    }

    if (action === 'focus-prod') {
      state.selectedProductId = actionEl.dataset.prodId!;
      diagramMode = 'selected';
      updateProductCardSelectionUI();
      renderResultsAndDiagram();
      return;
    }

    if (action === 'save-json') {
      downloadStateJson(state);
      mobileMenuOpen = false;
      renderToolbar();
      return;
    }

    if (action === 'load-json') {
      mobileMenuOpen = false;
      renderToolbar();
      fileInput?.click();
      return;
    }

    if (action === 'export-png') {
      const svg = document.getElementById('fit-diagram-svg') as SVGSVGElement | null;
      if (svg) exportDiagramPng(svg, state.space.name);
      return;
    }

    if (action === 'print-card') {
      renderResultsAndDiagram();
      window.print();
      return;
    }

    if (action === 'open-diagram-modal') {
      diagramModalOpen = true;
      const modal = document.getElementById('diagram-modal');
      if (modal) modal.hidden = false;
      renderResultsAndDiagram();
      return;
    }

    if (action === 'close-diagram-modal') {
      diagramModalOpen = false;
      const modal = document.getElementById('diagram-modal');
      if (modal) modal.hidden = true;
      return;
    }

    if (action === 'add-pipe' || action === 'add-disposal' || action === 'add-valve') {
      const u = state.displayUnit;
      if (action === 'add-pipe') {
        state.space.obstacles.push({
          kind: 'pipe',
          id: `pipe_${Date.now()}`,
          label: 'Drain Pipe',
          xFromLeft: makeMeasurement(u === 'in' ? 14 : 35, u),
          yFromBack: makeMeasurement(u === 'in' ? 6 : 15, u),
          diameter: makeMeasurement(u === 'in' ? 2.5 : 6, u),
          lowestH: makeMeasurement(u === 'in' ? 12 : 30, u),
        });
      } else if (action === 'add-disposal') {
        state.space.obstacles.push({
          kind: 'disposal',
          id: `disp_${Date.now()}`,
          label: 'Garbage Disposal',
          xFromLeft: makeMeasurement(u === 'in' ? 12 : 30, u),
          yFromBack: makeMeasurement(u === 'in' ? 4 : 10, u),
          width: makeMeasurement(u === 'in' ? 7.5 : 19, u),
          depth: makeMeasurement(u === 'in' ? 7.5 : 19, u),
          bottomH: makeMeasurement(u === 'in' ? 14 : 35, u),
        });
      } else {
        state.space.obstacles.push({
          kind: 'valve',
          id: `valve_${Date.now()}`,
          label: 'Shutoff Valve',
          x: makeMeasurement(u === 'in' ? 14 : 35, u),
          y: makeMeasurement(u === 'in' ? 2 : 5, u),
          h: makeMeasurement(u === 'in' ? 10 : 25, u),
          r: makeMeasurement(u === 'in' ? 2 : 5, u),
        });
      }
      renderObstaclesSection();
      renderResultsAndDiagram();
      return;
    }

    if (action === 'remove-obs') {
      const idx = Number(actionEl.dataset.obsIdx);
      state.space.obstacles.splice(idx, 1);
      highlightedObstacleId = null;
      renderObstaclesSection();
      renderResultsAndDiagram();
      return;
    }
  });

  // Delegated changes (selects & checkboxes)
  root.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;

    if (el.dataset.action === 'change-preset') {
      const key = el.value;
      const factory = SPACE_PRESETS[key];
      if (!factory) return;

      const wasModified = isSpaceModified(state.space);
      if (wasModified) {
        previousSpaceBackup = JSON.parse(JSON.stringify(state.space)) as SpaceSpec;
      }

      state.space = factory();
      mobileMenuOpen = false;
      renderToolbar();
      renderSpaceSection();
      renderObstaclesSection();
      renderResultsAndDiagram();

      if (wasModified && previousSpaceBackup) {
        const snapshot = previousSpaceBackup;
        showToast('Replaced space with preset.', {
          durationMs: 7000,
          undoAction: () => {
            state.space = snapshot;
            renderToolbar();
            renderSpaceSection();
            renderObstaclesSection();
            renderResultsAndDiagram();
          },
        });
      }
      return;
    }

    if (el.dataset.action === 'paper-size') {
      state.paperSize = el.value as PaperSize;
      updatePagePrintRule(state.paperSize);
      persist();
      renderToolbar();
      return;
    }

    if (el.dataset.action === 'door-type') {
      state.space.openings[0]!.doorType = el.value as 'none' | 'single' | 'double';
      renderResultsAndDiagram();
      return;
    }

    if (el.dataset.action === 'toggle-center-stile') {
      state.space.openings[0]!.hasCenterStile = (el as HTMLInputElement).checked;
      renderSpaceSection();
      renderResultsAndDiagram();
      return;
    }

    if (el.dataset.action === 'toggle-no-obstacles') {
      state.space.noObstaclesConfirmed = (el as HTMLInputElement).checked;
      renderObstaclesSection();
      renderResultsAndDiagram();
      return;
    }

    if (el.dataset.action === 'toggle-no-drill') {
      state.space.noDrillOnly = (el as HTMLInputElement).checked;
      renderResultsAndDiagram();
      return;
    }

    if (el.dataset.prod && el.dataset.pselect) {
      const prod = state.products.find((p) => p.id === el.dataset.prod);
      if (!prod) return;
      const key = el.dataset.pselect;
      if (key === 'productType') {
        prod.productType = el.value as ProductType;
        const u = state.displayUnit;
        if (prod.productType === 'expandable_shelf') {
          prod.wMin = prod.wMin ?? makeMeasurement(u === 'in' ? 14 : 35, u);
          prod.wMax = prod.wMax ?? makeMeasurement(u === 'in' ? 24 : 60, u);
        }
        if (prod.productType === 'l_shaped') {
          prod.topTierW = prod.topTierW ?? makeMeasurement(u === 'in' ? 5.5 : 14, u);
          prod.tierSplitH = prod.tierSplitH ?? makeMeasurement(u === 'in' ? 10 : 25, u);
          prod.topTierX = prod.topTierX ?? 'left';
        }
        // Only re-render products section (never touches space/obstacles or scroll!)
        renderProductsSection();
        renderResultsAndDiagram();
        return;
      }
      if (key === 'sizeSource') {
        prod.sizeSource = (el.value || undefined) as ProductSpec['sizeSource'];
        el.classList.toggle('input-invalid', prod.sizeSource !== 'assembled');
      }
      if (key === 'placement') prod.placement = el.value as PlacementZone;
      if (key === 'mount') prod.mount = el.value as MountType;
      if (key === 'topTierX') prod.topTierX = el.value as 'left' | 'right';
      renderResultsAndDiagram();
      return;
    }

    if (el.dataset.prod && el.dataset.pbool) {
      const prod = state.products.find((p) => p.id === el.dataset.prod);
      if (!prod) return;
      const key = el.dataset.pbool as 'isPullOut' | 'allowRotate90' | 'includeInCombo';
      prod[key] = (el as HTMLInputElement).checked;
      renderResultsAndDiagram();
      return;
    }
  });

  // Delegated live numeric/text inputs (NEVER re-renders form DOM — zero focus loss!)
  root.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;

    if (input.dataset.space) {
      const m = makeMeasurement(parseNum(input.value), state.displayUnit);
      if (input.dataset.space === 'interior.w') state.space.interior.w = m;
      if (input.dataset.space === 'interior.d') state.space.interior.d = m;
      if (input.dataset.space === 'interior.h') state.space.interior.h = m;
      renderResultsAndDiagram();
      return;
    }

    if (input.dataset.opening) {
      const m = makeMeasurement(parseNum(input.value), state.displayUnit);
      const op = state.space.openings[0]!;
      const k = input.dataset.opening as
        | 'openingW'
        | 'openingH'
        | 'hingeLeft'
        | 'hingeRight'
        | 'stileW'
        | 'doorIntrusion';
      op[k] = m;
      renderResultsAndDiagram();
      return;
    }

    if (input.dataset.obs !== undefined && input.dataset.key) {
      const idx = Number(input.dataset.obs);
      const obs = state.space.obstacles[idx] as unknown as Record<string, unknown>;
      if (obs) {
        obs[input.dataset.key] = makeMeasurement(parseNum(input.value), state.displayUnit);
        renderResultsAndDiagram();
      }
      return;
    }

    if (input.dataset.prod && input.dataset.pkey) {
      const prod = state.products.find((p) => p.id === input.dataset.prod);
      if (!prod) return;
      const key = input.dataset.pkey as
        | 'w'
        | 'd'
        | 'h'
        | 'wMin'
        | 'wMax'
        | 'topTierW'
        | 'tierSplitH';
      prod[key] = makeMeasurement(parseNum(input.value), state.displayUnit);
      if (prod.productType === 'lazy_susan' && key === 'w') {
        prod.d = prod.w;
      }
      renderResultsAndDiagram();
      return;
    }

    if (input.dataset.prod && input.dataset.ptext) {
      const prod = state.products.find((p) => p.id === input.dataset.prod);
      if (prod) {
        prod.name = input.value;
        renderResultsAndDiagram();
      }
      return;
    }

    if (input.dataset.prod && input.dataset.pnum) {
      const prod = state.products.find((p) => p.id === input.dataset.prod);
      if (prod) {
        prod.price = parseNum(input.value);
        renderResultsAndDiagram();
      }
    }
  });
}

mountShell();
