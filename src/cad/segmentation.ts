import { computeFrameRadii, generateNailCoordinates } from '../core/nails';
import type {
  FrameSettings,
  NailCoordinate,
  SegmentDefinition,
  SegmentTransform,
} from '../core/types';

export interface SegmentationResult {
  segments: SegmentDefinition[];
  transforms: SegmentTransform[];
  nailsWithSegments: NailCoordinate[];
  usableBedXMm: number;
  usableBedYMm: number;
  fitsAllOnBed: boolean;
  requiresSegmentation: boolean;
  fullRingFitsOnSingleBed: boolean;
  error: string | null;
}

export function getJointDimensions(frame: FrameSettings) {
  const N = Math.max(3, frame.nailCount);
  const pitchMm = (2 * Math.PI * frame.nailCircleRadiusMm) / N;
  const halfPitch = pitchMm / 2;
  const pinRadius =
    frame.frameType === 'typeA'
      ? frame.holeDiameterMm / 2
      : frame.postDiameterMm / 2;

  // Guarantee at least 0.9 mm wall between dovetail pocket and nearest nail/post
  const maxSafeDepth = Math.max(1.2, halfPitch - pinRadius - 0.9);
  const dovetailLengthMm =
    frame.jointType === 'dovetail' ? Math.min(4.2, maxSafeDepth) : 0;

  const neckWidthMm = Math.max(3.0, frame.frameWidthMm * 0.34);
  const headWidthMm = Math.max(neckWidthMm + 1.6, frame.frameWidthMm * 0.52);

  return {
    dovetailLengthMm,
    neckWidthMm,
    headWidthMm,
    clearanceMm: frame.jointClearanceMm,
  };
}

/**
 * Sample 2D footprint points (in CAD XY plane where +Y is 12 o'clock)
 * for an arc segment including outer/inner radius and protruding dovetail/post bounds.
 */
function sampleSegmentFootprint2D(
  seg: SegmentDefinition,
  frame: FrameSettings
): Array<[number, number]> {
  const { innerRadiusMm, outerRadiusMm } = computeFrameRadii(frame);
  const effectiveOuter =
    frame.frameType === 'typeB'
      ? Math.max(outerRadiusMm, frame.nailCircleRadiusMm + frame.postHeadDiameterMm / 2)
      : outerRadiusMm;
  const effectiveInner =
    frame.frameType === 'typeB'
      ? Math.min(innerRadiusMm, frame.nailCircleRadiusMm - frame.postHeadDiameterMm / 2)
      : innerRadiusMm;

  const steps = Math.max(16, Math.ceil((seg.arcAngleRad / Math.PI) * 72));
  const pts: Array<[number, number]> = [];

  for (let i = 0; i <= steps; i++) {
    const t = seg.startAngleRad + (seg.arcAngleRad * i) / steps;
    const s = Math.sin(t);
    const c = Math.cos(t);
    pts.push([effectiveOuter * s, effectiveOuter * c]);
    pts.push([effectiveInner * s, effectiveInner * c]);
  }

  // Include protruding male dovetail tenon at endAngle
  if (frame.jointType === 'dovetail' && seg.arcAngleRad < Math.PI * 1.999) {
    const { dovetailLengthMm, headWidthMm } = getJointDimensions(frame);
    const endAng = seg.endAngleRad;
    const ux = Math.sin(endAng);
    const uy = Math.cos(endAng);
    // Tangent clockwise direction at endAng: (cos(endAng), -sin(endAng))
    const tx = Math.cos(endAng);
    const ty = -Math.sin(endAng);
    const rMid = frame.nailCircleRadiusMm;
    const halfH = headWidthMm / 2;

    pts.push([
      (rMid - halfH) * ux + dovetailLengthMm * tx,
      (rMid - halfH) * uy + dovetailLengthMm * ty,
    ]);
    pts.push([
      (rMid + halfH) * ux + dovetailLengthMm * tx,
      (rMid + halfH) * uy + dovetailLengthMm * ty,
    ]);
  }

  return pts;
}

/**
 * Find the optimal Z-rotation so the segment's 2D bounding box fits best
 * inside (usableX, usableY).
 */
export function computeOptimalBedTransform(
  seg: SegmentDefinition,
  frame: FrameSettings,
  usableX: number,
  usableY: number
): SegmentTransform {
  const pts = sampleSegmentFootprint2D(seg, frame);
  const bedHeightMm =
    frame.frameType === 'typeB'
      ? frame.frameThicknessMm + frame.postHeightMm
      : frame.frameThicknessMm;

  let bestRot = 0;
  let bestMaxRatio = Infinity;
  let bestW = Infinity;
  let bestL = Infinity;
  let bestMinX = 0;
  let bestMaxX = 0;
  let bestMinY = 0;
  let bestMaxY = 0;

  const evalAngle = (rad: number) => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < pts.length; i++) {
      const px = pts[i][0];
      const py = pts[i][1];
      const rx = px * c - py * s;
      const ry = px * s + py * c;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }

    const w = maxX - minX;
    const l = maxY - minY;
    // Also evaluate 90-deg swap by checking ratio against (usableX, usableY)
    const ratio = Math.max(w / usableX, l / usableY);
    if (ratio < bestMaxRatio) {
      bestMaxRatio = ratio;
      bestRot = rad;
      bestW = w;
      bestL = l;
      bestMinX = minX;
      bestMaxX = maxX;
      bestMinY = minY;
      bestMaxY = maxY;
    }
  };

  // Coarse 2-degree scan over 0..180 deg
  for (let deg = 0; deg < 180; deg += 2) {
    evalAngle((deg * Math.PI) / 180);
  }
  // Fine 0.25-degree scan around best
  const centerDeg = (bestRot * 180) / Math.PI;
  for (let d = -2; d <= 2; d += 0.25) {
    evalAngle(((centerDeg + d) * Math.PI) / 180);
  }

  return {
    segmentId: seg.id,
    rotationZRad: bestRot,
    translateXMm: -(bestMinX + bestMaxX) / 2,
    translateYMm: -(bestMinY + bestMaxY) / 2,
    translateZMm: 0, // Bottom face always rests at Z = 0
    bedWidthMm: bestW,
    bedLengthMm: bestL,
    bedHeightMm,
    fitsBuildPlate: bestW <= usableX + 1e-6 && bestL <= usableY + 1e-6,
  };
}

function indexToSegmentId(idx: number): string {
  // A, B, ..., Z, AA, AB...
  if (idx < 26) return String.fromCharCode(65 + idx);
  const first = Math.floor(idx / 26) - 1;
  const second = idx % 26;
  return String.fromCharCode(65 + first) + String.fromCharCode(65 + second);
}

/**
 * Partition N nails into `segmentCount` contiguous arc modules, with cut boundaries
 * strictly placed at angular midpoints between adjacent nails.
 */
function buildPartition(
  nails: NailCoordinate[],
  segmentCount: number
): SegmentDefinition[] {
  const N = nails.length;
  const stepAngle = (Math.PI * 2) / N;
  const segments: SegmentDefinition[] = [];

  if (segmentCount === 1) {
    const startAngleRad = -stepAngle / 2;
    const endAngleRad = startAngleRad + Math.PI * 2;
    segments.push({
      id: 'A',
      label: 'Segment A',
      index: 0,
      startAngleRad,
      endAngleRad,
      arcAngleRad: Math.PI * 2,
      startNailNumber: 1,
      endNailNumber: N,
      nailNumbers: nails.map((n) => n.number),
      nailCount: N,
    });
    return segments;
  }

  const baseCount = Math.floor(N / segmentCount);
  const remainder = N % segmentCount;
  let cursor = 0;

  for (let s = 0; s < segmentCount; s++) {
    const count = baseCount + (s < remainder ? 1 : 0);
    const startNailIdx = cursor;
    const endNailIdx = cursor + count - 1;
    // Cut lines strictly midway between nails:
    // before startNailIdx -> (startNailIdx - 0.5) * stepAngle
    // after endNailIdx -> (endNailIdx + 0.5) * stepAngle
    const startAngleRad = (startNailIdx - 0.5) * stepAngle;
    const endAngleRad = (endNailIdx + 0.5) * stepAngle;
    const nailNumbers: number[] = [];
    for (let k = startNailIdx; k <= endNailIdx; k++) {
      nailNumbers.push(nails[k].number);
    }

    const id = indexToSegmentId(s);
    segments.push({
      id,
      label: `Segment ${id}`,
      index: s,
      startAngleRad,
      endAngleRad,
      arcAngleRad: endAngleRad - startAngleRad,
      startNailNumber: nails[startNailIdx].number,
      endNailNumber: nails[endNailIdx].number,
      nailNumbers,
      nailCount: count,
    });
    cursor += count;
  }

  return segments;
}

export function segmentRingForBuildPlate(frame: FrameSettings): SegmentationResult {
  const usableBedXMm = Math.max(0, frame.bedXMm - 2 * frame.safetyMarginMm);
  const usableBedYMm = Math.max(0, frame.bedYMm - 2 * frame.safetyMarginMm);
  const nails = generateNailCoordinates(frame.nailCount, frame.nailCircleRadiusMm);
  const { outerDiameterMm } = computeFrameRadii(frame);

  if (nails.length < 3 || usableBedXMm < 20 || usableBedYMm < 20) {
    return {
      segments: [],
      transforms: [],
      nailsWithSegments: nails,
      usableBedXMm,
      usableBedYMm,
      fitsAllOnBed: false,
      requiresSegmentation: true,
      fullRingFitsOnSingleBed: false,
      error: 'Invalid nail count or usable build plate dimensions.',
    };
  }

  const fullRingFitsOnSingleBed =
    outerDiameterMm <= usableBedXMm + 1e-6 && outerDiameterMm <= usableBedYMm + 1e-6;

  if (fullRingFitsOnSingleBed) {
    const segments = buildPartition(nails, 1);
    const transforms = [computeOptimalBedTransform(segments[0], frame, usableBedXMm, usableBedYMm)];
    const nailsWithSegments = nails.map((n) => ({ ...n, segmentId: 'A' }));
    return {
      segments,
      transforms,
      nailsWithSegments,
      usableBedXMm,
      usableBedYMm,
      fitsAllOnBed: transforms[0].fitsBuildPlate,
      requiresSegmentation: false,
      fullRingFitsOnSingleBed: true,
      error: null,
    };
  }

  // Search for minimal k >= 2 (up to min(N / 2, 60)) where all segments fit usable bed
  const maxSegments = Math.min(Math.floor(nails.length / 2), 64);
  for (let k = 2; k <= maxSegments; k++) {
    const segments = buildPartition(nails, k);
    const transforms = segments.map((seg) =>
      computeOptimalBedTransform(seg, frame, usableBedXMm, usableBedYMm)
    );
    if (transforms.every((t) => t.fitsBuildPlate)) {
      const nailToSeg = new Map<number, string>();
      for (const seg of segments) {
        for (const num of seg.nailNumbers) {
          nailToSeg.set(num, seg.id);
        }
      }
      const nailsWithSegments = nails.map((n) => ({
        ...n,
        segmentId: nailToSeg.get(n.number),
      }));

      return {
        segments,
        transforms,
        nailsWithSegments,
        usableBedXMm,
        usableBedYMm,
        fitsAllOnBed: true,
        requiresSegmentation: true,
        fullRingFitsOnSingleBed: false,
        error: null,
      };
    }
  }

  return {
    segments: [],
    transforms: [],
    nailsWithSegments: nails,
    usableBedXMm,
    usableBedYMm,
    fitsAllOnBed: false,
    requiresSegmentation: true,
    fullRingFitsOnSingleBed: false,
    error: `Unable to fit frame segments on ${usableBedXMm.toFixed(1)} × ${usableBedYMm.toFixed(1)} mm usable print bed. Increase printer bed size or reduce ring width.`,
  };
}
