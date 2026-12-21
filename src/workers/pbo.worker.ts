/// <reference lib="webworker" />
import { analyzePbos, type InputFile } from '../lib/analyzer';
import type { PboLimits } from '../lib/pbo';

export type WorkerRequest = { files: File[]; limits?: PboLimits };
export type WorkerResponse =
  | { type: 'progress'; fraction: number; message: string }
  | { type: 'done'; result: ReturnType<typeof analyzePbos> }
  | { type: 'error'; message: string };

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m);
  try {
    const inputs: InputFile[] = [];
    for (let i = 0; i < ev.data.files.length; i++) {
      const f = ev.data.files[i];
      post({ type: 'progress', fraction: (i / ev.data.files.length) * 0.3, message: `Loading ${f.name}` });
      inputs.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    }
    const result = analyzePbos(inputs, {
      limits: ev.data.limits,
      onProgress: (fraction, message) => post({ type: 'progress', fraction: 0.3 + fraction * 0.7, message }),
    });
    post({ type: 'done', result });
  } catch (e) {
    post({ type: 'error', message: (e as Error).message });
  }
};
