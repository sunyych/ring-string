import { describe, expect, it } from 'vitest';
import {
  computeFrameRadii,
  computeNailSpacingMetrics,
  generateNailCoordinates,
  thetaToClockLabel,
} from '../core/nails';
import {
  createDefaultFrameSettings,
  createDefaultImageSettings,
  createNewProject,
  deriveProjectStatus,
  getActiveSequence,
  validateProjectImport,
} from '../core/project';
import {
  calculateStepLengths,
  calculateThreadSummary,
  chordLengthMm,
  estimateThreadBeforeGeneration,
} from '../core/thread';
import { fromMm, inputSizeToRadiusMm, toMm } from '../core/units';
import { hasErrors, validateFrameSettings, validateGenerationSettings } from '../core/validation';

describe('Units & Nail Coordinate System', () => {
  it('converts inches, cm, mm and radius/diameter consistently', () => {
    expect(toMm(14, 'in')).toBeCloseTo(355.6, 5);
    expect(fromMm(711.2, 'in')).toBeCloseTo(28, 5);
    expect(inputSizeToRadiusMm(28, 'in', 'diameter')).toBeCloseTo(355.6, 5);
    expect(inputSizeToRadiusMm(14, 'in', 'radius')).toBeCloseTo(355.6, 5);
    expect(toMm(35.56, 'cm')).toBeCloseTo(355.6, 5);
  });

  it('places Nail 1 at 12 o-clock and advances clockwise with exact coordinates', () => {
    const N = 240;
    const R = 355.6;
    const nails = generateNailCoordinates(N, R);
    expect(nails).toHaveLength(240);

    // Nail 1 at 12:00 -> (0, -R) in 2D canvas, (0, +R) in 3D CAD
    expect(nails[0].number).toBe(1);
    expect(nails[0].xMm).toBeCloseTo(0, 6);
    expect(nails[0].yMm).toBeCloseTo(-R, 6);
    expect(nails[0].cadYMm).toBeCloseTo(R, 6);
    expect(nails[0].clockLabel).toBe('12:00');

    // Nail 61 (quarter turn = 3:00) -> (+R, 0)
    expect(nails[60].number).toBe(61);
    expect(nails[60].xMm).toBeCloseTo(R, 4);
    expect(nails[60].yMm).toBeCloseTo(0, 4);
    expect(nails[60].clockLabel).toBe('3:00');

    // Nail 193 of 240 -> 192/240 = 0.8 * 12h = 9.6h = 9:36 (exact spec example)
    expect(nails[192].number).toBe(193);
    expect(nails[192].clockLabel).toBe('9:36');
    expect(thetaToClockLabel(Math.PI)).toBe('6:00');

    // Verify all nail numbers are unique 1..240 and uniform spacing
    const numbers = new Set(nails.map((n) => n.number));
    expect(numbers.size).toBe(240);
    const expectedPitch = 2 * R * Math.sin(Math.PI / N);
    for (let i = 0; i < N; i++) {
      const a = nails[i];
      const b = nails[(i + 1) % N];
      const dist = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
      expect(dist).toBeCloseTo(expectedPitch, 6);
    }
  });

  it('computes frame radii & spacing warnings', () => {
    const frame = createDefaultFrameSettings();
    const radii = computeFrameRadii(frame);
    expect(radii.nailCircleDiameterMm).toBeCloseTo(711.2, 4);
    expect(radii.outerDiameterMm).toBeCloseTo(711.2 + 18, 4);
    expect(radii.innerDiameterMm).toBeCloseTo(711.2 - 18, 4);

    const spacing = computeNailSpacingMetrics(frame);
    expect(spacing.chordSpacingMm).toBeCloseTo(9.31, 1);
    expect(spacing.tooDenseWarning).toBeNull();
  });
});

describe('Thread Length & Validation', () => {
  it('computes chord lengths L = 2R*sin(pi*d/N) and buffer totals accurately', () => {
    const R = 355.6;
    const N = 240;
    // Opposite nails (d = 120) -> diameter 711.2 mm
    expect(chordLengthMm(1, 121, N, R)).toBeCloseTo(2 * R, 5);
    // Adjacent nails (d = 1)
    expect(chordLengthMm(1, 240, N, R)).toBeCloseTo(2 * R * Math.sin(Math.PI / N), 5);

    const seq = [1, 121, 1];
    const steps = calculateStepLengths(seq, N, R, 0);
    expect(steps).toHaveLength(2);
    expect(steps[0].lengthMm).toBeCloseTo(711.2, 4);
    expect(steps[1].cumulativeMm).toBeCloseTo(1422.4, 4);

    const frame = createDefaultFrameSettings();
    const summary = calculateThreadSummary(seq, frame, {
      wrapPerNailMm: 5,
      knotAllowanceMm: 300,
      wastePercent: 12,
      spoolLengthMeters: 100,
    });
    expect(summary.straightLengthMm).toBeCloseTo(1422.4, 4);
    expect(summary.wrapLengthMm).toBeCloseTo(10, 4);
    expect(summary.totalWithBufferMm).toBeCloseTo((1422.4 + 10 + 300) * 1.12, 3);
    expect(summary.estimatedSpools).toBe(1);

    const preEst = estimateThreadBeforeGeneration(3000, frame, {
      wrapPerNailMm: 0,
      knotAllowanceMm: 300,
      wastePercent: 12,
      spoolLengthMeters: 100,
    });
    expect(preEst.totalMeters).toBeGreaterThan(1500);
    expect(preEst.estimatedSpools).toBe(Math.ceil(preEst.totalMeters / 100));
  });

  it('rejects invalid frame and generation parameters explicitly', () => {
    const badFrame = { ...createDefaultFrameSettings(), nailCircleRadiusMm: 5, holeDepthMm: 10 };
    const frameIssues = validateFrameSettings(badFrame);
    expect(hasErrors(frameIssues)).toBe(true);

    const badGen = { ...createNewProject().generationSettings, startingNail: 999 };
    const genIssues = validateGenerationSettings(badGen);
    expect(hasErrors(genIssues)).toBe(true);
  });

  it('handles project import/export, active prefix, and status derivation', () => {
    const p = createNewProject('Test Ring');
    p.imageSettings = { ...createDefaultImageSettings(), contrast: 30 };
    p.stringSequence = [1, 87, 193, 45, 218, 102]; // 5 lines
    p.previewSettings.activeLines = 3;
    expect(getActiveSequence(p)).toEqual([1, 87, 193, 45]);
    expect(deriveProjectStatus(p)).toBe('Generated');

    p.completedSteps = 2;
    expect(deriveProjectStatus(p)).toBe('In Progress');

    p.completedSteps = 3;
    expect(deriveProjectStatus(p)).toBe('Completed');

    const roundTrip = validateProjectImport(JSON.parse(JSON.stringify(p)));
    expect(roundTrip.error).toBeUndefined();
    expect(roundTrip.project?.stringSequence).toEqual(p.stringSequence);
    expect(roundTrip.project?.completedSteps).toBe(3);
  });
});
