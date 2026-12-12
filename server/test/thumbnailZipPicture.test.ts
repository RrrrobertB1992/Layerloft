import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findZipPicture } from '../src/library/zip.js';
import { isUsablePicture, pictureType } from '../src/thumbnails/embedded.js';
import {
  generateThumbnails,
  MAX_ZIP_PICTURE_BYTES,
  THUMBNAIL_VERSION,
  type ThumbnailTarget,
} from '../src/thumbnails/generate.js';
import { pieceThumbnailKey } from '../src/thumbnails/pieceHash.js';
import { encodePng } from '../src/thumbnails/png.js';
import { boxStl, modelXml, TRIANGLE_MESH } from './helpers/mesh.js';
import { pngPath } from './helpers/thumbs.js';
import { makeZip } from './helpers/zip.js';

let root: string;
let out: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-zip-picture-'));
  out = path.join(root, 'files');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** A PNG of one flat color. */
const png = (side = 32, color = [10, 200, 10]): Buffer => {
  const rgba = new Uint8Array(side * side * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba.set([...color, 255], i);
  }
  return Buffer.from(encodePng(side, side, rgba));
};

/** The start of a JPEG and of a WebP. Only their first bytes are looked at. */
const jpeg = (tag = 'a') =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag)]);
const webp = () =>
  Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);

function zipTarget(name: string, entries: Record<string, string | Buffer>): ThumbnailTarget {
  const data = makeZip(entries);
  const file = path.join(root, name);
  writeFileSync(file, data);
  const parts = Object.entries(entries)
    .filter(([entry]) => /\.(stl|obj|3mf)$/i.test(entry))
    .map(([entry, content]) => ({ name: entry, size: Buffer.byteLength(content) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { hash: hashOf(data), path: file, name, parts };
}

const OPC = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail';
const threeMfWithPicture = (picture: Buffer) =>
  makeZip({
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/Metadata/plate_1.png" Id="r" Type="${OPC}"/></Relationships>`,
    'Metadata/plate_1.png': picture,
    '3D/3dmodel.model': modelXml(TRIANGLE_MESH),
  });

describe('pictureType', () => {
  it('knows PNG, JPEG, and WebP from their first bytes', () => {
    expect(pictureType(png())).toBe('image/png');
    expect(pictureType(jpeg())).toBe('image/jpeg');
    expect(pictureType(webp())).toBe('image/webp');
    expect(pictureType(Buffer.from('GIF89a'))).toBeNull();
  });

  it('only takes a PNG of a sensible size', () => {
    expect(isUsablePicture(png(32))).toBe(true);
    expect(isUsablePicture(png(4))).toBe(false);
    expect(isUsablePicture(Buffer.from('not a picture.png'))).toBe(false);
  });
});

describe('findZipPicture', () => {
  const find = (entries: Record<string, string | Buffer>) => {
    const file = path.join(root, 'set.zip');
    writeFileSync(file, makeZip(entries));
    return findZipPicture(file, MAX_ZIP_PICTURE_BYTES);
  };

  it('finds nothing in a zip without pictures', async () => {
    expect(await find({ 'a.stl': boxStl(), 'readme.txt': 'hi' })).toBeNull();
  });

  it('takes the first picture by name', async () => {
    expect(
      (await find({ 'photos/b.jpg': jpeg(), 'a.stl': boxStl(), 'photos/a.png': png() }))?.name,
    ).toBe('photos/a.png');
  });

  it('takes a picture named cover, thumb, or preview first', async () => {
    expect((await find({ 'a.png': png(), 'z-Cover.jpg': jpeg() }))?.name).toBe('z-Cover.jpg');
    expect((await find({ 'a.png': png(), 'img/thumbnail.webp': webp() }))?.name).toBe(
      'img/thumbnail.webp',
    );
    expect((await find({ 'a.png': png(), 'preview.png': png() }))?.name).toBe('preview.png');
  });

  it('leaves out macOS extras, other file types, and pictures that are too big', async () => {
    expect(
      await find({
        '__MACOSX/a.png': png(),
        'photos/._a.png': png(),
        'a.gif': 'GIF89a',
        'folder.png/': '',
      }),
    ).toBeNull();
    const file = path.join(root, 'big.zip');
    writeFileSync(file, makeZip({ 'a.png': png() }));
    expect(await findZipPicture(file, 10)).toBeNull();
  });
});

describe('generateThumbnails with a zip that holds a picture', () => {
  it('uses the picture as the thumbnail of the zip, as it is', async () => {
    const photo = png(40);
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'photo.png': photo });

    await generateThumbnails(out, [zip]);

    expect(readFileSync(pngPath(out, zip.hash)).equals(photo)).toBe(true);
    // The pieces are still drawn on their own.
    expect(existsSync(pngPath(out, pieceThumbnailKey(zip.hash, 'a.stl')))).toBe(true);
  });

  it('keeps a JPEG as a JPEG', async () => {
    const photo = jpeg();
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'cover.jpg': photo });
    await generateThumbnails(out, [zip]);
    expect(readFileSync(pngPath(out, zip.hash)).equals(photo)).toBe(true);
  });

  it('prefers its own picture over the picture of its only 3MF', async () => {
    const photo = png(40, [1, 2, 3]);
    const zip = zipTarget('set.zip', {
      'model.3mf': threeMfWithPicture(png(32, [200, 0, 0])),
      'photo.png': photo,
    });
    await generateThumbnails(out, [zip]);
    expect(readFileSync(pngPath(out, zip.hash)).equals(photo)).toBe(true);
  });

  it('uses its picture even when its models are over the size limit', async () => {
    const photo = png();
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'photo.png': photo });
    await generateThumbnails(out, [zip], { maxBytes: 10 });
    expect(readFileSync(pngPath(out, zip.hash)).equals(photo)).toBe(true);
  });

  it('draws the zip as before when its picture is not a real picture', async () => {
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'photo.png': 'not a picture' });
    await generateThumbnails(out, [zip]);
    const made = readFileSync(pngPath(out, zip.hash));
    expect(pictureType(made)).toBe('image/png');
    expect(made.toString('latin1')).not.toContain('not a picture');
  });

  it('gives a zip drawn before this change its picture, once', async () => {
    const photo = png();
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'photo.png': photo });
    const plain = zipTarget('plain.zip', { 'b.stl': boxStl([2, 3, 4]) });
    await generateThumbnails(out, [zip, plain]);
    // As if both were drawn by an older Layerloft: a drawing, and no version note.
    const drawing = readFileSync(pngPath(out, plain.hash));
    writeFileSync(pngPath(out, zip.hash), drawing);
    for (const target of [zip, plain]) {
      rmSync(path.join(path.dirname(pngPath(out, target.hash)), 'thumbnail.version'));
    }

    const summary = await generateThumbnails(out, [zip, plain]);

    expect(readFileSync(pngPath(out, zip.hash)).equals(photo)).toBe(true);
    expect(readFileSync(pngPath(out, plain.hash)).equals(drawing)).toBe(true);
    expect(summary.created).toBe(1);
    for (const target of [zip, plain]) {
      const note = path.join(path.dirname(pngPath(out, target.hash)), 'thumbnail.version');
      expect(readFileSync(note, 'utf8').trim()).toBe(String(THUMBNAIL_VERSION));
    }
    // Nothing is looked at again on the next run.
    expect((await generateThumbnails(out, [zip, plain])).created).toBe(0);
  });

  it('never changes the zip', async () => {
    const zip = zipTarget('set.zip', { 'a.stl': boxStl(), 'photo.png': png() });
    const before = readFileSync(zip.path);
    await generateThumbnails(out, [zip]);
    expect(readFileSync(zip.path).equals(before)).toBe(true);
  });
});
