import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  ArrowRight,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { ImageProcessingSettings, ProjectData } from '../../core/types';
import { createDefaultImageSettings } from '../../core/project';
import { decodeImageFile, processImageToTarget } from '../../engine/imageProcessor';
import { generateSamplePortraitDataUrl } from '../projects/NewProjectView';

interface ImageEditorViewProps {
  project: ProjectData;
  onUpdateImage: (patch: {
    originalImageDataUrl?: string | null;
    processedImageDataUrl?: string | null;
    imageSettings?: ImageProcessingSettings;
    markStale?: boolean;
  }) => void;
  onProceedToGenerator: () => void;
}

export function ImageEditorView({
  project,
  onUpdateImage,
  onProceedToGenerator,
}: ImageEditorViewProps) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const panDragRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);

  const settings = project.imageSettings;

  const updateSettings = (patch: Partial<ImageProcessingSettings>) => {
    onUpdateImage({
      imageSettings: { ...settings, ...patch },
      markStale: project.stringSequence.length > 0,
    });
  };

  const handleFile = async (file: File | Blob) => {
    try {
      setError(null);
      const dataUrl = await decodeImageFile(file);
      onUpdateImage({
        originalImageDataUrl: dataUrl,
        markStale: project.stringSequence.length > 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decode image file.');
    }
  };

  // Clipboard paste support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            handleFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // Real-time circular target processing
  useEffect(() => {
    let cancelled = false;
    if (!project.originalImageDataUrl) return;
    setProcessing(true);
    const timer = setTimeout(async () => {
      try {
        const res = await processImageToTarget(project.originalImageDataUrl!, settings, 500);
        if (!cancelled) {
          onUpdateImage({ processedImageDataUrl: res.processedDataUrl });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Image processing failed.');
        }
      } finally {
        if (!cancelled) setProcessing(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [project.originalImageDataUrl, settings]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[310px_1fr_290px] overflow-hidden min-h-0">
      {/* Left Sidebar: Upload + Transform + Adjustments */}
      <aside className="bg-slate-900 border-r border-slate-800 overflow-y-auto p-4 space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Source Image
            </h2>
            <button
              type="button"
              onClick={() =>
                onUpdateImage({
                  imageSettings: createDefaultImageSettings(),
                  markStale: project.stringSequence.length > 0,
                })
              }
              className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Edits
            </button>
          </div>

          <div className="flex gap-2">
            <label className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-white text-center cursor-pointer flex items-center justify-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
              <span>Upload</span>
              <input
                type="file"
                accept="image/*,.heic,.heif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                onUpdateImage({
                  originalImageDataUrl: generateSamplePortraitDataUrl(),
                  markStale: project.stringSequence.length > 0,
                })
              }
              className="py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Sample
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Supports JPG, PNG, WebP, HEIC · Drag &amp; drop or Ctrl+V paste.
          </p>
        </div>

        {/* Geometry Crop Controls */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Circular Crop &amp; Transform
          </h3>

          <SliderControl
            label="Zoom"
            value={settings.zoom}
            min={0.3}
            max={3.5}
            step={0.02}
            display={`${settings.zoom.toFixed(2)}×`}
            onChange={(v) => updateSettings({ zoom: v })}
          />
          <SliderControl
            label="Pan X"
            value={settings.panX}
            min={-1}
            max={1}
            step={0.01}
            display={settings.panX.toFixed(2)}
            onChange={(v) => updateSettings({ panX: v })}
          />
          <SliderControl
            label="Pan Y"
            value={settings.panY}
            min={-1}
            max={1}
            step={0.01}
            display={settings.panY.toFixed(2)}
            onChange={(v) => updateSettings({ panY: v })}
          />
          <SliderControl
            label="Rotation"
            value={settings.rotationDeg}
            min={-180}
            max={180}
            step={1}
            display={`${settings.rotationDeg}°`}
            onChange={(v) => updateSettings({ rotationDeg: v })}
          />

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => updateSettings({ flipH: !settings.flipH })}
              className={`py-1.5 px-2 rounded border text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                settings.flipH
                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              Flip H
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ flipV: !settings.flipV })}
              className={`py-1.5 px-2 rounded border text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                settings.flipV
                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300'
              }`}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              Flip V
            </button>
          </div>
        </div>

        {/* Tone & Pre-processing */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Tone &amp; Detail Filters
          </h3>
          <SliderControl
            label="Brightness"
            value={settings.brightness}
            min={-80}
            max={80}
            step={1}
            display={`${settings.brightness}`}
            onChange={(v) => updateSettings({ brightness: v })}
          />
          <SliderControl
            label="Contrast"
            value={settings.contrast}
            min={-80}
            max={90}
            step={1}
            display={`${settings.contrast}`}
            onChange={(v) => updateSettings({ contrast: v })}
          />
          <SliderControl
            label="Gamma"
            value={settings.gamma}
            min={0.3}
            max={2.5}
            step={0.05}
            display={settings.gamma.toFixed(2)}
            onChange={(v) => updateSettings({ gamma: v })}
          />
          <SliderControl
            label="Sharpness"
            value={settings.sharpness}
            min={0}
            max={100}
            step={1}
            display={`${settings.sharpness}%`}
            onChange={(v) => updateSettings({ sharpness: v })}
          />
          <SliderControl
            label="Background Whitening"
            value={settings.backgroundWhitening}
            min={0}
            max={100}
            step={1}
            display={`${settings.backgroundWhitening}%`}
            onChange={(v) => updateSettings({ backgroundWhitening: v })}
          />

          <div className="space-y-2 pt-1">
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>B&amp;W Threshold</span>
              <input
                type="checkbox"
                checked={settings.thresholdEnabled}
                onChange={(e) => updateSettings({ thresholdEnabled: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            {settings.thresholdEnabled && (
              <SliderControl
                label="Cutoff"
                value={settings.threshold}
                min={10}
                max={245}
                step={1}
                display={`${settings.threshold}`}
                onChange={(v) => updateSettings({ threshold: v })}
              />
            )}

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Background Removal (Border Chroma)</span>
              <input
                type="checkbox"
                checked={settings.backgroundRemoval}
                onChange={(e) => updateSettings({ backgroundRemoval: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            {settings.backgroundRemoval && (
              <SliderControl
                label="Sensitivity"
                value={settings.backgroundRemovalSensitivity}
                min={5}
                max={95}
                step={1}
                display={`${settings.backgroundRemovalSensitivity}`}
                onChange={(v) => updateSettings({ backgroundRemovalSensitivity: v })}
              />
            )}

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Invert Colors (White Thread on Dark)</span>
              <input
                type="checkbox"
                checked={settings.invert}
                onChange={(e) => updateSettings({ invert: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
          </div>
        </div>
      </aside>

      {/* Center: Interactive Circular Preview */}
      <main
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`relative flex flex-col items-center justify-center p-4 bg-slate-950 overflow-hidden ${
          dragging ? 'ring-2 ring-inset ring-sky-500 bg-sky-950/20' : ''
        }`}
      >
        {error && (
          <div className="absolute top-4 left-4 right-4 max-w-lg mx-auto bg-rose-950/90 border border-rose-700 text-rose-200 text-xs px-3 py-2 rounded-lg z-20">
            {error}
          </div>
        )}

        {project.processedImageDataUrl || project.originalImageDataUrl ? (
          <div className="relative flex flex-col items-center">
            <div
              onMouseDown={(e) => {
                panDragRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origPanX: settings.panX,
                  origPanY: settings.panY,
                };
              }}
              onMouseMove={(e) => {
                if (!panDragRef.current) return;
                const dx = (e.clientX - panDragRef.current.startX) / 220;
                const dy = (e.clientY - panDragRef.current.startY) / 220;
                updateSettings({
                  panX: Math.max(-1, Math.min(1, panDragRef.current.origPanX + dx)),
                  panY: Math.max(-1, Math.min(1, panDragRef.current.origPanY + dy)),
                });
              }}
              onMouseUp={() => {
                panDragRef.current = null;
              }}
              onMouseLeave={() => {
                panDragRef.current = null;
              }}
              className="relative w-[min(72vw,480px)] aspect-square rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 shadow-2xl cursor-grab active:cursor-grabbing select-none"
            >
              <img
                src={project.processedImageDataUrl || project.originalImageDataUrl || ''}
                alt="Circular Target Preview"
                draggable={false}
                className="w-full h-full object-contain"
              />
              {/* Nail Circle Boundary Overlay */}
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="48"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="0.4"
                  strokeDasharray="1.5 1.5"
                />
                <text
                  x="50"
                  y="3.5"
                  textAnchor="middle"
                  fill="#38bdf8"
                  fontSize="2.5"
                  fontFamily="monospace"
                >
                  12:00 (#1)
                </text>
              </svg>
            </div>
            <div className="mt-3 text-xs text-slate-400 flex items-center gap-3">
              <span>Drag inside preview to pan</span>
              <span>·</span>
              <span>Pixels outside dashed circle are excluded</span>
              {processing && <span className="text-sky-400">Updating…</span>}
            </div>
          </div>
        ) : (
          <div className="max-w-md text-center space-y-4 p-8 border-2 border-dashed border-slate-800 rounded-2xl bg-slate-900/50">
            <ImagePlus className="w-12 h-12 text-slate-600 mx-auto" />
            <h3 className="text-base font-semibold text-white">Drop an Image Here</h3>
            <p className="text-xs text-slate-400">
              Drag &amp; drop a photo, paste from clipboard (Ctrl+V), or load the sample portrait to start designing.
            </p>
            <div className="flex justify-center gap-2">
              <label className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer">
                Choose File
                <input
                  type="file"
                  accept="image/*,.heic,.heif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  onUpdateImage({
                    originalImageDataUrl: generateSamplePortraitDataUrl(),
                  })
                }
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Sample Portrait
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Right Sidebar: Original Reference & Next Step */}
      <aside className="bg-slate-900 border-l border-slate-800 overflow-y-auto p-4 space-y-5">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Original Reference
          </h2>
          <div className="aspect-square w-full rounded-xl bg-slate-950 border border-slate-800 overflow-hidden flex items-center justify-center">
            {project.originalImageDataUrl ? (
              <img
                src={project.originalImageDataUrl}
                alt="Original"
                className="w-full h-full object-contain"
              />
            ) : (
              <span className="text-xs text-slate-600">No image uploaded</span>
            )}
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs space-y-1.5 text-slate-300">
          <div className="font-semibold text-slate-200">Target Preparation Tips</div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            High contrast between subject and a bright background yields the sharpest portraits.
            Use Background Whitening to prevent wasting threads on light gray backgrounds.
          </p>
        </div>

        <button
          type="button"
          disabled={!project.processedImageDataUrl}
          onClick={onProceedToGenerator}
          className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
        >
          <span>Next: Generate String Art</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </aside>
    </div>
  );
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

export function SliderControl({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: SliderControlProps) {
  return (
    <div>
      <div className="flex justify-between text-[11px] mb-1">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-sky-300">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-sky-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
      />
    </div>
  );
}
