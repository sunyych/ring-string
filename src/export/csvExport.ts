import { calculateStepLengths } from '../core/thread';
import type { NailCoordinate } from '../core/types';

export function generateSequenceCsv(
  sequence: number[],
  nails: NailCoordinate[],
  radiusMm: number
): string {
  const nailMap = new Map<number, NailCoordinate>();
  for (const n of nails) nailMap.set(n.number, n);

  const steps = calculateStepLengths(sequence, nails.length, radiusMm, 0);
  const lines: string[] = [
    'Step,FromNail,ToNail,FromSegment,ToSegment,LengthMM,CumulativeLengthMM',
  ];

  for (const s of steps) {
    const fromSeg = nailMap.get(s.fromNail)?.segmentId ?? 'A';
    const toSeg = nailMap.get(s.toNail)?.segmentId ?? 'A';
    lines.push(
      `${s.step},${s.fromNail},${s.toNail},${fromSeg},${toSeg},${s.lengthMm.toFixed(2)},${s.cumulativeMm.toFixed(2)}`
    );
  }
  return lines.join('\n');
}

export function generateSequenceText(
  projectName: string,
  sequence: number[],
  nails: NailCoordinate[]
): string {
  const nailMap = new Map<number, NailCoordinate>();
  for (const n of nails) nailMap.set(n.number, n);

  const lines: string[] = [
    `Ring String Art Studio — Winding Sequence`,
    `Project: ${projectName}`,
    `Nails: ${nails.length} | Total Lines: ${Math.max(0, sequence.length - 1)}`,
    `--------------------------------------------------`,
  ];

  for (let i = 0; i < sequence.length - 1; i++) {
    const fromN = sequence[i];
    const toN = sequence[i + 1];
    const toInfo = nailMap.get(toN);
    const seg = toInfo?.segmentId ? `Seg ${toInfo.segmentId}` : '';
    const clk = toInfo?.clockLabel ?? '';
    lines.push(
      `Step ${String(i + 1).padStart(4, '0')}: ${String(fromN).padStart(3, '0')} -> ${String(toN).padStart(3, '0')}  (${seg}, ~${clk})`
    );
  }
  return lines.join('\n');
}
