import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Layers,
} from 'lucide-react';
import { getManifold } from '../../cad/manifoldClient';
import {
  buildConnectorClipManifold,
  buildFullRingManifold,
  buildNailToleranceTestManifold,
  buildPostStrengthTestManifold,
  buildSegmentManifold,
} from '../../cad/frameBuilder';
import { segmentRingForBuildPlate } from '../../cad/segmentation';
import {
  buildStlFilePrefix,
  manifoldToBinaryStl,
  segmentStlFilename,
  validateManifoldForStl,
  type StlValidationReport,
} from '../../cad/stlExporter';
import { getActiveSequence } from '../../core/project';
import { calculateThreadSummary } from '../../core/thread';
import type { ProjectData } from '../../core/types';
import { validateFrameSettings } from '../../core/validation';
import { renderStringArtPreview } from '../../engine/stringRenderer';
import { generateSequenceCsv, generateSequenceText } from '../../export/csvExport';
import { generateAssemblyGuidePdf } from '../../export/pdfGuide';
import { generateNailLayoutSvg } from '../../export/svgExport';
import { buildCompleteProjectZip } from '../../export/zipBundle';

interface ExportCenterViewProps {
  project: ProjectData;
  onUpdateThreadWastePercent: (pct: number) => void;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportCenterView({
  project,
  onUpdateThreadWastePercent,
}: ExportCenterViewProps) {
  const [zipProgress, setZipProgress] = useState<{ stage: string; percent: number } | null>(null);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [lastValidation, setLastValidation] = useState<{
    name: string;
    report: StlValidationReport;
  } | null>(null);

  const frame = project.frameSettings;
  const activeSequence = useMemo(() => getActiveSequence(project), [project]);
  const segmentation = useMemo(() => segmentRingForBuildPlate(frame), [frame]);
  const frameIssues = useMemo(() => validateFrameSettings(frame), [frame]);
  const hasBlockingFrameError = frameIssues.some((i) => i.severity === 'error');
  const threadSummary = useMemo(
    () => calculateThreadSummary(activeSequence, frame, project.threadConfig),
    [activeSequence, frame, project.threadConfig]
  );
  const prefix = buildStlFilePrefix(frame);

  const renderSimulationPngDataUrl = (): string | null => {
    if (activeSequence.length < 2) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1000;
    renderStringArtPreview({
      canvas,
      sequence: project.stringSequence,
      activeLines: project.previewSettings.activeLines,
      frameSettings: frame,
      genSettings: project.generationSettings,
      previewMode: 'simulation',
      showNails: true,
    });
    return canvas.toDataURL('image/png');
  };

  const exportSingleStl = async (
    key: string,
    filename: string,
    checkBed: boolean,
    builder: (wasm: Awaited<ReturnType<typeof getManifold>>) => ReturnType<typeof buildFullRingManifold>
  ) => {
    setBusyItem(key);
    try {
      const wasm = await getManifold();
      const solid = builder(wasm);
      const report = validateManifoldForStl(solid, frame, checkBed);
      setLastValidation({ name: filename, report });
      const bytes = manifoldToBinaryStl(solid);
      solid.delete();
      downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), filename);
    } finally {
      setBusyItem(null);
    }
  };

  const handleDownloadZip = async () => {
    setBusyItem('zip');
    try {
      const simUrl = renderSimulationPngDataUrl();
      const blob = await buildCompleteProjectZip(
        project,
        activeSequence,
        segmentation.nailsWithSegments,
        segmentation.segments,
        segmentation.transforms,
        simUrl,
        (p) => setZipProgress(p)
      );
      downloadBlob(blob, `${prefix}_Complete_Project.zip`);
    } finally {
      setBusyItem(null);
      setZipProgress(null);
    }
  };

  const handleDownloadPdf = () => {
    const simUrl = renderSimulationPngDataUrl();
    const bytes = generateAssemblyGuidePdf({
      project,
      activeSequence,
      nails: segmentation.nailsWithSegments,
      segments: segmentation.segments,
      transforms: segmentation.transforms,
      simulationPngDataUrl: simUrl,
    });
    downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `${prefix}_Assembly_Guide.pdf`);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-6">
      {/* Header + One-Click ZIP */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Export Center</h1>
          <p className="text-xs text-slate-400 mt-1">
            All STL meshes are generated and validated in millimeters (mm) with bottom faces resting at Z = 0.
          </p>
        </div>

        <button
          type="button"
          disabled={hasBlockingFrameError || busyItem !== null}
          onClick={handleDownloadZip}
          className="px-5 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-sm font-semibold flex items-center gap-2 shadow-lg shadow-sky-950/60 cursor-pointer"
        >
          <Archive className="w-4 h-4" />
          <span>
            {zipProgress
              ? `${zipProgress.stage} (${zipProgress.percent}%)`
              : 'Download Complete Project ZIP'}
          </span>
        </button>
      </div>

      {hasBlockingFrameError && (
        <div className="p-4 rounded-xl bg-rose-950/50 border border-rose-700 text-xs text-rose-200 flex gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <div>
            Resolve frame configuration errors in 3D Frame Designer before exporting STL files:{' '}
            {frameIssues.find((i) => i.severity === 'error')?.message}
          </div>
        </div>
      )}

      {lastValidation && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-white">
              Last STL Pre-Export Validation: <span className="font-mono text-sky-300">{lastValidation.name}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                lastValidation.report.valid
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                  : 'bg-amber-950 text-amber-300 border border-amber-700'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {lastValidation.report.valid ? 'Passed All Checks' : 'Warnings'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-300">
            <div>Watertight: {lastValidation.report.isWatertight ? 'Yes' : 'No'}</div>
            <div>Manifold: {lastValidation.report.isManifold ? 'Yes' : 'No'}</div>
            <div>Triangles: {lastValidation.report.triangleCount.toLocaleString()}</div>
            <div>
              Box: {lastValidation.report.boundingBox.sizeX.toFixed(1)} ×{' '}
              {lastValidation.report.boundingBox.sizeY.toFixed(1)} ×{' '}
              {lastValidation.report.boundingBox.sizeZ.toFixed(1)} mm
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* STL Files Column */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-sky-300 flex items-center gap-2">
              <Layers className="w-4 h-4" />
              3D Printable STL Files (mm)
            </h2>
            <span className="text-[11px] text-slate-400">
              Bed: {frame.bedXMm}×{frame.bedYMm} mm (margin {frame.safetyMarginMm} mm)
            </span>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {segmentation.segments.map((seg, i) => {
              const tr = segmentation.transforms[i];
              const filename = segmentStlFilename(frame, seg);
              return (
                <div
                  key={seg.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-200">
                      {seg.label} — Nails {String(seg.startNailNumber).padStart(3, '0')}–
                      {String(seg.endNailNumber).padStart(3, '0')}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {tr
                        ? `${tr.bedWidthMm.toFixed(1)} × ${tr.bedLengthMm.toFixed(1)} × ${tr.bedHeightMm.toFixed(1)} mm`
                        : ''}{' '}
                      · {tr?.fitsBuildPlate ? 'Printable' : 'Exceeds Bed'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={hasBlockingFrameError || busyItem !== null}
                    onClick={() =>
                      exportSingleStl(seg.id, filename, true, (wasm) =>
                        buildSegmentManifold(
                          wasm,
                          frame,
                          seg,
                          segmentation.nailsWithSegments,
                          tr,
                          true
                        )
                      )
                    }
                    className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {busyItem === seg.id ? '…' : 'STL'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Utility & Calibration STLs */}
          <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div>
                <div className="font-semibold text-slate-200">Reinforcement Connector Clip</div>
                <div className="text-[11px] text-slate-400">Bridges underside of segment joints</div>
              </div>
              <button
                type="button"
                disabled={hasBlockingFrameError || busyItem !== null}
                onClick={() =>
                  exportSingleStl('clip', `${prefix}_Connector_01.stl`, true, (wasm) =>
                    buildConnectorClipManifold(wasm, frame)
                  )
                }
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium cursor-pointer"
              >
                {busyItem === 'clip' ? '…' : 'STL'}
              </button>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div>
                <div className="font-semibold text-slate-200">
                  Type A Nail Tolerance Calibration Test
                </div>
                <div className="text-[11px] text-slate-400">
                  5 test holes ({(frame.holeDiameterMm - 0.1).toFixed(1)} to{' '}
                  {(frame.holeDiameterMm + 0.3).toFixed(1)} mm)
                </div>
              </div>
              <button
                type="button"
                disabled={hasBlockingFrameError || busyItem !== null}
                onClick={() =>
                  exportSingleStl(
                    'testA',
                    `${prefix}_Calibration_NailToleranceTest.stl`,
                    true,
                    (wasm) => buildNailToleranceTestManifold(wasm, frame)
                  )
                }
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 font-medium cursor-pointer"
              >
                {busyItem === 'testA' ? '…' : 'STL'}
              </button>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div>
                <div className="font-semibold text-slate-200">
                  Type B Printed Post Strength Test
                </div>
                <div className="text-[11px] text-slate-400">
                  3 posts for physical pull-test verification
                </div>
              </div>
              <button
                type="button"
                disabled={hasBlockingFrameError || busyItem !== null}
                onClick={() =>
                  exportSingleStl(
                    'testB',
                    `${prefix}_Calibration_PostStrengthTest.stl`,
                    true,
                    (wasm) => buildPostStrengthTestManifold(wasm, frame)
                  )
                }
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 font-medium cursor-pointer"
              >
                {busyItem === 'testB' ? '…' : 'STL'}
              </button>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div>
                <div className="font-semibold text-slate-200">Full Undivided Ring STL</div>
                <div className="text-[11px] text-amber-300">
                  {segmentation.fullRingFitsOnSingleBed
                    ? 'Fits current build plate'
                    : 'Not directly printable on current build plate (reference only)'}
                </div>
              </div>
              <button
                type="button"
                disabled={hasBlockingFrameError || busyItem !== null}
                onClick={() =>
                  exportSingleStl(
                    'full',
                    segmentation.fullRingFitsOnSingleBed
                      ? `${prefix}_FullRing.stl`
                      : `${prefix}_FullRing_OVERSIZED.stl`,
                    false,
                    (wasm) => buildFullRingManifold(wasm, frame, segmentation.nailsWithSegments)
                  )
                }
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
              >
                {busyItem === 'full' ? '…' : 'STL'}
              </button>
            </div>
          </div>
        </section>

        {/* Documentation, Vectors & Thread Plan Column */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
            <FileText className="w-4 h-4" />
            Assembly Guide, Sequence &amp; Thread Estimate
          </h2>

          {/* Thread Buffer Controls */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Extra Thread Allowance (10–15% rec.)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={project.threadConfig.wastePercent}
                  onChange={(e) =>
                    onUpdateThreadWastePercent(Math.max(0, parseFloat(e.target.value) || 0))
                  }
                  className="w-14 bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-right text-white"
                />
                <span className="text-slate-400">%</span>
              </div>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Total Required Thread</span>
              <span className="font-mono text-emerald-300 font-semibold">
                {threadSummary.totalMeters.toFixed(1)} m / {threadSummary.totalFeet.toFixed(0)} ft
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">
                Estimated Spools ({threadSummary.recommendedSpoolMeters} m/spool)
              </span>
              <span className="font-mono text-white">{threadSummary.estimatedSpools}</span>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <ExportRow
              icon={FileText}
              title="Assembly Guide PDF"
              desc="Printable manual with artwork, module map, print tips & sequence."
              onClick={handleDownloadPdf}
            />
            <ExportRow
              icon={FileSpreadsheet}
              title="Winding Sequence CSV"
              desc="Step,FromNail,ToNail,FromSegment,ToSegment,LengthMM,CumulativeLengthMM"
              disabled={activeSequence.length < 2}
              onClick={() => {
                const csv = generateSequenceCsv(
                  activeSequence,
                  segmentation.nailsWithSegments,
                  frame.nailCircleRadiusMm
                );
                downloadBlob(new Blob([csv], { type: 'text/csv' }), `${prefix}_sequence.csv`);
              }}
            />
            <ExportRow
              icon={FileText}
              title="Winding Sequence TXT"
              desc="Plain-text step-by-step checklist with segment & clock position."
              disabled={activeSequence.length < 2}
              onClick={() => {
                const txt = generateSequenceText(
                  project.name,
                  activeSequence,
                  segmentation.nailsWithSegments
                );
                downloadBlob(new Blob([txt], { type: 'text/plain' }), `${prefix}_sequence.txt`);
              }}
            />
            <ExportRow
              icon={FileCode2}
              title="Nail Layout SVG"
              desc="True-scale millimeter vector template with all nails & segment cuts."
              onClick={() => {
                const svg = generateNailLayoutSvg(
                  frame,
                  segmentation.nailsWithSegments,
                  segmentation.segments
                );
                downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${prefix}_nail_layout.svg`);
              }}
            />
            <ExportRow
              icon={FileCode2}
              title="Project Backup JSON"
              desc="Complete portable project state (settings, images, sequence, progress)."
              onClick={() => {
                downloadBlob(
                  new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }),
                  `${prefix}_project.json`
                );
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

function ExportRow({
  icon: Icon,
  title,
  desc,
  disabled,
  onClick,
}: {
  icon: typeof FileText;
  title: string;
  desc: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800">
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-slate-200">{title}</div>
          <div className="text-[11px] text-slate-400">{desc}</div>
        </div>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sky-300 font-medium shrink-0 cursor-pointer"
      >
        Export
      </button>
    </div>
  );
}
