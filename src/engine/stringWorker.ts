import { GreedyStringSolver, type SolverInput } from './stringSolver';

export type WorkerRequest =
  | { type: 'start'; input: SolverInput }
  | { type: 'continue'; targetLines: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' };

export type WorkerResponse =
  | {
      type: 'progress';
      currentLine: number;
      targetLines: number;
      elapsedMs: number;
      estimatedRemainingMs: number;
      rmse: number;
      mae: number;
      sequence: number[];
      done: boolean;
    }
  | { type: 'paused'; currentLine: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

let solver: GreedyStringSolver | null = null;
let targetLines = 0;
let running = false;
let paused = false;
let cancelled = false;
let startTime = 0;
let accumulatedElapsed = 0;

function emitProgress(done: boolean): void {
  if (!solver) return;
  const currentLine = solver.getLineCount();
  const elapsedMs = accumulatedElapsed + (running ? performance.now() - startTime : 0);
  const rate = currentLine > 0 ? elapsedMs / currentLine : 0;
  const remaining = Math.max(0, targetLines - currentLine) * rate;
  const { rmse, mae } = solver.computeErrorMetrics();
  const msg: WorkerResponse = {
    type: 'progress',
    currentLine,
    targetLines,
    elapsedMs,
    estimatedRemainingMs: remaining,
    rmse,
    mae,
    sequence: [...solver.sequence],
    done,
  };
  self.postMessage(msg);
}

function runLoop(): void {
  if (!solver || !running || paused || cancelled) return;

  const current = solver.getLineCount();
  if (current >= targetLines) {
    accumulatedElapsed += performance.now() - startTime;
    running = false;
    emitProgress(true);
    return;
  }

  const batchSize = Math.min(80, targetLines - current);
  const added = solver.stepBatch(batchSize);
  const after = solver.getLineCount();

  if (added === 0 || after >= targetLines) {
    accumulatedElapsed += performance.now() - startTime;
    running = false;
    emitProgress(true);
    return;
  }

  // Report live preview roughly every 160 lines or at milestones
  if (after % 160 < batchSize || after === targetLines) {
    emitProgress(false);
  }

  setTimeout(runLoop, 0);
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case 'start': {
        cancelled = false;
        paused = false;
        accumulatedElapsed = 0;
        targetLines = msg.input.settings.targetLines;
        solver = new GreedyStringSolver(msg.input);
        running = true;
        startTime = performance.now();
        runLoop();
        break;
      }
      case 'continue': {
        if (!solver) return;
        cancelled = false;
        paused = false;
        targetLines = msg.targetLines;
        running = true;
        startTime = performance.now();
        runLoop();
        break;
      }
      case 'pause': {
        if (running && !paused) {
          paused = true;
          running = false;
          accumulatedElapsed += performance.now() - startTime;
          emitProgress(false);
          self.postMessage({
            type: 'paused',
            currentLine: solver?.getLineCount() ?? 0,
          } satisfies WorkerResponse);
        }
        break;
      }
      case 'resume': {
        if (solver && paused && !cancelled) {
          paused = false;
          running = true;
          startTime = performance.now();
          runLoop();
        }
        break;
      }
      case 'cancel': {
        cancelled = true;
        paused = false;
        running = false;
        self.postMessage({ type: 'cancelled' } satisfies WorkerResponse);
        break;
      }
    }
  } catch (err) {
    running = false;
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
