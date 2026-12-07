import JSZip from 'jszip';
import { getManifold } from '../cad/manifoldClient';
import {
  buildConnectorClipManifold,
  buildFullRingManifold,
  buildNailToleranceTestManifold,
  buildPostStrengthTestManifold,
  buildSegmentManifold,
} from '../cad/frameBuilder';
import {
  buildStlFilePrefix,
  manifoldToBinaryStl,
  segmentStlFilename,
  validateManifoldForStl,
  type StlValidationReport,
} from '../cad/stlExporter';
import type {
  NailCoordinate,
  ProjectData,
  SegmentDefinition,
  SegmentTransform,
} from '../core/types';
import { generateSequenceCsv } from './csvExport';
import { generateAssemblyGuidePdf } from './pdfGuide';
import { generateNailLayoutSvg } from './svgExport';

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return null;
  const b64 = dataUrl.slice(comma + 1);
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

export interface ZipBundleProgress {
  stage: string;
  percent: number;
}

export async function buildCompleteProjectZip(
  project: ProjectData,
  activeSequence: number[],
  nails: NailCoordinate[],
  segments: SegmentDefinition[],
  transforms: SegmentTransform[],
  simulationPngDataUrl: string | null,
  onProgress?: (p: ZipBundleProgress) => void
): Promise<Blob> {
  const zip = new JSZip();
  const wasm = await getManifold();
  const frame = project.frameSettings;
  const prefix = buildStlFilePrefix(frame);
  const stlFolder = zip.folder('stl')!;
  const reports: Record<string, StlValidationReport> = {};

  // 1. Segment STLs
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const tr = transforms[i];
    onProgress?.({
      stage: `Generating ${seg.label} STL (${i + 1}/${segments.length})`,
      percent: Math.round(((i + 1) / (segments.length + 4)) * 75),
    });

    const solid = buildSegmentManifold(wasm, frame, seg, nails, tr, true);
    const filename = segmentStlFilename(frame, seg);
    reports[filename] = validateManifoldForStl(solid, frame, true);
    stlFolder.file(filename, manifoldToBinaryStl(solid));
    solid.delete();
  }

  // 2. Full Ring STL (if small or requested for reference, tagged clearly if non-printable)
  onProgress?.({ stage: 'Generating Full Ring reference STL', percent: 78 });
  const fullRing = buildFullRingManifold(wasm, frame, nails);
  const fullRingReport = validateManifoldForStl(fullRing, frame, true);
  const fullRingName = fullRingReport.fitsBuildPlate
    ? `${prefix}_FullRing.stl`
    : `${prefix}_FullRing_OVERSIZED_REFERENCE_ONLY.stl`;
  reports[fullRingName] = fullRingReport;
  stlFolder.file(fullRingName, manifoldToBinaryStl(fullRing));
  fullRing.delete();

  // 3. Connector Clip STL
  if (frame.includeReinforcementClip || frame.jointType === 'connector') {
    onProgress?.({ stage: 'Generating Reinforcement Connector STL', percent: 82 });
    const clip = buildConnectorClipManifold(wasm, frame);
    const clipName = `${prefix}_Connector_01.stl`;
    reports[clipName] = validateManifoldForStl(clip, frame, true);
    stlFolder.file(clipName, manifoldToBinaryStl(clip));
    clip.delete();
  }

  // 4. Calibration Test STL
  onProgress?.({ stage: 'Generating Calibration Test STL', percent: 86 });
  const testSolid =
    frame.frameType === 'typeA'
      ? buildNailToleranceTestManifold(wasm, frame)
      : buildPostStrengthTestManifold(wasm, frame);
  const testName =
    frame.frameType === 'typeA'
      ? `${prefix}_Calibration_NailToleranceTest.stl`
      : `${prefix}_Calibration_PostStrengthTest.stl`;
  reports[testName] = validateManifoldForStl(testSolid, frame, true);
  stlFolder.file(testName, manifoldToBinaryStl(testSolid));
  testSolid.delete();

  // 5. Images & Preview PNG
  onProgress?.({ stage: 'Packaging images & nail SVG', percent: 90 });
  if (project.originalImageDataUrl) {
    const bytes = dataUrlToUint8Array(project.originalImageDataUrl);
    if (bytes) zip.file('images/original_image.png', bytes);
  }
  if (project.processedImageDataUrl) {
    const bytes = dataUrlToUint8Array(project.processedImageDataUrl);
    if (bytes) zip.file('images/processed_target.png', bytes);
  }
  if (simulationPngDataUrl) {
    const bytes = dataUrlToUint8Array(simulationPngDataUrl);
    if (bytes) zip.file('images/string_art_preview.png', bytes);
  }

  // 6. SVG, CSV, PDF, JSON Manifests
  zip.file('nail_layout.svg', generateNailLayoutSvg(frame, nails, segments));
  zip.file(
    'string_sequence.csv',
    generateSequenceCsv(activeSequence, nails, frame.nailCircleRadiusMm)
  );

  onProgress?.({ stage: 'Generating Assembly Guide PDF', percent: 95 });
  const pdfBytes = generateAssemblyGuidePdf({
    project,
    activeSequence,
    nails,
    segments,
    transforms,
    simulationPngDataUrl,
  });
  zip.file('assembly_guide.pdf', pdfBytes);

  zip.file('project.json', JSON.stringify(project, null, 2));
  zip.file(
    'frame_manifest.json',
    JSON.stringify(
      {
        units: 'millimeters (mm)',
        nailCircleRadiusMm: frame.nailCircleRadiusMm,
        nailCount: frame.nailCount,
        frameType: frame.frameType,
        segments,
        transforms,
        stlValidationReports: reports,
      },
      null,
      2
    )
  );

  zip.file(
    'README.txt',
    [
      `Ring String Art Studio — Complete Project Bundle`,
      `Project: ${project.name}`,
      `Units: All STL geometry is exported in MILLIMETERS (mm).`,
      `Segments: ${segments.length} modular arcs resting flat at Z = 0 for direct slicing.`,
      `Note: Files tagged OVERSIZED_REFERENCE_ONLY exceed your configured build plate (${frame.bedXMm}x${frame.bedYMm} mm).`,
      `Always print the calibration test piece in stl/ before printing the full ring.`,
    ].join('\n')
  );

  onProgress?.({ stage: 'Compressing ZIP archive', percent: 99 });
  return zip.generateAsync({ type: 'blob' });
}
