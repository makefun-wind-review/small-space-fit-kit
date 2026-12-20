import { computeDoorCorridor } from '../core/fitEngine';
import { formatDimension, mmOf, toMm } from '../core/units';
import type {
  DisplayUnit,
  OrientationEvaluation,
  ProductFitResult,
  ProductSpec,
  SpaceSpec,
  VerdictCode,
} from '../types/schema';

const VERDICT_COLORS: Record<
  VerdictCode,
  { fill: string; stroke: string; text: string }
> = {
  LIKELY_FIT: { fill: 'rgba(74, 122, 63, 0.20)', stroke: '#4a7a3f', text: '#2e5228' },
  TIGHT_FIT: { fill: 'rgba(196, 138, 40, 0.24)', stroke: '#a06b16', text: '#6d4710' },
  WONT_FIT: { fill: 'rgba(176, 64, 43, 0.22)', stroke: '#b0402b', text: '#7d2a1c' },
  NEED_MORE_INFO: { fill: 'rgba(123, 113, 102, 0.2)', stroke: '#5e5549', text: '#4a433b' },
};

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface DiagramOptions {
  space: SpaceSpec;
  products: ProductSpec[];
  results: Record<string, ProductFitResult>;
  displayUnit: DisplayUnit;
  mode: 'selected' | 'combo';
  selectedProductId: string;
  highlightedObstacleId?: string | null;
  /** Orientations chosen for the shared layout; used in combo mode. */
  comboLayout?: Record<string, OrientationEvaluation>;
  /** Unique prefix for SVG ids. The screen and print copies live in the same document, so ids must differ. */
  idPrefix?: string;
}

interface TopPiece { x1: number; x2: number; y1: number; y2: number; h: number }
type TopClearance = { state: 'none' } | { state: 'above'; marginMm: number } | { state: 'hit'; marginMm: number };

function overlaps(a: { x1: number; x2: number; y1: number; y2: number }, b: { x1: number; x2: number; y1: number; y2: number }): boolean {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}

/** In the top view an obstacle can sit over a product without touching it (e.g. a disposal above a short bin). */
export function topClearance(
  rect: { x1: number; x2: number; y1: number; y2: number },
  bottomMm: number,
  pieces: TopPiece[]
): TopClearance {
  let min = Infinity;
  for (const pc of pieces) {
    if (overlaps(rect, pc)) min = Math.min(min, bottomMm - pc.h);
  }
  if (min === Infinity) return { state: 'none' };
  return min >= 0 ? { state: 'above', marginMm: min } : { state: 'hit', marginMm: min };
}

export function renderDiagramSvg(opts: DiagramOptions): string {
  const {
    space,
    products,
    results,
    displayUnit,
    mode,
    selectedProductId,
    highlightedObstacleId = null,
    idPrefix = 'screen',
    comboLayout,
  } = opts;
  const orientationFor = (id: string) =>
    (mode === 'combo' && comboLayout?.[id]) || results[id]?.bestOrientation || null;
  const hatchObs = `${idPrefix}-hatch-obs`;
  const hatchDisp = `${idPrefix}-hatch-disp`;
  const svgId = idPrefix === 'screen' ? 'fit-diagram-svg' : `fit-diagram-svg-${idPrefix}`;
  const titleId = `${svgId}-title`;

  const interiorW = mmOf(space.interior.w) ?? toMm(28, 'in');
  const interiorD = mmOf(space.interior.d) ?? toMm(20, 'in');
  const interiorH = mmOf(space.interior.h) ?? toMm(24, 'in');

  const svgW = 860;
  const svgH = 390;
  const padTop = 48;
  const padBottom = 56;
  const padSide = 44;
  const panelGap = 56;

  const maxPanelW = (svgW - padSide * 2 - panelGap) / 2;
  const maxPanelH = svgH - padTop - padBottom;

  // Shared scale across BOTH Front (W x H) and Top (W x D) views
  const maxVerticalMm = Math.max(interiorH, interiorD, 1);
  const pxPerMm = Math.min(maxPanelW / Math.max(interiorW, 1), maxPanelH / maxVerticalMm);

  const frontW = interiorW * pxPerMm;
  const frontH = interiorH * pxPerMm;
  const topW = interiorW * pxPerMm;
  const topD = interiorD * pxPerMm;

  const frontX = padSide + (maxPanelW - frontW) / 2;
  const frontY = padTop + (maxPanelH - frontH) / 2;

  const topX = padSide + maxPanelW + panelGap + (maxPanelW - topW) / 2;
  const topY = padTop + (maxPanelH - topD) / 2;

  const activeProducts =
    mode === 'combo'
      ? products.filter((p) => p.includeInCombo)
      : products.filter((p) => p.id === selectedProductId);

  const opening = space.openings[0];
  const openingW = mmOf(opening?.openingW) ?? interiorW;
  const openingH = mmOf(opening?.openingH) ?? interiorH;
  const hingeL = mmOf(opening?.hingeLeft) ?? 0;
  const hingeR = mmOf(opening?.hingeRight) ?? 0;
  const frameLeftMm = Math.max(0, (interiorW - openingW) / 2);
  const corridor = computeDoorCorridor(opening, interiorW, interiorH, 'center');

  // Layer 1: Cabinet frames
  const frameLayer = `
    <g id="${idPrefix}-layer-frame">
      <text x="${frontX + frontW / 2}" y="${padTop - 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#2b2621">From the front</text>
      <rect x="${frontX}" y="${frontY}" width="${frontW}" height="${frontH}" fill="#faf7f2" stroke="#4a433b" stroke-width="2" rx="2"/>

      <text x="${topX + topW / 2}" y="${padTop - 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#2b2621">From above</text>
      <rect x="${topX}" y="${topY}" width="${topW}" height="${topD}" fill="#faf7f2" stroke="#4a433b" stroke-width="2" rx="2"/>
      <text x="${topX + topW / 2}" y="${topY - 6}" text-anchor="middle" font-size="10" fill="#7b7166">back wall</text>
    </g>
  `;

  // Layer 2: Door opening, hinges, center stile
  const openX = frontX + frameLeftMm * pxPerMm;
  const openPxW = openingW * pxPerMm;
  const openPxH = Math.min(openingH, interiorH) * pxPerMm;
  const openY = frontY + (frontH - openPxH);

  let doorLayer = `<g id="${idPrefix}-layer-door">`;
  if (opening && opening.doorType !== 'none') {
    doorLayer += `
      <rect x="${openX}" y="${openY}" width="${openPxW}" height="${openPxH}"
        fill="none" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="5,4"/>
    `;
    if (hingeL > 0) {
      doorLayer += `<rect x="${openX}" y="${openY}" width="${hingeL * pxPerMm}" height="${openPxH}" fill="rgba(2,132,199,0.14)"/>`;
      doorLayer += `<rect x="${topX + frameLeftMm * pxPerMm}" y="${topY + topD - 10}" width="${hingeL * pxPerMm}" height="10" fill="rgba(2,132,199,0.35)"/>`;
    }
    if (hingeR > 0) {
      const rx = openX + openPxW - hingeR * pxPerMm;
      doorLayer += `<rect x="${rx}" y="${openY}" width="${hingeR * pxPerMm}" height="${openPxH}" fill="rgba(2,132,199,0.14)"/>`;
      doorLayer += `<rect x="${topX + (frameLeftMm + openingW - hingeR) * pxPerMm}" y="${topY + topD - 10}" width="${hingeR * pxPerMm}" height="10" fill="rgba(2,132,199,0.35)"/>`;
    }
    if (corridor.hasCenterStile) {
      const stileW = (corridor.stileX2 - corridor.stileX1) * pxPerMm;
      doorLayer += `<rect x="${frontX + corridor.stileX1 * pxPerMm}" y="${openY}" width="${stileW}" height="${openPxH}" fill="rgba(123,113,102,0.35)" stroke="#5e5549" stroke-width="1"/>`;
      doorLayer += `<rect x="${topX + corridor.stileX1 * pxPerMm}" y="${topY + topD - 12}" width="${stileW}" height="12" fill="rgba(123,113,102,0.5)"/>`;
    }
  }
  doorLayer += `</g>`;

  // Footprints of the placed products in the top view, with the height each part reaches.
  const pieces: TopPiece[] = [];
  for (const prod of activeProducts) {
    const best = orientationFor(prod.id);
    if (!best) continue;
    const b = best.box;
    const fullH = b.z2 - b.z1;
    if (prod.productType === 'l_shaped' && best.orientationDeg === 0) {
      const tierW = mmOf(prod.topTierW) ?? best.effectiveW / 2;
      const splitH = mmOf(prod.tierSplitH) ?? best.effectiveH / 2;
      const ux1 = prod.topTierX === 'right' ? b.x2 - tierW : b.x1;
      pieces.push({ x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, h: splitH });
      pieces.push({ x1: ux1, x2: ux1 + tierW, y1: b.y1, y2: b.y2, h: fullH });
    } else {
      pieces.push({ x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, h: fullH });
    }
  }

  const fmtClear = (mm: number) => esc(formatDimension(mm, displayUnit, true));
  const haloText = (x: number, y: number, text: string, fill: string, weight = '600') =>
    `<text x="${x}" y="${y}" text-anchor="middle" font-size="10" font-weight="${weight}" fill="${fill}" stroke="#ffffff" stroke-width="3" paint-order="stroke">${text}</text>`;

  // Layer 3a: obstacles in the FRONT view (disposal first so the drain pipe below it stays visible)
  // Layer 3b: obstacles in the TOP view, drawn after the products so the user can see whether they clear them
  const order = { disposal: 0, pipe: 1, valve: 2 } as const;
  const sortedObs = [...space.obstacles].sort((a, b) => order[a.kind] - order[b.kind]);
  let obsLayer = `<g id="${idPrefix}-layer-obstacles-front">`;
  let frontPipes = '';
  let topObsLayer = `<g id="${idPrefix}-layer-obstacles-top">`;

  for (const obs of sortedObs) {
    const isHi = highlightedObstacleId === obs.id;
    const hiStroke = isHi ? '#b4532f' : null;
    const hiWidth = isHi ? '3' : null;
    const groupAttr = `data-obs-id="${esc(obs.id)}"${isHi ? ' class="svg-obs-active"' : ''}`;

    if (obs.kind === 'pipe') {
      const px = mmOf(obs.xFromLeft);
      const py = mmOf(obs.yFromBack);
      const pd = mmOf(obs.diameter);
      const ph = mmOf(obs.lowestH);
      if (px === null || py === null || pd === null || ph === null) continue;
      const r = (pd / 2) * pxPerMm;
      const pipeH = Math.max(0, interiorH - ph) * pxPerMm;
      frontPipes += `
        <g ${groupAttr}>
          <rect x="${frontX + px * pxPerMm - r}" y="${frontY}" width="${r * 2}" height="${pipeH}"
            fill="url(#${hatchObs})" stroke="${hiStroke ?? '#5e5549'}" stroke-width="${hiWidth ?? '1.2'}"/>
        </g>`;
      const clr = topClearance({ x1: px - pd / 2, x2: px + pd / 2, y1: py - pd / 2, y2: py + pd / 2 }, ph, pieces);
      const cx = topX + px * pxPerMm;
      const cy = topY + py * pxPerMm;
      const rr = Math.max(4, r);
      const shape =
        clr.state === 'above'
          ? `fill="rgba(255,255,255,0.55)" stroke="${hiStroke ?? '#5e5549'}" stroke-width="${hiWidth ?? '1.3'}" stroke-dasharray="4,3"`
          : clr.state === 'hit'
            ? `fill="url(#${hatchObs})" stroke="${hiStroke ?? '#b0402b'}" stroke-width="${hiWidth ?? '2.2'}"`
            : `fill="url(#${hatchObs})" stroke="${hiStroke ?? '#4a433b'}" stroke-width="${hiWidth ?? '1.5'}"`;
      const label =
        clr.state === 'above' ? `Pipe · above ${fmtClear(clr.marginMm)}` : clr.state === 'hit' ? `Pipe · hits ${fmtClear(clr.marginMm)}` : 'Pipe';
      topObsLayer += `
        <g ${groupAttr}>
          <circle cx="${cx}" cy="${cy}" r="${rr}" ${shape}/>
          ${haloText(cx, cy + rr + 12, label, clr.state === 'hit' ? '#9a3322' : hiStroke ?? '#4a433b')}
        </g>`;
    } else if (obs.kind === 'disposal') {
      const dx = mmOf(obs.xFromLeft);
      const dy = mmOf(obs.yFromBack);
      const dw = mmOf(obs.width);
      const dd = mmOf(obs.depth);
      const dh = mmOf(obs.bottomH);
      if (dx === null || dy === null || dw === null || dd === null || dh === null) continue;
      const dispH = Math.max(0, interiorH - dh) * pxPerMm;
      obsLayer += `
        <g ${groupAttr}>
          <rect x="${frontX + dx * pxPerMm}" y="${frontY}" width="${dw * pxPerMm}" height="${dispH}"
            fill="url(#${hatchDisp})" stroke="${hiStroke ?? '#6b5f52'}" stroke-width="${hiWidth ?? '1.2'}" rx="3"/>
          ${haloText(frontX + (dx + dw / 2) * pxPerMm, frontY + dispH / 2 + 3, 'Disposal', hiStroke ?? '#6b5f52')}
        </g>`;
      const clr = topClearance({ x1: dx, x2: dx + dw, y1: dy, y2: dy + dd }, dh, pieces);
      const shape =
        clr.state === 'above'
          ? `fill="rgba(255,255,255,0.55)" stroke="${hiStroke ?? '#6b5f52'}" stroke-width="${hiWidth ?? '1.3'}" stroke-dasharray="5,3"`
          : clr.state === 'hit'
            ? `fill="url(#${hatchDisp})" stroke="${hiStroke ?? '#b0402b'}" stroke-width="${hiWidth ?? '2.2'}"`
            : `fill="url(#${hatchDisp})" stroke="${hiStroke ?? '#6b5f52'}" stroke-width="${hiWidth ?? '1.2'}"`;
      const label =
        clr.state === 'above'
          ? `Disposal · above ${fmtClear(clr.marginMm)}`
          : clr.state === 'hit'
            ? `Disposal · hits ${fmtClear(clr.marginMm)}`
            : 'Disposal';
      const tx = topX + (dx + dw / 2) * pxPerMm;
      // Label goes just below the footprint so it never sits under the pipe circle.
      const ty = topY + (dy + dd) * pxPerMm + 13;
      topObsLayer += `
        <g ${groupAttr}>
          <rect x="${topX + dx * pxPerMm}" y="${topY + dy * pxPerMm}" width="${dw * pxPerMm}" height="${dd * pxPerMm}" rx="4" ${shape}/>
          ${haloText(tx, ty, label, clr.state === 'hit' ? '#9a3322' : hiStroke ?? '#6b5f52')}
        </g>`;
    } else if (obs.kind === 'valve') {
      const vx = mmOf(obs.x);
      const vy = mmOf(obs.y);
      const vh = mmOf(obs.h);
      const vr = mmOf(obs.r);
      if (vx === null || vy === null || vh === null || vr === null) continue;
      const rPx = Math.max(4, vr * pxPerMm);
      const style = `fill="rgba(14,165,233,0.14)" stroke="${hiStroke ?? '#0284c7'}" stroke-width="${hiWidth ?? '1.2'}" stroke-dasharray="3,2"`;
      obsLayer += `
        <g ${groupAttr}>
          <circle cx="${frontX + vx * pxPerMm}" cy="${frontY + (interiorH - vh) * pxPerMm}" r="${rPx}" ${style}/>
        </g>`;
      topObsLayer += `
        <g ${groupAttr}>
          <circle cx="${topX + vx * pxPerMm}" cy="${topY + vy * pxPerMm}" r="${rPx}" ${style}/>
          ${haloText(topX + vx * pxPerMm, topY + vy * pxPerMm + 3, 'Valve', hiStroke ?? '#075985', '500')}
        </g>`;
    }
  }
  // Pipes sit behind the disposal in the front view; only the drain stub below it shows.
  obsLayer = obsLayer.replace('>', '>' + frontPipes) + `</g>`;
  topObsLayer += `</g>`;

  // Layer 4: Placed products
  let prodLayer = `<g id="${idPrefix}-layer-products">`;
  for (const prod of activeProducts) {
    const res = results[prod.id];
    const evalBest = orientationFor(prod.id);
    if (!res || !evalBest) continue;

    const palette = VERDICT_COLORS[res.verdict];
    const b = evalBest.box;
    const shortTag = prod.id === 'prod_a' ? 'A' : prod.id === 'prod_b' ? 'B' : 'C';

    const fx = frontX + b.x1 * pxPerMm;
    const fw = (b.x2 - b.x1) * pxPerMm;
    const fh = (b.z2 - b.z1) * pxPerMm;
    const fy = frontY + frontH - fh;

    const tx = topX + b.x1 * pxPerMm;
    const ty = topY + b.y1 * pxPerMm;
    const tw = (b.x2 - b.x1) * pxPerMm;
    const td = (b.y2 - b.y1) * pxPerMm;

    if (prod.productType === 'l_shaped' && evalBest.orientationDeg === 0) {
      const topTierW = (mmOf(prod.topTierW) ?? evalBest.effectiveW / 2) * pxPerMm;
      const splitH = (mmOf(prod.tierSplitH) ?? evalBest.effectiveH / 2) * pxPerMm;
      const upperH = Math.max(0, fh - splitH);
      const upperX = prod.topTierX === 'right' ? fx + fw - topTierW : fx;

      prodLayer += `
        <rect x="${fx}" y="${frontY + frontH - splitH}" width="${fw}" height="${splitH}"
          fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2" rx="2"/>
        <rect x="${upperX}" y="${fy}" width="${topTierW}" height="${upperH}"
          fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2" rx="2"/>
        <text x="${fx + fw / 2}" y="${frontY + frontH - splitH / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${palette.text}">${esc(shortTag)} (L)</text>
      `;
    } else {
      prodLayer += `
        <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}"
          fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2" rx="2"/>
        <text x="${fx + fw / 2}" y="${fy + fh / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${palette.text}">${esc(shortTag)}</text>
      `;
    }

    if (prod.productType === 'lazy_susan') {
      const r = tw / 2;
      prodLayer += `
        <circle cx="${tx + r}" cy="${ty + r}" r="${r}"
          fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2"/>
        <text x="${tx + r}" y="${ty + r + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${palette.text}">${esc(shortTag)}</text>
      `;
    } else {
      prodLayer += `
        <rect x="${tx}" y="${ty}" width="${tw}" height="${td}"
          fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2" rx="2"/>
        <text x="${tx + tw / 2}" y="${ty + td / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${palette.text}">${esc(shortTag)}</text>
      `;
    }
  }
  prodLayer += `</g>`;

  // Layer 5: Dimension lines & shared scale bar
  const scaleRefMm = displayUnit === 'in' ? toMm(6, 'in') : toMm(15, 'cm');
  const scaleRefLabel = displayUnit === 'in' ? '6"' : '15 cm';
  const scaleBarPx = scaleRefMm * pxPerMm;

  const dimLayer = `
    <g id="${idPrefix}-layer-dimensions" font-size="11" fill="#4a433b">
      <!-- Front Width -->
      <line x1="${frontX}" y1="${frontY + frontH + 14}" x2="${frontX + frontW}" y2="${frontY + frontH + 14}" stroke="#7b7166" stroke-width="1"/>
      <text x="${frontX + frontW / 2}" y="${frontY + frontH + 28}" text-anchor="middle">W: ${esc(formatDimension(interiorW, displayUnit))}</text>
      <!-- Front Height -->
      <line x1="${frontX - 12}" y1="${frontY}" x2="${frontX - 12}" y2="${frontY + frontH}" stroke="#7b7166" stroke-width="1"/>
      <text x="${frontX - 17}" y="${frontY + frontH / 2}" text-anchor="middle" transform="rotate(-90 ${frontX - 17} ${frontY + frontH / 2})">H: ${esc(formatDimension(interiorH, displayUnit))}</text>

      <!-- Top Width -->
      <line x1="${topX}" y1="${topY + topD + 14}" x2="${topX + topW}" y2="${topY + topD + 14}" stroke="#7b7166" stroke-width="1"/>
      <text x="${topX + topW / 2}" y="${topY + topD + 28}" text-anchor="middle">W: ${esc(formatDimension(interiorW, displayUnit))} · door side</text>
      <!-- Top Depth -->
      <line x1="${topX + topW + 12}" y1="${topY}" x2="${topX + topW + 12}" y2="${topY + topD}" stroke="#7b7166" stroke-width="1"/>
      <text x="${topX + topW + 24}" y="${topY + topD / 2}" text-anchor="middle" transform="rotate(90 ${topX + topW + 24} ${topY + topD / 2})">D: ${esc(formatDimension(interiorD, displayUnit))}</text>

      <!-- Shared Scale Bar -->
      <g transform="translate(${padSide}, ${svgH - 22})">
        <line x1="0" y1="0" x2="${scaleBarPx}" y2="0" stroke="#2b2621" stroke-width="2.5"/>
        <line x1="0" y1="-4" x2="0" y2="4" stroke="#2b2621" stroke-width="1.5"/>
        <line x1="${scaleBarPx}" y1="-4" x2="${scaleBarPx}" y2="4" stroke="#2b2621" stroke-width="1.5"/>
        <text x="${scaleBarPx + 8}" y="4" font-size="10" fill="#5e5549">${scaleRefLabel} · same scale in both views</text>
      </g>
    </g>
  `;

  return `
    <svg id="${svgId}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" role="img" aria-labelledby="${titleId}">
      <title id="${titleId}">Front and Top 2D Fit Diagram for ${esc(space.name)} (${esc(formatDimension(interiorW, displayUnit))} wide by ${esc(formatDimension(interiorD, displayUnit))} deep by ${esc(formatDimension(interiorH, displayUnit))} high)</title>
      <defs>
        <pattern id="${hatchObs}" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#e7dfd3"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#7b7166" stroke-width="1.5"/>
        </pattern>
        <pattern id="${hatchDisp}" width="6" height="6" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#efe7db"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#8a7d6e" stroke-width="1.5"/>
        </pattern>
      </defs>
      <rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#ffffff" rx="8"/>
      ${frameLayer}
      ${doorLayer}
      ${obsLayer}
      ${prodLayer}
      ${topObsLayer}
      ${dimLayer}
    </svg>
  `;
}

/**
 * Exports the rendered SVG diagram to a crisp 2x PNG image for listings, Pinterest pins, or phone reference.
 */
export function exportDiagramPng(svgElement: SVGSVGElement, spaceName: string): void {
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svgElement);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const width = 860 * scale;
    const height = 390 * scale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);

    const slug = spaceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28);
    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `fit-diagram-${slug || 'space'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };
  img.src = url;
}
