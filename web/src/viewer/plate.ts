import { layoutOnPlate } from '@layerloft/shared';
import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from 'three';

/**
 * Puts the objects side by side on a flat plate, each one standing on it. The
 * objects are moved, not copied. With one object it is still put on a plate.
 */
export function buildPlate(objects: Object3D[]): Group {
  const boxes = objects.map((object) => new Box3().setFromObject(object));
  const sizes = boxes.map((box) => box.getSize(new Vector3()));
  const longest = Math.max(...sizes.map((size) => Math.max(size.x, size.y)), 0.001);
  const gap = longest * 0.15;

  const layout = layoutOnPlate(
    sizes.map((size) => ({ width: size.x, depth: size.y })),
    gap,
  );

  const group = new Group();
  objects.forEach((object, index) => {
    const box = boxes[index] as Box3;
    const center = layout.centers[index] as { x: number; y: number };
    const middle = box.getCenter(new Vector3());
    // Middle of the footprint onto its place, and the underside onto the plate.
    object.position.add(new Vector3(center.x - middle.x, center.y - middle.y, -box.min.z));
    group.add(object);
  });

  const margin = gap;
  const thickness = longest * 0.03;
  const plate = new Mesh(
    new BoxGeometry(layout.width + margin * 2, layout.depth + margin * 2, thickness),
    new MeshStandardMaterial({ color: 0x6b7686, roughness: 0.9, metalness: 0 }),
  );
  plate.position.z = -thickness / 2;
  plate.name = 'plate';
  group.add(plate);
  return group;
}
