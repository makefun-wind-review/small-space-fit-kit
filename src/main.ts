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
} from './types/schema';
import { exportDiagramPng, renderDiagramSvg } from './ui/diagramSvg';
import { renderPrintCard } from './ui/printCard';

let state: AppState = loadState();
let diagramMode: 'selected' | 'combo' = 'combo';
let storageWarning = false;

const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  bin: 'Storage Bin',
  lazy_susan: 'Lazy Susan (Round)',
  stackable_drawer: 'Stackable Drawer',
  expandable_shelf: 'Expandable Shelf',
  multi_tier_shelf: 'Multi-Tier Shelf',
  l_shaped: 'L-Shaped Shelf',
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

function computeAllResults() {
  const allowanceMm = mmOf(state.allowance) ?? getDefaultAllowance(state.displayUnit).mm!;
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
  return { results, combo };
}

function persist(): void {
  const ok = saveState(state);
  storageWarning = !ok;
}

function refreshLiveOutputs(): void {
  persist();
  updatePagePrintRule(state.paperSize);
  const { results, combo } = computeAllResults();

  const diagramContainer = document.getElementById('diagram-container');
  if (diagramContainer) {
    diagramContainer.innerHTML = renderDiagramSvg({
      space: state.space,
      products: state.products,
      results,
      displayUnit: state.displayUnit,
      mode: diagramMode,
      selectedProductId: state.selectedProductId,
    });
  }

  const comboContainer = document.getElementById('combo-container');
  if (comboContainer) {
    comboContainer.innerHTML = renderComboBanner(combo);
  }

  for (const prod of state.products) {
    const res = results[prod.id]!;
    const outEl = document.getElementById(`result-${prod.id}`);
    if (outEl) {
      outEl.innerHTML = renderProductVerdictBlock(res);
    }
  }

  const printRoot = document.getElementById('print-root');
  if (printRoot) {
    printRoot.innerHTML = renderPrintCard(state, results, combo);
  }
}

function renderComboBanner(combo: ReturnType<typeof evaluateComboFit>): string {
  const usedStr = formatDimension(combo.totalUsedWidthMm, state.displayUnit);
  const availStr = formatDimension(combo.availableWidthMm, state.displayUnit);
  const remStr = formatDimension(combo.remainingWidthMm, state.displayUnit, true);
  return `
    <div class="combo-banner ${combo.verdict}">
      <div>
        <strong>${esc(combo.verdictTitle)}</strong>
        <div style="font-size:12.5px;margin-top:2px">${esc(combo.verdictSubtitle)}</div>
      </div>
      ${
        combo.productIds.length >= 2 && combo.availableWidthMm > 0
          ? `<div style="text-align:right;font-size:12px;white-space:nowrap">
               <div>Used: <strong>${usedStr}</strong> / ${availStr}</div>
               <div>Remaining: <strong>${remStr}</strong></div>
             </div>`
          : ''
      }
    </div>
  `;
}

function renderProductVerdictBlock(res: ProductFitResult): string {
  const checksHtml = res.bestOrientation
    ? `<ul class="checks-list">
        ${res.bestOrientation.checks
          .map(
            (c) => `
          <li class="${c.passed ? '' : 'fail'}">
            <span>${c.passed ? '✓' : '✕'} ${esc(c.label)}</span>
            <strong>${
              c.marginMm !== null
                ? formatDimension(c.marginMm, state.displayUnit, true)
                : c.passed
                  ? 'OK'
                  : 'Blocked'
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
    .map((w) => `<div class="warning-note">${esc(w)}</div>`)
    .join('');

  return `
    <div>
      <span class="verdict-pill ${res.verdict}">${esc(res.verdictTitle)}</span>
      <p class="verdict-sub" style="margin-top:5px">${esc(res.verdictSubtitle)}</p>
      ${warningsHtml}
      ${checksHtml}
    </div>
  `;
}

function renderObstacleEditors(): string {
  const u = state.displayUnit;
  if (state.space.obstacles.length === 0) {
    return `<p style="font-size:12px;color:#64748b;margin:4px 0 8px">No pipes, disposal, or shutoff valves added for this space.</p>`;
  }

  return state.space.obstacles
    .map((obs, idx) => {
      if (obs.kind === 'pipe') {
        return `
          <div class="obstacle-item">
            <div class="obstacle-head">
              <span>Pipe: ${esc(obs.label)}</span>
              <button class="btn btn-sm" data-remove-obs="${idx}">Remove</button>
            </div>
            <div class="field-grid-2">
              <div class="field"><label>From Left Wall (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="xFromLeft" value="${formatInputValue(obs.xFromLeft, u)}"></div>
              <div class="field"><label>From Back Wall (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="yFromBack" value="${formatInputValue(obs.yFromBack, u)}"></div>
              <div class="field"><label>Pipe Diameter (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="diameter" value="${formatInputValue(obs.diameter, u)}"></div>
              <div class="field"><label>Lowest Height (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="lowestH" value="${formatInputValue(obs.lowestH, u)}"></div>
            </div>
          </div>`;
      }
      if (obs.kind === 'disposal') {
        return `
          <div class="obstacle-item">
            <div class="obstacle-head">
              <span>Garbage Disposal</span>
              <button class="btn btn-sm" data-remove-obs="${idx}">Remove</button>
            </div>
            <div class="field-grid-2">
              <div class="field"><label>Left Edge (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="xFromLeft" value="${formatInputValue(obs.xFromLeft, u)}"></div>
              <div class="field"><label>Back Edge (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="yFromBack" value="${formatInputValue(obs.yFromBack, u)}"></div>
              <div class="field"><label>Width (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="width" value="${formatInputValue(obs.width, u)}"></div>
              <div class="field"><label>Depth (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="depth" value="${formatInputValue(obs.depth, u)}"></div>
              <div class="field"><label>Bottom Height (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="bottomH" value="${formatInputValue(obs.bottomH, u)}"></div>
            </div>
          </div>`;
      }
      return `
        <div class="obstacle-item">
          <div class="obstacle-head">
            <span>Shutoff Valve Zone</span>
            <button class="btn btn-sm" data-remove-obs="${idx}">Remove</button>
          </div>
          <div class="field-grid-2">
            <div class="field"><label>From Left (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="x" value="${formatInputValue(obs.x, u)}"></div>
            <div class="field"><label>From Back (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="y" value="${formatInputValue(obs.y, u)}"></div>
            <div class="field"><label>Height (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="h" value="${formatInputValue(obs.h, u)}"></div>
            <div class="field"><label>Hand Radius (${u})</label><input type="number" step="0.25" data-obs="${idx}" data-key="r" value="${formatInputValue(obs.r, u)}"></div>
          </div>
        </div>`;
    })
    .join('');
}

function renderProductCard(prod: ProductSpec, res: ProductFitResult): string {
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
      ? `
        <div class="field-grid-2">
          <div class="field"><label>Diameter (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="w" value="${formatInputValue(prod.w, u)}"></div>
          <div class="field"><label>Height (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="h" value="${formatInputValue(prod.h, u)}"></div>
        </div>`
      : prod.productType === 'expandable_shelf'
        ? `
        <div class="field-grid-2">
          <div class="field"><label>Min Width (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="wMin" value="${formatInputValue(prod.wMin, u)}"></div>
          <div class="field"><label>Max Width (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="wMax" value="${formatInputValue(prod.wMax, u)}"></div>
          <div class="field"><label>Depth (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="d" value="${formatInputValue(prod.d, u)}"></div>
          <div class="field"><label>Assembled H (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="h" value="${formatInputValue(prod.h, u)}"></div>
        </div>`
        : `
        <div class="field-grid">
          <div class="field"><label>Width (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="w" value="${formatInputValue(prod.w, u)}"></div>
          <div class="field"><label>Depth (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="d" value="${formatInputValue(prod.d, u)}"></div>
          <div class="field"><label>Height (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="h" value="${formatInputValue(prod.h, u)}"></div>
        </div>`;

  const lShapeFields =
    prod.productType === 'l_shaped'
      ? `
        <div class="field-grid">
          <div class="field"><label>Top Tier W (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="topTierW" value="${formatInputValue(prod.topTierW, u)}"></div>
          <div class="field"><label>Split H (${u})</label><input type="number" step="0.1" data-prod="${prod.id}" data-pkey="tierSplitH" value="${formatInputValue(prod.tierSplitH, u)}"></div>
          <div class="field">
            <label>Top Side</label>
            <select data-prod="${prod.id}" data-pselect="topTierX">
              <option value="left" ${prod.topTierX !== 'right' ? 'selected' : ''}>Left</option>
              <option value="right" ${prod.topTierX === 'right' ? 'selected' : ''}>Right</option>
            </select>
          </div>
        </div>`
      : '';

  return `
    <div class="prod-card ${isSelected ? 'selected' : ''}" data-select-card="${prod.id}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <input type="text" data-prod="${prod.id}" data-ptext="name" value="${esc(prod.name)}"
          style="font-weight:700;font-size:13px;border:none;border-bottom:1px dashed #cbd5e1;padding:2px 0;width:100%;background:transparent"/>
        <button class="btn btn-sm" data-focus-prod="${prod.id}">${isSelected ? 'Viewing' : 'View'}</button>
      </div>

      <div class="field-grid-2">
        <div class="field">
          <label>Organizer Type</label>
          <select data-prod="${prod.id}" data-pselect="productType">${typeOptions}</select>
        </div>
        <div class="field">
          <label>Price ($)</label>
          <input type="number" step="0.01" data-prod="${prod.id}" data-pnum="price" value="${prod.price ?? ''}"/>
        </div>
      </div>

      ${dimFields}
      ${lShapeFields}

      <div class="field-grid-2">
        <div class="field">
          <label>Placement</label>
          <select data-prod="${prod.id}" data-pselect="placement">
            <option value="left" ${prod.placement === 'left' ? 'selected' : ''}>Left side</option>
            <option value="right" ${prod.placement === 'right' ? 'selected' : ''}>Right side</option>
            <option value="center" ${prod.placement === 'center' ? 'selected' : ''}>Center</option>
          </select>
        </div>
        <div class="field">
          <label>Install Type</label>
          <select data-prod="${prod.id}" data-pselect="mount">
            <option value="freestanding" ${prod.mount === 'freestanding' ? 'selected' : ''}>Freestanding</option>
            <option value="adhesive" ${prod.mount === 'adhesive' ? 'selected' : ''}>Adhesive</option>
            <option value="screw" ${prod.mount === 'screw' ? 'selected' : ''}>Screws / Drill</option>
          </select>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:10px;font-size:12px">
        <label style="display:inline-flex;align-items:center;gap:4px">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="isPullOut" ${prod.isPullOut ? 'checked' : ''}/> Pull-out
        </label>
        <label style="display:inline-flex;align-items:center;gap:4px">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="allowRotate90" ${prod.allowRotate90 ? 'checked' : ''}/> Allow 90° turn
        </label>
        <label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;color:#0f766e">
          <input type="checkbox" data-prod="${prod.id}" data-pbool="includeInCombo" ${prod.includeInCombo ? 'checked' : ''}/> Include in Combo
        </label>
      </div>

      <hr style="border:none;border-top:1px solid #e2e8f0;margin:2px 0"/>
      <div id="result-${prod.id}">${renderProductVerdictBlock(res)}</div>
    </div>
  `;
}

function renderApp(): void {
  const app = document.getElementById('app');
  if (!app) return;

  const u = state.displayUnit;
  const op = state.space.openings[0]!;
  const { results, combo } = computeAllResults();
  const allowancePresets = ALLOWANCE_PRESETS[u];
  const currentAllowMm = mmOf(state.allowance) ?? allowancePresets[1]!.mm;

  const presetOptions = Object.entries(SPACE_PRESETS)
    .map(
      ([key, fn]) =>
        `<option value="${key}" ${state.space.id === key ? 'selected' : ''}>${esc(fn().name)}</option>`
    )
    .join('');

  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <h1>Small Space Fit Kit</h1>
          <p>Measure once. Compare options. Buy with confidence.</p>
        </div>
        <div class="toolbar">
          <select id="preset-select" title="Choose space template">${presetOptions}</select>

          <div class="segmented" role="group" aria-label="Units">
            <button data-unit="in" class="${u === 'in' ? 'active' : ''}">in</button>
            <button data-unit="cm" class="${u === 'cm' ? 'active' : ''}">cm</button>
          </div>

          <div class="segmented" role="group" aria-label="Safety buffer">
            ${allowancePresets
              .map(
                (p) =>
                  `<button data-allow="${p.id}" class="${Math.abs(currentAllowMm - p.mm) < 0.2 ? 'active' : ''}">${esc(p.label.split(' ')[0] + (u === 'cm' ? ' cm' : ''))}</button>`
              )
              .join('')}
          </div>

          <button class="btn" id="btn-save-json">Save Measurements</button>
          <button class="btn" id="btn-load-json">Load Saved</button>
          <input type="file" id="file-load-json" accept="application/json" style="display:none"/>

          <select id="paper-select" title="Print paper size">
            <option value="letter" ${state.paperSize === 'letter' ? 'selected' : ''}>US Letter</option>
            <option value="a4" ${state.paperSize === 'a4' ? 'selected' : ''}>A4</option>
          </select>
          <button class="btn btn-primary" id="btn-print">Print Shopping Card</button>
        </div>
      </div>
    </header>

    <main class="main-grid">
      <!-- Left Column: Space & Obstacles -->
      <section>
        <div class="card">
          <div class="card-header">
            <h2>1. Your Space Measurements</h2>
          </div>

          <div class="section-label">Interior Box (${u})</div>
          <div class="field-grid">
            <div class="field"><label>Width</label><input type="number" step="0.25" data-space="interior.w" value="${formatInputValue(state.space.interior.w, u)}"></div>
            <div class="field"><label>Depth</label><input type="number" step="0.25" data-space="interior.d" value="${formatInputValue(state.space.interior.d, u)}"></div>
            <div class="field"><label>Height</label><input type="number" step="0.25" data-space="interior.h" value="${formatInputValue(state.space.interior.h, u)}"></div>
          </div>

          <div class="section-label">Door / Frame Opening (${u})</div>
          <div class="field-grid-2">
            <div class="field">
              <label>Door Type</label>
              <select id="door-type-select">
                <option value="none" ${op.doorType === 'none' ? 'selected' : ''}>Open / No Door</option>
                <option value="single" ${op.doorType === 'single' ? 'selected' : ''}>Single Door</option>
                <option value="double" ${op.doorType === 'double' ? 'selected' : ''}>Double Doors</option>
              </select>
            </div>
            <div class="field"><label>Door Swing Intrusion</label><input type="number" step="0.25" data-opening="doorIntrusion" value="${formatInputValue(op.doorIntrusion, u)}"></div>
            <div class="field"><label>Opening Width</label><input type="number" step="0.25" data-opening="openingW" value="${formatInputValue(op.openingW, u)}"></div>
            <div class="field"><label>Opening Height</label><input type="number" step="0.25" data-opening="openingH" value="${formatInputValue(op.openingH, u)}"></div>
            <div class="field"><label>Left Hinge Depth</label><input type="number" step="0.25" data-opening="hingeLeft" value="${formatInputValue(op.hingeLeft, u)}"></div>
            <div class="field"><label>Right Hinge Depth</label><input type="number" step="0.25" data-opening="hingeRight" value="${formatInputValue(op.hingeRight, u)}"></div>
          </div>

          <label class="check-row">
            <input type="checkbox" id="chk-center-stile" ${op.hasCenterStile ? 'checked' : ''}/>
            Has center divider post (center stile)
          </label>
          ${
            op.hasCenterStile
              ? `<div class="field" style="margin-top:6px"><label>Center Stile Width (${u})</label><input type="number" step="0.25" data-opening="stileW" value="${formatInputValue(op.stileW, u)}"></div>`
              : ''
          }

          <label class="check-row">
            <input type="checkbox" id="chk-no-drill" ${state.space.noDrillOnly ? 'checked' : ''}/>
            <strong>Renter mode:</strong> no-drill organizers only
          </label>

          <div class="section-label" style="display:flex;justify-content:space-between;align-items:center">
            <span>Pipes, Disposal &amp; Valves</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
            <button class="btn btn-sm" id="btn-add-pipe">+ Pipe</button>
            <button class="btn btn-sm" id="btn-add-disposal">+ Disposal</button>
            <button class="btn btn-sm" id="btn-add-valve">+ Shutoff Valve</button>
          </div>
          ${renderObstacleEditors()}
        </div>

        <p class="storage-hint">
          ${
            storageWarning
              ? 'Browser auto-save is restricted here — use "Save Measurements" to keep a backup file.'
              : 'All measurements stay 100% on your device. Use "Save Measurements" to transfer between phone &amp; laptop.'
          }
        </p>
      </section>

      <!-- Right Column: Live Diagram, Combo Fit, 3-Option Compare -->
      <section>
        <div class="card">
          <div class="card-header">
            <h2>2. Live Fit Diagram (Front &amp; Top View)</h2>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <div class="segmented">
                <button data-dmode="combo" class="${diagramMode === 'combo' ? 'active' : ''}">Combo View</button>
                <button data-dmode="selected" class="${diagramMode === 'selected' ? 'active' : ''}">Selected Only</button>
              </div>
              <button class="btn btn-sm" id="btn-export-png">Export Diagram PNG</button>
            </div>
          </div>

          <div class="diagram-wrap" id="diagram-container">
            ${renderDiagramSvg({
              space: state.space,
              products: state.products,
              results,
              displayUnit: u,
              mode: diagramMode,
              selectedProductId: state.selectedProductId,
            })}
          </div>

          <div class="disclaimer-box">
            <strong>Estimates only:</strong> Fit verdicts use conservative rectangular clearance rules and cannot detect curved sink basins, angled door swings under 90°, or irregular pipe bends. Always verify assembled dimensions and re-measure tight spots before buying.
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2>3. Combo Fit Check (Place 2–3 Items Together)</h2>
          </div>
          <div id="combo-container">${renderComboBanner(combo)}</div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2>4. Compare Up to 3 Organizers</h2>
          </div>
          <div class="products-grid">
            ${state.products.map((p) => renderProductCard(p, results[p.id]!)).join('')}
          </div>
        </div>
      </section>
    </main>
  `;

  attachEvents();
  const printRoot = document.getElementById('print-root');
  if (printRoot) {
    printRoot.innerHTML = renderPrintCard(state, results, combo);
  }
  updatePagePrintRule(state.paperSize);
}

function parseNum(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isNaN(n) ? null : n;
}

function attachEvents(): void {
  document.getElementById('preset-select')?.addEventListener('change', (e) => {
    const key = (e.target as HTMLSelectElement).value;
    const factory = SPACE_PRESETS[key];
    if (factory) {
      state.space = factory();
      persist();
      renderApp();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextUnit = btn.dataset.unit as DisplayUnit;
      if (nextUnit === state.displayUnit) return;
      state.displayUnit = nextUnit;
      state.allowance = getDefaultAllowance(nextUnit);
      persist();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-allow]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = ALLOWANCE_PRESETS[state.displayUnit].find(
        (p) => p.id === btn.dataset.allow
      );
      if (preset) {
        state.allowance = { value: preset.value, unit: preset.unit, mm: preset.mm };
        persist();
        renderApp();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-dmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      diagramMode = btn.dataset.dmode as 'selected' | 'combo';
      renderApp();
    });
  });

  document.getElementById('btn-export-png')?.addEventListener('click', () => {
    const svg = document.getElementById('fit-diagram-svg') as SVGSVGElement | null;
    if (svg) exportDiagramPng(svg, state.space.name);
  });

  document.getElementById('btn-save-json')?.addEventListener('click', () => {
    downloadStateJson(state);
  });

  const fileInput = document.getElementById('file-load-json') as HTMLInputElement | null;
  document.getElementById('btn-load-json')?.addEventListener('click', () => {
    fileInput?.click();
  });
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      state = await parseStateJsonFile(file);
      persist();
      renderApp();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not load file.');
    }
  });

  document.getElementById('paper-select')?.addEventListener('change', (e) => {
    state.paperSize = (e.target as HTMLSelectElement).value as PaperSize;
    updatePagePrintRule(state.paperSize);
    persist();
  });

  document.getElementById('btn-print')?.addEventListener('click', () => {
    refreshLiveOutputs();
    window.print();
  });

  // Space interior numeric inputs (live update without full re-render)
  document.querySelectorAll<HTMLInputElement>('[data-space]').forEach((input) => {
    input.addEventListener('input', () => {
      const val = parseNum(input.value);
      const m = makeMeasurement(val, state.displayUnit);
      const key = input.dataset.space;
      if (key === 'interior.w') state.space.interior.w = m;
      if (key === 'interior.d') state.space.interior.d = m;
      if (key === 'interior.h') state.space.interior.h = m;
      refreshLiveOutputs();
    });
  });

  // Opening inputs
  document.getElementById('door-type-select')?.addEventListener('change', (e) => {
    state.space.openings[0]!.doorType = (e.target as HTMLSelectElement)
      .value as 'none' | 'single' | 'double';
    persist();
    renderApp();
  });

  document.querySelectorAll<HTMLInputElement>('[data-opening]').forEach((input) => {
    input.addEventListener('input', () => {
      const val = parseNum(input.value);
      const m = makeMeasurement(val, state.displayUnit);
      const op = state.space.openings[0]!;
      const k = input.dataset.opening as
        | 'openingW'
        | 'openingH'
        | 'hingeLeft'
        | 'hingeRight'
        | 'stileW'
        | 'doorIntrusion';
      op[k] = m;
      refreshLiveOutputs();
    });
  });

  document.getElementById('chk-center-stile')?.addEventListener('change', (e) => {
    state.space.openings[0]!.hasCenterStile = (e.target as HTMLInputElement).checked;
    persist();
    renderApp();
  });

  document.getElementById('chk-no-drill')?.addEventListener('change', (e) => {
    state.space.noDrillOnly = (e.target as HTMLInputElement).checked;
    refreshLiveOutputs();
  });

  // Add / Remove Obstacles
  document.getElementById('btn-add-pipe')?.addEventListener('click', () => {
    const u = state.displayUnit;
    state.space.obstacles.push({
      kind: 'pipe',
      id: `pipe_${Date.now()}`,
      label: 'Drain Pipe',
      xFromLeft: makeMeasurement(u === 'in' ? 14 : 35, u),
      yFromBack: makeMeasurement(u === 'in' ? 6 : 15, u),
      diameter: makeMeasurement(u === 'in' ? 2.5 : 6, u),
      lowestH: makeMeasurement(u === 'in' ? 12 : 30, u),
    });
    persist();
    renderApp();
  });

  document.getElementById('btn-add-disposal')?.addEventListener('click', () => {
    const u = state.displayUnit;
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
    persist();
    renderApp();
  });

  document.getElementById('btn-add-valve')?.addEventListener('click', () => {
    const u = state.displayUnit;
    state.space.obstacles.push({
      kind: 'valve',
      id: `valve_${Date.now()}`,
      label: 'Shutoff Valve',
      x: makeMeasurement(u === 'in' ? 14 : 35, u),
      y: makeMeasurement(u === 'in' ? 2 : 5, u),
      h: makeMeasurement(u === 'in' ? 10 : 25, u),
      r: makeMeasurement(u === 'in' ? 2 : 5, u),
    });
    persist();
    renderApp();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-remove-obs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removeObs);
      state.space.obstacles.splice(idx, 1);
      persist();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-obs]').forEach((input) => {
    input.addEventListener('input', () => {
      const idx = Number(input.dataset.obs);
      const key = input.dataset.key!;
      const obs = state.space.obstacles[idx] as unknown as Record<string, unknown>;
      if (obs) {
        obs[key] = makeMeasurement(parseNum(input.value), state.displayUnit);
        refreshLiveOutputs();
      }
    });
  });

  // Product editors
  document.querySelectorAll<HTMLButtonElement>('[data-focus-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedProductId = btn.dataset.focusProd!;
      diagramMode = 'selected';
      persist();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-prod][data-pkey]').forEach((input) => {
    input.addEventListener('input', () => {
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
      refreshLiveOutputs();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-prod][data-ptext]').forEach((input) => {
    input.addEventListener('input', () => {
      const prod = state.products.find((p) => p.id === input.dataset.prod);
      if (prod) {
        prod.name = input.value;
        refreshLiveOutputs();
      }
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-prod][data-pnum]').forEach((input) => {
    input.addEventListener('input', () => {
      const prod = state.products.find((p) => p.id === input.dataset.prod);
      if (prod) {
        prod.price = parseNum(input.value);
        refreshLiveOutputs();
      }
    });
  });

  document.querySelectorAll<HTMLSelectElement>('[data-prod][data-pselect]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const prod = state.products.find((p) => p.id === sel.dataset.prod);
      if (!prod) return;
      const key = sel.dataset.pselect!;
      if (key === 'productType') {
        prod.productType = sel.value as ProductType;
        if (prod.productType === 'expandable_shelf') {
          const u = state.displayUnit;
          prod.wMin = prod.wMin ?? makeMeasurement(u === 'in' ? 14 : 35, u);
          prod.wMax = prod.wMax ?? makeMeasurement(u === 'in' ? 24 : 60, u);
        }
        if (prod.productType === 'l_shaped') {
          const u = state.displayUnit;
          prod.topTierW = prod.topTierW ?? makeMeasurement(u === 'in' ? 5.5 : 14, u);
          prod.tierSplitH = prod.tierSplitH ?? makeMeasurement(u === 'in' ? 10 : 25, u);
          prod.topTierX = prod.topTierX ?? 'left';
        }
        persist();
        renderApp();
        return;
      }
      if (key === 'placement') prod.placement = sel.value as PlacementZone;
      if (key === 'mount') prod.mount = sel.value as MountType;
      if (key === 'topTierX') prod.topTierX = sel.value as 'left' | 'right';
      refreshLiveOutputs();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-prod][data-pbool]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const prod = state.products.find((p) => p.id === chk.dataset.prod);
      if (!prod) return;
      const key = chk.dataset.pbool as 'isPullOut' | 'allowRotate90' | 'includeInCombo';
      prod[key] = chk.checked;
      refreshLiveOutputs();
    });
  });
}

renderApp();
