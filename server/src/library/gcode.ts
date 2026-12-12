import { open } from 'node:fs/promises';
import { parseGcodeInfo, type GcodeInfo } from '@layerloft/shared';
import { isUsablePicture, pictureType } from '../thumbnails/embedded.js';

/** How much of the start of a G-code file is read for what the slicer wrote. */
const INFO_HEAD_BYTES = 1024 * 1024;
/** How much of the end is read: PrusaSlicer and OrcaSlicer write their totals and settings there. */
const INFO_TAIL_BYTES = 256 * 1024;
/** How much of the start is searched for a stored picture. Slicers put them at the top. */
const PICTURE_HEAD_BYTES = 4 * 1024 * 1024;
/** A stored picture bigger than this is not used. */
const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

/** Reads `length` bytes from `position`, or fewer at the end of the file. */
async function readPart(file: string, position: number, length: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function fileSize(file: string): Promise<number> {
  const handle = await open(file, 'r');
  try {
    return (await handle.stat()).size;
  } finally {
    await handle.close();
  }
}

/**
 * What the slicer wrote about the print in a G-code file: the program, the
 * print time, the filament used, and the layer height. Only the start and the
 * end of the file are read, and the file is never changed.
 */
export async function readGcodeInfo(file: string): Promise<GcodeInfo> {
  const size = await fileSize(file);
  const head = await readPart(file, 0, Math.min(size, INFO_HEAD_BYTES));
  const tailStart = Math.max(head.length, size - INFO_TAIL_BYTES);
  const tail =
    tailStart < size ? await readPart(file, tailStart, size - tailStart) : Buffer.alloc(0);
  return parseGcodeInfo(head.toString('latin1'), tail.toString('latin1'));
}

/**
 * The pictures a slicer stored in the comments of G-code text, as
 * `; thumbnail begin 300x300 12345`, then base64 lines, then `; thumbnail end`
 * (PrusaSlicer, OrcaSlicer, Bambu Studio, Cura with its plugin). PNG and JPEG
 * pictures are kept, QOI ones are not. A block that is not finished in the
 * text is left out.
 */
export function gcodePictures(text: string): { width: number; height: number; data: Buffer }[] {
  const pictures: { width: number; height: number; data: Buffer }[] = [];
  const begin = /^;\s*thumbnail(?:_(PNG|JPG|QOI))?\s+begin\s+(\d+)\s*x\s*(\d+)/i;
  let current: { kind: string; width: number; height: number; lines: string[] } | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const start = begin.exec(line);
    if (start !== null) {
      current = {
        kind: (start[1] ?? 'PNG').toUpperCase(),
        width: Number(start[2]),
        height: Number(start[3]),
        lines: [],
      };
      continue;
    }
    if (current === null) {
      continue;
    }
    if (/^;\s*thumbnail(?:_\w+)?\s+end\b/i.test(line)) {
      if (current.kind !== 'QOI') {
        const data = Buffer.from(current.lines.join(''), 'base64');
        if (data.length <= MAX_PICTURE_BYTES) {
          pictures.push({ width: current.width, height: current.height, data });
        }
      }
      current = null;
      continue;
    }
    if (!line.startsWith(';')) {
      // The block ended without its end line.
      current = null;
      continue;
    }
    current.lines.push(line.slice(1).trim());
  }
  return pictures;
}

/**
 * The biggest usable picture (PNG or JPEG) that the slicer stored at the top
 * of a G-code file, or null if there is none. Only the start of the file is
 * read.
 */
export async function readGcodePicture(file: string): Promise<Buffer | null> {
  const head = await readPart(file, 0, PICTURE_HEAD_BYTES);
  const usable = gcodePictures(head.toString('latin1')).filter(
    ({ data }) => pictureType(data) !== 'image/webp' && isUsablePicture(data),
  );
  usable.sort((a, b) => b.width * b.height - a.width * a.height);
  return usable[0]?.data ?? null;
}
