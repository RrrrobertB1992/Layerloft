import { BufferGeometry, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { ViewableFormat } from './formats';

const NO_SHAPE = 'This file has no shape to show.';

function material(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: 0xb8c4d6, roughness: 0.55, metalness: 0.1 });
}

function hasPoints(geometry: BufferGeometry): boolean {
  return (geometry.getAttribute('position')?.count ?? 0) >= 3;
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

    const group = new OBJLoader().parse(await response.text());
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
    if (error instanceof Error && error.message === NO_SHAPE) {
      throw error;
    }
    throw new Error('This file couldn’t be read as a 3D model.', { cause: error });
  }
}
