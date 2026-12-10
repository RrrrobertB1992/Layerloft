import { BoxGeometry, Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlate, layoutOnPlate } from './plate';

function overlaps(
  a: { x: number; y: number },
  fa: { width: number; depth: number },
  b: { x: number; y: number },
  fb: { width: number; depth: number },
) {
  return (
    Math.abs(a.x - b.x) < (fa.width + fb.width) / 2 &&
    Math.abs(a.y - b.y) < (fa.depth + fb.depth) / 2
  );
}

describe('layoutOnPlate', () => {
  it('has nothing to place', () => {
    expect(layoutOnPlate([], 1)).toEqual({ centers: [], width: 0, depth: 0 });
  });

  it('puts one piece in the middle', () => {
    const layout = layoutOnPlate([{ width: 10, depth: 4 }], 2);
    expect(layout.centers).toEqual([{ x: 0, y: 0 }]);
    expect(layout.width).toBe(10);
    expect(layout.depth).toBe(4);
  });

  it('never lets pieces touch, and keeps them inside the plate', () => {
    const footprints = [
      { width: 30, depth: 30 },
      { width: 10, depth: 50 },
      { width: 20, depth: 5 },
      { width: 40, depth: 20 },
      { width: 8, depth: 8 },
      { width: 25, depth: 25 },
    ];
    const gap = 3;
    const layout = layoutOnPlate(footprints, gap);

    footprints.forEach((footprint, i) => {
      const center = layout.centers[i] as { x: number; y: number };
      expect(Math.abs(center.x) + footprint.width / 2).toBeLessThanOrEqual(layout.width / 2 + 1e-9);
      expect(Math.abs(center.y) + footprint.depth / 2).toBeLessThanOrEqual(layout.depth / 2 + 1e-9);
      footprints.forEach((other, j) => {
        if (i < j) {
          const otherCenter = layout.centers[j] as { x: number; y: number };
          expect(overlaps(center, footprint, otherCenter, other)).toBe(false);
        }
      });
    });
  });

  it('makes a roughly square plate instead of one long strip', () => {
    const layout = layoutOnPlate(
      Array.from({ length: 9 }, () => ({ width: 10, depth: 10 })),
      2,
    );
    expect(layout.depth).toBeGreaterThan(10);
    expect(layout.width / layout.depth).toBeLessThan(2.5);
  });
});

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
