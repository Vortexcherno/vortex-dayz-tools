import { analyzePbos, type AnalysisResult, type InputFile } from './analyzer';
import type { PboLimits } from './pbo';
import type { WorkerResponse } from '../workers/pbo.worker';
import PboWorker from '../workers/pbo.worker?worker&inline';

export interface AnalysisHandle {
  promise: Promise<AnalysisResult>;
  cancel: () => void;
}

/**
 * Runs PBO analysis in a Web Worker so large archives never freeze the page.
 * Cancelling terminates the worker immediately. If workers are unavailable
 * (very old browsers or restrictive sandboxes) it falls back to the main thread.
 */
export function runAnalysis(files: File[], onProgress: (fraction: number, message: string) => void, limits?: PboLimits): AnalysisHandle {
  let worker: Worker | null = null;
  let cancelled = false;
  let rejectFn: (e: Error) => void = () => {};
  const promise = new Promise<AnalysisResult>((resolve, reject) => {
    rejectFn = reject;
    try {
      worker = new PboWorker();
    } catch {
      worker = null;
    }
    if (worker) {
      worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const m = ev.data;
        if (m.type === 'progress') onProgress(m.fraction, m.message);
        else if (m.type === 'done') {
          resolve(m.result);
          worker?.terminate();
        } else {
          reject(new Error(m.message));
          worker?.terminate();
        }
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = null;
        mainThread().then(resolve, reject);
      };
      worker.postMessage({ files, limits });
    } else mainThread().then(resolve, reject);
  });
  async function mainThread(): Promise<AnalysisResult> {
    const inputs: InputFile[] = [];
    for (const f of files) {
      if (cancelled) throw new Error('cancelled');
      onProgress(0.1, `Loading ${f.name}`);
      inputs.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      await new Promise((r) => setTimeout(r, 0));
    }
    return analyzePbos(inputs, { limits, onProgress, isCancelled: () => cancelled });
  }
  return {
    promise,
    cancel: () => {
      cancelled = true;
      worker?.terminate();
      rejectFn(new Error('cancelled'));
    },
  };
}
