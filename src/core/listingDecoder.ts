import type { DecoderIssue, ProductSpec, ProductType } from '../types/schema';
import { mmOf, MM_PER_INCH } from './units';

/**
 * Only multi-tier / tall shelf types should trigger the < 5" suspected package height warning.
 * Bins, lazy susans, and low stackable drawers are normally under 5" tall.
 */
const MULTI_TIER_TYPES: ReadonlySet<ProductType> = new Set([
  'multi_tier_shelf',
  'l_shaped',
  'expandable_shelf',
]);

const SUSPECTED_PACKAGE_HEIGHT_MM = 5 * MM_PER_INCH; // 127 mm

export function decodeProductListing(product: ProductSpec): DecoderIssue[] {
  const issues: DecoderIssue[] = [];

  const w = mmOf(product.w);
  const d = product.productType === 'lazy_susan' ? w : mmOf(product.d);
  const h = mmOf(product.h);

  if (product.productType === 'expandable_shelf') {
    const wMin = mmOf(product.wMin);
    const wMax = mmOf(product.wMax);
    if (wMin === null || wMin <= 0) {
      issues.push({
        code: 'MISSING_REQUIRED_DIM',
        field: 'wMin',
        message: 'Missing minimum width (contracted) for expandable shelf.',
      });
    }
    if (wMax === null || wMax <= 0) {
      issues.push({
        code: 'MISSING_REQUIRED_DIM',
        field: 'wMax',
        message: 'Missing maximum width (expanded) for expandable shelf.',
      });
    }
    if (wMin !== null && wMax !== null && wMin > wMax) {
      issues.push({
        code: 'INVALID_EXPANDABLE_RANGE',
        field: 'wMin',
        message: 'Minimum width cannot be greater than maximum width.',
      });
    }
  } else if (w === null || w <= 0) {
    issues.push({
      code: 'MISSING_REQUIRED_DIM',
      field: 'w',
      message:
        product.productType === 'lazy_susan'
          ? 'Missing turntable diameter.'
          : 'Missing product width.',
    });
  }

  if (product.productType !== 'lazy_susan' && (d === null || d <= 0)) {
    issues.push({
      code: 'MISSING_REQUIRED_DIM',
      field: 'd',
      message: 'Missing product depth.',
    });
  }

  if (h === null || h <= 0) {
    issues.push({
      code: 'MISSING_REQUIRED_DIM',
      field: 'h',
      message: 'Missing assembled height.',
    });
  }

  // Package-dimension heuristic ONLY for multi-tier shelf types
  if (
    MULTI_TIER_TYPES.has(product.productType) &&
    h !== null &&
    h > 0 &&
    h < SUSPECTED_PACKAGE_HEIGHT_MM
  ) {
    issues.push({
      code: 'SUSPECTED_PACKAGE_DIM',
      field: 'h',
      message:
        'Height is under 5" (12.7 cm) for a multi-tier shelf. Retailers often list flat-pack box height instead of assembled height — check the product description.',
    });
  }

  // L-shaped validation: requires topTierW, tierSplitH, and topTierX
  if (product.productType === 'l_shaped') {
    const topTierW = mmOf(product.topTierW);
    const tierSplitH = mmOf(product.tierSplitH);
    if (topTierW === null || topTierW <= 0) {
      issues.push({
        code: 'INVALID_L_SHAPE',
        field: 'topTierW',
        message: 'Missing upper-tier width for L-shaped organizer.',
      });
    } else if (w !== null && topTierW > w) {
      issues.push({
        code: 'INVALID_L_SHAPE',
        field: 'topTierW',
        message: 'Upper-tier width cannot exceed base width.',
      });
    }
    if (tierSplitH === null || tierSplitH <= 0) {
      issues.push({
        code: 'INVALID_L_SHAPE',
        field: 'tierSplitH',
        message: 'Missing upper-tier start height (tierSplitH) for L-shaped organizer.',
      });
    } else if (h !== null && tierSplitH >= h) {
      issues.push({
        code: 'INVALID_L_SHAPE',
        field: 'tierSplitH',
        message: 'Upper-tier start height must be lower than total assembled height.',
      });
    }
    if (!product.topTierX) {
      issues.push({
        code: 'INVALID_L_SHAPE',
        field: 'topTierX',
        message: 'Select whether the upper tier sits on the left or right side.',
      });
    }
  }

  // The kit never picks between two sets of numbers on its own.
  if (product.sizeSource !== 'assembled') {
    issues.push({
      code: 'SIZE_SOURCE_UNCONFIRMED',
      field: 'sizeSource',
      message:
        product.sizeSource === 'package'
          ? 'These are box sizes. Find the assembled size on the listing and enter that instead.'
          : product.sizeSource === 'unsure'
            ? 'The listing shows two different sizes. Check which one is the assembled size before trusting a result.'
            : 'Say whether these are the assembled sizes or the box sizes.',
    });
  }

  return issues;
}
