import { describe, expect, it } from 'vitest';
import { getManifold } from '../cad/manifoldClient';
import {
  buildConnectorClipManifold,
  buildFullRingManifold,
  buildNailToleranceTestManifold,
  buildPostStrengthTestManifold,
  buildSegmentManifold,
} from '../cad/frameBuilder';
import { segmentRingForBuildPlate } from '../cad/segmentation';
import { manifoldToBinaryStl, validateManifoldForStl } from '../cad/stlExporter';
import { createDefaultFrameSettings, createNewProject } from '../core/project';
import { generateSequenceCsv } from '../export/csvExport';
import { generateAssemblyGuidePdf } from '../export/pdfGuide';
import { generateNailLayoutSvg } from '../export/svgExport';

describe('3D Frame Segmentation, Manifold CAD, STL Validation & Acceptance Criteria', () => {
  it('segments 14in radius (711.2mm dia) 240-nail ring to fit 220x220mm bed (5mm margin = 210x210mm)', () => {
    const frame = createDefaultFrameSettings();
    expect(frame.nailCircleRadiusMm).toBeCloseTo(355.6, 4);
    expect(frame.nailCount).toBe(240);
    expect(frame.bedXMm).toBe(220);
    expect(frame.bedYMm).toBe(220);
    expect(frame.safetyMarginMm).toBe(5);

    const segResult = segmentRingForBuildPlate(frame);
    expect(segResult.error).toBeNull();
    expect(segResult.fitsAllOnBed).toBe(true);
    expect(segResult.requiresSegmentation).toBe(true);
    expect(segResult.fullRingFitsOnSingleBed).toBe(false);
    expect(segResult.segments.length).toBeGreaterThanOrEqual(8);

    // Every nail 1..240 appears exactly once across segments, contiguous and global
    const seen = new Set<number>();
    for (let i = 0; i < segResult.segments.length; i++) {
      const seg = segResult.segments[i];
      const tr = segResult.transforms[i];
      expect(tr.fitsBuildPlate).toBe(true);
      expect(tr.bedWidthMm).toBeLessThanOrEqual(210.05);
      expect(tr.bedLengthMm).toBeLessThanOrEqual(210.05);

      for (const n of seg.nailNumbers) {
        expect(seen.has(n)).toBe(false);
        seen.add(n);
      }
    }
    expect(seen.size).toBe(240);

    // Re-segmenting on larger bed (e.g. 350x350 mm) produces fewer modules
    const bigBedFrame = { ...frame, bedXMm: 350, bedYMm: 350 };
    const bigSeg = segmentRingForBuildPlate(bigBedFrame);
    expect(bigSeg.fitsAllOnBed).toBe(true);
    expect(bigSeg.segments.length).toBeLessThan(segResult.segments.length);
  });

  it('builds valid watertight manifold STLs for Type A Segment, Type B Segment, Connector, and Calibration Tests', async () => {
    const wasm = await getManifold();

    // Test Type A
    const frameA = createDefaultFrameSettings();
    const segA = segmentRingForBuildPlate(frameA);
    const firstSegA = segA.segments[0];
    const firstTrA = segA.transforms[0];

    const solidA = buildSegmentManifold(
      wasm,
      frameA,
      firstSegA,
      segA.nailsWithSegments,
      firstTrA,
      true
    );
    const reportA = validateManifoldForStl(solidA, frameA, true);
    expect(reportA.valid).toBe(true);
    expect(reportA.isWatertight).toBe(true);
    expect(reportA.isManifold).toBe(true);
    expect(reportA.hasPositiveVolume).toBe(true);
    expect(reportA.hasValidNormals).toBe(true);
    expect(reportA.hasNoDegenerateTriangles).toBe(true);
    expect(reportA.fitsBuildPlate).toBe(true);
    expect(reportA.boundingBox.min[2]).toBeCloseTo(0, 2);
    expect(reportA.boundingBox.sizeX).toBeLessThanOrEqual(210.05);
    expect(reportA.boundingBox.sizeY).toBeLessThanOrEqual(210.05);

    const stlA = manifoldToBinaryStl(solidA);
    expect(stlA.byteLength).toBe(84 + reportA.triangleCount * 50);
    solidA.delete();

    // Test Type B (Integrated Printed Posts)
    const frameB = { ...createDefaultFrameSettings(), frameType: 'typeB' as const };
    const segB = segmentRingForBuildPlate(frameB);
    const solidB = buildSegmentManifold(
      wasm,
      frameB,
      segB.segments[0],
      segB.nailsWithSegments,
      segB.transforms[0],
      true
    );
    const reportB = validateManifoldForStl(solidB, frameB, true);
    expect(reportB.valid).toBe(true);
    expect(reportB.isWatertight).toBe(true);
    expect(reportB.isManifold).toBe(true);
    expect(reportB.fitsBuildPlate).toBe(true);
    expect(reportB.boundingBox.sizeZ).toBeCloseTo(
      frameB.frameThicknessMm + frameB.postHeightMm,
      1
    );
    solidB.delete();

    // Test Connector Clip, Type A Calibration Bar, Type B Post Calibration Bar
    const clip = buildConnectorClipManifold(wasm, frameA);
    expect(validateManifoldForStl(clip, frameA, true).valid).toBe(true);
    clip.delete();

    const testA = buildNailToleranceTestManifold(wasm, frameA);
    expect(validateManifoldForStl(testA, frameA, true).valid).toBe(true);
    testA.delete();

    const testB = buildPostStrengthTestManifold(wasm, frameB);
    expect(validateManifoldForStl(testB, frameB, true).valid).toBe(true);
    testB.delete();

    // Full ring on 711.2 mm diameter MUST report fitsBuildPlate=false on 220x220 bed
    const full = buildFullRingManifold(wasm, frameA, segA.nailsWithSegments);
    const fullReport = validateManifoldForStl(full, frameA, true);
    expect(fullReport.isWatertight).toBe(true);
    expect(fullReport.fitsBuildPlate).toBe(false);
    full.delete();
  });

  it('generates CSV, SVG, and PDF exports cleanly', () => {
    const project = createNewProject('Acceptance Portrait');
    project.stringSequence = [1, 87, 193, 45, 218, 102];
    project.previewSettings.activeLines = 5;

    const seg = segmentRingForBuildPlate(project.frameSettings);
    const csv = generateSequenceCsv(
      project.stringSequence,
      seg.nailsWithSegments,
      project.frameSettings.nailCircleRadiusMm
    );
    expect(csv.split('\n')).toHaveLength(6);
    expect(csv).toContain('Step,FromNail,ToNail,FromSegment,ToSegment,LengthMM,CumulativeLengthMM');

    const svg = generateNailLayoutSvg(
      project.frameSettings,
      seg.nailsWithSegments,
      seg.segments
    );
    expect(svg).toContain('<svg');
    expect(svg).toContain('240');

    const pdfBytes = generateAssemblyGuidePdf({
      project,
      activeSequence: project.stringSequence,
      nails: seg.nailsWithSegments,
      segments: seg.segments,
      transforms: seg.transforms,
      simulationPngDataUrl: null,
    });
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
    // %PDF header check
    expect(String.fromCharCode(pdfBytes[0], pdfBytes[1], pdfBytes[2], pdfBytes[3])).toBe('%PDF');
  });
});
