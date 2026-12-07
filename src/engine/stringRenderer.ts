import { generateNailCoordinates } from '../core/nails';
import type { FrameSettings, GenerationSettings, PreviewSettings } from '../core/types';
import { computeLineDeposit, sampleBresenhamLine } from './stringSolver';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [17, 24, 39];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export interface RenderOptions {
  canvas: HTMLCanvasElement;
  sequence: number[];
  activeLines: number;
  frameSettings: FrameSettings;
  genSettings: GenerationSettings;
  previewMode: PreviewSettings['mode'];
  originalImg?: HTMLImageElement | null;
  processedImg?: HTMLImageElement | null;
  targetDarkness?: Float32Array | null;
  targetSize?: number;
  showNails?: boolean;
}

/**
 * Renders the String Art preview strictly from the actual continuous nail sequence
 * and Unified Nail Coordinate System.
 */
export function renderStringArtPreview(opts: RenderOptions): void {
  const {
    canvas,
    sequence,
    activeLines,
    frameSettings,
    genSettings,
    previewMode,
    originalImg,
    processedImg,
    targetDarkness,
    targetSize = 500,
    showNails = true,
  } = opts;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const side = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const ringRadiusPx = side * 0.45;

  ctx.clearRect(0, 0, w, h);

  if (previewMode === 'side-by-side') {
    const halfW = w / 2;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Left: Processed Target
    if (processedImg) {
      const s = Math.min(halfW * 0.9, h * 0.9);
      ctx.drawImage(processedImg, halfW / 2 - s / 2, cy - s / 2, s, s);
    }
    // Right: Exact String Art Simulation
    drawSimulationOnRegion(
      ctx,
      halfW + halfW / 2,
      cy,
      Math.min(halfW, h) * 0.43,
      sequence,
      activeLines,
      frameSettings,
      genSettings,
      showNails,
      null
    );
    ctx.strokeStyle = 'rgba(148,163,184,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(halfW, 12);
    ctx.lineTo(halfW, h - 12);
    ctx.stroke();
    return;
  }

  if (previewMode === 'original') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    if (originalImg) {
      const scale = Math.min((w * 0.92) / originalImg.width, (h * 0.92) / originalImg.height);
      const dw = originalImg.width * scale;
      const dh = originalImg.height * scale;
      ctx.drawImage(originalImg, cx - dw / 2, cy - dh / 2, dw, dh);
    }
    return;
  }

  if (previewMode === 'processed') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    if (processedImg) {
      const s = side * 0.94;
      ctx.drawImage(processedImg, cx - s / 2, cy - s / 2, s, s);
    }
    return;
  }

  if (previewMode === 'residual') {
    drawResidualHeatmap(
      ctx,
      w,
      h,
      sequence,
      activeLines,
      frameSettings,
      genSettings,
      targetDarkness ?? null,
      targetSize
    );
    return;
  }

  // 'simulation' or 'overlay'
  drawSimulationOnRegion(
    ctx,
    cx,
    cy,
    ringRadiusPx,
    sequence,
    activeLines,
    frameSettings,
    genSettings,
    showNails,
    previewMode === 'overlay' ? processedImg ?? null : null
  );
}

function drawSimulationOnRegion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ringRadiusPx: number,
  sequence: number[],
  activeLines: number,
  frameSettings: FrameSettings,
  genSettings: GenerationSettings,
  showNails: boolean,
  underlayImg: HTMLImageElement | null
): void {
  // Circular backdrop
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, ringRadiusPx * 1.03, 0, Math.PI * 2);
  ctx.fillStyle = genSettings.backgroundColor || '#ffffff';
  ctx.fill();
  ctx.clip();

  if (underlayImg) {
    ctx.globalAlpha = 0.35;
    const d = (ringRadiusPx * 2) / 0.96;
    ctx.drawImage(underlayImg, cx - d / 2, cy - d / 2, d, d);
    ctx.globalAlpha = 1;
  }

  const nails = generateNailCoordinates(frameSettings.nailCount, ringRadiusPx);
  const pxPerMm = ringRadiusPx / Math.max(20, frameSettings.nailCircleRadiusMm);
  const physicalLinePx = Math.max(0.32, genSettings.threadDiameterMm * pxPerMm);

  const [r, g, b] = hexToRgb(genSettings.threadColor || '#111827');
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${Math.max(0.03, Math.min(1, genSettings.lineOpacity))})`;
  ctx.lineWidth = physicalLinePx;
  ctx.lineCap = 'round';

  const count = Math.min(activeLines, Math.max(0, sequence.length - 1));
  if (count > 0 && nails.length > 0) {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const a = nails[sequence[i] - 1];
      const c = nails[sequence[i + 1] - 1];
      if (!a || !c) continue;
      ctx.moveTo(cx + a.xMm, cy + a.yMm);
      ctx.lineTo(cx + c.xMm, cy + c.yMm);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Outer frame ring outline
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, ringRadiusPx * 1.025, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (showNails) {
    ctx.fillStyle = '#64748b';
    const dotR = Math.max(1.1, Math.min(2.4, (ringRadiusPx * 0.008)));
    for (let i = 0; i < nails.length; i++) {
      const n = nails[i];
      ctx.beginPath();
      ctx.arc(cx + n.xMm, cy + n.yMm, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawResidualHeatmap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sequence: number[],
  activeLines: number,
  frameSettings: FrameSettings,
  genSettings: GenerationSettings,
  targetDarkness: Float32Array | null,
  size: number
): void {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  if (!targetDarkness) return;

  const pxRadius = size * 0.48;
  const nails = generateNailCoordinates(frameSettings.nailCount, pxRadius);
  const half = size / 2;
  const sim = new Float32Array(size * size);
  const scratch = new Int32Array(size * 3);

  const deposit = computeLineDeposit(
    size,
    frameSettings.nailCircleRadiusMm,
    genSettings.threadDiameterMm,
    genSettings.lineOpacity
  );

  const count = Math.min(activeLines, Math.max(0, sequence.length - 1));
  for (let i = 0; i < count; i++) {
    const a = nails[sequence[i] - 1];
    const b = nails[sequence[i + 1] - 1];
    if (!a || !b) continue;
    const len = sampleBresenhamLine(
      half + a.xMm,
      half + a.yMm,
      half + b.xMm,
      half + b.yMm,
      size,
      scratch
    );
    for (let k = 0; k < len; k++) {
      const idx = scratch[k];
      sim[idx] = Math.min(1, sim[idx] + deposit);
    }
  }

  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;
  const imgData = offCtx.createImageData(size, size);
  const radiusSq = pxRadius * pxRadius;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p = idx * 4;
      const dx = x + 0.5 - half;
      const dy = y + 0.5 - half;
      if (dx * dx + dy * dy > radiusSq) {
        imgData.data[p] = 15;
        imgData.data[p + 1] = 23;
        imgData.data[p + 2] = 42;
        imgData.data[p + 3] = 255;
        continue;
      }
      const err = targetDarkness[idx] - sim[idx];
      if (err >= 0) {
        // Under-darkened (needs more string): warm amber/red
        const v = Math.min(255, Math.round(err * 280));
        imgData.data[p] = v;
        imgData.data[p + 1] = Math.round(v * 0.45);
        imgData.data[p + 2] = 24;
      } else {
        // Over-darkened: cool cyan/blue
        const v = Math.min(255, Math.round(-err * 280));
        imgData.data[p] = 24;
        imgData.data[p + 1] = Math.round(v * 0.65);
        imgData.data[p + 2] = v;
      }
      imgData.data[p + 3] = 255;
    }
  }
  offCtx.putImageData(imgData, 0, 0);
  const drawSide = Math.min(w, h) * 0.94;
  ctx.drawImage(off, w / 2 - drawSide / 2, h / 2 - drawSide / 2, drawSide, drawSide);
}
