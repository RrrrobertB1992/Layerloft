export type Vec3 = readonly [number, number, number];
type Corners = readonly [Vec3, Vec3, Vec3];

/** A part of a painted triangle that has one color. */
export interface PaintedPiece {
  corners: Corners;
  /** 0 is not painted, 1 is filament 1, 2 is filament 2, and so on. */
  state: number;
}

/** Slicers split a triangle far fewer times than this. A string that goes deeper is broken. */
const MAX_DEPTH = 40;

class BrokenPaint extends Error {}

const middle = (p: Vec3, q: Vec3): Vec3 => [
  (p[0] + q[0]) / 2,
  (p[1] + q[1]) / 2,
  (p[2] + q[2]) / 2,
];

/**
 * The triangles a split triangle is made of, in the order OrcaSlicer numbers
 * them. `special` is the side that is split (one split) or kept (two splits).
 */
function splitTriangle(splits: number, special: number, corners: Corners): Corners[] {
  const turned = [0, 1, 2].map((i) => corners[(special + i) % 3] as Vec3);
  const [a, b, c] = turned as [Vec3, Vec3, Vec3];
  if (splits === 1) {
    const m = middle(c, b);
    return [
      [a, b, m],
      [m, c, a],
    ];
  }
  if (splits === 2) {
    const first = middle(b, a);
    const second = middle(a, c);
    return [
      [a, first, second],
      [first, b, second],
      [b, c, second],
    ];
  }
  const ab = middle(a, b);
  const bc = middle(b, c);
  const ca = middle(c, a);
  return [
    [a, ab, ca],
    [ab, b, bc],
    [bc, c, ca],
    [ab, bc, ca],
  ];
}

/**
 * Reads the `paint_color` of a triangle of a OrcaSlicer or Bambu Studio 3MF.
 *
 * It is a tree: a triangle is either one color, or is split into 2, 3 or 4
 * smaller triangles that each have their own color or are split again. Every
 * step is one hex digit, and the digits are read from the end of the text.
 * Returns the pieces, or null when the text is not valid.
 */
export function decodePaint(code: string, a: Vec3, b: Vec3, c: Vec3): PaintedPiece[] | null {
  if (!/^[0-9a-fA-F]+$/.test(code)) {
    return null;
  }
  let read = 0;
  const nibble = (): number => {
    if (read >= code.length) {
      throw new BrokenPaint();
    }
    return Number.parseInt(code.charAt(code.length - 1 - read++), 16);
  };

  const pieces: PaintedPiece[] = [];
  const walk = (corners: Corners, depth: number): void => {
    if (depth > MAX_DEPTH) {
      throw new BrokenPaint();
    }
    const step = nibble();
    const splits = step & 0b11;
    if (splits === 0) {
      let state = step >> 2;
      if (state === 3) {
        // The color is in the next digit: filament 3 and up.
        const extra = nibble();
        state = extra === 15 ? nibble() + 18 : extra + 3;
      }
      pieces.push({ corners, state });
      return;
    }
    const special = splits === 3 ? 0 : step >> 2;
    if (special === 3) {
      throw new BrokenPaint();
    }
    const children = splitTriangle(splits, special, corners);
    // The last one is written first.
    for (let i = children.length - 1; i >= 0; i--) {
      walk(children[i] as Corners, depth + 1);
    }
  };

  try {
    walk([a, b, c], 0);
  } catch (error) {
    if (error instanceof BrokenPaint) {
      return null;
    }
    throw error;
  }
  return pieces;
}
