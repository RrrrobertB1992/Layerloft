import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isUsablePng, readEmbeddedPicture } from '../src/thumbnails/embedded.js';
import { generateThumbnails, thumbnailPath } from '../src/thumbnails/generate.js';
import { pieceThumbnailHash } from '../src/thumbnails/pieceHash.js';
import { encodePng } from '../src/thumbnails/png.js';
import { modelXml, TRIANGLE_MESH } from './helpers/mesh.js';
import { makeZip } from './helpers/zip.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-embedded-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A PNG of one flat color. */
const png = (side = 32, color = [200, 10, 10]): Buffer => {
  const rgba = new Uint8Array(side * side * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba.set([...color, 255], i);
  }
  return encodePng(side, side, rgba);
};

const OPC = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail';
const BAMBU = 'http://schemas.bambulab.com/package/2021/cover-thumbnail-middle';
const rels = (...items: [type: string, target: string][]) =>
  '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  items
    .map(([type, target]) => `<Relationship Target="${target}" Id="r" Type="${type}"/>`)
    .join('') +
  '</Relationships>';

function file(name: string, entries: Record<string, string | Buffer>): string {
  const full = path.join(root, name);
  writeFileSync(full, makeZip(entries));
  return full;
}

describe('readEmbeddedPicture', () => {
  it('reads the picture of a 3MF that is given as bytes', async () => {
    const picture = png();
    const bytes = makeZip({
      '_rels/.rels': rels([OPC, '/Metadata/plate_1.png']),
      'Metadata/plate_1.png': picture,
    });
    expect((await readEmbeddedPicture(bytes))?.equals(picture)).toBe(true);
  });

  it('rejects bytes that are not a zip', async () => {
    await expect(readEmbeddedPicture(Buffer.from('not a zip'))).rejects.toThrow();
  });

  it('reads the picture that the package names as its thumbnail', async () => {
    const picture = png();
    const found = await readEmbeddedPicture(
      file('a.3mf', {
        '_rels/.rels': rels([BAMBU, '/Metadata/other.png'], [OPC, '/Metadata/plate_1.png']),
        'Metadata/plate_1.png': picture,
        'Metadata/other.png': png(32, [0, 0, 255]),
      }),
    );
    expect(found?.equals(picture)).toBe(true);
  });

  it('also works with a target that has no slash in front, and a namespace prefix', async () => {
    const picture = png();
    const text = rels([OPC, 'Metadata/thumbnail.png']).replace(/Relationship/g, 'r:Relationship');
    const found = await readEmbeddedPicture(
      file('b.3mf', {
        '_rels/.rels': text.replace('<r:Relationships ', '<r:Relationships xmlns:r="x" '),
        'Metadata/thumbnail.png': picture,
      }),
    );
    expect(found?.equals(picture)).toBe(true);
  });

  it('gives null when there is no picture, or it can not be used', async () => {
    const cases: Record<string, Record<string, string | Buffer>> = {
      'no rels': { 'Metadata/plate_1.png': png() },
      'no thumbnail relationship': {
        '_rels/.rels': rels([BAMBU, '/Metadata/plate_1.png']),
        'Metadata/plate_1.png': png(),
      },
      'picture is gone': { '_rels/.rels': rels([OPC, '/Metadata/plate_1.png']) },
      'not a png': {
        '_rels/.rels': rels([OPC, '/Metadata/plate_1.png']),
        'Metadata/plate_1.png': Buffer.from('\xff\xd8\xff\xe0 jpeg'.padEnd(64, ' '), 'latin1'),
      },
      'too small': {
        '_rels/.rels': rels([OPC, '/Metadata/plate_1.png']),
        'Metadata/plate_1.png': png(8),
      },
      'rels is not xml': { '_rels/.rels': 'not xml', 'Metadata/plate_1.png': png() },
      'outside the package': {
        '_rels/.rels': rels([OPC, '/../plate_1.png']),
        'Metadata/plate_1.png': png(),
      },
    };
    for (const [name, entries] of Object.entries(cases)) {
      expect(await readEmbeddedPicture(file('c.3mf', entries)), name).toBeNull();
    }
  });

  it('refuses a picture that is too big to be a preview', async () => {
    const huge = Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024)]);
    const found = await readEmbeddedPicture(
      file('d.3mf', { '_rels/.rels': rels([OPC, '/p.png']), 'p.png': huge }),
    );
    expect(found).toBeNull();
  });

  it('rejects a file that is not a zip', async () => {
    const plain = path.join(root, 'e.3mf');
    writeFileSync(plain, 'plain text');
    await expect(readEmbeddedPicture(plain)).rejects.toThrow();
  });
});

describe('isUsablePng', () => {
  it('checks the signature and the size, not the pixels', () => {
    expect(isUsablePng(png(16))).toBe(true);
    const wide = png();
    wide.writeUInt32BE(5000, 16); // too big a picture for a preview
    expect(isUsablePng(wide)).toBe(false);
    expect(isUsablePng(png(15))).toBe(false);
    for (const offset of [16, 20]) {
      // Only one side is too small, or too big.
      const thin = png();
      thin.writeUInt32BE(4, offset);
      expect(isUsablePng(thin)).toBe(false);
      const tall = png();
      tall.writeUInt32BE(5000, offset);
      expect(isUsablePng(tall)).toBe(false);
    }
    expect(isUsablePng(Buffer.from('hello'))).toBe(false);
    const broken = png();
    broken.write('XXXX', 12, 'latin1'); // not IHDR
    expect(isUsablePng(broken)).toBe(false);
  });
});

describe('thumbnails from the picture of a 3MF', () => {
  const out = () => path.join(root, 'thumbnails');
  const withPicture = (picture: Buffer, extra: Record<string, string | Buffer> = {}) =>
    makeZip({
      '_rels/.rels': rels([OPC, '/Metadata/plate_1.png']),
      'Metadata/plate_1.png': picture,
      ...extra,
    });
  const target = (name: string, data: Buffer, hash: string) => {
    const full = path.join(root, name);
    writeFileSync(full, data);
    return { hash, path: full, name, parts: [] };
  };

  it('saves the picture as it is, instead of drawing the model', async () => {
    const picture = png(64, [10, 200, 10]);
    const hash = 'a'.repeat(64);
    const summary = await generateThumbnails(out(), [
      target(
        'm.3mf',
        withPicture(picture, {
          '3D/3dmodel.model': modelXml(
            `<resources><object id="1">${TRIANGLE_MESH}</object></resources><build><item objectid="1"/></build>`,
          ),
        }),
        hash,
      ),
    ]);
    expect(summary).toEqual({ created: 1, failed: 0, skipped: 0 });
    expect(readFileSync(thumbnailPath(out(), hash)).equals(picture)).toBe(true);
  });

  it('does not need a model, and has no size limit, as the model is not read', async () => {
    const hash = 'b'.repeat(64);
    const big = withPicture(png(), { 'padding.bin': Buffer.alloc(200_000) });
    const summary = await generateThumbnails(out(), [target('big.3mf', big, hash)], {
      maxBytes: 1000,
    });
    expect(summary.created).toBe(1);
    expect(existsSync(thumbnailPath(out(), hash))).toBe(true);
  });

  it('draws the model when the picture can not be used', async () => {
    const hash = 'c'.repeat(64);
    const model = modelXml(
      `<resources><object id="1">${TRIANGLE_MESH}</object></resources><build><item objectid="1"/></build>`,
    );
    const summary = await generateThumbnails(out(), [
      target(
        'draw.3mf',
        withPicture(Buffer.from('not a png'), { '3D/3dmodel.model': model }),
        hash,
      ),
    ]);
    expect(summary.created).toBe(1);
    const saved = readFileSync(thumbnailPath(out(), hash));
    // A picture that Layerloft drew itself is 512 pixels wide.
    expect(saved.readUInt32BE(16)).toBe(512);
  });

  const zipWith = (entries: Record<string, Buffer>) => {
    const zipPath = path.join(root, 'z.zip');
    const parts = Object.entries(entries).map(([name, data]) => ({ name, size: data.length }));
    writeFileSync(zipPath, makeZip(entries));
    return { hash: 'd'.repeat(64), path: zipPath, name: 'z.zip', parts };
  };
  const model = modelXml(
    `<resources><object id="1">${TRIANGLE_MESH}</object></resources><build><item objectid="1"/></build>`,
  );
  const pieceFile = (zipTarget: { hash: string }, name: string) =>
    thumbnailPath(out(), pieceThumbnailHash(zipTarget.hash, name));

  it('gives a zip that holds a single 3MF the picture of that 3MF, and the piece too', async () => {
    const picture = png(64, [10, 200, 10]);
    const zipTarget = zipWith({ 'inner.3mf': withPicture(picture) });
    const summary = await generateThumbnails(out(), [zipTarget]);

    expect(summary.created).toBe(2);
    expect(readFileSync(thumbnailPath(out(), zipTarget.hash)).equals(picture)).toBe(true);
    expect(readFileSync(pieceFile(zipTarget, 'inner.3mf')).equals(picture)).toBe(true);
  });

  it('gives each 3MF piece its own picture, and draws the zip as a plate', async () => {
    const green = png(64, [10, 200, 10]);
    const blue = png(64, [10, 10, 200]);
    const zipTarget = zipWith({
      'a.3mf': withPicture(green, { '3D/3dmodel.model': model }),
      'b.3mf': withPicture(blue, { '3D/3dmodel.model': model }),
    });
    await generateThumbnails(out(), [zipTarget]);

    expect(readFileSync(pieceFile(zipTarget, 'a.3mf')).equals(green)).toBe(true);
    expect(readFileSync(pieceFile(zipTarget, 'b.3mf')).equals(blue)).toBe(true);
    const plate = readFileSync(thumbnailPath(out(), zipTarget.hash));
    expect(plate.equals(green) || plate.equals(blue)).toBe(false);
    expect(plate.readUInt32BE(16)).toBe(512);
  });

  it('draws a 3MF piece that has no usable picture', async () => {
    const zipTarget = zipWith({
      'a.3mf': withPicture(Buffer.from('not a png'), { '3D/3dmodel.model': model }),
    });
    await generateThumbnails(out(), [zipTarget]);

    expect(readFileSync(pieceFile(zipTarget, 'a.3mf')).readUInt32BE(16)).toBe(512);
    expect(readFileSync(thumbnailPath(out(), zipTarget.hash)).readUInt32BE(16)).toBe(512);
  });

  it('leaves a 3MF piece over the size limit without a thumbnail', async () => {
    const zipTarget = zipWith({
      'a.3mf': withPicture(png(), { 'padding.bin': Buffer.alloc(5000) }),
    });
    const summary = await generateThumbnails(out(), [zipTarget], { maxBytes: 1000 });

    expect(summary.created).toBe(0);
    expect(existsSync(pieceFile(zipTarget, 'a.3mf'))).toBe(false);
  });

  it('keeps reporting a 3MF that is not a zip, as before', async () => {
    const hash = 'e'.repeat(64);
    const messages: string[] = [];
    const summary = await generateThumbnails(
      out(),
      [target('bad.3mf', Buffer.from('not a zip'), hash)],
      { onError: (message) => messages.push(message) },
    );
    expect(summary.failed).toBe(1);
    expect(messages).toHaveLength(1);
  });
});
