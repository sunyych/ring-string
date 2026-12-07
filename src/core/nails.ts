import type { FrameSettings, NailCoordinate } from './types';

export interface NailSpacingMetrics {
  arcSpacingMm: number;
  chordSpacingMm: number;
  effectivePinDiameterMm: number;
  netClearanceMm: number;
  holeWallThicknessMm: number;
  recommendedNailCount: number;
  tooDenseWarning: string | null;
  labelSpaceWarning: string | null;
}

export interface FrameRadii {
  nailCircleRadiusMm: number;
  nailCircleDiameterMm: number;
  innerRadiusMm: number;
  innerDiameterMm: number;
  outerRadiusMm: number;
  outerDiameterMm: number;
}

export function computeFrameRadii(frame: Pick<FrameSettings, 'nailCircleRadiusMm' | 'frameWidthMm'>): FrameRadii {
  const nailCircleRadiusMm = frame.nailCircleRadiusMm;
  const halfW = frame.frameWidthMm / 2;
  const innerRadiusMm = Math.max(0, nailCircleRadiusMm - halfW);
  const outerRadiusMm = nailCircleRadiusMm + halfW;
  return {
    nailCircleRadiusMm,
    nailCircleDiameterMm: nailCircleRadiusMm * 2,
    innerRadiusMm,
    innerDiameterMm: innerRadiusMm * 2,
    outerRadiusMm,
    outerDiameterMm: outerRadiusMm * 2,
  };
}

/**
 * Convert clockwise angle from 12 o'clock (in radians) to a clock label (e.g. "12:00", "9:36").
 */
export function thetaToClockLabel(thetaRad: number): string {
  const twoPi = Math.PI * 2;
  const norm = ((thetaRad % twoPi) + twoPi) % twoPi;
  let totalMinutes = Math.round((norm / twoPi) * 12 * 60) % (12 * 60);
  if (totalMinutes < 0) totalMinutes += 12 * 60;
  let hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) hours = 12;
  return `${hours}:${minutes.toString().padStart(2, '0')}`;
}

/**
 * Unified Nail Coordinate System shared across String Art Solver, 2D Preview,
 * Three.js 3D Preview, STL Generator, Build Mode, SVG, and PDF Export.
 *
 * Nail 1 (index 0) sits at 12 o'clock (theta = 0) and numbering increases clockwise.
 * - 2D/Canvas convention (spec): x = R * sin(theta), y = -R * cos(theta)
 * - 3D/CAD right-handed XY convention (+Y at 12 o'clock): x = R * sin(theta), cadY = R * cos(theta)
 */
export function generateNailCoordinates(
  nailCount: number,
  nailCircleRadiusMm: number
): NailCoordinate[] {
  if (!Number.isInteger(nailCount) || nailCount < 3) {
    return [];
  }
  const coords: NailCoordinate[] = new Array(nailCount);
  const twoPiOverN = (Math.PI * 2) / nailCount;

  for (let i = 0; i < nailCount; i++) {
    const thetaRad = twoPiOverN * i;
    const sinT = Math.sin(thetaRad);
    const cosT = Math.cos(thetaRad);
    const xMm = nailCircleRadiusMm * sinT;
    const yMm = -nailCircleRadiusMm * cosT;
    const cadYMm = nailCircleRadiusMm * cosT;

    coords[i] = {
      index: i,
      number: i + 1,
      thetaRad,
      xMm: Math.abs(xMm) < 1e-12 ? 0 : xMm,
      yMm: Math.abs(yMm) < 1e-12 ? 0 : yMm,
      cadYMm: Math.abs(cadYMm) < 1e-12 ? 0 : cadYMm,
      clockLabel: thetaToClockLabel(thetaRad),
    };
  }
  return coords;
}

export function computeNailSpacingMetrics(frame: FrameSettings): NailSpacingMetrics {
  const N = Math.max(3, Math.floor(frame.nailCount));
  const R = Math.max(10, frame.nailCircleRadiusMm);
  const circumference = 2 * Math.PI * R;
  const arcSpacingMm = circumference / N;
  const chordSpacingMm = 2 * R * Math.sin(Math.PI / N);

  const effectivePinDiameterMm =
    frame.frameType === 'typeA'
      ? Math.max(frame.nailDiameterMm, frame.holeDiameterMm)
      : Math.max(frame.postDiameterMm, frame.postHeadDiameterMm);

  const netClearanceMm = chordSpacingMm - effectivePinDiameterMm;
  const holeWallThicknessMm =
    frame.frameType === 'typeA'
      ? Math.min(
          chordSpacingMm - frame.holeDiameterMm,
          (frame.frameWidthMm - frame.holeDiameterMm) / 2
        )
      : Math.min(
          chordSpacingMm - frame.postDiameterMm,
          (frame.frameWidthMm - frame.postDiameterMm) / 2
        );

  // Target ~9.3 mm spacing for comfortable winding and clean numbers (gives ~240 for R=355.6 mm)
  const rawRec = Math.round(circumference / 9.3 / 10) * 10;
  const recommendedNailCount = Math.min(400, Math.max(100, rawRec));

  let tooDenseWarning: string | null = null;
  if (netClearanceMm < 1.5) {
    tooDenseWarning = `Pins are too dense: net clearance is only ${netClearanceMm.toFixed(2)} mm (recommended >= 2.0 mm). Reduce nail count or increase ring radius.`;
  } else if (netClearanceMm < 2.5) {
    tooDenseWarning = `Tight pin clearance (${netClearanceMm.toFixed(2)} mm). Winding thicker threads may feel crowded.`;
  }

  let labelSpaceWarning: string | null = null;
  if (chordSpacingMm < 6.5) {
    labelSpaceWarning = `Limited label space (${chordSpacingMm.toFixed(1)} mm pitch): consider numbering every 5th or 10th nail or reducing nail count.`;
  }

  return {
    arcSpacingMm,
    chordSpacingMm,
    effectivePinDiameterMm,
    netClearanceMm,
    holeWallThicknessMm,
    recommendedNailCount,
    tooDenseWarning,
    labelSpaceWarning,
  };
}
