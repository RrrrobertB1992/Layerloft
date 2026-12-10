export interface Footprint {
  width: number;
  depth: number;
}

export interface PlateLayout {
  /** The middle of each footprint, in the order they were given, with the plate's middle at 0, 0. */
  centers: { x: number; y: number }[];
  width: number;
  depth: number;
}

/**
 * Lines the footprints up in rows, like parts on a print bed. The rows are
 * about as wide as the square root of the total area, so the plate comes out
 * roughly square instead of one long strip.
 */
export function layoutOnPlate(footprints: Footprint[], gap: number): PlateLayout {
  if (footprints.length === 0) {
    return { centers: [], width: 0, depth: 0 };
  }
  const area = footprints.reduce((sum, f) => sum + (f.width + gap) * (f.depth + gap), 0);
  const widest = Math.max(...footprints.map((f) => f.width));
  const rowLimit = Math.max(widest, Math.sqrt(area) * 1.2);

  const rows: { items: number[]; width: number; depth: number }[] = [];
  footprints.forEach((footprint, index) => {
    let row = rows[rows.length - 1];
    if (
      row === undefined ||
      (row.items.length > 0 && row.width + gap + footprint.width > rowLimit)
    ) {
      row = { items: [], width: 0, depth: 0 };
      rows.push(row);
    }
    row.width += (row.items.length > 0 ? gap : 0) + footprint.width;
    row.depth = Math.max(row.depth, footprint.depth);
    row.items.push(index);
  });

  const width = Math.max(...rows.map((row) => row.width));
  const depth = rows.reduce((sum, row) => sum + row.depth, 0) + gap * (rows.length - 1);
  const centers: PlateLayout['centers'] = new Array<{ x: number; y: number }>(footprints.length);

  let top = depth / 2;
  for (const row of rows) {
    let left = -row.width / 2;
    for (const index of row.items) {
      const footprint = footprints[index] as Footprint;
      centers[index] = { x: left + footprint.width / 2, y: top - row.depth / 2 };
      left += footprint.width + gap;
    }
    top -= row.depth + gap;
  }
  return { centers, width, depth };
}
