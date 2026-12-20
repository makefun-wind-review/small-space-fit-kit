import { describe, expect, it } from 'vitest';
import { renderDiagramSvg, topClearance } from '../ui/diagramSvg';
import { SPACE_PRESETS } from '../core/presets';

describe('topClearance (top-view obstacle vs product)', () => {
  const rect = { x1: 100, x2: 200, y1: 0, y2: 100 };

  it('reports "none" when the footprints do not overlap', () => {
    expect(topClearance(rect, 300, [{ x1: 300, x2: 400, y1: 0, y2: 100, h: 500 }])).toEqual({ state: 'none' });
  });

  it('reports "above" with the vertical gap when the obstacle sits higher than the item', () => {
    expect(topClearance(rect, 350, [{ x1: 150, x2: 250, y1: 50, y2: 150, h: 254 }])).toEqual({
      state: 'above',
      marginMm: 96,
    });
  });

  it('reports "hit" when the item is taller than the obstacle bottom', () => {
    const res = topClearance(rect, 200, [{ x1: 150, x2: 250, y1: 50, y2: 150, h: 260 }]);
    expect(res.state).toBe('hit');
  });

  it('uses the tightest overlapping piece (L-shaped upper tier)', () => {
    const res = topClearance(rect, 300, [
      { x1: 0, x2: 250, y1: 0, y2: 100, h: 100 },
      { x1: 150, x2: 250, y1: 0, y2: 100, h: 320 },
    ]);
    expect(res).toEqual({ state: 'hit', marginMm: -20 });
  });
});

describe('renderDiagramSvg ids', () => {
  it('screen and print copies do not share pattern ids', () => {
    const factory = Object.values(SPACE_PRESETS)[0]!;
    const base = {
      space: factory(),
      products: [],
      results: {},
      displayUnit: 'in' as const,
      mode: 'combo' as const,
      selectedProductId: '',
    };
    const screen = renderDiagramSvg(base);
    const print = renderDiagramSvg({ ...base, idPrefix: 'print' });
    const ids = (svg: string) => [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const shared = ids(screen).filter((id) => ids(print).includes(id));
    expect(shared).toEqual([]);
    expect(screen).not.toContain('height="auto"');
  });
});
