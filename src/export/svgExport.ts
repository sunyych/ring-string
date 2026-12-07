import { computeFrameRadii } from '../core/nails';
import type { FrameSettings, NailCoordinate, SegmentDefinition } from '../core/types';

export function generateNailLayoutSvg(
  frame: FrameSettings,
  nails: NailCoordinate[],
  segments: SegmentDefinition[]
): string {
  const { innerRadiusMm, outerRadiusMm } = computeFrameRadii(frame);
  const pad = 28;
  const maxR = outerRadiusMm + pad;
  const viewBox = `${-maxR} ${-maxR} ${maxR * 2} ${maxR * 2}`;
  const pinR =
    frame.frameType === 'typeA' ? frame.holeDiameterMm / 2 : frame.postDiameterMm / 2;

  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${(maxR * 2).toFixed(1)}mm" height="${(maxR * 2).toFixed(1)}mm">`,
    `<rect x="${-maxR}" y="${-maxR}" width="${maxR * 2}" height="${maxR * 2}" fill="#ffffff"/>`,
    `<g stroke="#cbd5e1" stroke-width="0.6" stroke-dasharray="4 4">`,
    `  <line x1="${-outerRadiusMm}" y1="0" x2="${outerRadiusMm}" y2="0"/>`,
    `  <line x1="0" y1="${-outerRadiusMm}" x2="0" y2="${outerRadiusMm}"/>`,
    `</g>`,
    `<circle cx="0" cy="0" r="${outerRadiusMm.toFixed(2)}" fill="none" stroke="#0f172a" stroke-width="0.9"/>`,
    `<circle cx="0" cy="0" r="${innerRadiusMm.toFixed(2)}" fill="none" stroke="#0f172a" stroke-width="0.9"/>`,
    `<circle cx="0" cy="0" r="${frame.nailCircleRadiusMm.toFixed(2)}" fill="none" stroke="#38bdf8" stroke-width="0.4" stroke-dasharray="2 2"/>`,
  ];

  // Segment cut lines & labels
  if (segments.length > 1) {
    parts.push(`<g stroke="#ef4444" stroke-width="0.8">`);
    for (const seg of segments) {
      const x1 = innerRadiusMm * Math.sin(seg.startAngleRad);
      const y1 = -innerRadiusMm * Math.cos(seg.startAngleRad);
      const x2 = outerRadiusMm * Math.sin(seg.startAngleRad);
      const y2 = -outerRadiusMm * Math.cos(seg.startAngleRad);
      parts.push(`  <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`);

      const midAng = seg.startAngleRad + seg.arcAngleRad / 2;
      const lx = (outerRadiusMm + 12) * Math.sin(midAng);
      const ly = -(outerRadiusMm + 12) * Math.cos(midAng);
      parts.push(
        `  <text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-family="sans-serif" font-size="7" fill="#dc2626" stroke="none" text-anchor="middle" dominant-baseline="middle">Seg ${seg.id} (${seg.startNailNumber}-${seg.endNailNumber})</text>`
      );
    }
    parts.push(`</g>`);
  }

  // Nails & numbers
  const labelStep = nails.length > 260 ? 5 : 1;
  parts.push(`<g font-family="monospace" font-size="3.4" fill="#0f172a">`);
  for (const n of nails) {
    parts.push(
      `  <circle cx="${n.xMm.toFixed(2)}" cy="${n.yMm.toFixed(2)}" r="${pinR.toFixed(2)}" fill="#0284c7"/>`
    );
    if (labelStep === 1 || n.number % labelStep === 0 || n.number === 1) {
      const rTxt = innerRadiusMm - 5.5;
      const tx = rTxt * Math.sin(n.thetaRad);
      const ty = -rTxt * Math.cos(n.thetaRad);
      parts.push(
        `  <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="middle" dominant-baseline="middle">${n.number}</text>`
      );
    }
  }
  parts.push(`</g>`);
  parts.push(`</svg>`);
  return parts.join('\n');
}
