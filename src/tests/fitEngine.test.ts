import { describe, expect, it } from 'vitest';
import { evaluateComboFit, evaluateProductFit } from '../core/fitEngine';
import {
  formatInputValue,
  makeMeasurement,
  toMm,
} from '../core/units';
import type { ProductSpec, SpaceSpec } from '../types/schema';

const mIn = (v: number | null) => makeMeasurement(v, 'in');
const STD_ALLOWANCE_MM = toMm(0.5, 'in'); // 12.7 mm

function baseSpace(overrides: Partial<SpaceSpec> = {}): SpaceSpec {
  return {
    id: 'test_space',
    name: 'Test Cabinet',
    category: 'under_sink',
    interior: { w: mIn(28), d: mIn(20), h: mIn(24) },
    openings: [
      {
        id: 'front',
        label: 'Front Door',
        doorType: 'double',
        openingW: mIn(26),
        openingH: mIn(22),
        hingeLeft: mIn(0.5),
        hingeRight: mIn(0.5),
        hasCenterStile: false,
        stileW: mIn(0),
        doorIntrusion: mIn(0.5),
        maxOpenAngle: 95,
      },
    ],
    obstacles: [],
    noObstaclesConfirmed: true,
    noDrillOnly: true,
    ...overrides,
  };
}

function baseProduct(overrides: Partial<ProductSpec> = {}): ProductSpec {
  return {
    id: 'p1',
    name: 'Test Organizer',
    price: 29.99,
    productType: 'bin',
    w: mIn(10),
    d: mIn(14),
    h: mIn(8),
    isPullOut: false,
    mount: 'freestanding',
    placement: 'left',
    allowRotate90: false,
    includeInCombo: true,
    sizeSource: 'assembled',
    ...overrides,
  };
}

describe('Small Space Fit Engine — 15 Edge Cases', () => {
  it('1. Unit toggle in -> cm -> in keeps exact boundary verdict without rounding drift', () => {
    const space = baseSpace({ interior: { w: mIn(10.5), d: mIn(16), h: mIn(18) } });
    space.openings[0]!.openingW = mIn(10.5);
    space.openings[0]!.hingeLeft = mIn(0);
    space.openings[0]!.hingeRight = mIn(0);

    const prod = baseProduct({ w: mIn(10), d: mIn(12), h: mIn(8) });

    // Exactly 0.5" margin -> LIKELY_FIT
    const resIn = evaluateProductFit(space, prod, STD_ALLOWANCE_MM, 'in');
    expect(resIn.verdict).toBe('LIKELY_FIT');

    // Display in cm, then back in in — original Measurement value stays exact
    expect(formatInputValue(space.interior.w, 'cm')).toBe('26.67');
    expect(formatInputValue(space.interior.w, 'in')).toBe('10.5');

    const resCm = evaluateProductFit(space, prod, STD_ALLOWANCE_MM, 'cm');
    const resBackIn = evaluateProductFit(space, prod, STD_ALLOWANCE_MM, 'in');
    expect(resCm.verdict).toBe('LIKELY_FIT');
    expect(resBackIn.verdict).toBe('LIKELY_FIT');
  });

  it('2. Allowance is NOT double-subtracted (0.6" margin => LIKELY_FIT, 0.3" => TIGHT_FIT)', () => {
    const space = baseSpace({
      interior: { w: mIn(10.6), d: mIn(16), h: mIn(18) },
      openings: [
        {
          id: 'front',
          label: 'Open',
          doorType: 'none',
          openingW: mIn(10.6),
          openingH: mIn(18),
          hingeLeft: mIn(0),
          hingeRight: mIn(0),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0),
        },
      ],
    });

    const prodLikely = baseProduct({ w: mIn(10), d: mIn(12), h: mIn(8) });
    expect(
      evaluateProductFit(space, prodLikely, STD_ALLOWANCE_MM, 'in').verdict
    ).toBe('LIKELY_FIT');

    const prodTight = baseProduct({ w: mIn(10.3), d: mIn(12), h: mIn(8) });
    expect(
      evaluateProductFit(space, prodTight, STD_ALLOWANCE_MM, 'in').verdict
    ).toBe('TIGHT_FIT');

    const prodFail = baseProduct({ w: mIn(10.7), d: mIn(12), h: mIn(8) });
    expect(
      evaluateProductFit(space, prodFail, STD_ALLOWANCE_MM, 'in').verdict
    ).toBe('WONT_FIT');
  });

  it('3. Double-door hinges encroach on opening width and trigger TIGHT_FIT / WONT_FIT', () => {
    const space = baseSpace({
      interior: { w: mIn(24), d: mIn(20), h: mIn(24) },
      openings: [
        {
          id: 'front',
          label: 'Double Door',
          doorType: 'double',
          openingW: mIn(22),
          openingH: mIn(22),
          hingeLeft: mIn(1.25),
          hingeRight: mIn(1.25),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0.5),
        },
      ],
    });
    // Effective door clear width = 22 - 2.5 = 19.5"
    const prodBlocked = baseProduct({ w: mIn(20), d: mIn(14), h: mIn(10) });
    expect(
      evaluateProductFit(space, prodBlocked, STD_ALLOWANCE_MM, 'in').verdict
    ).toBe('WONT_FIT');

    const prodTight = baseProduct({ w: mIn(19.25), d: mIn(14), h: mIn(10) });
    expect(
      evaluateProductFit(space, prodTight, STD_ALLOWANCE_MM, 'in').verdict
    ).toBe('TIGHT_FIT');
  });

  it('4. Center stile blocks a shelf wider than one door leaf even when interior is wider', () => {
    const space = baseSpace({
      interior: { w: mIn(34), d: mIn(20), h: mIn(24) },
      openings: [
        {
          id: 'front',
          label: 'Double Door w/ Center Stile',
          doorType: 'double',
          openingW: mIn(32),
          openingH: mIn(22),
          hingeLeft: mIn(1),
          hingeRight: mIn(1),
          hasCenterStile: true,
          stileW: mIn(3),
          doorIntrusion: mIn(0.5),
        },
      ],
    });
    // Each door leaf clear width = (32 - 2 - 3)/2 = 13.5"
    const wideShelf = baseProduct({
      productType: 'multi_tier_shelf',
      w: mIn(16),
      d: mIn(15),
      h: mIn(14),
    });
    const res = evaluateProductFit(space, wideShelf, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('WONT_FIT');
    expect(res.bestOrientation?.tightestConstraint?.id).toBe('door_pass_through');
  });

  it('5. Off-center pipe creates asymmetric left/right zones', () => {
    const space = baseSpace({
      interior: { w: mIn(28), d: mIn(20), h: mIn(24) },
      obstacles: [
        {
          kind: 'pipe',
          id: 'p1',
          label: 'Off-Center Pipe',
          xFromLeft: mIn(18),
          yFromBack: mIn(10),
          diameter: mIn(2),
          lowestH: mIn(8),
        },
      ],
    });

    // Left zone is ~17" wide, right zone is ~9" wide
    const onLeft = baseProduct({ w: mIn(12), d: mIn(14), h: mIn(12), placement: 'left' });
    const onRight = baseProduct({ w: mIn(12), d: mIn(14), h: mIn(12), placement: 'right' });

    expect(evaluateProductFit(space, onLeft, STD_ALLOWANCE_MM, 'in').verdict).toBe('LIKELY_FIT');
    expect(evaluateProductFit(space, onRight, STD_ALLOWANCE_MM, 'in').verdict).toBe('WONT_FIT');
  });

  it('6. Garbage disposal blocks upper corner on its side', () => {
    const space = baseSpace({
      interior: { w: mIn(28), d: mIn(20), h: mIn(24) },
      obstacles: [
        {
          kind: 'disposal',
          id: 'disp',
          label: 'Garbage Disposal',
          xFromLeft: mIn(18),
          yFromBack: mIn(8),
          width: mIn(8),
          depth: mIn(8),
          bottomH: mIn(13),
        },
      ],
    });

    const tallRight = baseProduct({
      productType: 'multi_tier_shelf',
      w: mIn(10),
      d: mIn(14),
      h: mIn(16),
      placement: 'right',
    });
    const shortRight = baseProduct({
      w: mIn(10),
      d: mIn(14),
      h: mIn(11),
      placement: 'right',
    });

    expect(evaluateProductFit(space, tallRight, STD_ALLOWANCE_MM, 'in').verdict).toBe('WONT_FIT');
    expect(evaluateProductFit(space, shortRight, STD_ALLOWANCE_MM, 'in').verdict).toBe('LIKELY_FIT');
  });

  it('7. L-shaped organizer uses tierSplitH & topTierX: clears pipe above lower tier, fails if lower tier hits pipe', () => {
    // Pipe centered at x=9.5" (spans 8.5" to 10.5"), y=10", lowestH=11"
    const spacePipeHigh = baseSpace({
      interior: { w: mIn(28), d: mIn(20), h: mIn(24) },
      obstacles: [
        {
          kind: 'pipe',
          id: 'p1',
          label: 'Side Pipe',
          xFromLeft: mIn(9.5),
          yFromBack: mIn(10),
          diameter: mIn(2),
          lowestH: mIn(11),
        },
      ],
    });

    // Base spans x=0..11", lower tier z=0..10" (clears pipe at 11" by 1")
    // Upper tier sits on left x=0..6", z=10..15" (clears pipe at x=8.5" by 2.5")
    const lShelf = baseProduct({
      productType: 'l_shaped',
      w: mIn(11),
      d: mIn(15),
      h: mIn(15),
      topTierW: mIn(6),
      tierSplitH: mIn(10),
      topTierX: 'left',
      placement: 'left',
    });

    const resPass = evaluateProductFit(spacePipeHigh, lShelf, STD_ALLOWANCE_MM, 'in');
    expect(resPass.verdict).toBe('LIKELY_FIT');

    // Now lower the pipe to lowestH=8" -> lower tier (z=0..10") collides with pipe!
    const spacePipeLow = baseSpace({
      interior: { w: mIn(28), d: mIn(20), h: mIn(24) },
      obstacles: [
        {
          kind: 'pipe',
          id: 'p1',
          label: 'Low Pipe',
          xFromLeft: mIn(9.5),
          yFromBack: mIn(10),
          diameter: mIn(2),
          lowestH: mIn(8),
        },
      ],
    });

    const resFail = evaluateProductFit(spacePipeLow, lShelf, STD_ALLOWANCE_MM, 'in');
    expect(resFail.verdict).toBe('WONT_FIT');
    expect(resFail.verdictSubtitle).toContain('Lower tier');
  });

  it('8. Package-dimension rule (< 5" height) ONLY triggers for multi-tier shelves, NOT bins/turntables/drawers', () => {
    const space = baseSpace();

    const suspectMultiTier = baseProduct({
      productType: 'multi_tier_shelf',
      w: mIn(10),
      d: mIn(14),
      h: mIn(3.35), // Target package height bug
    });
    const resMulti = evaluateProductFit(space, suspectMultiTier, STD_ALLOWANCE_MM, 'in');
    expect(resMulti.verdict).toBe('NEED_MORE_INFO');
    expect(resMulti.decoderIssues.some((i) => i.code === 'SUSPECTED_PACKAGE_DIM')).toBe(true);

    // Low bin (3.5"), lazy susan (3"), and stackable drawer (4") must NOT be flagged
    const lowBin = baseProduct({ productType: 'bin', w: mIn(10), d: mIn(14), h: mIn(3.5) });
    const lowLazy = baseProduct({ productType: 'lazy_susan', w: mIn(10), d: mIn(10), h: mIn(3) });
    const lowDrawer = baseProduct({
      productType: 'stackable_drawer',
      w: mIn(10),
      d: mIn(14),
      h: mIn(4),
      isPullOut: true,
    });

    expect(evaluateProductFit(space, lowBin, STD_ALLOWANCE_MM, 'in').verdict).toBe('LIKELY_FIT');
    expect(evaluateProductFit(space, lowLazy, STD_ALLOWANCE_MM, 'in').verdict).toBe('LIKELY_FIT');
    expect(evaluateProductFit(space, lowDrawer, STD_ALLOWANCE_MM, 'in').verdict).toBe('LIKELY_FIT');
  });

  it('9. Pull-out drawer blocked by door swing intrusion / hinges', () => {
    const space = baseSpace({
      interior: { w: mIn(18), d: mIn(20), h: mIn(24) },
      openings: [
        {
          id: 'front',
          label: 'Single Door',
          doorType: 'single',
          openingW: mIn(16),
          openingH: mIn(22),
          hingeLeft: mIn(1),
          hingeRight: mIn(0),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(1.5), // Open door protrudes 1.5" into path
          maxOpenAngle: 90,
        },
      ],
    });
    // Pass width = 16 - 1 = 15", Pull-out corridor = 15 - 1.5 = 13.5"
    const pullOut = baseProduct({
      productType: 'stackable_drawer',
      w: mIn(14.5), // Fits door width (15") and interior (18"), but hits open door (13.5")!
      d: mIn(14),
      h: mIn(8),
      isPullOut: true,
      placement: 'left',
    });

    const res = evaluateProductFit(space, pullOut, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('WONT_FIT');
    expect(res.bestOrientation?.tightestConstraint?.id).toBe('pull_out_clearance');
  });

  it('10. Missing required dimensions returns NEED_MORE_INFO', () => {
    const space = baseSpace();
    const missingDepth = baseProduct({ d: mIn(null) });
    const res = evaluateProductFit(space, missingDepth, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('NEED_MORE_INFO');
    expect(res.decoderIssues.some((i) => i.code === 'MISSING_REQUIRED_DIM')).toBe(true);
  });

  it('11. Renter no-drill mode rejects screw-mount organizers', () => {
    const space = baseSpace({ noDrillOnly: true });
    const screwShelf = baseProduct({
      productType: 'multi_tier_shelf',
      w: mIn(10),
      d: mIn(14),
      h: mIn(12),
      mount: 'screw',
    });
    const res = evaluateProductFit(space, screwShelf, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('WONT_FIT');
    expect(res.bestOrientation?.tightestConstraint?.id).toBe('renter_compliance');
  });

  it('12. Expandable shelf fits only when contracted to wMin', () => {
    const space = baseSpace({
      interior: { w: mIn(18), d: mIn(20), h: mIn(24) },
      openings: [
        {
          id: 'front',
          label: 'Front Door',
          doorType: 'none',
          openingW: mIn(18),
          openingH: mIn(22),
          hingeLeft: mIn(0),
          hingeRight: mIn(0),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0),
        },
      ],
    });

    const expandable = baseProduct({
      productType: 'expandable_shelf',
      w: mIn(24), // user left default at wMax
      wMin: mIn(15),
      wMax: mIn(25),
      d: mIn(12),
      h: mIn(14),
    });

    const res = evaluateProductFit(space, expandable, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('LIKELY_FIT');
    expect(res.bestOrientation?.effectiveW).toBeLessThanOrEqual(toMm(18, 'in'));
    expect(res.warnings.some((w) => w.includes('contracted'))).toBe(true);
  });

  it('13. Combo fit: 2 items each fit individually, but combined width exceeds space', () => {
    const space = baseSpace({
      interior: { w: mIn(22), d: mIn(20), h: mIn(24) },
      openings: [
        {
          id: 'front',
          label: 'Open',
          doorType: 'none',
          openingW: mIn(22),
          openingH: mIn(22),
          hingeLeft: mIn(0),
          hingeRight: mIn(0),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0),
        },
      ],
    });

    const itemA = baseProduct({
      id: 'a',
      name: 'Bin A',
      w: mIn(12),
      d: mIn(14),
      h: mIn(8),
      placement: 'left',
      includeInCombo: true,
    });
    const itemB = baseProduct({
      id: 'b',
      name: 'Bin B',
      w: mIn(12),
      d: mIn(14),
      h: mIn(8),
      placement: 'right',
      includeInCombo: true,
    });

    const resA = evaluateProductFit(space, itemA, STD_ALLOWANCE_MM, 'in');
    const resB = evaluateProductFit(space, itemB, STD_ALLOWANCE_MM, 'in');
    expect(resA.verdict).toBe('LIKELY_FIT');
    expect(resB.verdict).toBe('LIKELY_FIT');

    const combo = evaluateComboFit(
      space,
      [itemA, itemB],
      { a: resA, b: resB },
      STD_ALLOWANCE_MM,
      'in'
    );
    expect(combo.verdict).toBe('WONT_FIT');
    expect(combo.remainingWidthMm).toBeLessThan(0);
    expect(combo.collisions.length).toBeGreaterThan(0);
  });

  it('14. Lazy Susan compares circular diameter against door opening width', () => {
    const space = baseSpace({
      interior: { w: mIn(18), d: mIn(18), h: mIn(18) },
      openings: [
        {
          id: 'front',
          label: 'Narrow Door',
          doorType: 'single',
          openingW: mIn(11),
          openingH: mIn(16),
          hingeLeft: mIn(0.5),
          hingeRight: mIn(0),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0),
        },
      ],
    });
    // Effective door opening width = 10.5"
    const bigSusan = baseProduct({
      productType: 'lazy_susan',
      w: mIn(12), // 12" diameter
      d: mIn(12),
      h: mIn(3),
    });
    const smallSusan = baseProduct({
      productType: 'lazy_susan',
      w: mIn(9.5), // 9.5" diameter
      d: mIn(9.5),
      h: mIn(3),
    });

    const resBig = evaluateProductFit(space, bigSusan, STD_ALLOWANCE_MM, 'in');
    expect(resBig.verdict).toBe('WONT_FIT');
    expect(resBig.bestOrientation?.tightestConstraint?.id).toBe('door_pass_through');

    const resSmall = evaluateProductFit(space, smallSusan, STD_ALLOWANCE_MM, 'in');
    expect(resSmall.verdict).toBe('LIKELY_FIT');
  });

  it('15. Door opening height lower than shelf height fails even when interior height is sufficient', () => {
    const space = baseSpace({
      interior: { w: mIn(28), d: mIn(20), h: mIn(24) }, // Tall interior: 24"
      openings: [
        {
          id: 'front',
          label: 'Low Frame Door',
          doorType: 'double',
          openingW: mIn(26),
          openingH: mIn(17), // Face frame drops opening height to 17"
          hingeLeft: mIn(0.5),
          hingeRight: mIn(0.5),
          hasCenterStile: false,
          stileW: mIn(0),
          doorIntrusion: mIn(0.5),
        },
      ],
    });

    const tallShelf = baseProduct({
      productType: 'multi_tier_shelf',
      w: mIn(10),
      d: mIn(14),
      h: mIn(19), // Fits 24" interior, but won't pass 17" door opening!
    });

    const res = evaluateProductFit(space, tallShelf, STD_ALLOWANCE_MM, 'in');
    expect(res.verdict).toBe('WONT_FIT');
    expect(res.bestOrientation?.tightestConstraint?.id).toBe('door_pass_through');
    expect(res.verdictSubtitle).toContain('height');
  });
});
