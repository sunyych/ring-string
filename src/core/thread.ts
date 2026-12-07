import type { FrameSettings, ThreadConfig, ThreadLengthSummary } from './types';

/**
 * Compute straight-line physical chord distance between two 1-indexed nails:
 * L = 2 * R * sin(pi * d / N)
 * where d = min(|a - b|, N - |a - b|).
 */
export function chordLengthMm(
  nailA: number,
  nailB: number,
  nailCount: number,
  radiusMm: number
): number {
  if (nailCount <= 0 || radiusMm <= 0) return 0;
  const diff = Math.abs(nailA - nailB) % nailCount;
  const d = Math.min(diff, nailCount - diff);
  return 2 * radiusMm * Math.sin((Math.PI * d) / nailCount);
}

export interface StepLengthEntry {
  step: number;          // 1-based step index
  fromNail: number;      // 1-indexed
  toNail: number;        // 1-indexed
  lengthMm: number;      // chord + wrap for this step
  chordMm: number;       // pure chord distance
  cumulativeMm: number;  // running total
}

export function calculateStepLengths(
  sequence: number[],
  nailCount: number,
  radiusMm: number,
  wrapPerNailMm = 0
): StepLengthEntry[] {
  if (sequence.length < 2) return [];
  const entries: StepLengthEntry[] = new Array(sequence.length - 1);
  let cumulativeMm = 0;

  for (let i = 0; i < sequence.length - 1; i++) {
    const fromNail = sequence[i];
    const toNail = sequence[i + 1];
    const chordMm = chordLengthMm(fromNail, toNail, nailCount, radiusMm);
    const lengthMm = chordMm + wrapPerNailMm;
    cumulativeMm += lengthMm;
    entries[i] = {
      step: i + 1,
      fromNail,
      toNail,
      lengthMm,
      chordMm,
      cumulativeMm,
    };
  }
  return entries;
}

function finalizeThreadSummary(
  straightLengthMm: number,
  lineCount: number,
  frame: Pick<FrameSettings, 'frameType' | 'nailDiameterMm' | 'postDiameterMm'>,
  threadConfig: ThreadConfig
): ThreadLengthSummary {
  const contactDiameter =
    frame.frameType === 'typeA' ? frame.nailDiameterMm : frame.postDiameterMm;
  // Half-wrap around each target nail (~pi * d * 0.65) plus user configured extra
  const effectiveWrapPerStepMm =
    threadConfig.wrapPerNailMm > 0
      ? threadConfig.wrapPerNailMm
      : Math.PI * contactDiameter * 0.65;

  const wrapLengthMm = lineCount * effectiveWrapPerStepMm;
  const knotAllowanceMm = lineCount > 0 ? threadConfig.knotAllowanceMm : 0;
  const subtotalMm = straightLengthMm + wrapLengthMm + knotAllowanceMm;
  const wasteBufferMm = subtotalMm * (Math.max(0, threadConfig.wastePercent) / 100);
  const totalWithBufferMm = subtotalMm + wasteBufferMm;
  const totalMeters = totalWithBufferMm / 1000;
  const totalFeet = totalMeters * 3.280839895;
  const spoolM = Math.max(1, threadConfig.spoolLengthMeters);
  const estimatedSpools = totalMeters > 0 ? Math.ceil(totalMeters / spoolM) : 0;

  return {
    straightLengthMm,
    wrapLengthMm,
    knotAllowanceMm,
    subtotalMm,
    wasteBufferMm,
    totalWithBufferMm,
    totalMeters,
    totalFeet,
    recommendedSpoolMeters: spoolM,
    estimatedSpools,
  };
}

export function calculateThreadSummary(
  sequence: number[],
  frame: Pick<FrameSettings, 'nailCount' | 'nailCircleRadiusMm' | 'frameType' | 'nailDiameterMm' | 'postDiameterMm'>,
  threadConfig: ThreadConfig
): ThreadLengthSummary {
  const lineCount = Math.max(0, sequence.length - 1);
  let straightLengthMm = 0;
  for (let i = 0; i < lineCount; i++) {
    straightLengthMm += chordLengthMm(
      sequence[i],
      sequence[i + 1],
      frame.nailCount,
      frame.nailCircleRadiusMm
    );
  }
  return finalizeThreadSummary(straightLengthMm, lineCount, frame, threadConfig);
}

/**
 * Estimate required thread length before a sequence has been generated,
 * using typical portrait chord factor (~1.65 * R) plus wrap, knots, and waste buffer.
 */
export function estimateThreadBeforeGeneration(
  targetLineCount: number,
  frame: Pick<FrameSettings, 'nailCircleRadiusMm' | 'frameType' | 'nailDiameterMm' | 'postDiameterMm'>,
  threadConfig: ThreadConfig
): ThreadLengthSummary {
  const lineCount = Math.max(0, Math.floor(targetLineCount));
  const avgChordMm = 1.65 * Math.max(10, frame.nailCircleRadiusMm);
  return finalizeThreadSummary(lineCount * avgChordMm, lineCount, frame, threadConfig);
}
