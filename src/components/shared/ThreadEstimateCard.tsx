import { useMemo } from 'react';
import { Ruler } from 'lucide-react';
import { getActiveSequence } from '../../core/project';
import { calculateThreadSummary, estimateThreadBeforeGeneration } from '../../core/thread';
import type { ProjectData, ThreadConfig } from '../../core/types';

interface ThreadEstimateCardProps {
  project: ProjectData;
  onUpdateThreadConfig?: (patch: Partial<ThreadConfig>) => void;
  compact?: boolean;
}

export function ThreadEstimateCard({
  project,
  onUpdateThreadConfig,
  compact = false,
}: ThreadEstimateCardProps) {
  const activeSequence = useMemo(() => getActiveSequence(project), [project]);
  const hasSequence = activeSequence.length >= 2;

  const summary = useMemo(() => {
    if (hasSequence) {
      return calculateThreadSummary(activeSequence, project.frameSettings, project.threadConfig);
    }
    return estimateThreadBeforeGeneration(
      project.generationSettings.targetLines,
      project.frameSettings,
      project.threadConfig
    );
  }, [hasSequence, activeSequence, project.frameSettings, project.generationSettings.targetLines, project.threadConfig]);

  return (
    <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Ruler className="w-3.5 h-3.5 text-emerald-400" />
          <span>Thread Length Estimate</span>
        </h3>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
            hasSequence
              ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/70'
              : 'bg-sky-950 text-sky-300 border border-sky-700/70'
          }`}
        >
          {hasSequence
            ? `Exact (${activeSequence.length - 1} lines)`
            : `Est. (${project.generationSettings.targetLines} lines)`}
        </span>
      </div>

      <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 flex items-baseline justify-between">
        <div>
          <div className="text-[11px] text-slate-400">Total Required (+{project.threadConfig.wastePercent}%)</div>
          <div className="text-lg font-bold font-mono text-emerald-300">
            {summary.totalMeters.toFixed(1)} m
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs font-mono text-slate-200">{summary.totalFeet.toFixed(0)} ft</div>
          <div className="text-[11px] text-amber-300 font-semibold">
            {summary.estimatedSpools} × {summary.recommendedSpoolMeters}m spool{summary.estimatedSpools === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="space-y-1 text-[11px] pt-0.5">
          <div className="flex justify-between text-slate-400">
            <span>Straight Chords</span>
            <span className="font-mono text-slate-200">{(summary.straightLengthMm / 1000).toFixed(1)} m</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Nail / Post Wraps</span>
            <span className="font-mono text-slate-200">{(summary.wrapLengthMm / 1000).toFixed(1)} m</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Knot &amp; Waste Buffer ({project.threadConfig.wastePercent}%)</span>
            <span className="font-mono text-slate-200">
              {((summary.knotAllowanceMm + summary.wasteBufferMm) / 1000).toFixed(1)} m
            </span>
          </div>
        </div>
      )}

      {onUpdateThreadConfig && (
        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-800/80">
          <div>
            <label className="block text-[10px] text-slate-400 mb-0.5">Buffer (%)</label>
            <input
              type="number"
              min={0}
              max={50}
              value={project.threadConfig.wastePercent}
              onChange={(e) =>
                onUpdateThreadConfig({
                  wastePercent: Math.max(0, Math.min(50, parseFloat(e.target.value) || 0)),
                })
              }
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-0.5">Spool Size (m)</label>
            <input
              type="number"
              min={10}
              max={5000}
              step={10}
              value={project.threadConfig.spoolLengthMeters}
              onChange={(e) =>
                onUpdateThreadConfig({
                  spoolLengthMeters: Math.max(10, parseFloat(e.target.value) || 100),
                })
              }
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
