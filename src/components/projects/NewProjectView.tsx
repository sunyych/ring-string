import { useState } from 'react';
import { ArrowRight, Box, CircleDot, ImagePlus, Sparkles } from 'lucide-react';
import { computeFrameRadii, computeNailSpacingMetrics } from '../../core/nails';
import { createNewProject } from '../../core/project';
import type { FrameType, LengthUnit, ProjectData, SizeMeasureMode } from '../../core/types';
import {
  formatLength,
  inputSizeToRadiusMm,
  radiusMmToDisplayValue,
  RECOMMENDED_NAIL_COUNTS,
  RECOMMENDED_RADIUS_INCHES,
  toMm,
} from '../../core/units';
import { decodeImageFile } from '../../engine/imageProcessor';

interface NewProjectViewProps {
  onCreateProject: (project: ProjectData, goToEditor?: boolean) => void;
}

export function generateSamplePortraitDataUrl(): string {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Studio portrait bust with clear facial contrast for String Art testing
  const bg = ctx.createRadialGradient(256, 210, 40, 256, 256, 250);
  bg.addColorStop(0, '#f8fafc');
  bg.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Shoulders / Coat
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(256, 470, 175, 120, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Neck
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(226, 310, 60, 75);

  // Hair silhouette
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(256, 195, 108, 124, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face oval
  const faceGrad = ctx.createLinearGradient(170, 120, 340, 330);
  faceGrad.addColorStop(0, '#f1f5f9');
  faceGrad.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(256, 218, 82, 102, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair bangs
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(256, 155, 86, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();

  // Eyes & Brows
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(222, 206, 13, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(290, 206, 13, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(202, 190);
  ctx.quadraticCurveTo(222, 182, 240, 191);
  ctx.moveTo(272, 191);
  ctx.quadraticCurveTo(290, 182, 308, 190);
  ctx.stroke();

  // Nose shadow & Mouth
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(256, 204);
  ctx.lineTo(251, 244);
  ctx.lineTo(263, 248);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.ellipse(256, 274, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/png');
}

export function NewProjectView({ onCreateProject }: NewProjectViewProps) {
  const [draft, setDraft] = useState<ProjectData>(() => createNewProject('Portrait Ring 14in'));
  const [uploadError, setUploadError] = useState<string | null>(null);

  const frame = draft.frameSettings;
  const radii = computeFrameRadii(frame);
  const spacing = computeNailSpacingMetrics(frame);
  const displaySize = radiusMmToDisplayValue(
    frame.nailCircleRadiusMm,
    frame.unit,
    frame.sizeMode
  );

  const updateFrame = (patch: Partial<typeof frame>) => {
    setDraft((prev) => ({
      ...prev,
      frameSettings: { ...prev.frameSettings, ...patch },
      generationSettings:
        patch.nailCount !== undefined
          ? { ...prev.generationSettings, nailCount: patch.nailCount }
          : prev.generationSettings,
    }));
  };

  const handleSizeInput = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return;
    updateFrame({
      nailCircleRadiusMm: inputSizeToRadiusMm(val, frame.unit, frame.sizeMode),
    });
  };

  const handleFile = async (file: File) => {
    try {
      setUploadError(null);
      const dataUrl = await decodeImageFile(file);
      setDraft((prev) => ({ ...prev, originalImageDataUrl: dataUrl }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not decode image.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl mx-auto w-full">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white tracking-tight">
          Create New String Art Project
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure physical ring dimensions, 3D-printable frame style, and upload your artwork source.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Column 1: Basic & Size */}
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-sky-300 flex items-center gap-2">
            <CircleDot className="w-4 h-4" />
            1. Ring Physical Size
          </h2>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Project Name</label>
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Input Mode</label>
              <div className="grid grid-cols-2 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                {(['radius', 'diameter'] as SizeMeasureMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateFrame({ sizeMode: m })}
                    className={`py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                      frame.sizeMode === m
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Units</label>
              <div className="grid grid-cols-3 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                {(['in', 'mm', 'cm'] as LengthUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => updateFrame({ unit: u })}
                    className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      frame.unit === u
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Nail Circle {frame.sizeMode === 'radius' ? 'Radius' : 'Diameter'} ({frame.unit})
            </label>
            <input
              type="number"
              step="0.1"
              min="1"
              value={Number(displaySize.toFixed(2))}
              onChange={(e) => handleSizeInput(parseFloat(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Recommended Sizes (Radius)</label>
            <div className="flex flex-wrap gap-1.5">
              {RECOMMENDED_RADIUS_INCHES.map((inches) => {
                const mm = toMm(inches, 'in');
                const active = Math.abs(frame.nailCircleRadiusMm - mm) < 0.5;
                return (
                  <button
                    key={inches}
                    type="button"
                    onClick={() => updateFrame({ nailCircleRadiusMm: mm })}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {inches}&quot;
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 text-xs space-y-1 text-slate-300">
            <div className="flex justify-between">
              <span className="text-slate-400">Nail Circle Radius:</span>
              <span className="font-mono">{formatLength(radii.nailCircleRadiusMm, frame.unit)} ({radii.nailCircleRadiusMm.toFixed(1)} mm)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Nail Circle Diameter:</span>
              <span className="font-mono">{formatLength(radii.nailCircleDiameterMm, frame.unit)} ({radii.nailCircleDiameterMm.toFixed(1)} mm)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Outer / Inner Dia:</span>
              <span className="font-mono">{radii.outerDiameterMm.toFixed(1)} / {radii.innerDiameterMm.toFixed(1)} mm</span>
            </div>
          </div>
        </section>

        {/* Column 2: Nails, Frame Type & Printer Bed */}
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
            <Box className="w-4 h-4" />
            2. Frame Mode &amp; Nail Count
          </h2>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">3D Frame Construction</label>
            <div className="grid grid-cols-1 gap-2">
              {([
                {
                  id: 'typeA',
                  title: 'Type A — Nail Insert Frame',
                  desc: 'Printed ring with precision holes for metal nails.',
                },
                {
                  id: 'typeB',
                  title: 'Type B — Integrated Printed Posts',
                  desc: 'All-in-one 3D printed base + flared retaining posts.',
                },
              ] as Array<{ id: FrameType; title: string; desc: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateFrame({ frameType: opt.id })}
                  className={`text-left p-3 rounded-lg border cursor-pointer transition-colors ${
                    frame.frameType === opt.id
                      ? 'bg-emerald-500/10 border-emerald-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs text-slate-400">Nail / Post Count</label>
              <span className="text-[11px] text-sky-400">
                Suggested: {spacing.recommendedNailCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {RECOMMENDED_NAIL_COUNTS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => updateFrame({ nailCount: cnt })}
                  className={`px-2 py-1 rounded text-xs font-mono border cursor-pointer ${
                    frame.nailCount === cnt
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  {cnt}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="12"
              max="720"
              value={frame.nailCount}
              onChange={(e) =>
                updateFrame({ nailCount: Math.max(12, parseInt(e.target.value || '240', 10)) })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
            />
            <div className="text-[11px] text-slate-400 mt-1.5">
              Pitch: {spacing.chordSpacingMm.toFixed(1)} mm · Clearance: {spacing.netClearanceMm.toFixed(1)} mm
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Bed X (mm)</label>
              <input
                type="number"
                value={frame.bedXMm}
                onChange={(e) => updateFrame({ bedXMm: parseFloat(e.target.value) || 220 })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Bed Y (mm)</label>
              <input
                type="number"
                value={frame.bedYMm}
                onChange={(e) => updateFrame({ bedYMm: parseFloat(e.target.value) || 220 })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Margin (mm)</label>
              <input
                type="number"
                value={frame.safetyMarginMm}
                onChange={(e) => updateFrame({ safetyMarginMm: parseFloat(e.target.value) || 5 })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-white"
              />
            </div>
          </div>
        </section>

        {/* Column 3: Image Upload & Launch */}
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
              <ImagePlus className="w-4 h-4" />
              3. Source Artwork
            </h2>

            <label className="block border-2 border-dashed border-slate-700 hover:border-sky-500 rounded-xl p-4 text-center cursor-pointer transition-colors bg-slate-950/60">
              <input
                type="file"
                accept="image/*,.heic,.heif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
              />
              {draft.originalImageDataUrl ? (
                <div className="space-y-2">
                  <img
                    src={draft.originalImageDataUrl}
                    alt="Uploaded preview"
                    className="w-36 h-36 object-cover rounded-full mx-auto border-2 border-sky-500/60"
                  />
                  <div className="text-xs text-sky-300">Click to replace image</div>
                </div>
              ) : (
                <div className="py-6 space-y-1">
                  <ImagePlus className="w-8 h-8 text-slate-500 mx-auto" />
                  <div className="text-xs font-medium text-slate-200">
                    Click to select JPG, PNG, WebP, or HEIC
                  </div>
                  <div className="text-[11px] text-slate-500">
                    You can also drag-and-drop or paste inside Image Editor
                  </div>
                </div>
              )}
            </label>

            <button
              type="button"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  originalImageDataUrl: generateSamplePortraitDataUrl(),
                }))
              }
              className="w-full py-2 px-3 rounded-lg border border-slate-700 hover:border-slate-500 bg-slate-800/70 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Load Built-in Sample Portrait
            </button>

            {uploadError && (
              <div className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800 rounded p-2">
                {uploadError}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => onCreateProject(draft, true)}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-sky-950/50 cursor-pointer"
            >
              <span>Create &amp; Open Image Editor</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
