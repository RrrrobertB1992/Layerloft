import { BufferAttribute, BufferGeometry } from 'three';
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSlicerMeshOffThread } from './readSlicerMeshOffThread';
import { slicerObject } from './slicerMesh';
import type { SlicerWorkerReply } from './slicerWorker';

afterEach(() => vi.unstubAllGlobals());

const CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const MODEL =
  `<?xml version="1.0"?><model unit="millimeter" xmlns="${CORE}"><resources>` +
  '<object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices>' +
  '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>' +
  '</resources><build><item objectid="1"/></build></model>';

function slicerFile(): ArrayBuffer {
  const zipped = zipSync({
    '3D/3dmodel.model': strToU8(MODEL),
    'Metadata/model_settings.config': strToU8(
      '<config><object id="1"><metadata key="extruder" value="1"/></object></config>',
    ),
    'Metadata/project_settings.config': strToU8(JSON.stringify({ filament_colour: ['#FF0000'] })),
  });
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  ) as ArrayBuffer;
}

/** A stand-in for `Worker` that answers with `reply`, and records what was done with it. */
function stubWorker(reply: SlicerWorkerReply | 'crash' | 'silent') {
  const made: { terminated: boolean; sent: unknown }[] = [];
  class FakeWorker {
    onmessage: ((event: { data: SlicerWorkerReply }) => void) | null = null;
    onerror: (() => void) | null = null;
    state = { terminated: false, sent: undefined as unknown };
    constructor() {
      made.push(this.state);
    }
    postMessage(message: unknown) {
      this.state.sent = message;
      if (reply === 'silent') {
        return;
      }
      setTimeout(
        () => (reply === 'crash' ? this.onerror?.() : this.onmessage?.({ data: reply })),
        0,
      );
    }
    terminate() {
      this.state.terminated = true;
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  return made;
}

describe('readSlicerMeshOffThread', () => {
  it('reads on the page where there are no workers, and gives the same mesh', async () => {
    const mesh = await readSlicerMeshOffThread(slicerFile());
    expect(mesh?.positions.length).toBe(9);
    expect([...(mesh?.colors ?? [])]).toEqual([255, 0, 0]);
  });

  it('gives the mesh the worker sends, and stops the worker', async () => {
    const sent = { positions: new Float32Array(9), colors: new Uint8Array(3) };
    const made = stubWorker({ mesh: sent });
    const data = slicerFile();
    expect(await readSlicerMeshOffThread(data)).toBe(sent);
    expect(made).toHaveLength(1);
    expect(made[0]?.terminated).toBe(true);
    expect(made[0]?.sent).toEqual({ data });
  });

  it('gives null for a file that is not from a slicer', async () => {
    stubWorker({ mesh: null });
    expect(await readSlicerMeshOffThread(slicerFile())).toBeNull();
  });

  it('rejects when the worker could not read the file', async () => {
    const made = stubWorker({ failed: true });
    await expect(readSlicerMeshOffThread(slicerFile())).rejects.toThrow();
    expect(made[0]?.terminated).toBe(true);
  });

  it('reads on the page when the worker crashes, so a good file still opens', async () => {
    stubWorker('crash');
    const mesh = await readSlicerMeshOffThread(slicerFile());
    expect(mesh?.positions.length).toBe(9);
  });

  it('stops the worker when it is aborted', async () => {
    const made = stubWorker('silent');
    const controller = new AbortController();
    const reading = readSlicerMeshOffThread(slicerFile(), controller.signal);
    controller.abort();
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    expect(made[0]?.terminated).toBe(true);
  });
});

describe('the normals of a slicer object', () => {
  it('are the same as three.js works out for a geometry with no index', () => {
    const triangles = 500;
    const positions = new Float32Array(triangles * 9);
    let seed = 7;
    for (let i = 0; i < positions.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      positions[i] = (seed % 20000) / 100 - 100;
    }
    // A flat triangle with no area, which three.js gives a zero normal.
    positions.set([1, 1, 1, 1, 1, 1, 1, 1, 1], 0);
    const object = slicerObject({ positions, colors: new Uint8Array(triangles * 3) });
    const expected = new BufferGeometry();
    expected.setAttribute('position', new BufferAttribute(positions, 3));
    expected.computeVertexNormals();
    const actual = object.geometry.getAttribute('normal');
    const wanted = expected.getAttribute('normal');
    expect(actual.count).toBe(wanted.count);
    let worst = 0;
    for (let i = 0; i < actual.array.length; i++) {
      worst = Math.max(worst, Math.abs((actual.array[i] as number) - (wanted.array[i] as number)));
    }
    expect(worst).toBeLessThan(1e-6);
  });
});
