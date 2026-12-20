import { computeDoorCorridor } from '../core/fitEngine';
import { formatDimension, mmOf, toMm } from '../core/units';
import type {
  DisplayUnit,
  ProductFitResult,
  ProductSpec,
  SpaceSpec,
  VerdictCode,
} from '../types/schema';

const VERDICT_COLORS: Record<
  VerdictCode,
  { fill: string; stroke: string; text: string }
> = {
  LIKELY_FIT: { fill: 'rgba(22, 163, 74, 0.22)', stroke: '#15803d', text: '#14532d' },
  TIGHT_FIT: { fill: 'rgba(217, 119, 6, 0.22)', stroke: '#b45309', text: '#78350f' },
  WONT_FIT: { fill: 'rgba(220, 38, 38, 0.22)', stroke: '#b91c1c', text: '#7f1d1d' },
  NEED_MORE_INFO: { fill: 'rgba(100, 116, 139, 0.2)', stroke: '#475569', text: '#334155' },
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
  } = opts;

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
    <g id="layer-frame">
      <text x="${frontX + frontW / 2}" y="${padTop - 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">FRONT VIEW (Width × Height)</text>
      <rect x="${frontX}" y="${frontY}" width="${frontW}" height="${frontH}" fill="#f8fafc" stroke="#334155" stroke-width="2" rx="2"/>

      <text x="${topX + topW / 2}" y="${padTop - 22}" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">TOP VIEW (Width × Depth)</text>
      <rect x="${topX}" y="${topY}" width="${topW}" height="${topD}" fill="#f8fafc" stroke="#334155" stroke-width="2" rx="2"/>
      <text x="${topX + topW / 2}" y="${topY + 13}" text-anchor="middle" font-size="10" fill="#64748b">BACK WALL</text>
      <text x="${topX + topW / 2}" y="${topY + topD - 5}" text-anchor="middle" font-size="10" fill="#64748b">FRONT DOOR</text>
    </g>
  `;

  // Layer 2: Door opening, hinges, center stile
  const openX = frontX + frameLeftMm * pxPerMm;
  const openPxW = openingW * pxPerMm;
  const openPxH = Math.min(openingH, interiorH) * pxPerMm;
  const openY = frontY + (frontH - openPxH);

  let doorLayer = `<g id="layer-door">`;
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
      doorLayer += `<rect x="${frontX + corridor.stileX1 * pxPerMm}" y="${openY}" width="${stileW}" height="${openPxH}" fill="rgba(100,116,139,0.35)" stroke="#475569" stroke-width="1"/>`;
      doorLayer += `<rect x="${topX + corridor.stileX1 * pxPerMm}" y="${topY + topD - 12}" width="${stileW}" height="12" fill="rgba(100,116,139,0.5)"/>`;
    }
  }
  doorLayer += `</g>`;

  // Layer 3: Obstacles (pipes, disposal, shutoff valve)
  let obsLayer = `<g id="layer-obstacles">`;
  for (const obs of space.obstacles) {
    const isHi = highlightedObstacleId === obs.id;
    const hiStroke = isHi ? '#0f766e' : null;
    const hiWidth = isHi ? '3' : null;

    if (obs.kind === 'pipe') {
      const px = mmOf(obs.xFromLeft);
      const py = mmOf(obs.yFromBack);
      const pd = mmOf(obs.diameter);
      const ph = mmOf(obs.lowestH);
      if (px !== null && py !== null && pd !== null && ph !== null) {
        const r = (pd / 2) * pxPerMm;
        const pipeH = Math.max(0, interiorH - ph) * pxPerMm;
        obsLayer += `
          <g data-obs-id="${esc(obs.id)}"${isHi ? ' class="svg-obs-active"' : ''}>
            <rect x="${frontX + px * pxPerMm - r}" y="${frontY}" width="${r * 2}" height="${pipeH}"
              fill="url(#hatch-obs)" stroke="${hiStroke ?? '#475569'}" stroke-width="${hiWidth ?? '1.2'}"/>
            <circle cx="${topX + px * pxPerMm}" cy="${topY + py * pxPerMm}" r="${Math.max(4, r)}"
              fill="url(#hatch-obs)" stroke="${hiStroke ?? '#334155'}" stroke-width="${hiWidth ?? '1.5'}"/>
            <text x="${topX + px * pxPerMm}" y="${topY + py * pxPerMm - r - 4}" text-anchor="middle" font-size="10" font-weight="${isHi ? '700' : '400'}" fill="${hiStroke ?? '#475569'}">Pipe</text>
          </g>
        `;
      }
    } else if (obs.kind === 'disposal') {
      const dx = mmOf(obs.xFromLeft);
      const dy = mmOf(obs.yFromBack);
      const dw = mmOf(obs.width);
      const dd = mmOf(obs.depth);
      const dh = mmOf(obs.bottomH);
      if (dx !== null && dy !== null && dw !== null && dd !== null && dh !== null) {
        const dispH = Math.max(0, interiorH - dh) * pxPerMm;
        obsLayer += `
          <g data-obs-id="${esc(obs.id)}"${isHi ? ' class="svg-obs-active"' : ''}>
            <rect x="${frontX + dx * pxPerMm}" y="${frontY}" width="${dw * pxPerMm}" height="${dispH}"
              fill="url(#hatch-disp)" stroke="${hiStroke ?? '#7c2d12'}" stroke-width="${hiWidth ?? '1.2'}" rx="3"/>
            <text x="${frontX + (dx + dw / 2) * pxPerMm}" y="${frontY + dispH / 2 + 3}" text-anchor="middle" font-size="10" font-weight="600" fill="${hiStroke ?? '#7c2d12'}">Disposal</text>
            <rect x="${topX + dx * pxPerMm}" y="${topY + dy * pxPerMm}" width="${dw * pxPerMm}" height="${dd * pxPerMm}"
              fill="url(#hatch-disp)" stroke="${hiStroke ?? '#7c2d12'}" stroke-width="${hiWidth ?? '1.2'}" rx="4"/>
          </g>
        `;
      }
    } else if (obs.kind === 'valve') {
      const vx = mmOf(obs.x);
      const vy = mmOf(obs.y);
      const vh = mmOf(obs.h);
      const vr = mmOf(obs.r);
      if (vx !== null && vy !== null && vh !== null && vr !== null) {
        const rPx = Math.max(4, vr * pxPerMm);
        obsLayer += `
          <g data-obs-id="${esc(obs.id)}"${isHi ? ' class="svg-obs-active"' : ''}>
            <circle cx="${frontX + vx * pxPerMm}" cy="${frontY + (interiorH - vh) * pxPerMm}" r="${rPx}"
              fill="rgba(14,165,233,0.14)" stroke="${hiStroke ?? '#0284c7'}" stroke-width="${hiWidth ?? '1.2'}" stroke-dasharray="3,2"/>
            <circle cx="${topX + vx * pxPerMm}" cy="${topY + vy * pxPerMm}" r="${rPx}"
              fill="rgba(14,165,233,0.14)" stroke="${hiStroke ?? '#0284c7'}" stroke-width="${hiWidth ?? '1.2'}" stroke-dasharray="3,2"/>
          </g>
        `;
      }
    }
  }
  obsLayer += `</g>`;

  // Layer 4: Placed products
  let prodLayer = `<g id="layer-products">`;
  for (const prod of activeProducts) {
    const res = results[prod.id];
    const evalBest = res?.bestOrientation;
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
    <g id="layer-dimensions" font-size="11" fill="#334155">
      <!-- Front Width -->
      <line x1="${frontX}" y1="${frontY + frontH + 14}" x2="${frontX + frontW}" y2="${frontY + frontH + 14}" stroke="#64748b" stroke-width="1"/>
      <text x="${frontX + frontW / 2}" y="${frontY + frontH + 28}" text-anchor="middle">W: ${esc(formatDimension(interiorW, displayUnit))}</text>
      <!-- Front Height -->
      <line x1="${frontX - 12}" y1="${frontY}" x2="${frontX - 12}" y2="${frontY + frontH}" stroke="#64748b" stroke-width="1"/>
      <text x="${frontX - 17}" y="${frontY + frontH / 2}" text-anchor="middle" transform="rotate(-90 ${frontX - 17} ${frontY + frontH / 2})">H: ${esc(formatDimension(interiorH, displayUnit))}</text>

      <!-- Top Width -->
      <line x1="${topX}" y1="${topY + topD + 14}" x2="${topX + topW}" y2="${topY + topD + 14}" stroke="#64748b" stroke-width="1"/>
      <text x="${topX + topW / 2}" y="${topY + topD + 28}" text-anchor="middle">W: ${esc(formatDimension(interiorW, displayUnit))}</text>
      <!-- Top Depth -->
      <line x1="${topX + topW + 12}" y1="${topY}" x2="${topX + topW + 12}" y2="${topY + topD}" stroke="#64748b" stroke-width="1"/>
      <text x="${topX + topW + 24}" y="${topY + topD / 2}" text-anchor="middle" transform="rotate(90 ${topX + topW + 24} ${topY + topD / 2})">D: ${esc(formatDimension(interiorD, displayUnit))}</text>

      <!-- Shared Scale Bar -->
      <g transform="translate(${padSide}, ${svgH - 22})">
        <line x1="0" y1="0" x2="${scaleBarPx}" y2="0" stroke="#0f172a" stroke-width="2.5"/>
        <line x1="0" y1="-4" x2="0" y2="4" stroke="#0f172a" stroke-width="1.5"/>
        <line x1="${scaleBarPx}" y1="-4" x2="${scaleBarPx}" y2="4" stroke="#0f172a" stroke-width="1.5"/>
        <text x="${scaleBarPx + 8}" y="4" font-size="10" fill="#475569">Scale: ${scaleRefLabel} (shared across both views)</text>
      </g>
    </g>
  `;

  return `
    <svg id="fit-diagram-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" height="auto" role="img" aria-labelledby="fit-diagram-title">
      <title id="fit-diagram-title">Front and Top 2D Fit Diagram for ${esc(space.name)} (${esc(formatDimension(interiorW, displayUnit))} wide by ${esc(formatDimension(interiorD, displayUnit))} deep by ${esc(formatDimension(interiorH, displayUnit))} high)</title>
      <defs>
        <pattern id="hatch-obs" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#e2e8f0"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#64748b" stroke-width="1.5"/>
        </pattern>
        <pattern id="hatch-disp" width="6" height="6" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#ffedd5"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#c2410c" stroke-width="1.5"/>
        </pattern>
      </defs>
      <rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#ffffff" rx="8"/>
      ${frameLayer}
      ${doorLayer}
      ${obsLayer}
      ${prodLayer}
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
