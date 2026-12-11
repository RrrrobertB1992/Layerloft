import { BufferGeometry, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { ViewableFormat } from './formats';
import { objMaterialLibraries, parseObj } from '@layerloft/shared/threeMf';
import { readSlicerMesh, slicerObject } from './slicerMesh';

const NO_SHAPE = 'This file has no shape to show.';
const TOO_BIG = 'This file is too big to preview. It expands to more than';

/** A 3MF is a zip. It is refused if it would unpack to more than this, so a small file can't freeze the page. */
export const MAX_UNPACKED_MB = 500;
const MAX_ENTRIES = 5000;

/**
 * Adds up what a zip would unpack to, from its table of contents alone,
 * without unpacking anything. Throws if it is more than `maxBytes`.
 */
export function checkUnpackedSize(data: ArrayBuffer, maxBytes = MAX_UNPACKED_MB * 1024 * 1024) {
  let total = 0;
  let entries = 0;
  unzipSync(new Uint8Array(data), {
    filter(file) {
      total += file.originalSize;
      entries += 1;
      return false;
    },
  });
  if (total > maxBytes || entries > MAX_ENTRIES) {
    throw new Error(`${TOO_BIG} ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
}

/**
 * Lets the browser handle clicks, scrolling and drawing before the next step
 * of loading. Reading a model runs on the page itself, so without this the
 * page would be frozen until the whole model is ready.
 */
export function breathe(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function material(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: 0xb8c4d6, roughness: 0.55, metalness: 0.1 });
}

function hasPoints(geometry: BufferGeometry): boolean {
  return (geometry.getAttribute('position')?.count ?? 0) >= 3;
}

/** A name that is only a file name, ending in `.mtl`: no folders, no `..`. */
function isPlainMaterialName(name: string): boolean {
  return /^[^/\\\0]+\.mtl$/i.test(name) && name !== '.mtl';
}

/**
 * Where to ask for the material libraries of an OBJ. From the Layerloft
 * server, that is one address next to the content. Without a server (the demo),
 * the files are plain files next to the OBJ, so each name the OBJ asks for is
 * looked for there, if it is a plain `.mtl` file name.
 */
export function materialsUrls(contentUrl: string, text: string): string[] {
  if (contentUrl.endsWith('/content')) {
    return [`${contentUrl.slice(0, -'/content'.length)}/materials`];
  }
  // A piece of a sample zip in the demo: the build unpacked its materials next to it.
  if (/(^|\/)parts\/-?\d+\.obj$/i.test(contentUrl)) {
    return [contentUrl.replace(/\.obj$/i, '.mtl')];
  }
  const folder = contentUrl.slice(0, contentUrl.lastIndexOf('/') + 1);
  return objMaterialLibraries(text)
    .filter(isPlainMaterialName)
    .map((name) => `${folder}${encodeURIComponent(name)}`);
}

const VERTEX_COLORS = /^v\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+/m;

/**
 * An OBJ with colors, in its vertices or in its materials, as something to
 * draw. Null if it has none, so the plain reader can have it. The material
 * library is only asked for if the OBJ names one, and a missing one means no
 * colors from it, not an error.
 */
async function coloredObject(
  text: string,
  contentUrl: string,
  signal?: AbortSignal,
): Promise<Object3D | null> {
  const names = /^mtllib\s/m.test(text);
  if (!names && !VERTEX_COLORS.test(text)) {
    return null;
  }
  const texts: string[] = [];
  for (const url of names ? materialsUrls(contentUrl, text) : []) {
    try {
      const response = await fetch(url, signal === undefined ? undefined : { signal });
      if (response.ok) {
        texts.push(await response.text());
      }
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }
    }
  }
  const materials = texts.join('\n');
  const { mesh, colored } = parseObj(text, materials);
  return colored && mesh.positions.length >= 9 ? slicerObject(mesh) : null;
}

/**
 * Downloads a model file and turns it into something three.js can draw. The
 * file is only read. Rejects with a message that can be shown to the person.
 */
export async function loadModelObject(
  url: string,
  format: ViewableFormat,
  signal?: AbortSignal,
): Promise<Object3D> {
  const response = await fetch(url, signal === undefined ? undefined : { signal });
  if (!response.ok) {
    throw new Error(`The file couldn’t be loaded (status ${response.status}).`);
  }

  try {
    if (format === 'stl') {
      const geometry = new STLLoader().parse(await response.arrayBuffer());
      if (!hasPoints(geometry)) {
        throw new Error(NO_SHAPE);
      }
      return new Mesh(geometry, material());
    }

    if (format === '3mf') {
      const data = await response.arrayBuffer();
      await breathe();
      checkUnpackedSize(data);
      await breathe();
      // A file from OrcaSlicer or Bambu Studio has its colors in its own settings.
      let mesh: ReturnType<typeof readSlicerMesh> = null;
      try {
        mesh = readSlicerMesh(data);
      } catch {
        // Not readable that way. The standard loader below tries it, and says if it can't.
      }
      if (mesh !== null) {
        await breathe();
        try {
          return slicerObject(mesh);
        } catch {
          // Same: the standard loader below has a go.
        }
      }
      await breathe();
      // The loader keeps the colors and materials of the file.
      const group = new ThreeMFLoader().parse(data);
      let found = 0;
      group.traverse((child) => {
        if (child instanceof Mesh) {
          const geometry = child.geometry as BufferGeometry;
          if (hasPoints(geometry)) {
            found += 1;
          }
          if (geometry.getAttribute('normal') === undefined) {
            geometry.computeVertexNormals();
          }
        }
      });
      if (found === 0) {
        throw new Error(NO_SHAPE);
      }
      return group;
    }

    const text = await response.text();
    const colored = await coloredObject(text, url, signal);
    if (colored !== null) {
      return colored;
    }
    const group = new OBJLoader().parse(text);
    let triangles = 0;
    group.traverse((child) => {
      if (child instanceof Mesh) {
        const geometry = child.geometry as BufferGeometry;
        if (hasPoints(geometry)) {
          triangles += 1;
        }
        if (geometry.getAttribute('normal') === undefined) {
          geometry.computeVertexNormals();
        }
        child.material = material();
      }
    });
    if (triangles === 0) {
      throw new Error(NO_SHAPE);
    }
    return group;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === NO_SHAPE || error.message.startsWith(TOO_BIG))
    ) {
      throw error;
    }
    throw new Error('This file couldn’t be read as a 3D model.', { cause: error });
  }
}
