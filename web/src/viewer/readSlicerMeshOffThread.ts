import type { Mesh } from '@layerloft/shared/threeMf';
import { readSlicerMesh } from './readSlicerMesh';
import type { SlicerWorkerReply, SlicerWorkerRequest } from './slicerWorker';

/**
 * Like `readSlicerMesh`, but done by a worker, so the page stays usable while
 * a big model is read. Where there are no workers (or the worker can't start),
 * it is read on the page, as before. Like `readSlicerMesh`, it gives null for a
 * 3MF that is not from a slicer and rejects when a slicer file can't be read.
 * The worker is stopped when `signal` is aborted.
 */
export function readSlicerMeshOffThread(
  data: ArrayBuffer,
  signal?: AbortSignal,
): Promise<Mesh | null> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve().then(() => readSlicerMesh(data));
  }
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./slicerWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(readSlicerMesh(data));
      return;
    }
    const finish = (settle: () => void) => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      settle();
    };
    const onAbort = () => finish(() => reject(new DOMException('Aborted', 'AbortError')));
    signal?.addEventListener('abort', onAbort);
    worker.onmessage = (event: MessageEvent<SlicerWorkerReply>) => {
      const reply = event.data;
      if ('failed' in reply) {
        finish(() => reject(new Error('The 3MF could not be read.')));
      } else {
        finish(() => resolve(reply.mesh));
      }
    };
    // The worker could not start or crashed: try on the page, which says what is wrong if it is the file.
    worker.onerror = () =>
      finish(() => {
        try {
          resolve(readSlicerMesh(data));
        } catch (error) {
          reject(error as Error);
        }
      });
    const request: SlicerWorkerRequest = { data };
    worker.postMessage(request);
  });
}
