import type { Mesh } from '@layerloft/shared/threeMf';
import { readSlicerMesh } from './readSlicerMesh';

/** What the page sends to the worker: the bytes of a 3MF. */
export interface SlicerWorkerRequest {
  data: ArrayBuffer;
}

/** What the worker answers: the mesh, nothing if it is not a slicer file, or that it could not be read. */
export type SlicerWorkerReply = { mesh: Mesh | null } | { failed: true };

/**
 * Reads a slicer 3MF away from the page, so the page can still be scrolled and
 * clicked while a big model is unpacked and read. Only the plain numbers of the
 * mesh come back, handed over without being copied.
 */
const scope = self as unknown as {
  onmessage: ((event: { data: SlicerWorkerRequest }) => void) | null;
  postMessage(message: SlicerWorkerReply, transfer: ArrayBuffer[]): void;
};

scope.onmessage = (event) => {
  try {
    const mesh = readSlicerMesh(event.data.data);
    scope.postMessage(
      { mesh },
      mesh === null
        ? []
        : [mesh.positions.buffer as ArrayBuffer, mesh.colors.buffer as ArrayBuffer],
    );
  } catch {
    scope.postMessage({ failed: true }, []);
  }
};
