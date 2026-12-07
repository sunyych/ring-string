import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { computeNailSpacingMetrics } from '../../core/nails';
import { getActiveSequence } from '../../core/project';
import { calculateThreadSummary } from '../../core/thread';
import type {
  GenerationSettings,
  PreviewSettings,
  ProjectData,
} from '../../core/types';
import { RECOMMENDED_NAIL_COUNTS } from '../../core/units';
import { validateGenerationSettings } from '../../core/validation';
import { loadImageElement, processImageToTarget } from '../../engine/imageProcessor';
import { renderStringArtPreview } from '../../engine/stringRenderer';
import type { WorkerRequest, WorkerResponse } from '../../engine/stringWorker';
import { SliderControl } from '../image-editor/ImageEditorView';

interface StringGeneratorViewProps {
  project: ProjectData;
  onUpdateProject: (updater: (prev: ProjectData) => ProjectData) => void;
  onGoToFrameDesigner: () => void;
  onGoToBuildMode: () => void;
}

const LINE_PRESETS = [
  { label: 'Draft', lines: 500 },
  { label: 'Standard', lines: 1500 },
  { label: 'Detailed', lines: 3000 },
  { label: 'High', lines: 5000 },
  { label: 'Ultra', lines: 8000 },
];

export function StringGeneratorView({
  project,
  onUpdateProject,
  onGoToFrameDesigner,
  onGoToBuildMode,
}: StringGeneratorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);

  const [status, setStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [progress, setProgress] = useState<{
    currentLine: number;
    targetLines: number;
    elapsedMs: number;
    estimatedRemainingMs: number;
    rmse: number;
    mae: number;
  } | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const [originalImg, setOriginalImg] = useState<HTMLImageElement | null>(null);
  const [processedImg, setProcessedImg] = useState<HTMLImageElement | null>(null);
  const [targetData, setTargetData] = useState<{
    size: number;
    targetDarkness: Float32Array;
    edgeMap: Float32Array;
    circleMask: Uint8Array;
  } | null>(null);

  const gen = project.generationSettings;
  const frame = project.frameSettings;
  const preview = project.previewSettings;
  const validationIssues = useMemo(() => validateGenerationSettings(gen), [gen]);
  const spacing = useMemo(() => computeNailSpacingMetrics(frame), [frame]);
  const activeSequence = useMemo(() => getActiveSequence(project), [project]);
  const threadSummary = useMemo(
    () => calculateThreadSummary(activeSequence, frame, project.threadConfig),
    [activeSequence, frame, project.threadConfig]
  );

  // Load images & target matrix
  useEffect(() => {
    let cancelled = false;
    if (project.originalImageDataUrl) {
      loadImageElement(project.originalImageDataUrl).then((img) => {
        if (!cancelled) setOriginalImg(img);
      });
    } else {
      setOriginalImg(null);
    }
    if (project.processedImageDataUrl) {
      loadImageElement(project.processedImageDataUrl).then((img) => {
        if (!cancelled) setProcessedImg(img);
      });
    } else {
      setProcessedImg(null);
    }
    return () => {
      cancelled = true;
    };
  }, [project.originalImageDataUrl, project.processedImageDataUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!project.originalImageDataUrl) {
      setTargetData(null);
      return;
    }
    processImageToTarget(project.originalImageDataUrl, project.imageSettings, gen.resolution).then(
      (res) => {
        if (!cancelled) {
          setTargetData({
            size: res.size,
            targetDarkness: res.targetDarkness,
            edgeMap: res.edgeMap,
            circleMask: res.circleMask,
          });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [project.originalImageDataUrl, project.imageSettings, gen.resolution]);

  // Terminate worker on unmount
  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  // Re-render preview whenever sequence, activeLines, mode, or zoom changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderStringArtPreview({
      canvas,
      sequence: project.stringSequence,
      activeLines: preview.activeLines,
      frameSettings: frame,
      genSettings: gen,
      previewMode: preview.mode,
      originalImg,
      processedImg,
      targetDarkness: targetData?.targetDarkness ?? null,
      targetSize: targetData?.size ?? gen.resolution,
      showNails: true,
    });
  }, [
    project.stringSequence,
    preview.activeLines,
    preview.mode,
    frame,
    gen,
    originalImg,
    processedImg,
    targetData,
  ]);

  const updateGen = (patch: Partial<GenerationSettings>, marksStale = true) => {
    onUpdateProject((prev) => {
      const nextNailCount = patch.nailCount ?? prev.generationSettings.nailCount;
      const shouldStale =
        marksStale &&
        prev.stringSequence.length > 0 &&
        (patch.nailCount !== undefined ||
          patch.minNailDistance !== undefined ||
          patch.maxEdgeRepetition !== undefined ||
          patch.startingNail !== undefined ||
          patch.contrastWeight !== undefined ||
          patch.edgeDetailWeight !== undefined ||
          patch.resolution !== undefined);
      return {
        ...prev,
        generationSettings: { ...prev.generationSettings, ...patch },
        frameSettings:
          patch.nailCount !== undefined
            ? { ...prev.frameSettings, nailCount: nextNailCount }
            : prev.frameSettings,
        generationStale: prev.generationStale || shouldStale,
      };
    });
  };

  const ensureWorker = () => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL('../../engine/stringWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        setProgress({
          currentLine: msg.currentLine,
          targetLines: msg.targetLines,
          elapsedMs: msg.elapsedMs,
          estimatedRemainingMs: msg.estimatedRemainingMs,
          rmse: msg.rmse,
          mae: msg.mae,
        });
        onUpdateProject((prev) => ({
          ...prev,
          stringSequence: msg.sequence,
          generationStale: false,
          previewSettings: {
            ...prev.previewSettings,
            activeLines: msg.currentLine,
          },
          generationMetrics: {
            rmse: msg.rmse,
            mae: msg.mae,
            elapsedMs: msg.elapsedMs,
            generatedAt: new Date().toISOString(),
          },
        }));
        if (msg.done) {
          setStatus('idle');
        }
      } else if (msg.type === 'paused') {
        setStatus('paused');
      } else if (msg.type === 'cancelled') {
        setStatus('idle');
      } else if (msg.type === 'error') {
        setWorkerError(msg.message);
        setStatus('idle');
      }
    };
    workerRef.current = worker;
    return worker;
  };

  const startGeneration = async (continueFromExisting = false, extraLines = 0) => {
    if (!project.originalImageDataUrl) {
      setWorkerError('Please upload or load an image first in Image Editor.');
      return;
    }
    if (validationIssues.some((i) => i.severity === 'error')) {
      setWorkerError(validationIssues[0].message);
      return;
    }
    setWorkerError(null);

    const freshTarget =
      targetData && targetData.size === gen.resolution
        ? targetData
        : await processImageToTarget(project.originalImageDataUrl, project.imageSettings, gen.resolution);

    const newTargetLines = continueFromExisting
      ? Math.max(0, project.stringSequence.length - 1) + extraLines
      : gen.targetLines;

    if (continueFromExisting) {
      updateGen({ targetLines: newTargetLines }, false);
    }

    const worker = ensureWorker();
    setStatus('running');

    const req: WorkerRequest = {
      type: 'start',
      input: {
        size: freshTarget.size,
        targetDarkness: freshTarget.targetDarkness,
        edgeMap: freshTarget.edgeMap,
        circleMask: freshTarget.circleMask,
        settings: { ...gen, targetLines: newTargetLines },
        nailCircleRadiusMm: frame.nailCircleRadiusMm,
        existingSequence: continueFromExisting ? project.stringSequence : undefined,
      },
    };
    worker.postMessage(req);
  };

  const pauseGeneration = () => {
    workerRef.current?.postMessage({ type: 'pause' } satisfies WorkerRequest);
  };

  const resumeGeneration = () => {
    setStatus('running');
    workerRef.current?.postMessage({ type: 'resume' } satisfies WorkerRequest);
  };

  const cancelGeneration = () => {
    workerRef.current?.postMessage({ type: 'cancel' } satisfies WorkerRequest);
    setStatus('idle');
  };

  const totalGeneratedLines = Math.max(0, project.stringSequence.length - 1);

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[310px_1fr_300px] overflow-hidden min-h-0">
      {/* Left: Algorithm Parameters */}
      <aside className="bg-slate-900 border-r border-slate-800 overflow-y-auto p-4 space-y-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Nail &amp; Line Targets
          </h2>
          <label className="block text-[11px] text-slate-400 mb-1">Nail Count</label>
          <div className="flex flex-wrap gap-1 mb-2">
            {RECOMMENDED_NAIL_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                disabled={status === 'running'}
                onClick={() => updateGen({ nailCount: cnt })}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                  gen.nailCount === cnt
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                {cnt}
              </button>
            ))}
          </div>
          <input
            type="number"
            min={12}
            max={720}
            disabled={status === 'running'}
            value={gen.nailCount}
            onChange={(e) =>
              updateGen({ nailCount: Math.max(12, parseInt(e.target.value || '240', 10)) })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
          />
          <div className="text-[11px] text-slate-400 mt-1">
            Pitch: {spacing.chordSpacingMm.toFixed(1)} mm · Suggested: {spacing.recommendedNailCount}
          </div>
        </div>

        <div className="border-t border-slate-800 pt-3 space-y-2">
          <label className="block text-[11px] text-slate-400">Target Line Count</label>
          <div className="flex flex-wrap gap-1">
            {LINE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => updateGen({ targetLines: p.lines }, false)}
                className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                  gen.targetLines === p.lines
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                {p.label} ({p.lines})
              </button>
            ))}
          </div>
          <input
            type="number"
            min={50}
            max={20000}
            step={100}
            value={gen.targetLines}
            onChange={(e) =>
              updateGen({ targetLines: Math.max(10, parseInt(e.target.value || '3000', 10)) }, false)
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
          />
        </div>

        <div className="border-t border-slate-800 pt-3 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Thread &amp; Solver Tuning
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Thread Color</label>
              <input
                type="color"
                value={gen.threadColor}
                onChange={(e) => updateGen({ threadColor: e.target.value }, false)}
                className="w-full h-8 rounded bg-slate-950 border border-slate-700 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Backdrop</label>
              <input
                type="color"
                value={gen.backgroundColor}
                onChange={(e) => updateGen({ backgroundColor: e.target.value }, false)}
                className="w-full h-8 rounded bg-slate-950 border border-slate-700 cursor-pointer"
              />
            </div>
          </div>

          <SliderControl
            label="Thread Diameter (mm)"
            value={gen.threadDiameterMm}
            min={0.15}
            max={1.2}
            step={0.05}
            display={`${gen.threadDiameterMm.toFixed(2)} mm`}
            onChange={(v) => updateGen({ threadDiameterMm: v }, false)}
          />
          <SliderControl
            label="Line Opacity"
            value={gen.lineOpacity}
            min={0.05}
            max={0.8}
            step={0.01}
            display={gen.lineOpacity.toFixed(2)}
            onChange={(v) => updateGen({ lineOpacity: v }, false)}
          />
          <SliderControl
            label="Min Nail Distance"
            value={gen.minNailDistance}
            min={2}
            max={Math.floor(gen.nailCount / 4)}
            step={1}
            display={`${gen.minNailDistance}`}
            onChange={(v) => updateGen({ minNailDistance: v })}
          />
          <SliderControl
            label="Max Edge Repetition"
            value={gen.maxEdgeRepetition}
            min={1}
            max={8}
            step={1}
            display={`${gen.maxEdgeRepetition}×`}
            onChange={(v) => updateGen({ maxEdgeRepetition: v })}
          />
          <SliderControl
            label="Contrast Weight"
            value={gen.contrastWeight}
            min={0.6}
            max={1.8}
            step={0.05}
            display={gen.contrastWeight.toFixed(2)}
            onChange={(v) => updateGen({ contrastWeight: v })}
          />
          <SliderControl
            label="Edge Detail Weight"
            value={gen.edgeDetailWeight}
            min={0}
            max={1.2}
            step={0.05}
            display={gen.edgeDetailWeight.toFixed(2)}
            onChange={(v) => updateGen({ edgeDetailWeight: v })}
          />

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Start Nail #</label>
              <input
                type="number"
                min={1}
                max={gen.nailCount}
                value={gen.startingNail}
                onChange={(e) =>
                  updateGen({ startingNail: Math.max(1, parseInt(e.target.value || '1', 10)) })
                }
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Matrix Res</label>
              <select
                value={gen.resolution}
                onChange={(e) => updateGen({ resolution: parseInt(e.target.value, 10) })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              >
                <option value={360}>360 px (Fast)</option>
                <option value={500}>500 px (Balanced)</option>
                <option value={640}>640 px (Fine)</option>
              </select>
            </div>
          </div>
        </div>
      </aside>

      {/* Center: Simulation Canvas + View Modes + Line Count Slider */}
      <main
        className={`flex flex-col bg-slate-950 overflow-hidden ${
          fullscreen ? 'fixed inset-0 z-50' : ''
        }`}
      >
        {/* Top Toolbar */}
        <div className="border-b border-slate-800 bg-slate-900/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'simulation', label: 'String Art' },
              { id: 'processed', label: 'Processed' },
              { id: 'original', label: 'Original' },
              { id: 'side-by-side', label: 'Side-by-Side' },
              { id: 'overlay', label: 'Overlay' },
              { id: 'residual', label: 'Residual' },
            ] as Array<{ id: PreviewSettings['mode']; label: string }>).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    previewSettings: { ...prev.previewSettings, mode: m.id },
                  }))
                }
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  preview.mode === m.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateProject((prev) => ({
                  ...prev,
                  previewSettings: {
                    ...prev.previewSettings,
                    zoom: Math.max(0.5, prev.previewSettings.zoom - 0.25),
                  },
                }))
              }
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono text-slate-300 w-10 text-center">
              {Math.round(preview.zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateProject((prev) => ({
                  ...prev,
                  previewSettings: {
                    ...prev.previewSettings,
                    zoom: Math.min(3, prev.previewSettings.zoom + 0.25),
                  },
                }))
              }
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullscreen((f) => !f)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="Toggle Fullscreen"
            >
              {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Canvas Viewport */}
        <div className="flex-1 overflow-auto flex items-center justify-center p-4">
          <div
            style={{ transform: `scale(${preview.zoom})`, transformOrigin: 'center center' }}
            className="transition-transform"
          >
            <canvas
              ref={canvasRef}
              width={preview.mode === 'side-by-side' ? 1100 : 760}
              height={760}
              className="max-h-[calc(100vh-230px)] w-auto rounded-xl border border-slate-800 shadow-2xl bg-slate-900"
            />
          </div>
        </div>

        {/* Bottom Line Count Prefix Slider */}
        {totalGeneratedLines > 0 && (
          <div className="border-t border-slate-800 bg-slate-900/90 px-4 py-2.5 flex flex-wrap items-center gap-4">
            <div className="text-xs text-slate-300 font-medium whitespace-nowrap">
              Locked Build Lines:{' '}
              <span className="font-mono text-sky-300">
                {preview.activeLines.toLocaleString()}
              </span>{' '}
              / {totalGeneratedLines.toLocaleString()}
            </div>
            <input
              type="range"
              min={Math.min(50, totalGeneratedLines)}
              max={totalGeneratedLines}
              step={Math.min(50, Math.max(1, Math.floor(totalGeneratedLines / 60)))}
              value={Math.min(preview.activeLines, totalGeneratedLines)}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  previewSettings: {
                    ...prev.previewSettings,
                    activeLines: parseInt(e.target.value, 10),
                  },
                }))
              }
              className="flex-1 min-w-[180px] accent-sky-500 cursor-pointer"
            />
            <div className="flex gap-1">
              {[500, 1000, 1500, 2000, 3000, 5000]
                .filter((v) => v <= totalGeneratedLines)
                .map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() =>
                      onUpdateProject((prev) => ({
                        ...prev,
                        previewSettings: { ...prev.previewSettings, activeLines: v },
                      }))
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                      preview.activeLines === v
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {v}
                  </button>
                ))}
            </div>
          </div>
        )}
      </main>

      {/* Right: Controls, Worker Progress & Thread Stats */}
      <aside className="bg-slate-900 border-l border-slate-800 overflow-y-auto p-4 space-y-4">
        {project.generationStale && (
          <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-700/70 text-xs text-amber-200 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
            <div>
              Nail count, image edits, or solver parameters changed. Regenerate to update the sequence.
            </div>
          </div>
        )}

        {workerError && (
          <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-700 text-xs text-rose-200">
            {workerError}
          </div>
        )}

        <div className="space-y-2">
          {status === 'idle' && (
            <button
              type="button"
              onClick={() => startGeneration(false)}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-sky-950/50 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>{totalGeneratedLines > 0 ? 'Regenerate Sequence' : 'Generate String Art'}</span>
            </button>
          )}

          {status === 'running' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={pauseGeneration}
                className="py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause
              </button>
              <button
                type="button"
                onClick={cancelGeneration}
                className="py-2 px-3 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
          )}

          {status === 'paused' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={resumeGeneration}
                className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Resume
              </button>
              <button
                type="button"
                onClick={cancelGeneration}
                className="py-2 px-3 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Stop
              </button>
            </div>
          )}

          {status === 'idle' && totalGeneratedLines > 0 && !project.generationStale && (
            <button
              type="button"
              onClick={() => startGeneration(true, 500)}
              className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-sky-400" />
              Continue +500 Lines
            </button>
          )}
        </div>

        {/* Live Worker Progress */}
        {progress && (
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Progress</span>
              <span className="font-mono text-sky-300">
                {progress.currentLine} / {progress.targetLines} (
                {Math.round((progress.currentLine / Math.max(1, progress.targetLines)) * 100)}%)
              </span>
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    (progress.currentLine / Math.max(1, progress.targetLines)) * 100
                  )}%`,
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-400">
              <div>Elapsed: {(progress.elapsedMs / 1000).toFixed(1)}s</div>
              <div className="text-right">
                ETA: {(progress.estimatedRemainingMs / 1000).toFixed(1)}s
              </div>
            </div>
          </div>
        )}

        {/* Metrics & Thread Summary */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
          <h3 className="font-semibold text-slate-200">Simulation &amp; Thread Metrics</h3>
          <div className="flex justify-between text-slate-400">
            <span>Active Sequence Lines</span>
            <span className="font-mono text-white">
              {Math.max(0, activeSequence.length - 1).toLocaleString()}
            </span>
          </div>
          {project.generationMetrics && (
            <>
              <div className="flex justify-between text-slate-400">
                <span>Target RMSE / MAE</span>
                <span className="font-mono text-slate-200">
                  {project.generationMetrics.rmse.toFixed(3)} / {project.generationMetrics.mae.toFixed(3)}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 leading-snug">
                Error metrics compare pixel darkness in simulation and do not guarantee physical thread sheen or tension behavior.
              </p>
            </>
          )}
          <div className="border-t border-slate-800 pt-2 space-y-1">
            <div className="flex justify-between text-slate-400">
              <span>Straight Chords</span>
              <span className="font-mono text-slate-200">
                {(threadSummary.straightLengthMm / 1000).toFixed(1)} m
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Total (+{project.threadConfig.wastePercent}% buffer)</span>
              <span className="font-mono text-emerald-300">
                {threadSummary.totalMeters.toFixed(1)} m ({threadSummary.totalFeet.toFixed(0)} ft)
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Estimated Spools ({threadSummary.recommendedSpoolMeters}m)</span>
              <span className="font-mono text-slate-200">{threadSummary.estimatedSpools}</span>
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onGoToFrameDesigner}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Next: 3D Frame &amp; STL Designer</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={activeSequence.length < 2}
            onClick={onGoToBuildMode}
            className="w-full py-2 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-medium cursor-pointer"
          >
            Jump to Build Mode
          </button>
        </div>
      </aside>
    </div>
  );
}
