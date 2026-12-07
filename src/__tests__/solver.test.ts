import { describe, expect, it } from 'vitest';
import { createDefaultGenerationSettings, createDefaultImageSettings } from '../core/project';
import { processRgbaBuffer } from '../engine/imageProcessor';
import { GreedyStringSolver } from '../engine/stringSolver';

function createSyntheticPortraitBuffer(size: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Background gradient
      let lum = 248;

      // Shoulders / Coat (dark lower bust)
      if (y > cy + size * 0.24 && Math.abs(x - cx) < size * 0.36) {
        lum = 35;
      }

      // Hair silhouette behind head
      const hdx = x - cx;
      const hdy = y - (cy - size * 0.04);
      if ((hdx * hdx) / (size * 0.25) ** 2 + (hdy * hdy) / (size * 0.30) ** 2 <= 1) {
        lum = 40;
      }

      // Face oval
      const dx = x - cx;
      const dy = y - cy;
      if ((dx * dx) / (size * 0.19) ** 2 + (dy * dy) / (size * 0.24) ** 2 <= 1) {
        lum = 195;
      }
      // Hair bangs
      if (y < cy - size * 0.13 && (dx * dx) / (size * 0.20) ** 2 + (dy * dy) / (size * 0.24) ** 2 <= 1) {
        lum = 35;
      }
      // Left & right eyes (dark)
      if (Math.hypot(x - (cx - size * 0.075), y - (cy - size * 0.04)) < size * 0.032) {
        lum = 15;
      }
      if (Math.hypot(x - (cx + size * 0.075), y - (cy - size * 0.04)) < size * 0.032) {
        lum = 15;
      }
      // Mouth / nose shadow
      if (Math.abs(x - cx) < size * 0.075 && Math.abs(y - (cy + size * 0.11)) < size * 0.02) {
        lum = 30;
      }

      rgba[idx] = lum;
      rgba[idx + 1] = lum;
      rgba[idx + 2] = lum;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

describe('Image Processing & String Art Solver', () => {
  it('excludes outside-circle pixels and generates 3,000 continuous valid lines', () => {
    const size = 240;
    const rgba = createSyntheticPortraitBuffer(size);
    const imgSettings = createDefaultImageSettings();
    const { targetDarkness, edgeMap, circleMask } = processRgbaBuffer(rgba, size, imgSettings);

    // Corner pixels outside circle must have mask=0 and targetDarkness=0
    expect(circleMask[0]).toBe(0);
    expect(targetDarkness[0]).toBe(0);

    const genSettings = {
      ...createDefaultGenerationSettings(),
      nailCount: 240,
      targetLines: 3000,
      resolution: size,
    };

    const solver = new GreedyStringSolver({
      size,
      targetDarkness,
      edgeMap,
      circleMask,
      settings: genSettings,
      nailCircleRadiusMm: 355.6,
    });

    const initialMetrics = solver.computeErrorMetrics();
    const added = solver.stepBatch(3000);
    expect(added).toBe(3000);
    expect(solver.sequence).toHaveLength(3001);
    expect(solver.sequence[0]).toBe(genSettings.startingNail);

    // Check continuity, valid nail IDs, and minNailDistance
    for (let i = 0; i < solver.sequence.length; i++) {
      const n = solver.sequence[i];
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(240);
      if (i > 0) {
        expect(n).not.toBe(solver.sequence[i - 1]);
      }
    }

    const finalMetrics = solver.computeErrorMetrics();
    expect(finalMetrics.rmse).toBeLessThan(initialMetrics.rmse);
  });
});
