import { describe, expect, it } from 'vitest';
import { evaluateComboFit, evaluateProductFit } from '../core/fitEngine';
import { makeMeasurement, toMm } from '../core/units';
import type { ProductFitResult, ProductSpec, SpaceSpec } from '../types/schema';

const cm = (v: number | null) => makeMeasurement(v, 'cm');
const inch = (v: number | null) => makeMeasurement(v, 'in');
const BUFFER = toMm(0.5, 'in'); // 12.7 mm

function space(over: Partial<SpaceSpec> = {}): SpaceSpec {
  return {
    id: 's',
    name: 'Test',
    category: 'under_sink',
    interior: { w: cm(70), d: cm(50), h: cm(60) },
    openings: [
      {
        id: 'o',
        label: 'Door',
        doorType: 'double',
        openingW: cm(70),
        openingH: cm(55),
        hingeLeft: cm(0),
        hingeRight: cm(0),
        hasCenterStile: false,
        stileW: cm(0),
        doorIntrusion: cm(0),
      },
    ],
    obstacles: [],
    noObstaclesConfirmed: true,
    noDrillOnly: false,
    ...over,
  };
}

function item(over: Partial<ProductSpec> = {}): ProductSpec {
  return {
    id: 'p',
    name: 'Item',
    price: null,
    productType: 'bin',
    w: cm(20),
    d: cm(30),
    h: cm(20),
    isPullOut: false,
    mount: 'freestanding',
    placement: 'left',
    allowRotate90: false,
    includeInCombo: true,
    sizeSource: 'assembled',
    ...over,
  };
}

const run = (s: SpaceSpec, p: ProductSpec) => evaluateProductFit(s, p, BUFFER, 'cm');

describe('1. Missing measurements give "Need a measurement", never a fit', () => {
  it('blank door opening width is not replaced by the inside width', () => {
    const s = space();
    s.openings[0]!.openingW = cm(null);
    const r = run(s, item());
    expect(r.verdict).toBe('NEED_MORE_INFO');
    expect(r.missing).toContain('door opening width');
    expect(r.verdictSubtitle).toMatch(/door opening width/);
  });

  it('blank hinge is asked for (0 is a valid answer, blank is not)', () => {
    const s = space();
    s.openings[0]!.hingeLeft = cm(null);
    expect(run(s, item()).verdict).toBe('NEED_MORE_INFO');
    s.openings[0]!.hingeLeft = cm(0);
    expect(run(s, item()).verdict).not.toBe('NEED_MORE_INFO');
  });

  it('a declared pipe with no thickness is not skipped', () => {
    const s = space({
      obstacles: [
        { kind: 'pipe', id: 'p1', label: 'Drain', xFromLeft: cm(35), yFromBack: cm(10), diameter: cm(null), lowestH: cm(30) },
      ],
    });
    const r = run(s, item());
    expect(r.verdict).toBe('NEED_MORE_INFO');
    expect(r.missing).toContain('Drain: pipe thickness');
  });

  it('"no pipes" must be confirmed; an empty list is "not checked yet"', () => {
    const unchecked = space({ noObstaclesConfirmed: false });
    const r = run(unchecked, item());
    expect(r.verdict).toBe('NEED_MORE_INFO');
    expect(r.verdictSubtitle).toMatch(/Nothing in the way/);
    expect(run(space({ noObstaclesConfirmed: true }), item()).verdict).toBe('LIKELY_FIT');
  });

  it('a pull-out with a door needs the door-intrusion number', () => {
    const s = space();
    s.openings[0]!.doorIntrusion = cm(null);
    expect(run(s, item({ isPullOut: true })).verdict).toBe('NEED_MORE_INFO');
    expect(run(s, item({ isPullOut: false })).verdict).toBe('LIKELY_FIT');
  });

  it('box size or a self-contradicting listing is never turned into a verdict', () => {
    for (const src of [undefined, 'package', 'unsure'] as const) {
      const r = run(space(), item({ sizeSource: src }));
      expect(r.verdict).toBe('NEED_MORE_INFO');
      expect(r.decoderIssues.some((i) => i.code === 'SIZE_SOURCE_UNCONFIRMED')).toBe(true);
    }
  });
});

describe('2. Pull-out path uses the tray’s real edges at the chosen spot', () => {
  // Single door hinged left: 3 cm hinge + open door sticking in 10 cm.
  // Lane runs 13–67 cm (54 cm wide). A 50 cm tray "fits the lane width" with 4 cm spare,
  // but placed in the middle it spans 10–60 cm and scrapes the open door by 30 mm.
  const s = space();
  s.openings[0] = { ...s.openings[0]!, doorType: 'single', hingeLeft: cm(3), hingeRight: cm(3), doorIntrusion: cm(10) };
  const tray = item({ w: cm(50), isPullOut: true, placement: 'center' });

  it('reports Won’t fit and names where it hits, by how much', () => {
    const r = run(s, tray);
    expect(r.verdict).toBe('WONT_FIT');
    expect(r.verdictSubtitle).toMatch(/open left door/);
    expect(r.verdictSubtitle).toMatch(/3 cm/);
    const check = r.bestOrientation!.checks.find((c) => c.id === 'pull_out_clearance')!;
    expect(check.marginMm).toBeCloseTo(-30, 5);
  });

  it('the same tray placed on the right side of the lane is fine', () => {
    expect(run(s, { ...tray, placement: 'right' }).verdict).toBe('LIKELY_FIT');
  });

  it('a tray over a middle post is blocked and says so', () => {
    const d = space();
    d.openings[0] = { ...d.openings[0]!, hasCenterStile: true, stileW: cm(4) };
    const r = run(d, item({ w: cm(30), isPullOut: true, placement: 'center' }));
    expect(r.verdict).toBe('WONT_FIT');
    expect(r.verdictSubtitle).toMatch(/middle post/);
  });

  it('a hinge alone is reported as the hinge', () => {
    const h = space();
    h.openings[0] = { ...h.openings[0]!, doorType: 'single', hingeLeft: cm(4), hingeRight: cm(0), doorIntrusion: cm(0) };
    // 66 cm lane (4–70); 64 cm tray centred spans 3–67 → hits the left hinge by 1 cm
    const r = run(h, item({ w: cm(64), isPullOut: true, placement: 'center' }));
    expect(r.verdict).toBe('WONT_FIT');
    expect(r.verdictSubtitle).toMatch(/left hinge/);
  });
});

describe('3. Together is only green when every item and the shared layout pass', () => {
  const both = (s: SpaceSpec, a: ProductSpec, b: ProductSpec) => {
    const res: Record<string, ProductFitResult> = { [a.id]: run(s, a), [b.id]: run(s, b) };
    return { res, combo: evaluateComboFit(s, [a, b], res, BUFFER, 'cm') };
  };

  it('an item that is blocked on its own makes Together a no', () => {
    const s = space();
    s.openings[0] = { ...s.openings[0]!, doorType: 'single', hingeLeft: cm(3), hingeRight: cm(3), doorIntrusion: cm(10) };
    const { res, combo } = both(
      s,
      item({ id: 'a', name: 'Tray', w: cm(50), isPullOut: true, placement: 'center' }),
      item({ id: 'b', name: 'Bin', w: cm(5), placement: 'right' })
    );
    expect(res.a!.verdict).toBe('WONT_FIT');
    expect(combo.verdict).toBe('WONT_FIT');
  });

  it('an item that is only tight on its own keeps Together from going green', () => {
    // 69 cm bin in a 70 cm cabinet: 1 cm spare < 12.7 mm buffer → tight on its own
    const s = space({ interior: { w: cm(90), d: cm(50), h: cm(60) } });
    s.openings[0] = { ...s.openings[0]!, openingW: cm(70) };
    const { res, combo } = both(
      s,
      item({ id: 'a', name: 'Wide bin', w: cm(69), placement: 'center' }),
      item({ id: 'b', name: 'Small bin', w: cm(5), d: cm(10), h: cm(10), placement: 'right' })
    );
    expect(res.a!.verdict).toBe('TIGHT_FIT');
    expect(combo.verdict).not.toBe('LIKELY_FIT');
  });

  it('two items that overlap in the shared layout do not fit together', () => {
    const { combo } = both(
      space(),
      item({ id: 'a', name: 'Bin A', placement: 'left' }),
      item({ id: 'b', name: 'Bin B', placement: 'left' })
    );
    expect(combo.verdict).toBe('WONT_FIT');
    expect(combo.collisions.length).toBe(1);
  });

  it('side-by-side items with less than the wiggle-room gap are tight, not green', () => {
    const { combo } = both(
      space(),
      item({ id: 'a', name: 'Bin A', w: cm(35), placement: 'left' }),
      item({ id: 'b', name: 'Bin B', w: cm(34.5), placement: 'right' })
    );
    expect(combo.verdict).toBe('TIGHT_FIT');
    expect(combo.verdictSubtitle).toMatch(/between Bin A and Bin B/);
  });

  it('green only when each item passes and the layout leaves room', () => {
    const { combo } = both(
      space(),
      item({ id: 'a', name: 'Bin A', placement: 'left' }),
      item({ id: 'b', name: 'Bin B', placement: 'right' })
    );
    expect(combo.verdict).toBe('LIKELY_FIT');
  });

  it('an item that turns sideways on its own is turned back if that is what makes room', () => {
    // Bin alone is happier sideways (30 cm wide) but then hits the 50 cm tray; upright (5 cm) it fits.
    const { combo } = both(
      space(),
      item({ id: 'a', name: 'Wide bin', w: cm(50), placement: 'left' }),
      item({ id: 'b', name: 'Small bin', w: cm(5), d: cm(30), placement: 'right', allowRotate90: true })
    );
    expect(combo.collisions.length).toBe(0);
    expect(combo.layout!.b!.effectiveW).toBeCloseTo(50, 5);
    expect(combo.verdict).toBe('LIKELY_FIT');
  });

  it('an unfinished item keeps Together at "Need a measurement"', () => {
    const { combo } = both(
      space(),
      item({ id: 'a', name: 'Bin A' }),
      item({ id: 'b', name: 'Bin B', placement: 'right', d: inch(null) })
    );
    expect(combo.verdict).toBe('NEED_MORE_INFO');
  });
});
