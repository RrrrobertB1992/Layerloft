import { describe, expect, it } from 'vitest';
import { decodePaint, type Vec3 } from '../src/thumbnails/paintColor.js';

const A: Vec3 = [0, 0, 0];
const B: Vec3 = [8, 0, 0];
const C: Vec3 = [0, 8, 0];

const area = (t: readonly [Vec3, Vec3, Vec3]): number => {
  const u = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]] as const;
  const v = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]] as const;
  const cross = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ] as const;
  return Math.hypot(...cross) / 2;
};

describe('decodePaint', () => {
  it('reads a triangle that is one color', () => {
    // Each digit is 4 bits: 2 for "not split", 2 for the filament. 3 and up take another digit.
    expect(decodePaint('0', A, B, C)).toEqual([{ corners: [A, B, C], state: 0 }]);
    expect(decodePaint('4', A, B, C)?.[0]?.state).toBe(1);
    expect(decodePaint('8', A, B, C)?.[0]?.state).toBe(2);
    expect(decodePaint('0C', A, B, C)?.[0]?.state).toBe(3);
    expect(decodePaint('1C', A, B, C)?.[0]?.state).toBe(4);
    expect(decodePaint('EC', A, B, C)?.[0]?.state).toBe(17);
    expect(decodePaint('0FC', A, B, C)?.[0]?.state).toBe(18);
    expect(decodePaint('1FC', A, B, C)?.[0]?.state).toBe(19);
  });

  it('reads the digits from the end, and the last piece first', () => {
    // "1" splits one side. Then come the second piece (filament 2) and the first (filament 1).
    const pieces = decodePaint('481', A, B, C);
    expect(pieces).toEqual([
      // The second piece: from the middle of B-C, to C, and back to A.
      { corners: [[4, 4, 0], C, A], state: 2 },
      // The first piece: A, B and the middle of B-C.
      { corners: [A, B, [4, 4, 0]], state: 1 },
    ]);
  });

  it('keeps the side that the code names as special', () => {
    // Splitting side 1 turns the corners one step, so the new point is on C-A instead.
    const pieces = decodePaint('485', A, B, C);
    expect(pieces?.map((p) => p.state)).toEqual([2, 1]);
    expect(pieces?.[1]?.corners[2]).toEqual([0, 4, 0]);
  });

  it('splits into 3 and 4 pieces', () => {
    const three = decodePaint('4442', A, B, C);
    expect(three).toHaveLength(3);
    const four = decodePaint('84443', A, B, C);
    expect(four).toHaveLength(4);
    // The piece in the middle is the last one of the four, so it is read first.
    expect(four?.map((piece) => piece.state)).toEqual([1, 1, 1, 2]);
    expect(four?.[0]?.corners).toEqual([
      [4, 0, 0],
      [4, 4, 0],
      [0, 4, 0],
    ]);
  });

  it('always fills the whole triangle', () => {
    const codes = ['481', '485', '489', '4442', '4446', '444A', '84443', '0444813'];
    for (const code of codes) {
      const pieces = decodePaint(code, A, B, C);
      expect(pieces, code).not.toBeNull();
      const total = pieces?.reduce((sum, piece) => sum + area(piece.corners), 0);
      expect(total, code).toBeCloseTo(32);
    }
  });

  it('splits a piece again', () => {
    // The middle piece of a 4-way split is split in 2 again, into filament 2 and filament 1.
    const pieces = decodePaint('0444813', A, B, C);
    expect(pieces?.map((piece) => piece.state)).toEqual([2, 1, 1, 1, 0]);
    expect(pieces?.reduce((sum, piece) => sum + area(piece.corners), 0)).toBeCloseTo(32);
  });

  it('gives up on text that is not a valid code', () => {
    expect(decodePaint('', A, B, C)).toBeNull();
    expect(decodePaint('xyz', A, B, C)).toBeNull();
    // Runs out of digits.
    expect(decodePaint('1', A, B, C)).toBeNull();
    expect(decodePaint('481'.slice(1), A, B, C)).toBeNull();
    expect(decodePaint('C', A, B, C)).toBeNull();
    expect(decodePaint('FC', A, B, C)).toBeNull();
    // A split side that does not exist.
    expect(decodePaint('44D', A, B, C)).toBeNull();
    // Split without end.
    expect(decodePaint('3'.repeat(100), A, B, C)).toBeNull();
  });
});
