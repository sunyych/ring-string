import type { ImageProcessingSettings } from '../core/types';

export interface ProcessedImageResult {
  size: number;
  targetDarkness: Float32Array; // 0 (white/empty) .. 1 (black/dense)
  edgeMap: Float32Array;        // 0 .. 1 Sobel edge strength
  circleMask: Uint8Array;       // 1 inside circle, 0 outside
  processedDataUrl: string;
}

export async function decodeImageFile(file: File | Blob): Promise<string> {
  const type = (file.type || '').toLowerCase();
  const name = 'name' in file ? (file.name || '').toLowerCase() : '';
  const isHeic =
    type.includes('heic') ||
    type.includes('heif') ||
    name.endsWith('.heic') ||
    name.endsWith('.heif');

  let blobToRead: Blob = file;
  if (isHeic) {
    const heic2anyModule = await import('heic2any');
    const heic2any = heic2anyModule.default;
    const converted = await heic2any({
      blob: file,
      toType: 'image/png',
      quality: 0.92,
    });
    blobToRead = Array.isArray(converted) ? converted[0] : converted;
  }

  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to decode image as Data URL.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Image read failed.'));
    reader.readAsDataURL(blobToRead);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image element.'));
    img.src = src;
  });
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Pure pixel-buffer processor that transforms RGBA pixels into circularly masked
 * grayscale + target darkness + Sobel edge map. Usable in both browser and headless tests.
 */
export function processRgbaBuffer(
  rgba: Uint8ClampedArray,
  size: number,
  settings: ImageProcessingSettings
): {
  processedRgba: Uint8ClampedArray;
  targetDarkness: Float32Array;
  edgeMap: Float32Array;
  circleMask: Uint8Array;
} {
  const total = size * size;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.48;
  const radiusSq = radius * radius;

  const circleMask = new Uint8Array(total);
  const gray = new Float32Array(total);

  // Estimate border color if backgroundRemoval is enabled
  let bgR = 255;
  let bgG = 255;
  let bgB = 255;
  if (settings.backgroundRemoval) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    const sampleRadius = radius * 0.96;
    for (let a = 0; a < 64; a++) {
      const ang = (a / 64) * Math.PI * 2;
      const sx = Math.min(size - 1, Math.max(0, Math.round(cx + Math.cos(ang) * sampleRadius)));
      const sy = Math.min(size - 1, Math.max(0, Math.round(cy + Math.sin(ang) * sampleRadius)));
      const idx = (sy * size + sx) * 4;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumB += rgba[idx + 2];
      count++;
    }
    if (count > 0) {
      bgR = sumR / count;
      bgG = sumG / count;
      bgB = sumB / count;
    }
  }

  const contrastFactor =
    settings.contrast >= 0
      ? 259 / (259 - Math.min(254, settings.contrast * 2.55))
      : (259 + Math.max(-254, settings.contrast * 2.55)) / 259;
  const brightnessOffset = settings.brightness * 2.55;
  const invGamma = 1 / Math.max(0.2, Math.min(3.0, settings.gamma));
  const whitenStrength = Math.max(0, Math.min(1, settings.backgroundWhitening / 100));
  const bgThreshold = 15 + settings.backgroundRemovalSensitivity * 1.4;

  // Step 1: Circular mask + grayscale + bg removal + tone curve
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > radiusSq) {
        circleMask[idx] = 0;
        gray[idx] = 255;
        continue;
      }
      circleMask[idx] = 1;
      const p = idx * 4;
      const alpha = rgba[p + 3] / 255;
      // Composite transparent pixels over white
      const r = rgba[p] * alpha + 255 * (1 - alpha);
      const g = rgba[p + 1] * alpha + 255 * (1 - alpha);
      const b = rgba[p + 2] * alpha + 255 * (1 - alpha);

      let lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (settings.backgroundRemoval) {
        const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
        if (dist < bgThreshold) {
          const blend = Math.max(0, Math.min(1, 1 - dist / bgThreshold));
          lum = lum + (255 - lum) * blend;
        }
      }

      // Brightness & Contrast
      lum = (lum - 128) * contrastFactor + 128 + brightnessOffset;
      lum = clamp255(lum);

      // Gamma
      lum = 255 * Math.pow(lum / 255, invGamma);

      // Background whitening: push upper-midtones gently to white
      if (whitenStrength > 0) {
        const whitePivot = 235 - whitenStrength * 65;
        if (lum >= whitePivot) {
          const t = (lum - whitePivot) / (255 - whitePivot);
          lum = lum + (255 - lum) * Math.pow(t, 0.7) * whitenStrength;
        }
      }

      gray[idx] = clamp255(lum);
    }
  }

  // Step 2: Optional 3x3 Sharpening inside circle
  let sharpened = gray;
  if (settings.sharpness > 0) {
    sharpened = new Float32Array(gray);
    const amount = (settings.sharpness / 100) * 1.4;
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const idx = y * size + x;
        if (circleMask[idx] === 0) continue;
        const center = gray[idx];
        const neighbors =
          gray[idx - 1] + gray[idx + 1] + gray[idx - size] + gray[idx + size];
        const lap = 4 * center - neighbors;
        sharpened[idx] = clamp255(center + lap * amount * 0.45);
      }
    }
  }

  // Step 3: Threshold / Invert -> final processed RGBA & targetDarkness
  const processedRgba = new Uint8ClampedArray(total * 4);
  const targetDarkness = new Float32Array(total);
  const finalGray = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (circleMask[i] === 0) {
      processedRgba[p] = 248;
      processedRgba[p + 1] = 250;
      processedRgba[p + 2] = 252;
      processedRgba[p + 3] = 255;
      targetDarkness[i] = 0;
      finalGray[i] = 255;
      continue;
    }

    let val = sharpened[i];
    if (settings.thresholdEnabled) {
      val = val >= settings.threshold ? 255 : 0;
    }
    if (settings.invert) {
      val = 255 - val;
    }
    val = clamp255(val);
    finalGray[i] = val;
    const byteVal = Math.round(val);
    processedRgba[p] = byteVal;
    processedRgba[p + 1] = byteVal;
    processedRgba[p + 2] = byteVal;
    processedRgba[p + 3] = 255;

    // Darkness: 1.0 = pure black, 0.0 = pure white
    targetDarkness[i] = (255 - val) / 255;
  }

  // Step 4: Sobel edge magnitude map inside circle
  const edgeMap = new Float32Array(total);
  let maxEdge = 1e-6;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      if (circleMask[idx] === 0) continue;
      const gx =
        -finalGray[idx - size - 1] +
        finalGray[idx - size + 1] -
        2 * finalGray[idx - 1] +
        2 * finalGray[idx + 1] -
        finalGray[idx + size - 1] +
        finalGray[idx + size + 1];
      const gy =
        -finalGray[idx - size - 1] -
        2 * finalGray[idx - size] -
        finalGray[idx - size + 1] +
        finalGray[idx + size - 1] +
        2 * finalGray[idx + size] +
        finalGray[idx + size + 1];
      const mag = Math.hypot(gx, gy) / 1020;
      edgeMap[idx] = mag;
      if (mag > maxEdge) maxEdge = mag;
    }
  }
  if (maxEdge > 0) {
    const norm = 1 / Math.max(0.15, maxEdge);
    for (let i = 0; i < total; i++) {
      edgeMap[i] = Math.min(1, edgeMap[i] * norm);
    }
  }

  return {
    processedRgba,
    targetDarkness,
    edgeMap,
    circleMask,
  };
}

export async function processImageToTarget(
  imageDataUrl: string,
  settings: ImageProcessingSettings,
  outputSize = 500
): Promise<ProcessedImageResult> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to acquire 2D canvas context.');

  // Fill pure white background behind transformed source
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outputSize, outputSize);

  const circleDiam = outputSize * 0.96;
  const baseScale = Math.max(circleDiam / img.width, circleDiam / img.height);
  const scale = baseScale * settings.zoom;

  ctx.save();
  ctx.translate(
    outputSize / 2 + settings.panX * (circleDiam / 2),
    outputSize / 2 + settings.panY * (circleDiam / 2)
  );
  ctx.rotate((settings.rotationDeg * Math.PI) / 180);
  ctx.scale(settings.flipH ? -scale : scale, settings.flipV ? -scale : scale);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, outputSize, outputSize);
  const { processedRgba, targetDarkness, edgeMap, circleMask } = processRgbaBuffer(
    imgData.data,
    outputSize,
    settings
  );

  const outImageData = new ImageData(
    new Uint8ClampedArray(processedRgba),
    outputSize,
    outputSize
  );
  ctx.putImageData(outImageData, 0, 0);

  return {
    size: outputSize,
    targetDarkness,
    edgeMap,
    circleMask,
    processedDataUrl: canvas.toDataURL('image/png'),
  };
}

export async function createThumbnailDataUrl(
  imageDataUrl: string,
  maxSize = 180
): Promise<string> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = maxSize;
  canvas.height = maxSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, maxSize, maxSize);
  const scale = Math.min(maxSize / img.width, maxSize / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (maxSize - w) / 2, (maxSize - h) / 2, w, h);
  return canvas.toDataURL('image/jpeg', 0.82);
}
