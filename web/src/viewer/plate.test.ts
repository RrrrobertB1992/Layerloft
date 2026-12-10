import { BoxGeometry, Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlate } from './plate';

describe('buildPlate', () => {
  it('stands every piece on the plate, side by side', () => {
    // The pieces start at odd places, one of them below the floor.
    const a = new Mesh(new BoxGeometry(10, 10, 20));
    a.position.set(100, 50, 7);
    const b = new Mesh(new BoxGeometry(30, 5, 4));
    b.position.set(-40, 0, -9);
    a.updateMatrixWorld(true);
    b.updateMatrixWorld(true);

    const group = buildPlate([a, b]);
    group.updateMatrixWorld(true);

    const boxA = new Box3().setFromObject(a);
    const boxB = new Box3().setFromObject(b);
    expect(boxA.min.z).toBeCloseTo(0);
    expect(boxB.min.z).toBeCloseTo(0);
    expect(boxA.intersectsBox(boxB)).toBe(false);

    const plate = group.getObjectByName('plate') as Mesh;
    const plateBox = new Box3().setFromObject(plate);
    expect(plateBox.max.z).toBeCloseTo(0);
    expect(plateBox.containsBox(boxA)).toBe(false); // the plate is under the pieces
    const footprint = (box: Box3) => {
      const inside = (point: Vector3) =>
        point.x >= plateBox.min.x &&
        point.x <= plateBox.max.x &&
        point.y >= plateBox.min.y &&
        point.y <= plateBox.max.y;
      return inside(box.min) && inside(box.max);
    };
    expect(footprint(boxA)).toBe(true);
    expect(footprint(boxB)).toBe(true);
  });
});
