import type { AllowancePreset, DisplayUnit, Measurement } from '../types/schema';

export const MM_PER_INCH = 25.4;
export const MM_PER_CM = 10;

export function toMm(value: number, unit: DisplayUnit): number {
  return unit === 'in' ? value * MM_PER_INCH : value * MM_PER_CM;
}

export function fromMm(mm: number, unit: DisplayUnit): number {
  return unit === 'in' ? mm / MM_PER_INCH : mm / MM_PER_CM;
}

export function makeMeasurement(
  value: number | null,
  unit: DisplayUnit
): Measurement {
  if (value === null || Number.isNaN(value)) {
    return { value: null, unit, mm: null };
  }
  return {
    value,
    unit,
    mm: toMm(value, unit),
  };
}

export function mmOf(m: Measurement | undefined | null): number | null {
  if (!m) return null;
  if (m.mm !== null && !Number.isNaN(m.mm)) return m.mm;
  if (m.value !== null && !Number.isNaN(m.value)) return toMm(m.value, m.unit);
  return null;
}

/**
 * Returns the exact string for an input field without introducing rounding drift
 * when the displayUnit matches the unit the user originally typed.
 */
export function formatInputValue(
  m: Measurement | undefined | null,
  displayUnit: DisplayUnit
): string {
  if (!m || m.mm === null || Number.isNaN(m.mm)) return '';
  if (m.unit === displayUnit && m.value !== null) {
    return String(m.value);
  }
  const converted = fromMm(m.mm, displayUnit);
  return String(Number(converted.toFixed(2)));
}

export function formatDimension(
  mm: number | null | undefined,
  displayUnit: DisplayUnit,
  withSign = false
): string {
  if (mm === null || mm === undefined || Number.isNaN(mm)) return '—';
  const val = fromMm(mm, displayUnit);
  const rounded = Number(val.toFixed(2));
  const sign = withSign && rounded > 0 ? '+' : '';
  const suffix = displayUnit === 'in' ? '"' : ' cm';
  return `${sign}${rounded}${suffix}`;
}

export const ALLOWANCE_PRESETS: Record<DisplayUnit, AllowancePreset[]> = {
  in: [
    { id: 'tight_in', label: '0.25" (Snug)', value: 0.25, unit: 'in', mm: toMm(0.25, 'in') },
    { id: 'std_in', label: '0.5" (Recommended)', value: 0.5, unit: 'in', mm: toMm(0.5, 'in') },
    { id: 'extra_in', label: '1.0" (Generous)', value: 1.0, unit: 'in', mm: toMm(1.0, 'in') },
  ],
  cm: [
    { id: 'tight_cm', label: '0.5 cm (Snug)', value: 0.5, unit: 'cm', mm: toMm(0.5, 'cm') },
    { id: 'std_cm', label: '1.0 cm (Recommended)', value: 1.0, unit: 'cm', mm: toMm(1.0, 'cm') },
    { id: 'extra_cm', label: '2.5 cm (Generous)', value: 2.5, unit: 'cm', mm: toMm(2.5, 'cm') },
  ],
};

export function getDefaultAllowance(unit: DisplayUnit): Measurement {
  const preset = ALLOWANCE_PRESETS[unit][1]!;
  return { value: preset.value, unit: preset.unit, mm: preset.mm };
}
