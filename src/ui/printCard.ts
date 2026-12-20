import { formatDimension, mmOf } from '../core/units';
import type {
  AppState,
  ComboFitResult,
  ProductFitResult,
} from '../types/schema';
import { renderDiagramSvg } from './diagramSvg';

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
    mode: combo.productIds.length >= 2 ? 'combo' : 'selected',
    selectedProductId: state.selectedProductId,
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
          <h1>Small Space Fit Kit — Shopping Card</h1>
          <p class="print-sub">${esc(space.name)} • Buffer: ${formatDimension(mmOf(state.allowance), displayUnit)}</p>
        </div>
        <div class="print-badge">Estimates Only</div>
      </div>

      <div class="print-space-grid">
        <div><span>Interior W×D×H</span><strong>${formatDimension(mmOf(space.interior.w), displayUnit)} × ${formatDimension(mmOf(space.interior.d), displayUnit)} × ${formatDimension(mmOf(space.interior.h), displayUnit)}</strong></div>
        <div><span>Door Opening W×H</span><strong>${formatDimension(mmOf(op?.openingW), displayUnit)} × ${formatDimension(mmOf(op?.openingH), displayUnit)}</strong></div>
        <div><span>Hinges / Stile</span><strong>L:${formatDimension(mmOf(op?.hingeLeft), displayUnit)} R:${formatDimension(mmOf(op?.hingeRight), displayUnit)}${op?.hasCenterStile ? ` • Stile ${formatDimension(mmOf(op.stileW), displayUnit)}` : ''}</strong></div>
        <div><span>Renter Mode</span><strong>${space.noDrillOnly ? 'No-Drill Only' : 'Any Mount'}</strong></div>
      </div>

      <div class="print-diagram">${svgMarkup}</div>

      <table class="print-table">
        <thead>
          <tr>
            <th>Option</th>
            <th>Price</th>
            <th>W × D × H</th>
            <th>Verdict</th>
            <th>Key Finding</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      <div class="print-combo">
        <strong>Combo Check:</strong> ${esc(combo.verdictTitle)} — ${esc(combo.verdictSubtitle)}
      </div>

      <div class="print-checklist">
        <strong>Before You Click Buy:</strong>
        <span>☐ Verified assembled height (not box/package size)</span>
        <span>☐ Checked door frame width &amp; height</span>
        <span>☐ Checked pull-out clears open door &amp; hinges</span>
        <span>☐ Confirmed pipes/disposal &amp; shutoff valve access</span>
        <span>☐ Confirmed renter-safe mount</span>
      </div>

      <p class="print-disclaimer">
        Estimates only: calculations use conservative rectangular bounds and do not account for tapered sink bowls, irregular curved plumbing, or doors opening less than 90°. Always double-check tight measurements before purchasing.
      </p>
    </div>
  `;
}
