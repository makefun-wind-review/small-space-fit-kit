import { mmOf } from '../core/units';
import type { AppState, ProductSpec } from '../types/schema';

export type FieldErrorMap = Record<string, string>;

export function validateStateFields(state: AppState): FieldErrorMap {
  const errors: FieldErrorMap = {};
  const { space, products } = state;

  const intW = mmOf(space.interior.w);
  const intD = mmOf(space.interior.d);
  const intH = mmOf(space.interior.h);

  if (intW === null || intW <= 0) errors['interior.w'] = 'Must be greater than 0';
  if (intD === null || intD <= 0) errors['interior.d'] = 'Must be greater than 0';
  if (intH === null || intH <= 0) errors['interior.h'] = 'Must be greater than 0';

  const op = space.openings[0];
  if (op) {
    const opW = mmOf(op.openingW);
    const opH = mmOf(op.openingH);
    const hL = mmOf(op.hingeLeft);
    const hR = mmOf(op.hingeRight);
    const intr = mmOf(op.doorIntrusion);
    const stileW = mmOf(op.stileW);

    if (opW !== null && opW <= 0) errors['opening.openingW'] = 'Must be greater than 0';
    else if (opW !== null && intW !== null && opW > intW) {
      errors['opening.openingW'] = 'Wider than interior width';
    }

    if (opH !== null && opH <= 0) errors['opening.openingH'] = 'Must be greater than 0';
    else if (opH !== null && intH !== null && opH > intH) {
      errors['opening.openingH'] = 'Taller than interior height';
    }

    if (hL !== null && hL < 0) errors['opening.hingeLeft'] = 'Cannot be negative';
    if (hR !== null && hR < 0) errors['opening.hingeRight'] = 'Cannot be negative';
    if (intr !== null && intr < 0) errors['opening.doorIntrusion'] = 'Cannot be negative';
    if (op.hasCenterStile && (stileW === null || stileW <= 0)) {
      errors['opening.stileW'] = 'Enter center post width';
    }
  }

  space.obstacles.forEach((obs, idx) => {
    if (obs.kind === 'pipe') {
      const x = mmOf(obs.xFromLeft);
      const y = mmOf(obs.yFromBack);
      const d = mmOf(obs.diameter);
      const h = mmOf(obs.lowestH);
      if (x !== null && (x < 0 || (intW !== null && x > intW))) {
        errors[`obs.${idx}.xFromLeft`] = 'Outside interior width';
      }
      if (y !== null && (y < 0 || (intD !== null && y > intD))) {
        errors[`obs.${idx}.yFromBack`] = 'Outside interior depth';
      }
      if (d === null || d <= 0) errors[`obs.${idx}.diameter`] = 'Must be > 0';
      if (h !== null && (h < 0 || (intH !== null && h > intH))) {
        errors[`obs.${idx}.lowestH`] = 'Outside interior height';
      }
    } else if (obs.kind === 'disposal') {
      const x = mmOf(obs.xFromLeft);
      const y = mmOf(obs.yFromBack);
      const w = mmOf(obs.width);
      const d = mmOf(obs.depth);
      const h = mmOf(obs.bottomH);
      if (x !== null && (x < 0 || (intW !== null && x >= intW))) {
        errors[`obs.${idx}.xFromLeft`] = 'Outside interior width';
      }
      if (y !== null && (y < 0 || (intD !== null && y >= intD))) {
        errors[`obs.${idx}.yFromBack`] = 'Outside interior depth';
      }
      if (w === null || w <= 0) errors[`obs.${idx}.width`] = 'Must be > 0';
      if (d === null || d <= 0) errors[`obs.${idx}.depth`] = 'Must be > 0';
      if (h !== null && (h < 0 || (intH !== null && h > intH))) {
        errors[`obs.${idx}.bottomH`] = 'Outside interior height';
      }
    } else if (obs.kind === 'valve') {
      const x = mmOf(obs.x);
      const y = mmOf(obs.y);
      const h = mmOf(obs.h);
      const r = mmOf(obs.r);
      if (x !== null && (x < 0 || (intW !== null && x > intW))) {
        errors[`obs.${idx}.x`] = 'Outside interior width';
      }
      if (y !== null && (y < 0 || (intD !== null && y > intD))) {
        errors[`obs.${idx}.y`] = 'Outside interior depth';
      }
      if (h !== null && (h < 0 || (intH !== null && h > intH))) {
        errors[`obs.${idx}.h`] = 'Outside interior height';
      }
      if (r === null || r <= 0) errors[`obs.${idx}.r`] = 'Must be > 0';
    }
  });

  for (const prod of products) {
    validateProduct(prod, errors);
  }

  return errors;
}

function validateProduct(prod: ProductSpec, errors: FieldErrorMap): void {
  const id = prod.id;
  const w = mmOf(prod.w);
  const d = mmOf(prod.d);
  const h = mmOf(prod.h);

  if (prod.productType === 'expandable_shelf') {
    const wMin = mmOf(prod.wMin);
    const wMax = mmOf(prod.wMax);
    if (wMin === null || wMin <= 0) errors[`prod.${id}.wMin`] = 'Must be > 0';
    if (wMax === null || wMax <= 0) errors[`prod.${id}.wMax`] = 'Must be > 0';
    if (wMin !== null && wMax !== null && wMin > wMax) {
      errors[`prod.${id}.wMin`] = 'Min width > max width';
    }
  } else if (w === null || w <= 0) {
    errors[`prod.${id}.w`] = 'Must be > 0';
  }

  if (prod.productType !== 'lazy_susan' && (d === null || d <= 0)) {
    errors[`prod.${id}.d`] = 'Must be > 0';
  }

  if (h === null || h <= 0) {
    errors[`prod.${id}.h`] = 'Must be > 0';
  }

  if (prod.productType === 'l_shaped') {
    const topW = mmOf(prod.topTierW);
    const splitH = mmOf(prod.tierSplitH);
    if (topW === null || topW <= 0) errors[`prod.${id}.topTierW`] = 'Must be > 0';
    else if (w !== null && topW > w) {
      errors[`prod.${id}.topTierW`] = 'Wider than base';
    }
    if (splitH === null || splitH <= 0) errors[`prod.${id}.tierSplitH`] = 'Must be > 0';
    else if (h !== null && splitH >= h) {
      errors[`prod.${id}.tierSplitH`] = 'Must be < total height';
    }
  }
}

export function countSectionIssues(
  errors: FieldErrorMap,
  prefix: string
): number {
  return Object.keys(errors).filter((k) => k.startsWith(prefix)).length;
}
