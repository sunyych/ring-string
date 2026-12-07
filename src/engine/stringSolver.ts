import { generateNailCoordinates } from '../core/nails';
import type { GenerationSettings } from '../core/types';

export interface SolverInput {
  size: number;
  targetDarkness: Float32Array;
  edgeMap: Float32Array;
  circleMask: Uint8Array;
  settings: GenerationSettings;
  nailCircleRadiusMm: number;
  existingSequence?: number[];
}

export interface SolverProgress {
  currentLine: number;
  targetLines: number;
  elapsedMs: number;
  estimatedRemainingMs: number;
  rmse: number;
  mae: number;
  sequence: number[];
  done: boolean;
}

/**
 * Supercover / Bresenham integer pixel sampler between two points inside [0, size-1].
 * Writes flat pixel indices (y * size + x) into `out` and returns the pixel count.
 */
export function sampleBresenhamLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  out: Int32Array
): number {
  let ix0 = Math.max(0, Math.min(size - 1, Math.round(x0)));
  let iy0 = Math.max(0, Math.min(size - 1, Math.round(y0)));
  const ix1 = Math.max(0, Math.min(size - 1, Math.round(x1)));
  const iy1 = Math.max(0, Math.min(size - 1, Math.round(y1)));

  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  let count = 0;

  while (true) {
    out[count++] = iy0 * size + ix0;
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
  return count;
}

const MAX_PRECOMPUTED_BYTES = 48 * 1024 * 1024; // 48 MB memory budget

interface PrecomputedChordTable {
  offsets: Int32Array; // pairIdx -> start in pixels
  lengths: Int32Array; // pairIdx -> pixel count
  pixels: Int32Array;
  nailCount: number;
}

function pairIndex(a: number, b: number, n: number): number {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  // Upper triangle indexing: sum_{k=0}^{lo-1} (n - 1 - k) + (hi - lo - 1)
  return lo * n - ((lo * (lo + 1)) >> 1) + (hi - lo - 1);
}

export function computeLineDeposit(
  size: number,
  nailCircleRadiusMm: number,
  threadDiameterMm: number,
  lineOpacity: number
): number {
  const pxRadius = size * 0.48;
  const pxPerMm = pxRadius / Math.max(20, nailCircleRadiusMm);
  const physicalThreadPx = threadDiameterMm * pxPerMm;
  const widthScale = Math.max(0.1, Math.min(1.4, physicalThreadPx * 1.15));
  return Math.max(0.015, Math.min(0.35, lineOpacity * widthScale));
}

/**
 * Stateful Greedy String Art Solver supporting incremental stepping,
 * pause/resume, and continuing to higher line counts without starting over.
 */
export class GreedyStringSolver {
  readonly size: number;
  readonly nailCount: number;
  readonly nailPxX: Float32Array;
  readonly nailPxY: Float32Array;
  readonly target: Float32Array;
  readonly weights: Float32Array;
  readonly canvas: Float32Array;
  readonly residual: Float32Array;
  readonly circleMask: Uint8Array;
  readonly edgeCounts: Uint16Array;
  readonly lineDeposit: number;
  readonly minNailDistance: number;
  readonly maxEdgeRepetition: number;
  readonly sequence: number[]; // 1-indexed nail numbers

  private precomputed: PrecomputedChordTable | null = null;
  private scratchLine: Int32Array;
  private currentNailIdx: number;
  private prevNailIdx: number;
  private insideCount = 0;

  constructor(input: SolverInput) {
    this.size = input.size;
    this.nailCount = input.settings.nailCount;
    this.circleMask = input.circleMask;
    this.minNailDistance = Math.max(1, input.settings.minNailDistance);
    this.maxEdgeRepetition = Math.max(1, input.settings.maxEdgeRepetition);

    const pxRadius = input.size * 0.48;
    this.lineDeposit = computeLineDeposit(
      input.size,
      input.nailCircleRadiusMm,
      input.settings.threadDiameterMm,
      input.settings.lineOpacity
    );

    const coords = generateNailCoordinates(this.nailCount, pxRadius);
    const half = this.size / 2;
    this.nailPxX = new Float32Array(this.nailCount);
    this.nailPxY = new Float32Array(this.nailCount);
    for (let i = 0; i < this.nailCount; i++) {
      this.nailPxX[i] = half + coords[i].xMm;
      this.nailPxY[i] = half + coords[i].yMm;
    }

    const total = this.size * this.size;
    this.target = new Float32Array(total);
    this.weights = new Float32Array(total);
    this.canvas = new Float32Array(total);
    this.residual = new Float32Array(total);

    const contrastPow = Math.max(0.5, Math.min(2.0, input.settings.contrastWeight));
    const edgeWeight = Math.max(0, Math.min(2.0, input.settings.edgeDetailWeight));

    for (let i = 0; i < total; i++) {
      if (this.circleMask[i] === 0) continue;
      this.insideCount++;
      const t = Math.pow(Math.max(0, Math.min(1, input.targetDarkness[i])), contrastPow);
      this.target[i] = t;
      this.residual[i] = t;
      this.weights[i] = 1 + edgeWeight * input.edgeMap[i];
    }

    this.edgeCounts = new Uint16Array(this.nailCount * this.nailCount);
    this.scratchLine = new Int32Array(this.size * 3);

    this.maybeBuildPrecomputedTable();

    if (input.existingSequence && input.existingSequence.length >= 1) {
      this.sequence = [...input.existingSequence];
      this.replayExistingSequence();
    } else {
      const startIdx = Math.max(0, Math.min(this.nailCount - 1, input.settings.startingNail - 1));
      this.sequence = [startIdx + 1];
      this.currentNailIdx = startIdx;
      this.prevNailIdx = -1;
    }
    this.currentNailIdx = this.sequence[this.sequence.length - 1] - 1;
    this.prevNailIdx =
      this.sequence.length >= 2 ? this.sequence[this.sequence.length - 2] - 1 : -1;
  }

  private maybeBuildPrecomputedTable(): void {
    const n = this.nailCount;
    const totalPairs = (n * (n - 1)) / 2;
    const avgPixels = Math.ceil(this.size * 0.72);
    const estBytes = totalPairs * avgPixels * 4;
    if (estBytes > MAX_PRECOMPUTED_BYTES) {
      this.precomputed = null;
      return;
    }

    const offsets = new Int32Array(totalPairs);
    const lengths = new Int32Array(totalPairs);
    // Conservative initial buffer
    let buf = new Int32Array(totalPairs * avgPixels);
    let cursor = 0;

    for (let a = 0; a < n; a++) {
      const ax = this.nailPxX[a];
      const ay = this.nailPxY[a];
      for (let b = a + 1; b < n; b++) {
        const pIdx = pairIndex(a, b, n);
        const len = sampleBresenhamLine(
          ax,
          ay,
          this.nailPxX[b],
          this.nailPxY[b],
          this.size,
          this.scratchLine
        );
        if (cursor + len > buf.length) {
          const grown = new Int32Array(Math.max(buf.length * 1.5, cursor + len + 4096));
          grown.set(buf);
          buf = grown;
        }
        offsets[pIdx] = cursor;
        lengths[pIdx] = len;
        buf.set(this.scratchLine.subarray(0, len), cursor);
        cursor += len;
      }
    }

    this.precomputed = {
      offsets,
      lengths,
      pixels: buf.subarray(0, cursor),
      nailCount: n,
    };
  }

  private getLinePixels(a: number, b: number): { arr: Int32Array; start: number; len: number } {
    if (this.precomputed) {
      const pIdx = pairIndex(a, b, this.nailCount);
      return {
        arr: this.precomputed.pixels,
        start: this.precomputed.offsets[pIdx],
        len: this.precomputed.lengths[pIdx],
      };
    }
    const len = sampleBresenhamLine(
      this.nailPxX[a],
      this.nailPxY[a],
      this.nailPxX[b],
      this.nailPxY[b],
      this.size,
      this.scratchLine
    );
    return { arr: this.scratchLine, start: 0, len };
  }

  private replayExistingSequence(): void {
    for (let s = 0; s < this.sequence.length - 1; s++) {
      const a = this.sequence[s] - 1;
      const b = this.sequence[s + 1] - 1;
      if (a < 0 || a >= this.nailCount || b < 0 || b >= this.nailCount || a === b) continue;
      this.commitLine(a, b);
    }
  }

  private commitLine(a: number, b: number): void {
    const { arr, start, len } = this.getLinePixels(a, b);
    const d = this.lineDeposit;
    for (let k = 0; k < len; k++) {
      const idx = arr[start + k];
      if (this.circleMask[idx] === 0) continue;
      this.canvas[idx] = Math.min(1.0, this.canvas[idx] + d);
      this.residual[idx] = this.target[idx] - this.canvas[idx];
    }
    this.edgeCounts[a * this.nailCount + b]++;
    this.edgeCounts[b * this.nailCount + a]++;
  }

  /**
   * Perform a batch of greedy steps. Returns number of lines actually added.
   */
  stepBatch(stepsToRun: number): number {
    const n = this.nailCount;
    const minDist = this.minNailDistance;
    const maxRep = this.maxEdgeRepetition;
    const halfD = 0.5 * this.lineDeposit;
    let added = 0;

    for (let s = 0; s < stepsToRun; s++) {
      const cur = this.currentNailIdx;
      let bestCandidate = -1;
      let bestScore = -Infinity;

      for (let cand = 0; cand < n; cand++) {
        if (cand === cur || cand === this.prevNailIdx) continue;
        const diff = Math.abs(cand - cur);
        const circularDist = Math.min(diff, n - diff);
        if (circularDist < minDist) continue;
        if (this.edgeCounts[cur * n + cand] >= maxRep) continue;

        const { arr, start, len } = this.getLinePixels(cur, cand);
        if (len <= 0) continue;

        let weightedGain = 0;
        let activePixels = 0;
        for (let k = 0; k < len; k++) {
          const p = arr[start + k];
          if (this.circleMask[p] === 0) continue;
          activePixels++;
          weightedGain += this.weights[p] * (this.residual[p] - halfD);
        }
        if (activePixels === 0) continue;

        const score = weightedGain / activePixels;
        if (score > bestScore) {
          bestScore = score;
          bestCandidate = cand;
        }
      }

      // Fallback if strict edge repetition or minDist blocked every candidate
      if (bestCandidate === -1) {
        for (let cand = 0; cand < n; cand++) {
          if (cand === cur || cand === this.prevNailIdx) continue;
          const diff = Math.abs(cand - cur);
          if (Math.min(diff, n - diff) < 2) continue;
          const { arr, start, len } = this.getLinePixels(cur, cand);
          let sum = 0;
          let active = 0;
          for (let k = 0; k < len; k++) {
            const p = arr[start + k];
            if (this.circleMask[p] === 0) continue;
            active++;
            sum += this.residual[p] - halfD;
          }
          if (active > 0) {
            const sc = sum / active;
            if (sc > bestScore) {
              bestScore = sc;
              bestCandidate = cand;
            }
          }
        }
      }

      if (bestCandidate === -1) break;

      this.commitLine(cur, bestCandidate);
      this.sequence.push(bestCandidate + 1);
      this.prevNailIdx = cur;
      this.currentNailIdx = bestCandidate;
      added++;
    }

    return added;
  }

  getLineCount(): number {
    return Math.max(0, this.sequence.length - 1);
  }

  computeErrorMetrics(): { rmse: number; mae: number } {
    if (this.insideCount === 0) return { rmse: 0, mae: 0 };
    let sqSum = 0;
    let absSum = 0;
    const len = this.target.length;
    for (let i = 0; i < len; i++) {
      if (this.circleMask[i] === 0) continue;
      const diff = this.target[i] - this.canvas[i];
      sqSum += diff * diff;
      absSum += Math.abs(diff);
    }
    return {
      rmse: Math.sqrt(sqSum / this.insideCount),
      mae: absSum / this.insideCount,
    };
  }
}
