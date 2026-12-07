import { jsPDF } from 'jspdf';
import { computeFrameRadii } from '../core/nails';
import { calculateStepLengths, calculateThreadSummary } from '../core/thread';
import { formatLength } from '../core/units';
import type {
  NailCoordinate,
  ProjectData,
  SegmentDefinition,
  SegmentTransform,
} from '../core/types';

export interface PdfGuideOptions {
  project: ProjectData;
  activeSequence: number[];
  nails: NailCoordinate[];
  segments: SegmentDefinition[];
  transforms: SegmentTransform[];
  simulationPngDataUrl: string | null;
}

/**
 * Generate a printable multi-page Assembly Guide PDF containing artwork preview,
 * physical specs, segment schematic, print/assembly instructions, and full winding sequence.
 */
export function generateAssemblyGuidePdf(opts: PdfGuideOptions): Uint8Array {
  const { project, activeSequence, nails, segments, transforms, simulationPngDataUrl } = opts;
  const frame = project.frameSettings;
  const radii = computeFrameRadii(frame);
  const threadSummary = calculateThreadSummary(activeSequence, frame, project.threadConfig);
  const steps = calculateStepLengths(activeSequence, frame.nailCount, frame.nailCircleRadiusMm, 0);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 14;
  let y = 16;

  // Title Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`Ring String Art — Assembly Guide`, margin, y);
  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(90, 95, 105);
  doc.text(
    `Project: ${project.name}   |   Schema v${project.schemaVersion}   |   Updated: ${new Date(project.updatedAt).toLocaleDateString()}`,
    margin,
    y
  );
  doc.setTextColor(15, 23, 42);
  y += 8;

  // Artwork Preview + Specs Two-Column Block
  if (simulationPngDataUrl) {
    try {
      doc.addImage(simulationPngDataUrl, 'PNG', margin, y, 76, 76);
    } catch {
      doc.rect(margin, y, 76, 76);
      doc.text('Simulation Preview', margin + 18, y + 38);
    }
  } else {
    doc.rect(margin, y, 76, 76);
    doc.text('No Simulation Generated', margin + 12, y + 38);
  }

  const specX = margin + 84;
  let sy = y + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Physical Specifications', specX, sy);
  sy += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);

  const specLines = [
    `Nail Circle Radius: ${formatLength(radii.nailCircleRadiusMm, frame.unit)} (${radii.nailCircleRadiusMm.toFixed(1)} mm)`,
    `Nail Circle Diameter: ${formatLength(radii.nailCircleDiameterMm, frame.unit)} (${radii.nailCircleDiameterMm.toFixed(1)} mm)`,
    `Frame Outer / Inner Dia: ${radii.outerDiameterMm.toFixed(1)} / ${radii.innerDiameterMm.toFixed(1)} mm`,
    `Cross-Section (W × T): ${frame.frameWidthMm} × ${frame.frameThicknessMm} mm`,
    `Frame Mode: ${frame.frameType === 'typeA' ? 'Type A — Nail Insert Frame' : 'Type B — Integrated Printed Posts'}`,
    `Total Nails / Posts: ${frame.nailCount}`,
    `Total Winding Lines: ${steps.length.toLocaleString()}`,
    `Starting Nail: #${activeSequence[0] ?? project.generationSettings.startingNail} (12:00 = #1, Clockwise)`,
    `Thread Needed (incl. ${project.threadConfig.wastePercent}% buffer): ${threadSummary.totalMeters.toFixed(1)} m (${threadSummary.totalFeet.toFixed(0)} ft)`,
    `Recommended Spools (${threadSummary.recommendedSpoolMeters}m): ${threadSummary.estimatedSpools}`,
    `Printable Modules: ${segments.length} (${frame.jointType.toUpperCase()} joint)`,
  ];

  for (const line of specLines) {
    doc.text(line, specX, sy);
    sy += 5.4;
  }

  y = Math.max(y + 82, sy + 4);

  // Module Assembly Schematic
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Modular Frame Schematic & Segment Dimensions', margin, y);
  y += 5;

  const diagCx = margin + 32;
  const diagCy = y + 32;
  const diagR = 26;
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.circle(diagCx, diagCy, diagR);
  doc.circle(diagCx, diagCy, diagR - 4);
  doc.setFontSize(7);
  doc.text('12:00 (#1)', diagCx - 7, diagCy - diagR - 2);

  for (const seg of segments) {
    const sx = diagCx + (diagR - 4) * Math.sin(seg.startAngleRad);
    const sy1 = diagCy - (diagR - 4) * Math.cos(seg.startAngleRad);
    const ex = diagCx + diagR * Math.sin(seg.startAngleRad);
    const ey = diagCy - diagR * Math.cos(seg.startAngleRad);
    doc.setDrawColor(220, 38, 38);
    doc.line(sx, sy1, ex, ey);

    const mid = seg.startAngleRad + seg.arcAngleRad / 2;
    const lx = diagCx + (diagR - 9) * Math.sin(mid);
    const ly = diagCy - (diagR - 9) * Math.cos(mid);
    doc.text(seg.id, lx - 1.5, ly + 1);
  }

  // Segment Table next to Schematic
  let ty = y + 4;
  const tx = margin + 70;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Seg', tx, ty);
  doc.text('Nails', tx + 14, ty);
  doc.text('Bed Footprint (mm)', tx + 42, ty);
  doc.text('Status', tx + 92, ty);
  ty += 4.5;
  doc.setFont('helvetica', 'normal');

  for (let i = 0; i < Math.min(segments.length, 14); i++) {
    const seg = segments[i];
    const tr = transforms[i];
    doc.text(seg.id, tx, ty);
    doc.text(`${seg.startNailNumber}-${seg.endNailNumber}`, tx + 14, ty);
    if (tr) {
      doc.text(
        `${tr.bedWidthMm.toFixed(1)} × ${tr.bedLengthMm.toFixed(1)} × ${tr.bedHeightMm.toFixed(1)}`,
        tx + 42,
        ty
      );
      doc.text(tr.fitsBuildPlate ? 'OK' : 'OVERSIZE', tx + 92, ty);
    }
    ty += 4.5;
  }

  y = Math.max(diagCy + diagR + 10, ty + 6);

  // Printing, Nail Install & Reinforcement Instructions
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3D Printing, Assembly & Reinforcement Guidelines', margin, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  const notes = [
    `1. Print Settings: All STL files are in millimeters (mm), resting flat at Z = 0. Recommended PLA+ or PETG, 0.2 mm layer height, 4+ perimeters, 25-35% gyroid/cubic infill.`,
    `2. Calibration First: Print the included calibration test bar before printing the full ring to verify ${
      frame.frameType === 'typeA'
        ? `nail press-fit hole diameter (${frame.holeDiameterMm} mm for ${frame.nailDiameterMm} mm nails)`
        : `post layer adhesion and thread retention (${frame.postDiameterMm} mm shaft / ${frame.postHeadDiameterMm} mm head)`
    }.`,
    `3. Frame Assembly: Arrange Segments A..${segments[segments.length - 1]?.id ?? 'A'} clockwise starting at 12 o'clock. Join seams using CA glue/epoxy and install reinforcement clips underneath.`,
    `4. Tension Warning: Thousands of tight wraps exert strong inward radial tension. For rings >= 500 mm diameter, fasten the assembled frame onto a rigid plywood/MDF backing board via the mounting holes.`,
  ];

  for (const n of notes) {
    const wrapped = doc.splitTextToSize(n, pageW - margin * 2);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 4.4 + 2;
  }

  // Page 2+: Full Winding Sequence
  if (steps.length > 0) {
    const nailMap = new Map<number, NailCoordinate>();
    for (const n of nails) nailMap.set(n.number, n);

    doc.addPage();
    let py = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(`Complete Winding Sequence (${steps.length.toLocaleString()} Steps)`, margin, py);
    py += 7;

    const cols = 3;
    const colW = (pageW - margin * 2) / cols;
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.8);

    let col = 0;
    const startY = py;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const seg = nailMap.get(s.toNail)?.segmentId ?? 'A';
      const line = `${String(s.step).padStart(4, '0')}: ${String(s.fromNail).padStart(3, '0')} -> ${String(s.toNail).padStart(3, '0')} [${seg}]`;
      doc.text(line, margin + col * colW, py);
      py += 4.0;

      if (py > 282) {
        col++;
        py = startY;
        if (col >= cols) {
          doc.addPage();
          col = 0;
          py = 16;
        }
      }
    }
  }

  const ab = doc.output('arraybuffer');
  return new Uint8Array(ab);
}
