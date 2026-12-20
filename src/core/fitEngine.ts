import type {
  ComboFitResult,
  ConstraintCheck,
  DisplayUnit,
  DisposalObstacle,
  OrientationEvaluation,
  PipeObstacle,
  ProductFitResult,
  ProductSpec,
  SpaceOpening,
  SpaceSpec,
  ValveZoneObstacle,
  VerdictCode,
} from '../types/schema';
import { decodeProductListing } from './listingDecoder';
import { formatDimension, mmOf, MM_PER_INCH } from './units';

const EPS = 1e-6;

interface Box3D {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
}

/** Plain-language line naming the smallest margin among all measured checks (hard and soft). */
function closestSpotLine(
  checks: Array<{ label: string; marginMm: number | null }>,
  displayUnit: DisplayUnit
): string | null {
  let best: { label: string; marginMm: number } | null = null;
  for (const c of checks) {
    if (c.marginMm === null) continue;
    if (!best || c.marginMm < best.marginMm) best = { label: c.label, marginMm: c.marginMm };
  }
  return best ? `Closest spot: ${best.label.toLowerCase()}, ${formatDimension(best.marginMm, displayUnit)} to spare.` : null;
}

const VERDICT_COPY: Record<VerdictCode, { title: string; subtitle: string }> = {
  LIKELY_FIT: {
    title: 'Fits',
    subtitle: 'Room to spare on every side.',
  },
  TIGHT_FIT: {
    title: 'Tight',
    subtitle: 'It fits, but with less room than your wiggle-room setting. Measure again before you buy.',
  },
  WONT_FIT: {
    title: "Won't fit",
    subtitle: 'Something gets in the way. Skip this one.',
  },
  NEED_MORE_INFO: {
    title: 'Need a measurement',
    subtitle: 'Missing or conflicting listing dimensions. Verify assembled specs before buying.',
  },
};

/**
 * Lists every measurement the space still needs before any verdict is trusted.
 * Nothing is filled in silently: no interior width standing in for the door opening,
 * no declared pipe skipped because its thickness is blank.
 */
export function findMissingSpaceInputs(space: SpaceSpec): string[] {
  const missing: string[] = [];
  const need = (m: Parameters<typeof mmOf>[0], label: string, allowZero = false) => {
    const v = mmOf(m);
    if (v === null || v < 0 || (!allowZero && v === 0)) missing.push(label);
  };

  need(space.interior.w, 'inside width');
  need(space.interior.d, 'inside depth');
  need(space.interior.h, 'inside height');

  const op = space.openings[0];
  if (op && op.doorType !== 'none') {
    need(op.openingW, 'door opening width');
    need(op.openingH, 'door opening height');
    need(op.hingeLeft, 'left hinge (0 if none)', true);
    need(op.hingeRight, 'right hinge (0 if none)', true);
    if (op.hasCenterStile) need(op.stileW, 'middle post width');
  }

  space.obstacles.forEach((obs) => {
    const name = obs.label?.trim() || (obs.kind === 'pipe' ? 'pipe' : obs.kind === 'disposal' ? 'disposal' : 'water shutoff');
    if (obs.kind === 'pipe') {
      need(obs.xFromLeft, `${name}: distance from left wall`, true);
      need(obs.yFromBack, `${name}: distance from back wall`, true);
      need(obs.diameter, `${name}: pipe thickness`);
      need(obs.lowestH, `${name}: lowest point from floor`, true);
    } else if (obs.kind === 'disposal') {
      need(obs.xFromLeft, `${name}: distance from left wall`, true);
      need(obs.yFromBack, `${name}: distance from back wall`, true);
      need(obs.width, `${name}: width`);
      need(obs.depth, `${name}: depth`);
      need(obs.bottomH, `${name}: bottom from floor`, true);
    } else {
      need(obs.x, `${name}: distance from left wall`, true);
      need(obs.y, `${name}: distance from back wall`, true);
      need(obs.h, `${name}: height from floor`, true);
      need(obs.r, `${name}: room for your hand`);
    }
  });

  if (space.obstacles.length === 0 && !space.noObstaclesConfirmed) {
    missing.push('pipes or anything else in the way (or tick “Nothing in the way”)');
  }

  return missing;
}

function listMissing(items: string[]): string {
  if (items.length <= 1) return `Still needed: ${items[0] ?? ''}.`;
  if (items.length <= 3) return `Still needed: ${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}.`;
  return `Still needed: ${items.slice(0, 3).join(', ')} and ${items.length - 3} more.`;
}

function boxGap3D(a: Box3D, b: Box3D): number {
  const gx = Math.max(a.x1 - b.x2, b.x1 - a.x2);
  const gy = Math.max(a.y1 - b.y2, b.y1 - a.y2);
  const gz = Math.max(a.z1 - b.z2, b.z1 - a.z2);
  // If all three gaps < 0, boxes intersect; return negative of minimum penetration depth
  if (gx < 0 && gy < 0 && gz < 0) {
    return Math.max(gx, gy, gz);
  }
  // Separated along at least one axis: return the largest separating gap
  return Math.max(gx, gy, gz);
}

function circleToBoxGap2D(
  cx: number,
  cy: number,
  radius: number,
  box: Pick<Box3D, 'x1' | 'x2' | 'y1' | 'y2'>
): number {
  const closestX = Math.max(box.x1, Math.min(cx, box.x2));
  const closestY = Math.max(box.y1, Math.min(cy, box.y2));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const dist = Math.hypot(dx, dy);
  return dist - radius;
}

function getObstacleBoxes(
  space: SpaceSpec,
  interiorH: number
): {
  hardObstacles: Array<{ label: string; box: Box3D }>;
  valves: Array<{ label: string; box: Box3D }>;
} {
  const hardObstacles: Array<{ label: string; box: Box3D }> = [];
  const valves: Array<{ label: string; box: Box3D }> = [];

  for (const obs of space.obstacles) {
    if (obs.kind === 'pipe') {
      const p = obs as PipeObstacle;
      const x = mmOf(p.xFromLeft);
      const y = mmOf(p.yFromBack);
      const d = mmOf(p.diameter);
      const lowestH = mmOf(p.lowestH);
      if (x !== null && y !== null && d !== null && lowestH !== null) {
        const r = d / 2;
        hardObstacles.push({
          label: p.label || 'Pipe',
          box: {
            x1: x - r,
            x2: x + r,
            y1: y - r,
            y2: y + r,
            z1: lowestH,
            z2: interiorH,
          },
        });
      }
    } else if (obs.kind === 'disposal') {
      const disp = obs as DisposalObstacle;
      const x = mmOf(disp.xFromLeft);
      const y = mmOf(disp.yFromBack);
      const w = mmOf(disp.width);
      const d = mmOf(disp.depth);
      const bottomH = mmOf(disp.bottomH);
      if (
        x !== null &&
        y !== null &&
        w !== null &&
        d !== null &&
        bottomH !== null
      ) {
        hardObstacles.push({
          label: disp.label || 'Garbage Disposal',
          box: {
            x1: x,
            x2: x + w,
            y1: y,
            y2: y + d,
            z1: bottomH,
            z2: interiorH,
          },
        });
      }
    } else if (obs.kind === 'valve') {
      const v = obs as ValveZoneObstacle;
      const x = mmOf(v.x);
      const y = mmOf(v.y);
      const h = mmOf(v.h);
      const r = mmOf(v.r);
      if (x !== null && y !== null && h !== null && r !== null) {
        valves.push({
          label: v.label || 'Shutoff Valve',
          box: {
            x1: x - r,
            x2: x + r,
            y1: y - r,
            y2: y + r,
            z1: Math.max(0, h - r),
            z2: h + r,
          },
        });
      }
    }
  }

  return { hardObstacles, valves };
}

interface DoorCorridor {
  passWidthMm: number;
  passHeightMm: number;
  pullOutCorridorW: number;
  corridorX1: number;
  corridorX2: number;
  hasCenterStile: boolean;
  stileX1: number;
  stileX2: number;
}

export function computeDoorCorridor(
  opening: SpaceOpening | undefined,
  interiorW: number,
  interiorH: number,
  placement: ProductSpec['placement']
): DoorCorridor {
  if (!opening) {
    return {
      passWidthMm: interiorW,
      passHeightMm: interiorH,
      pullOutCorridorW: interiorW,
      corridorX1: 0,
      corridorX2: interiorW,
      hasCenterStile: false,
      stileX1: 0,
      stileX2: 0,
    };
  }

  const openingW = mmOf(opening.openingW) ?? interiorW;
  const openingH = mmOf(opening.openingH) ?? interiorH;
  const hingeL = mmOf(opening.hingeLeft) ?? 0;
  const hingeR = mmOf(opening.hingeRight) ?? 0;
  const stileW = opening.hasCenterStile ? (mmOf(opening.stileW) ?? 0) : 0;
  const baseIntrusion = mmOf(opening.doorIntrusion) ?? 0;
  const angleExtraIntrusion =
    opening.maxOpenAngle !== undefined && opening.maxOpenAngle < 90
      ? ((90 - opening.maxOpenAngle) / 90) * MM_PER_INCH
      : 0;
  const totalDoorIntrusion =
    opening.doorType === 'none' ? 0 : baseIntrusion + angleExtraIntrusion;

  const frameLeft = Math.max(0, (interiorW - openingW) / 2);
  const frameRight = frameLeft + openingW;

  const clearLeft = frameLeft + hingeL;
  const clearRight = frameRight - hingeR;

  const stileX1 = interiorW / 2 - stileW / 2;
  const stileX2 = interiorW / 2 + stileW / 2;

  if (opening.doorType === 'double' && opening.hasCenterStile && stileW > 0) {
    const leftDoorW = Math.max(0, stileX1 - clearLeft);
    const rightDoorW = Math.max(0, clearRight - stileX2);
    const passWidthMm =
      placement === 'left'
        ? leftDoorW
        : placement === 'right'
          ? rightDoorW
          : Math.max(leftDoorW, rightDoorW);

    const corridorX1 =
      placement === 'right' ? stileX2 : clearLeft + totalDoorIntrusion;
    const corridorX2 =
      placement === 'left' ? stileX1 : clearRight - totalDoorIntrusion;

    return {
      passWidthMm,
      passHeightMm: openingH,
      pullOutCorridorW: Math.max(0, corridorX2 - corridorX1),
      corridorX1,
      corridorX2,
      hasCenterStile: true,
      stileX1,
      stileX2,
    };
  }

  const passWidthMm = Math.max(0, clearRight - clearLeft);
  const leftIntrusion = opening.doorType !== 'none' ? totalDoorIntrusion : 0;
  const rightIntrusion = opening.doorType === 'double' ? totalDoorIntrusion : 0;
  const corridorX1 = clearLeft + leftIntrusion;
  const corridorX2 = clearRight - rightIntrusion;

  return {
    passWidthMm,
    passHeightMm: openingH,
    pullOutCorridorW: Math.max(0, corridorX2 - corridorX1),
    corridorX1,
    corridorX2,
    hasCenterStile: false,
    stileX1: 0,
    stileX2: 0,
  };
}

interface LaneBlock {
  x1: number;
  x2: number;
  where: string;
}

/**
 * Everything a tray would scrape against while sliding straight out through the door:
 * the frame edges, the hinges, an open door leaf, and a center post.
 */
export function computeSlideBlocks(opening: SpaceOpening | undefined, interiorW: number): LaneBlock[] {
  if (!opening) return [];
  const blocks: LaneBlock[] = [];
  const openingW = mmOf(opening.openingW);
  if (openingW === null) return blocks; // caller already reports the missing field

  const frameLeft = Math.max(0, (interiorW - openingW) / 2);
  const frameRight = frameLeft + openingW;
  const hasDoor = opening.doorType !== 'none';
  const hingeL = hasDoor ? (mmOf(opening.hingeLeft) ?? 0) : 0;
  const hingeR = hasDoor ? (mmOf(opening.hingeRight) ?? 0) : 0;
  const baseIntrusion = hasDoor ? (mmOf(opening.doorIntrusion) ?? 0) : 0;
  const angleExtra =
    hasDoor && opening.maxOpenAngle !== undefined && opening.maxOpenAngle < 90
      ? ((90 - opening.maxOpenAngle) / 90) * MM_PER_INCH
      : 0;
  const intrusion = baseIntrusion + angleExtra;

  const push = (x1: number, x2: number, where: string) => {
    if (x2 - x1 > EPS) blocks.push({ x1, x2, where });
  };

  push(-1e6, frameLeft, 'left edge of the door frame');
  push(frameRight, 1e6, 'right edge of the door frame');
  push(frameLeft, frameLeft + hingeL, 'left hinge');
  push(frameRight - hingeR, frameRight, 'right hinge');
  if (hasDoor) {
    // Single doors are modelled as hinged on the left; double doors swing out on both sides.
    push(frameLeft + hingeL, frameLeft + hingeL + intrusion, 'open left door');
    if (opening.doorType === 'double') {
      push(frameRight - hingeR - intrusion, frameRight - hingeR, 'open right door');
    }
  }
  if (opening.hasCenterStile) {
    const stileW = mmOf(opening.stileW) ?? 0;
    push(interiorW / 2 - stileW / 2, interiorW / 2 + stileW / 2, 'middle post');
  }
  return blocks;
}

/** Compares the tray's real left and right edges with the slide blocks. */
export function checkSlidePath(
  box: { x1: number; x2: number },
  blocks: LaneBlock[]
): { marginMm: number; hit: LaneBlock | null; overlapMm: number } {
  let worstOverlap = 0;
  let hit: LaneBlock | null = null;
  let minGap = Infinity;
  for (const b of blocks) {
    const overlap = Math.min(box.x2, b.x2) - Math.max(box.x1, b.x1);
    if (overlap > EPS) {
      if (overlap > worstOverlap) {
        worstOverlap = overlap;
        hit = b;
      }
    } else {
      const gap = b.x2 <= box.x1 ? box.x1 - b.x2 : b.x1 - box.x2;
      minGap = Math.min(minGap, gap);
    }
  }
  if (hit) return { marginMm: -worstOverlap, hit, overlapMm: worstOverlap };
  return { marginMm: Number.isFinite(minGap) ? minGap : 0, hit: null, overlapMm: 0 };
}

function computePlacementBox(
  product: ProductSpec,
  effW: number,
  effD: number,
  effH: number,
  interiorW: number,
  interiorD: number,
  corridor: DoorCorridor,
  allowanceMm: number
): Box3D {
  let x1 = 0;
  // A pull-out tray placed left/right sits inside its slide lane, one wiggle-room gap
  // in from the lane edge when there is room for that, instead of scraping the hinge.
  const slack = Math.max(0, corridor.corridorX2 - corridor.corridorX1 - effW);
  const inset = Math.min(allowanceMm, slack);
  if (product.placement === 'left') {
    x1 = product.isPullOut ? Math.min(corridor.corridorX1 + inset, Math.max(0, interiorW - effW)) : 0;
  } else if (product.placement === 'right') {
    x1 = product.isPullOut
      ? Math.max(0, Math.min(corridor.corridorX2 - inset - effW, interiorW - effW))
      : Math.max(0, interiorW - effW);
  } else {
    x1 = Math.max(0, (interiorW - effW) / 2);
  }

  // Place toward front of cabinet so pull-out drawers align with door opening
  const y2 = interiorD;
  const y1 = Math.max(0, y2 - effD);

  return {
    x1,
    x2: x1 + effW,
    y1,
    y2,
    z1: 0,
    z2: effH,
  };
}

function evaluateOrientation(
  space: SpaceSpec,
  product: ProductSpec,
  orientationDeg: 0 | 90,
  effW: number,
  effD: number,
  effH: number,
  displayUnit: DisplayUnit,
  allowanceMm: number
): OrientationEvaluation {
  const interiorW = mmOf(space.interior.w)!;
  const interiorD = mmOf(space.interior.d)!;
  const interiorH = mmOf(space.interior.h)!;
  const opening = space.openings[0];
  const doorCorridor = computeDoorCorridor(opening, interiorW, interiorH, product.placement);
  const box = computePlacementBox(
    product,
    effW,
    effD,
    effH,
    interiorW,
    interiorD,
    doorCorridor,
    allowanceMm
  );

  const checks: ConstraintCheck[] = [];

  // 1. Interior fit — RAW margin = space - product (NO allowance pre-subtraction!)
  const wMargin = interiorW - effW;
  const dMargin = interiorD - effD;
  const hMargin = interiorH - effH;
  const interiorMinMargin = Math.min(wMargin, dMargin, hMargin);
  const interiorAxis =
    interiorMinMargin === wMargin
      ? 'width'
      : interiorMinMargin === dMargin
        ? 'depth'
        : 'height';

  checks.push({
    id: 'interior_fit',
    label: 'Fits inside',
    hard: true,
    passed: interiorMinMargin >= 0,
    marginMm: interiorMinMargin,
    detail:
      interiorMinMargin >= 0
        ? `Fits inside (tightest: ${interiorAxis} ${formatDimension(interiorMinMargin, displayUnit, true)})`
        : `Exceeds interior ${interiorAxis} by ${formatDimension(Math.abs(interiorMinMargin), displayUnit)}`,
  });

  // 2. Door pass-through (checks BOTH width and height)
  const doorWMargin = doorCorridor.passWidthMm - effW;
  const doorHMargin = doorCorridor.passHeightMm - effH;
  const doorMinMargin = Math.min(doorWMargin, doorHMargin);
  const doorAxis = doorMinMargin === doorWMargin ? 'width' : 'height';

  checks.push({
    id: 'door_pass_through',
    label: 'Goes through the door',
    hard: true,
    passed: doorMinMargin >= 0,
    marginMm: doorMinMargin,
    detail:
      doorMinMargin >= 0
        ? `Clears door ${doorAxis} (${formatDimension(doorMinMargin, displayUnit, true)})`
        : `Blocked by door opening ${doorAxis} (short by ${formatDimension(Math.abs(doorMinMargin), displayUnit)})`,
  });

  // 3. Pull-out path: the tray's actual left and right edges at the chosen spot
  //    must stay clear of the frame, hinges, open door leaves and any middle post.
  if (product.isPullOut) {
    const slide = checkSlidePath(box, computeSlideBlocks(opening, interiorW));
    checks.push({
      id: 'pull_out_clearance',
      label: 'Slides out past door & hinges',
      hard: true,
      passed: slide.hit === null,
      marginMm: slide.marginMm,
      detail:
        slide.hit === null
          ? `Slides out clear of the door and hinges (${formatDimension(slide.marginMm, displayUnit, true)})`
          : `Hits the ${slide.hit.where} by ${formatDimension(slide.overlapMm, displayUnit)} when it slides out`,
    });
  }

  // 4. Obstacle clearance (pipes, disposal, L-shaped upper/lower tier)
  const { hardObstacles, valves } = getObstacleBoxes(space, interiorH);

  const productTiers: Array<{ tierName: string; box: Box3D }> = [];
  if (product.productType === 'l_shaped' && orientationDeg === 0) {
    const topTierW = mmOf(product.topTierW)!;
    const tierSplitH = mmOf(product.tierSplitH)!;
    const topX1 =
      product.topTierX === 'right' ? box.x2 - topTierW : box.x1;
    const topX2 = topX1 + topTierW;

    productTiers.push({
      tierName: 'Lower tier',
      box: { ...box, z1: 0, z2: tierSplitH },
    });
    productTiers.push({
      tierName: 'Upper tier',
      box: { ...box, x1: topX1, x2: topX2, z1: tierSplitH, z2: effH },
    });
  } else {
    productTiers.push({ tierName: 'Organizer', box });
  }

  if (hardObstacles.length > 0) {
    let worstGap = Infinity;
    let worstLabel = '';
    let worstTier = 'Organizer';

    for (const obs of hardObstacles) {
      for (const tier of productTiers) {
        let gap: number;
        if (product.productType === 'lazy_susan') {
          const cx = (tier.box.x1 + tier.box.x2) / 2;
          const cy = (tier.box.y1 + tier.box.y2) / 2;
          const radius = effW / 2;
          const zGap = Math.max(tier.box.z1 - obs.box.z2, obs.box.z1 - tier.box.z2);
          const xyGap = circleToBoxGap2D(cx, cy, radius, obs.box);
          gap = zGap >= 0 ? zGap : xyGap;
        } else {
          gap = boxGap3D(tier.box, obs.box);
        }
        if (gap < worstGap) {
          worstGap = gap;
          worstLabel = obs.label;
          worstTier = tier.tierName;
        }
      }
    }

    checks.push({
      id: 'obstacle_clearance',
      label: 'Clears the pipes',
      hard: true,
      passed: worstGap >= 0,
      marginMm: worstGap,
      detail:
        worstGap >= 0
          ? `Clears ${worstLabel} (${formatDimension(worstGap, displayUnit, true)})`
          : `${worstTier} collides with ${worstLabel} by ${formatDimension(Math.abs(worstGap), displayUnit)}`,
    });
  }

  // 5. Valve access (soft warning)
  if (valves.length > 0) {
    let worstValveGap = Infinity;
    let blockedValve = '';
    for (const valve of valves) {
      for (const tier of productTiers) {
        const gap = boxGap3D(tier.box, valve.box);
        if (gap < worstValveGap) {
          worstValveGap = gap;
          blockedValve = valve.label;
        }
      }
    }
    checks.push({
      id: 'valve_access',
      label: 'Water shutoff still reachable',
      hard: false,
      passed: worstValveGap >= 0,
      marginMm: worstValveGap,
      detail:
        worstValveGap >= 0
          ? `Keeps ${blockedValve} accessible`
          : `May block hand access to ${blockedValve} — ensure easy removal`,
    });
  }

  // 6. Renter / No-Drill check
  if (space.noDrillOnly && product.mount === 'screw') {
    checks.push({
      id: 'renter_compliance',
      label: 'No drilling',
      hard: true,
      passed: false,
      marginMm: null,
      detail: 'Requires screws/drilling, but renter no-drill mode is enabled.',
    });
  } else {
    checks.push({
      id: 'renter_compliance',
      label: 'No drilling',
      hard: true,
      passed: true,
      marginMm: null,
      detail:
        product.mount === 'adhesive'
          ? 'No-drill (adhesive — check cabinet finish for peel risk)'
          : 'No-drill freestanding installation',
    });
  }

  const hardChecks = checks.filter((c) => c.hard);
  const allHardPassed = hardChecks.every((c) => c.passed);

  const numericHardChecks = hardChecks.filter((c) => c.marginMm !== null);
  let tightestConstraint: ConstraintCheck | null = null;
  let minHardMarginMm = Infinity;

  for (const c of numericHardChecks) {
    if (c.marginMm! < minHardMarginMm) {
      minHardMarginMm = c.marginMm!;
      tightestConstraint = c;
    }
  }

  // If a non-numeric hard check failed (e.g. renter_compliance), surface it as tightest
  const failedNonNumeric = hardChecks.find((c) => !c.passed && c.marginMm === null);
  if (failedNonNumeric && minHardMarginMm >= 0) {
    tightestConstraint = failedNonNumeric;
  }

  return {
    orientationDeg,
    effectiveW: effW,
    effectiveD: effD,
    effectiveH: effH,
    box,
    checks,
    allHardPassed,
    minHardMarginMm: Number.isFinite(minHardMarginMm) ? minHardMarginMm : 0,
    tightestConstraint,
  };
}

function resolveCandidateWidths(
  product: ProductSpec,
  space: SpaceSpec
): number[] {
  if (product.productType === 'expandable_shelf') {
    const wMin = mmOf(product.wMin)!;
    const wMax = mmOf(product.wMax)!;
    const target = mmOf(product.w) ?? wMax;
    const clampedTarget = Math.max(wMin, Math.min(wMax, target));
    const interiorW = mmOf(space.interior.w) ?? wMax;
    const openingW = mmOf(space.openings[0]?.openingW) ?? interiorW;
    const bestFitCandidate = Math.max(wMin, Math.min(wMax, Math.min(interiorW, openingW)));

    const candidates = new Set<number>([clampedTarget, bestFitCandidate, wMin]);
    return Array.from(candidates).sort((a, b) => b - a);
  }
  return [mmOf(product.w)!];
}

export function evaluateProductFit(
  space: SpaceSpec,
  product: ProductSpec,
  allowanceMm: number,
  displayUnit: DisplayUnit
): ProductFitResult {
  const decoderIssues = decodeProductListing(product);
  const missing = findMissingSpaceInputs(space);
  const op0 = space.openings[0];
  if (product.isPullOut && op0 && op0.doorType !== 'none' && mmOf(op0.doorIntrusion) === null) {
    missing.push('how far the open door sticks in (0 if it doesn’t)');
  }

  const interiorW = mmOf(space.interior.w);
  const interiorD = mmOf(space.interior.d);
  const interiorH = mmOf(space.interior.h);

  if (
    interiorW === null ||
    interiorW <= 0 ||
    interiorD === null ||
    interiorD <= 0 ||
    interiorH === null ||
    interiorH <= 0
  ) {
    return {
      productId: product.id,
      verdict: 'NEED_MORE_INFO',
      verdictTitle: VERDICT_COPY.NEED_MORE_INFO.title,
      verdictSubtitle: listMissing(missing),
      decoderIssues,
      bestOrientation: null,
      orientationsTested: [],
      warnings: [],
      missing,
      marginsSummary: {
        widthMm: null,
        depthMm: null,
        heightMm: null,
        doorWidthMm: null,
        doorHeightMm: null,
      },
    };
  }

  if (decoderIssues.length > 0 || missing.length > 0) {
    return {
      productId: product.id,
      verdict: 'NEED_MORE_INFO',
      verdictTitle: VERDICT_COPY.NEED_MORE_INFO.title,
      verdictSubtitle: missing.length > 0 ? listMissing(missing) : decoderIssues[0]!.message,
      decoderIssues,
      bestOrientation: null,
      orientationsTested: [],
      warnings: [],
      missing,
      marginsSummary: {
        widthMm: null,
        depthMm: null,
        heightMm: null,
        doorWidthMm: null,
        doorHeightMm: null,
      },
    };
  }

  const baseH = mmOf(product.h)!;
  const candidateWidths = resolveCandidateWidths(product, space);
  const orientationsTested: OrientationEvaluation[] = [];

  for (const candW of candidateWidths) {
    const baseD = product.productType === 'lazy_susan' ? candW : mmOf(product.d)!;

    // 0-degree orientation
    orientationsTested.push(
      evaluateOrientation(space, product, 0, candW, baseD, baseH, displayUnit, allowanceMm)
    );

    // 90-degree orientation if allowed (not for lazy_susan, l_shaped, or fixed pull-out)
    const canRotate =
      product.allowRotate90 &&
      product.productType !== 'lazy_susan' &&
      product.productType !== 'l_shaped' &&
      !product.isPullOut &&
      Math.abs(candW - baseD) > 0.1;

    if (canRotate) {
      orientationsTested.push(
        evaluateOrientation(space, product, 90, baseD, candW, baseH, displayUnit, allowanceMm)
      );
    }
  }

  // Pick best orientation: passing beats failing; then highest minHardMarginMm
  const sorted = [...orientationsTested].sort((a, b) => {
    if (a.allHardPassed !== b.allHardPassed) return a.allHardPassed ? -1 : 1;
    return b.minHardMarginMm - a.minHardMarginMm;
  });
  const best = sorted[0]!;

  // Classify verdict using raw margin vs allowanceMm (NO double subtraction)
  let verdict: VerdictCode;
  if (!best.allHardPassed) {
    verdict = 'WONT_FIT';
  } else if (best.minHardMarginMm < allowanceMm - EPS) {
    verdict = 'TIGHT_FIT';
  } else {
    verdict = 'LIKELY_FIT';
  }

  const warnings: string[] = [];
  if (product.mount === 'adhesive') {
    warnings.push('Adhesive mount can peel laminate or paint when removed.');
  }
  const valveCheck = best.checks.find((c) => c.id === 'valve_access');
  if (valveCheck && !valveCheck.passed) {
    warnings.push(valveCheck.detail);
  }
  if (
    product.productType === 'expandable_shelf' &&
    best.allHardPassed &&
    mmOf(product.wMax) !== null &&
    best.effectiveW < mmOf(product.wMax)!
  ) {
    warnings.push(
      `Fits when contracted to ${formatDimension(best.effectiveW, displayUnit)} (min ${formatDimension(mmOf(product.wMin), displayUnit)}).`
    );
  }
  if (best.orientationDeg === 90 && best.allHardPassed) {
    warnings.push('Best fit requires rotating 90° (sideways).');
  }

  const doorCorridor = computeDoorCorridor(
    space.openings[0],
    interiorW,
    interiorH,
    product.placement
  );

  return {
    productId: product.id,
    verdict,
    verdictTitle: VERDICT_COPY[verdict].title,
    verdictSubtitle:
      verdict === 'WONT_FIT' && best.tightestConstraint
        ? best.tightestConstraint.detail
        : verdict === 'TIGHT_FIT' && best.tightestConstraint
          ? `Tightest spot: ${best.tightestConstraint.label.toLowerCase()} (${formatDimension(best.minHardMarginMm, displayUnit, true)})`
          : verdict === 'LIKELY_FIT'
            ? closestSpotLine(best.checks, displayUnit) ?? VERDICT_COPY[verdict].subtitle
            : VERDICT_COPY[verdict].subtitle,
    decoderIssues,
    bestOrientation: best,
    orientationsTested,
    warnings,
    missing: [],
    marginsSummary: {
      widthMm: interiorW - best.effectiveW,
      depthMm: interiorD - best.effectiveD,
      heightMm: interiorH - best.effectiveH,
      doorWidthMm: doorCorridor.passWidthMm - best.effectiveW,
      doorHeightMm: doorCorridor.passHeightMm - best.effectiveH,
    },
  };
}

/**
 * Evaluates whether 2–3 selected products can fit SIMULTANEOUSLY in the same space.
 */
export function evaluateComboFit(
  space: SpaceSpec,
  products: ProductSpec[],
  individualResults: Record<string, ProductFitResult>,
  allowanceMm: number,
  displayUnit: DisplayUnit
): ComboFitResult {
  const selected = products.filter((p) => p.includeInCombo);
  const interiorW = mmOf(space.interior.w) ?? 0;

  if (selected.length < 2) {
    return {
      productIds: selected.map((p) => p.id),
      verdict: 'NEED_MORE_INFO',
      verdictTitle: 'Pick 2 or 3 to check together',
      verdictSubtitle: 'Tick “Check with the others” on at least two items.',
      totalUsedWidthMm: 0,
      availableWidthMm: interiorW,
      remainingWidthMm: interiorW,
      collisions: [],
      reasons: [],
    };
  }

  const reasons: string[] = [];
  const placed: Array<{ product: ProductSpec; result: ProductFitResult; evalResult: OrientationEvaluation }> = [];
  const notReady: string[] = [];
  const blocked: string[] = [];
  const tightAlone: string[] = [];

  for (const prod of selected) {
    const res = individualResults[prod.id];
    if (!res || res.verdict === 'NEED_MORE_INFO' || !res.bestOrientation) {
      notReady.push(prod.name);
      continue;
    }
    if (res.verdict === 'WONT_FIT') blocked.push(`${prod.name}: ${res.verdictSubtitle}`);
    else if (res.verdict === 'TIGHT_FIT') tightAlone.push(`${prod.name} is tight on its own (${res.verdictSubtitle.replace(/^Tightest spot: /, '')})`);
    // A failed soft check (e.g. it covers the water shutoff) also keeps "Together" from going green.
    const softFail = res.bestOrientation.checks.find((c) => !c.hard && !c.passed);
    if (softFail && res.verdict !== 'WONT_FIT') tightAlone.push(`${prod.name}: ${softFail.detail}`);
    placed.push({ product: prod, result: res, evalResult: res.bestOrientation });
  }

  if (notReady.length > 0) {
    return {
      productIds: selected.map((p) => p.id),
      verdict: 'NEED_MORE_INFO',
      verdictTitle: VERDICT_COPY.NEED_MORE_INFO.title,
      verdictSubtitle: `Finish ${notReady.join(' and ')} first, then they can be checked together.`,
      totalUsedWidthMm: 0,
      availableWidthMm: interiorW,
      remainingWidthMm: interiorW,
      collisions: [],
      reasons: notReady.map((n) => `${n}: needs more measurements.`),
    };
  }

  // Each item may have more than one passing way in (e.g. turned sideways). Its own best
  // pick ignores the neighbours, so try every combination of passing orientations and
  // keep the one with no overlap and the widest gap between items.
  const options = placed.map((pl) => {
    const passing = pl.result.orientationsTested.filter((o) => o.allHardPassed);
    return passing.length > 0 ? passing : [pl.evalResult];
  });
  const layoutScore = (combo: OrientationEvaluation[]) => {
    let overlap = 0;
    let minGap = Infinity;
    for (let i = 0; i < combo.length; i++) {
      for (let j = i + 1; j < combo.length; j++) {
        const g = boxGap3D(combo[i]!.box, combo[j]!.box);
        if (g < 0) overlap += -g;
        else minGap = Math.min(minGap, g);
      }
    }
    return { overlap, minGap };
  };
  let bestLayout = placed.map((pl) => pl.evalResult);
  let bestScore = layoutScore(bestLayout);
  const walk = (idx: number, acc: OrientationEvaluation[]) => {
    if (idx === options.length) {
      const sc = layoutScore(acc);
      if (sc.overlap < bestScore.overlap - EPS || (Math.abs(sc.overlap - bestScore.overlap) <= EPS && sc.minGap > bestScore.minGap + EPS)) {
        bestScore = sc;
        bestLayout = [...acc];
      }
      return;
    }
    for (const o of options[idx]!) walk(idx + 1, [...acc, o]);
  };
  walk(0, []);
  placed.forEach((pl, i) => {
    pl.evalResult = bestLayout[i]!;
  });

  const totalUsedWidthMm = placed.reduce((sum, item) => sum + item.evalResult.effectiveW, 0);
  const remainingWidthMm = interiorW - totalUsedWidthMm;

  // Shared layout: every item stays where its own check put it (same box), so its
  // slide-out path is the one already verified. Items only interfere if they overlap,
  // or sit side by side with less than the wiggle-room gap between them.
  const collisions: ComboFitResult['collisions'] = [];
  let minSideGap = Infinity;
  let tightPair = '';
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      const A = a.evalResult.box;
      const B = b.evalResult.box;
      const gap = boxGap3D(A, B);
      if (gap < 0) {
        const overlapMm = Math.abs(gap);
        collisions.push({
          productAId: a.product.id,
          productBId: b.product.id,
          overlapMm,
          detail: `${a.product.name} and ${b.product.name} would sit on top of each other (${formatDimension(overlapMm, displayUnit)} overlap). Move one to the other side.`,
        });
        continue;
      }
      const shareDepth = A.y1 < B.y2 && B.y1 < A.y2;
      const shareHeight = A.z1 < B.z2 && B.z1 < A.z2;
      if (shareDepth && shareHeight) {
        const sideGap = Math.max(B.x1 - A.x2, A.x1 - B.x2);
        if (sideGap < minSideGap) {
          minSideGap = sideGap;
          tightPair = `${a.product.name} and ${b.product.name}`;
        }
      }
    }
  }

  for (const b of blocked) reasons.push(b);
  for (const col of collisions) reasons.push(col.detail);
  if (remainingWidthMm < -EPS) {
    reasons.push(
      `Together they are ${formatDimension(totalUsedWidthMm, displayUnit)} wide, ${formatDimension(Math.abs(remainingWidthMm), displayUnit)} more than the cabinet.`
    );
  }
  const gapTooSmall = Number.isFinite(minSideGap) && minSideGap < allowanceMm - EPS;
  if (gapTooSmall) {
    reasons.push(`Only ${formatDimension(minSideGap, displayUnit)} between ${tightPair}.`);
  }
  for (const t of tightAlone) reasons.push(t);

  let verdict: VerdictCode;
  if (blocked.length > 0 || collisions.length > 0 || remainingWidthMm < -EPS) {
    verdict = 'WONT_FIT';
  } else if (tightAlone.length > 0 || gapTooSmall || remainingWidthMm < allowanceMm - EPS) {
    verdict = 'TIGHT_FIT';
  } else {
    verdict = 'LIKELY_FIT';
  }

  return {
    productIds: selected.map((p) => p.id),
    verdict,
    verdictTitle:
      verdict === 'LIKELY_FIT'
        ? 'They fit together'
        : verdict === 'TIGHT_FIT'
          ? 'Together, but tight'
          : "They won't fit together",
    verdictSubtitle:
      verdict === 'LIKELY_FIT'
        ? `${formatDimension(remainingWidthMm, displayUnit)} of width left over.`
        : verdict === 'TIGHT_FIT'
          ? reasons[0] ?? `Only ${formatDimension(remainingWidthMm, displayUnit)} of width left over.`
          : reasons[0] ?? 'Selected items cannot be placed side by side.',
    totalUsedWidthMm,
    availableWidthMm: interiorW,
    remainingWidthMm,
    layout: Object.fromEntries(placed.map((pl) => [pl.product.id, pl.evalResult])),
    collisions,
    reasons,
  };
}
