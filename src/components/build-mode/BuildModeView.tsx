import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { segmentRingForBuildPlate } from '../../cad/segmentation';
import { getActiveSequence } from '../../core/project';
import { calculateStepLengths, calculateThreadSummary } from '../../core/thread';
import type { ProjectData, SpoolChangeRecord } from '../../core/types';

interface BuildModeViewProps {
  project: ProjectData;
  onUpdateBuildState: (patch: Partial<Pick<ProjectData, 'currentBuildStep' | 'completedSteps' | 'spoolChanges'>>) => void;
  onGoToGenerator: () => void;
}

export function BuildModeView({
  project,
  onUpdateBuildState,
  onGoToGenerator,
}: BuildModeViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [jumpInput, setJumpInput] = useState('');
  const [spoolNote, setSpoolNote] = useState('');

  const sequence = useMemo(() => getActiveSequence(project), [project]);
  const totalLines = Math.max(0, sequence.length - 1);
  const frame = project.frameSettings;
  const segmentation = useMemo(() => segmentRingForBuildPlate(frame), [frame]);
  const nails = segmentation.nailsWithSegments;
  const stepLengths = useMemo(
    () => calculateStepLengths(sequence, frame.nailCount, frame.nailCircleRadiusMm, 0),
    [sequence, frame.nailCount, frame.nailCircleRadiusMm]
  );
  const threadSummary = useMemo(
    () => calculateThreadSummary(sequence, frame, project.threadConfig),
    [sequence, frame, project.threadConfig]
  );

  const currentStep = Math.max(0, Math.min(totalLines, project.currentBuildStep));
  const completedSteps = Math.max(0, Math.min(totalLines, project.completedSteps));
  const isFinished = totalLines > 0 && currentStep >= totalLines;

  const fromNailNum = !isFinished && totalLines > 0 ? sequence[currentStep] : null;
  const toNailNum = !isFinished && totalLines > 0 ? sequence[currentStep + 1] : null;
  const fromNail = fromNailNum ? nails[fromNailNum - 1] : null;
  const toNail = toNailNum ? nails[toNailNum - 1] : null;

  const speakTarget = useCallback(
    (nailNum: number | null) => {
      if (!voiceEnabled || !nailNum || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(`Next, nail ${nailNum}.`);
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
    },
    [voiceEnabled]
  );

  const handleNext = useCallback(() => {
    if (paused || totalLines === 0 || currentStep >= totalLines) return;
    const nextStep = Math.min(totalLines, currentStep + 1);
    const nextCompleted = Math.max(completedSteps, nextStep);
    onUpdateBuildState({
      currentBuildStep: nextStep,
      completedSteps: nextCompleted,
    });
    if (nextStep < totalLines) {
      speakTarget(sequence[nextStep + 1]);
    }
  }, [paused, totalLines, currentStep, completedSteps, onUpdateBuildState, speakTarget, sequence]);

  const handlePrev = useCallback(() => {
    if (paused || totalLines === 0 || currentStep <= 0) return;
    const prevStep = currentStep - 1;
    onUpdateBuildState({ currentBuildStep: prevStep });
    speakTarget(sequence[prevStep + 1]);
  }, [paused, totalLines, currentStep, onUpdateBuildState, speakTarget, sequence]);

  const handleUndo = useCallback(() => {
    if (totalLines === 0 || currentStep <= 0) return;
    const prevStep = currentStep - 1;
    onUpdateBuildState({
      currentBuildStep: prevStep,
      completedSteps: Math.min(completedSteps, prevStep),
    });
  }, [totalLines, currentStep, completedSteps, onUpdateBuildState]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts: Space, ArrowRight, ArrowLeft, F
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev, toggleFullscreen]);

  // Visual Guidance Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || nails.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (Math.min(w, h) * 0.42) / frame.nailCircleRadiusMm;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, w, h);

    // Subtle white inner backdrop for high string visibility
    ctx.beginPath();
    ctx.arc(cx, cy, frame.nailCircleRadiusMm * scale * 1.03, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    // Segment dividers
    if (segmentation.segments.length > 1) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.5;
      for (const seg of segmentation.segments) {
        const rIn = (frame.nailCircleRadiusMm - frame.frameWidthMm * 0.6) * scale;
        const rOut = (frame.nailCircleRadiusMm + frame.frameWidthMm * 0.6) * scale;
        ctx.beginPath();
        ctx.moveTo(cx + rIn * Math.sin(seg.startAngleRad), cy - rIn * Math.cos(seg.startAngleRad));
        ctx.lineTo(cx + rOut * Math.sin(seg.startAngleRad), cy - rOut * Math.cos(seg.startAngleRad));
        ctx.stroke();
      }
    }

    // Completed lines (up to currentStep): dark charcoal/gray
    const doneLimit = Math.min(currentStep, totalLines);
    if (doneLimit > 0) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i < doneLimit; i++) {
        const a = nails[sequence[i] - 1];
        const b = nails[sequence[i + 1] - 1];
        if (!a || !b) continue;
        ctx.moveTo(cx + a.xMm * scale, cy + a.yMm * scale);
        ctx.lineTo(cx + b.xMm * scale, cy + b.yMm * scale);
      }
      ctx.stroke();
    }

    // Active line to wind: Highlighted bright blue
    if (fromNail && toNail) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx + fromNail.xMm * scale, cy + fromNail.yMm * scale);
      ctx.lineTo(cx + toNail.xMm * scale, cy + toNail.yMm * scale);
      ctx.stroke();

      // Direction midpoint arrow
      const mx = cx + ((fromNail.xMm + toNail.xMm) / 2) * scale;
      const my = cy + ((fromNail.yMm + toNail.yMm) / 2) * scale;
      const ang = Math.atan2(toNail.yMm - fromNail.yMm, toNail.xMm - fromNail.xMm);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-6, -5);
      ctx.lineTo(-6, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Draw all nails
    for (const n of nails) {
      const nx = cx + n.xMm * scale;
      const ny = cy + n.yMm * scale;
      const isFrom = fromNail && n.number === fromNail.number;
      const isTo = toNail && n.number === toNail.number;

      if (isTo) {
        ctx.beginPath();
        ctx.arc(nx, ny, 13, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(249, 115, 22, 0.28)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(nx, ny, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#f97316';
        ctx.fill();
      } else if (isFrom) {
        ctx.beginPath();
        ctx.arc(nx, ny, 11, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(nx, ny, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(nx, ny, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#64748b';
        ctx.fill();
      }
    }

    // Prominent Target & Start labels
    const drawCallout = (nail: typeof fromNail, bg: string, label: string) => {
      if (!nail) return;
      const rOut = frame.nailCircleRadiusMm * scale + 24;
      const lx = cx + rOut * Math.sin(nail.thetaRad);
      const ly = cy - rOut * Math.cos(nail.thetaRad);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(lx - 24, ly - 11, 48, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx, ly);
    };

    drawCallout(fromNail, '#059669', `#${fromNail?.number}`);
    drawCallout(toNail, '#ea580c', `#${toNail?.number}`);
  }, [nails, currentStep, totalLines, sequence, fromNail, toNail, frame, segmentation.segments]);

  if (totalLines === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-950">
        <div className="max-w-md text-center bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3">
          <h2 className="text-lg font-bold text-white">No Winding Sequence Generated Yet</h2>
          <p className="text-xs text-slate-400">
            Generate your continuous String Art sequence first before launching Guided Build Mode.
          </p>
          <button
            type="button"
            onClick={onGoToGenerator}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
          >
            Go to String Art Generator
          </button>
        </div>
      </div>
    );
  }

  const pct = Math.round((completedSteps / totalLines) * 100);
  const completedMm =
    completedSteps > 0 && stepLengths[completedSteps - 1]
      ? stepLengths[completedSteps - 1].cumulativeMm
      : 0;
  const totalChordMm = stepLengths[stepLengths.length - 1]?.cumulativeMm ?? 1;
  const factor = totalChordMm > 0 ? threadSummary.totalWithBufferMm / totalChordMm : 1;
  const usedMeters = (completedMm * factor) / 1000;
  const remainingMeters = Math.max(0, threadSummary.totalMeters - usedMeters);

  const last5 = Array.from({ length: Math.min(5, currentStep) }, (_, k) => {
    const idx = currentStep - 1 - k;
    return { step: idx + 1, from: sequence[idx], to: sequence[idx + 1] };
  }).reverse();

  const next5 = Array.from({ length: Math.min(5, totalLines - currentStep) }, (_, k) => {
    const idx = currentStep + k;
    return { step: idx + 1, from: sequence[idx], to: sequence[idx + 1] };
  });

  const handleLogSpool = () => {
    const rec: SpoolChangeRecord = {
      id: `sp_${Date.now()}`,
      stepIndex: currentStep + 1,
      note: spoolNote.trim() || `Changed spool at step ${currentStep + 1}`,
      createdAt: new Date().toISOString(),
    };
    onUpdateBuildState({
      spoolChanges: [...project.spoolChanges, rec],
    });
    setSpoolNote('');
  };

  return (
    <div
      ref={containerRef}
      className="flex-1 flex flex-col bg-slate-950 overflow-hidden"
    >
      {/* Top Status Bar */}
      <div className="border-b border-slate-800 bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="text-sm font-bold text-white">
            Step {Math.min(currentStep + 1, totalLines)} of {totalLines.toLocaleString()}
          </div>
          <span className="px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-700 text-emerald-300 text-xs font-mono">
            {completedSteps} done ({pct}%)
          </span>
          {paused && (
            <span className="px-2 py-0.5 rounded-full bg-amber-950 border border-amber-700 text-amber-300 text-xs font-semibold">
              PAUSED
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 cursor-pointer ${
              voiceEnabled
                ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>Voice</span>
          </button>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? 'Exit' : 'Fullscreen (F)'}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_360px] overflow-hidden min-h-0">
        {/* Ring Guidance Canvas */}
        <div className="flex flex-col items-center justify-center p-3 overflow-hidden relative">
          <canvas
            ref={canvasRef}
            width={760}
            height={760}
            className="max-h-full max-w-full aspect-square rounded-2xl border border-slate-800 shadow-2xl"
          />
          <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Current Start Nail
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> Target Nail
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-0.5 bg-sky-500" /> Active Thread
            </span>
          </div>
        </div>

        {/* Instruction & Control Panel */}
        <aside className="bg-slate-900 border-l border-slate-800 overflow-y-auto p-4 space-y-4">
          {isFinished ? (
            <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-600 text-center space-y-2">
              <div className="text-lg font-bold text-emerald-300">Artwork Complete!</div>
              <p className="text-xs text-emerald-100/80">
                All {totalLines.toLocaleString()} lines have been wound. Tie off cleanly on Nail #{sequence[sequence.length - 1]}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-emerald-950/40 border border-emerald-700/60 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                    From Nail
                  </div>
                  <div className="text-3xl font-bold font-mono text-white mt-0.5">
                    {String(fromNailNum).padStart(3, '0')}
                  </div>
                  <div className="text-[11px] text-emerald-200/80 mt-0.5">
                    Segment {fromNail?.segmentId ?? 'A'} · ~{fromNail?.clockLabel}
                  </div>
                </div>

                <div className="bg-orange-950/40 border border-orange-600/80 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-orange-400 font-semibold">
                    To Target Nail
                  </div>
                  <div className="text-3xl font-bold font-mono text-white mt-0.5">
                    {String(toNailNum).padStart(3, '0')}
                  </div>
                  <div className="text-[11px] text-orange-200/90 mt-0.5">
                    Segment {toNail?.segmentId ?? 'A'} · ~{toNail?.clockLabel}
                  </div>
                </div>
              </div>

              {/* Primary Next / Prev Touch Controls */}
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <button
                  type="button"
                  disabled={paused || currentStep <= 0}
                  onClick={handlePrev}
                  className="py-3.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white text-sm font-semibold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={paused || isFinished}
                  onClick={handleNext}
                  className="py-3.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-base font-bold flex items-center justify-center gap-2 shadow-lg shadow-sky-950/60 cursor-pointer"
                >
                  <span>Next Step</span>
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
              <div className="text-[11px] text-center text-slate-500">
                Shortcuts: <kbd className="px-1 bg-slate-800 rounded">Space</kbd> /{' '}
                <kbd className="px-1 bg-slate-800 rounded">→</kbd> Next ·{' '}
                <kbd className="px-1 bg-slate-800 rounded">←</kbd> Prev ·{' '}
                <kbd className="px-1 bg-slate-800 rounded">F</kbd> Fullscreen
              </div>
            </div>
          )}

          {/* Secondary Actions: Undo, Jump, Restart */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={handleUndo}
              disabled={currentStep <= 0}
              className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </button>
            <button
              type="button"
              onClick={() => onUpdateBuildState({ currentBuildStep: 0, completedSteps: 0 })}
              className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restart
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const target = parseInt(jumpInput, 10);
                if (Number.isFinite(target) && target >= 1 && target <= totalLines) {
                  onUpdateBuildState({
                    currentBuildStep: target - 1,
                    completedSteps: Math.max(completedSteps, target - 1),
                  });
                  setJumpInput('');
                }
              }}
              className="flex gap-1 ml-auto"
            >
              <input
                type="number"
                min={1}
                max={totalLines}
                placeholder="Step #"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-sky-300 cursor-pointer"
              >
                Jump
              </button>
            </form>
          </div>

          {/* Progress & Thread Usage */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-400">Completed / Remaining</span>
              <span className="font-mono text-white">
                {completedSteps} / {totalLines - completedSteps}
              </span>
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-slate-400">Est. Thread Used</span>
              <span className="font-mono text-emerald-300">{usedMeters.toFixed(1)} m</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Est. Thread Remaining</span>
              <span className="font-mono text-slate-200">{remainingMeters.toFixed(1)} m</span>
            </div>
          </div>

          {/* Last 5 / Next 5 Steps */}
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div className="font-semibold text-slate-400 mb-1">Last 5 Steps</div>
              {last5.length === 0 ? (
                <div className="text-slate-600">None yet</div>
              ) : (
                last5.map((s) => (
                  <div key={s.step} className="font-mono text-slate-400">
                    #{s.step}: {s.from}→{s.to}
                  </div>
                ))
              )}
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
              <div className="font-semibold text-sky-300 mb-1">Next 5 Steps</div>
              {next5.length === 0 ? (
                <div className="text-slate-600">End</div>
              ) : (
                next5.map((s) => (
                  <div
                    key={s.step}
                    className={`font-mono ${
                      s.step === currentStep + 1 ? 'text-orange-300 font-bold' : 'text-slate-300'
                    }`}
                  >
                    #{s.step}: {s.from}→{s.to}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Spool Change Logger */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
            <div className="font-semibold text-slate-300">Spool Switch Log</div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={spoolNote}
                onChange={(e) => setSpoolNote(e.target.value)}
                placeholder="Note (e.g. Spool #2 tied at nail)"
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleLogSpool}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log
              </button>
            </div>
            {project.spoolChanges.length > 0 && (
              <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] text-slate-400">
                {project.spoolChanges.map((sc) => (
                  <div key={sc.id}>
                    <span className="font-mono text-amber-300">Step {sc.stepIndex}:</span> {sc.note}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
