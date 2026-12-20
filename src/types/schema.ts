export type DisplayUnit = 'in' | 'cm';

export type PaperSize = 'letter' | 'a4';

export type SpaceCategory =
  | 'under_sink'
  | 'bathroom_vanity'
  | 'closet'
  | 'narrow_gap'
  | 'custom';

export type ProductType =
  | 'bin'
  | 'lazy_susan'
  | 'stackable_drawer'
  | 'expandable_shelf'
  | 'multi_tier_shelf'
  | 'l_shaped';

export type MountType = 'freestanding' | 'adhesive' | 'screw';

export type PlacementZone = 'left' | 'right' | 'center';

export type VerdictCode =
  | 'LIKELY_FIT'
  | 'TIGHT_FIT'
  | 'WONT_FIT'
  | 'NEED_MORE_INFO';

/**
 * Stores the exact user-entered value & unit alongside the canonical mm value.
 * Switching display units never mutates the original entry until the user edits it.
 */
export interface Measurement {
  value: number | null;
  unit: DisplayUnit;
  mm: number | null;
}

export interface SpaceOpening {
  id: string;
  label: string;
  doorType: 'none' | 'single' | 'double';
  openingW: Measurement;
  openingH: Measurement;
  hingeLeft: Measurement;
  hingeRight: Measurement;
  hasCenterStile: boolean;
  stileW: Measurement;
  /** How far an open door / hardware intrudes into the pull-out path */
  doorIntrusion: Measurement;
  /** Optional max door opening angle in degrees (default 90+) */
  maxOpenAngle?: number;
}

export interface PipeObstacle {
  kind: 'pipe';
  id: string;
  label: string;
  /** Distance from interior left wall to pipe center */
  xFromLeft: Measurement;
  /** Distance from interior back wall to pipe center */
  yFromBack: Measurement;
  diameter: Measurement;
  /** Height from cabinet floor to bottom of horizontal drain/P-trap */
  lowestH: Measurement;
}

export interface DisposalObstacle {
  kind: 'disposal';
  id: string;
  label: string;
  /** Distance from interior left wall to left edge of disposal */
  xFromLeft: Measurement;
  /** Distance from interior back wall to back edge of disposal */
  yFromBack: Measurement;
  width: Measurement;
  depth: Measurement;
  /** Height from cabinet floor to bottom of disposal unit */
  bottomH: Measurement;
}

export interface ValveZoneObstacle {
  kind: 'valve';
  id: string;
  label: string;
  /** Center X from left wall */
  x: Measurement;
  /** Center Y from back wall */
  y: Measurement;
  /** Height from floor */
  h: Measurement;
  /** Required hand-clearance radius around shutoff valve */
  r: Measurement;
}

export type SpaceObstacle = PipeObstacle | DisposalObstacle | ValveZoneObstacle;

export interface SpaceSpec {
  id: string;
  name: string;
  category: SpaceCategory;
  interior: {
    w: Measurement;
    d: Measurement;
    h: Measurement;
  };
  openings: SpaceOpening[];
  obstacles: SpaceObstacle[];
  /**
   * The user has looked and confirmed there is nothing in the way.
   * An empty obstacle list without this flag means "not checked yet", not "no pipes".
   */
  noObstaclesConfirmed?: boolean;
  noDrillOnly: boolean;
}

/** Where the W/D/H numbers came from. Only 'assembled' is trusted for a verdict. */
export type SizeSource = 'assembled' | 'package' | 'unsure';

export interface ProductSpec {
  id: string;
  name: string;
  price: number | null;
  productType: ProductType;
  /** Standard width (or diameter for lazy_susan, or target width for expandable) */
  w: Measurement;
  /** For expandable_shelf: minimum contracted width */
  wMin?: Measurement;
  /** For expandable_shelf: maximum expanded width */
  wMax?: Measurement;
  /** Standard depth (ignored/mirrors diameter for lazy_susan) */
  d: Measurement;
  /** Assembled height */
  h: Measurement;
  /** For l_shaped: width of the narrower upper tier */
  topTierW?: Measurement;
  /** For l_shaped: height from floor where upper tier begins */
  tierSplitH?: Measurement;
  /** For l_shaped: which side of the base the upper tier sits on */
  topTierX?: 'left' | 'right';
  /** Pull-out / sliding drawer extension distance */
  isPullOut: boolean;
  pullOutTravel?: Measurement;
  mount: MountType;
  placement: PlacementZone;
  allowRotate90: boolean;
  /** Include this item in simultaneous Combo Fit check */
  includeInCombo: boolean;
  /** Whether the entered sizes are the assembled size, the box size, or the listing disagrees with itself */
  sizeSource?: SizeSource;
}

export interface AllowancePreset {
  id: string;
  label: string;
  value: number;
  unit: DisplayUnit;
  mm: number;
}

export interface AppState {
  version: 1;
  displayUnit: DisplayUnit;
  allowance: Measurement;
  paperSize: PaperSize;
  selectedProductId: string;
  space: SpaceSpec;
  products: [ProductSpec, ProductSpec, ProductSpec];
}

export interface DecoderIssue {
  code:
    | 'MISSING_REQUIRED_DIM'
    | 'SUSPECTED_PACKAGE_DIM'
    | 'INVALID_L_SHAPE'
    | 'INVALID_EXPANDABLE_RANGE'
    | 'SIZE_SOURCE_UNCONFIRMED';
  field: string;
  message: string;
}

export interface ConstraintCheck {
  id:
    | 'interior_fit'
    | 'door_pass_through'
    | 'pull_out_clearance'
    | 'obstacle_clearance'
    | 'valve_access'
    | 'renter_compliance';
  label: string;
  hard: boolean;
  passed: boolean;
  /** Raw margin = available - required (in mm). Negative means fails. */
  marginMm: number | null;
  detail: string;
}

export interface OrientationEvaluation {
  orientationDeg: 0 | 90;
  effectiveW: number;
  effectiveD: number;
  effectiveH: number;
  /** Placement box in space coordinates (mm from left wall, mm from back wall) */
  box: { x1: number; x2: number; y1: number; y2: number; z1: number; z2: number };
  checks: ConstraintCheck[];
  allHardPassed: boolean;
  minHardMarginMm: number;
  tightestConstraint: ConstraintCheck | null;
}

export interface ProductFitResult {
  productId: string;
  verdict: VerdictCode;
  verdictTitle: string;
  verdictSubtitle: string;
  decoderIssues: DecoderIssue[];
  bestOrientation: OrientationEvaluation | null;
  orientationsTested: OrientationEvaluation[];
  warnings: string[];
  /** Plain-language names of measurements that must be filled in before a verdict is given */
  missing?: string[];
  marginsSummary: {
    widthMm: number | null;
    depthMm: number | null;
    heightMm: number | null;
    doorWidthMm: number | null;
    doorHeightMm: number | null;
  };
}

export interface ComboFitResult {
  productIds: string[];
  verdict: VerdictCode;
  verdictTitle: string;
  verdictSubtitle: string;
  totalUsedWidthMm: number;
  availableWidthMm: number;
  remainingWidthMm: number;
  /** The orientation each item takes in the shared layout (may differ from its solo best) */
  layout?: Record<string, OrientationEvaluation>;
  collisions: Array<{
    productAId: string;
    productBId: string;
    overlapMm: number;
    detail: string;
  }>;
  reasons: string[];
}
