import { formatDimension, mmOf } from '../core/units';
import type {
  AppState,
  ComboFitResult,
  ProductFitResult,
} from '../types/schema';
import { renderDiagramSvg } from './diagramSvg';
import { FEATURES } from '../config';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderPrintCard(
  state: AppState,
  results: Record<string, ProductFitResult>,
  combo: ComboFitResult
): string {
  const { space, products, displayUnit } = state;
  const op = space.openings[0];

  const svgMarkup = renderDiagramSvg({
    space,
    products,
    results,
    displayUnit,
    mode: FEATURES.together && combo.productIds.length >= 2 ? 'combo' : 'selected',
    selectedProductId: state.selectedProductId,
    comboLayout: combo.layout,
    idPrefix: 'print',
  });

  const rows = products
    .map((p) => {
      const r = results[p.id];
      const wStr =
        p.productType === 'expandable_shelf'
          ? `${formatDimension(mmOf(p.wMin), displayUnit)}–${formatDimension(mmOf(p.wMax), displayUnit)}`
          : formatDimension(mmOf(p.w), displayUnit);
      const dStr =
        p.productType === 'lazy_susan'
          ? 'Round'
          : formatDimension(mmOf(p.d), displayUnit);
      const hStr = formatDimension(mmOf(p.h), displayUnit);
      return `
        <tr>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${p.price !== null ? `$${p.price.toFixed(2)}` : '—'}</td>
          <td>${wStr} × ${dStr} × ${hStr}</td>
          <td><strong>${r ? esc(r.verdictTitle) : '—'}</strong></td>
          <td>${r ? esc(r.verdictSubtitle) : '—'}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="print-sheet">
      <div class="print-header">
        <div>
          <h1>Shopping list</h1>
          <p class="print-sub">${esc(space.name)} · wiggle room ${formatDimension(mmOf(state.allowance), displayUnit)} · Small Space Fit Kit</p>
        </div>
        <div class="print-badge">Estimate · measure twice</div>
      </div>

      <div class="print-space-grid">
        <div><span>Inside (W × D × H)</span><strong>${formatDimension(mmOf(space.interior.w), displayUnit)} × ${formatDimension(mmOf(space.interior.d), displayUnit)} × ${formatDimension(mmOf(space.interior.h), displayUnit)}</strong></div>
        <div><span>Door opening (W × H)</span><strong>${formatDimension(mmOf(op?.openingW), displayUnit)} × ${formatDimension(mmOf(op?.openingH), displayUnit)}</strong></div>
        <div><span>Hinges</span><strong>L:${formatDimension(mmOf(op?.hingeLeft), displayUnit)} R:${formatDimension(mmOf(op?.hingeRight), displayUnit)}${op?.hasCenterStile ? ` • Stile ${formatDimension(mmOf(op.stileW), displayUnit)}` : ''}</strong></div>
        <div><span>Mounting</span><strong>${space.noDrillOnly ? 'No drilling' : 'Anything'}</strong></div>
      </div>

      <div class="print-diagram">${svgMarkup}</div>

      <table class="print-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Price</th>
            <th>W × D × H</th>
            <th>Fits?</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      ${
        FEATURES.together
          ? `<div class="print-combo">
        <strong>Together:</strong> ${esc(combo.verdictTitle)}. ${esc(combo.verdictSubtitle)}
      </div>`
          : ''
      }

      <div class="print-checklist">
        <strong>Before you buy:</strong>
        <span>☐ Height is the built size, not the box</span>
        <span>☐ Measured the door opening, not just the inside</span>
        <span>☐ Drawer clears the open door and hinges</span>
        <span>☐ Water shutoff still easy to reach</span>
        <span>☐ No drilling, if you rent</span>
      </div>

      <p class="print-disclaimer">
        This is an estimate. It treats everything as boxes, so curved sink bowls, bendy pipes and doors that don’t open all the way aren’t counted. If it says tight, measure again.
      </p>
    </div>
  `;
}
