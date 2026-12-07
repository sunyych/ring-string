import type { LengthUnit, SizeMeasureMode } from './types';

export const MM_PER_INCH = 25.4;
export const MM_PER_CM = 10;

export function toMm(value: number, unit: LengthUnit): number {
  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * MM_PER_CM;
    case 'in':
      return value * MM_PER_INCH;
  }
}

export function fromMm(mm: number, unit: LengthUnit): number {
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / MM_PER_CM;
    case 'in':
      return mm / MM_PER_INCH;
  }
}

/**
 * Convert a user-entered size value (in unit, interpreted as either radius or diameter)
 * into canonical nail-circle radius in millimeters.
 */
export function inputSizeToRadiusMm(
  value: number,
  unit: LengthUnit,
  mode: SizeMeasureMode
): number {
  const mm = toMm(value, unit);
  return mode === 'diameter' ? mm / 2 : mm;
}

/**
 * Convert canonical nail-circle radius in millimeters into user-facing display value.
 */
export function radiusMmToDisplayValue(
  radiusMm: number,
  unit: LengthUnit,
  mode: SizeMeasureMode
): number {
  const mm = mode === 'diameter' ? radiusMm * 2 : radiusMm;
  return fromMm(mm, unit);
}

export function formatLength(mm: number, unit: LengthUnit, decimals = 1): string {
  const val = fromMm(mm, unit);
  return `${val.toFixed(decimals)} ${unit}`;
}

export const RECOMMENDED_RADIUS_INCHES = [6, 8, 10, 12, 14, 16, 18] as const;
export const RECOMMENDED_NAIL_COUNTS = [100, 150, 180, 200, 240, 300, 360, 400] as const;
