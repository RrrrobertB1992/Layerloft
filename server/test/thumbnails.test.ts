import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  generateThumbnails,
  RENDERER_VERSION,
  thumbnailPath,
  type ThumbnailTarget,
} from '../src/thumbnails/generate.js';
import { boxStl } from './helpers/mesh.js';
import { makeZip } from './helpers/zip.js';

let root: string;
let out: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-thumb-'));
  out = path.join(root, 'thumbnails');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function target(
  name: string,
  data: Buffer,
  parts: { name: string; size: number }[] = [],
): ThumbnailTarget {
  const file = path.join(root, name);
  writeFileSync(file, data);
  return { hash: hashOf(data), path: file, name, parts };
}

const isPng = (file: string) =>
  readFileSync(file)
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

describe('generateThumbnails', () => {
  it('draws a thumbnail named after the hash of the file', async () => {
    const stl = target('cone.stl', boxStl());
    const summary = await generateThumbnails(out, [stl]);

    expect(summary).toEqual({ created: 1, failed: 0, skipped: 0 });
    expect(isPng(thumbnailPath(out, stl.hash))).toBe(true);
  });

  it('draws OBJ and 3MF files too', async () => {
    const obj = target('a.obj', Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'));
    const xml =
      '<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>';
    const mf = target('a.3mf', makeZip({ '3D/3dmodel.model': xml }));
    const summary = await generateThumbnails(out, [obj, mf]);
    expect(summary.created).toBe(2);
  });

  it('does not draw a thumbnail that already exists again', async () => {
    const stl = target('cone.stl', boxStl());
    await generateThumbnails(out, [stl]);
    writeFileSync(thumbnailPath(out, stl.hash), 'kept');

    const summary = await generateThumbnails(out, [stl]);

    expect(summary).toEqual({ created: 0, failed: 0, skipped: 1 });
    expect(readFileSync(thumbnailPath(out, stl.hash), 'utf8')).toBe('kept');
  });

  it('draws one thumbnail for several files with the same content', async () => {
    const a = target('a.stl', boxStl());
    const b = target('b.stl', boxStl());
    const summary = await generateThumbnails(out, [a, b]);
    expect(summary.created).toBe(1);
    expect(summary.skipped).toBe(1);
  });

  it('remembers a file that is not a model, and does not try it again', async () => {
    const bad = target('bad.stl', Buffer.from('nothing here'));
    const errors: string[] = [];

    const first = await generateThumbnails(out, [bad], { onError: (m) => errors.push(m) });
    const second = await generateThumbnails(out, [bad], { onError: (m) => errors.push(m) });

    expect(first.failed).toBe(1);
    expect(second).toEqual({ created: 0, failed: 0, skipped: 1 });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('bad.stl');
    expect(existsSync(thumbnailPath(out, bad.hash))).toBe(false);
  });

  it('tries a failed file again with a newer renderer', async () => {
    const bad = target('bad.stl', Buffer.from('nothing here'));
    await generateThumbnails(out, [bad]);
    writeFileSync(path.join(out, `${bad.hash}.failed`), `${RENDERER_VERSION - 1}\n`);

    const summary = await generateThumbnails(out, [bad]);

    expect(summary.failed).toBe(1);
  });

  it('tries again when the file could not be read at the time', async () => {
    const gone: ThumbnailTarget = {
      hash: 'a'.repeat(64),
      path: path.join(root, 'gone.stl'),
      name: 'gone.stl',
      parts: [],
    };
    const first = await generateThumbnails(out, [gone]);
    writeFileSync(gone.path, boxStl());
    const second = await generateThumbnails(out, [{ ...gone, hash: 'a'.repeat(64) }]);

    expect(first.failed).toBe(1);
    expect(existsSync(path.join(out, `${gone.hash}.failed`))).toBe(false);
    expect(second.created).toBe(1);
  });

  it('skips a model over the size limit, and draws it when the limit is raised', async () => {
    const stl = target('big.stl', boxStl());

    const small = await generateThumbnails(out, [stl], { maxBytes: 100 });
    expect(small).toEqual({ created: 0, failed: 0, skipped: 1 });
    expect(existsSync(path.join(out, `${stl.hash}.failed`))).toBe(false);

    const raised = await generateThumbnails(out, [stl], { maxBytes: 100_000 });
    expect(raised.created).toBe(1);
  });

  it('ignores a name that is not a hash, so it can never leave the folder', async () => {
    const evil: ThumbnailTarget = {
      hash: '../../escape',
      path: path.join(root, 'x.stl'),
      name: 'x.stl',
      parts: [],
    };
    writeFileSync(evil.path, boxStl());
    const summary = await generateThumbnails(out, [evil]);
    expect(summary.skipped).toBe(1);
    expect(existsSync(path.join(root, 'escape.png'))).toBe(false);
  });

  it('draws all the pieces of a zip together', async () => {
    const a = boxStl([10, 10, 10]);
    const b = boxStl([10, 10, 10]);
    const zip = target('pieces.zip', makeZip({ 'a.stl': a, 'sub/b.stl': b, 'readme.txt': 'hi' }), [
      { name: 'a.stl', size: a.length },
      { name: 'sub/b.stl', size: b.length },
    ]);
    const single = target('one.stl', a);
    await generateThumbnails(out, [zip, single]);

    expect(isPng(thumbnailPath(out, zip.hash))).toBe(true);
    // the plate view fills the picture differently than a single box
    expect(
      readFileSync(thumbnailPath(out, zip.hash)).equals(
        readFileSync(thumbnailPath(out, single.hash)),
      ),
    ).toBe(false);
  });

  it('draws only the first piece of a zip whose pieces are too big together', async () => {
    const a = boxStl();
    const zip = target('pieces.zip', makeZip({ 'a.stl': a, 'b.stl': a }), [
      { name: 'a.stl', size: a.length },
      { name: 'b.stl', size: a.length },
    ]);
    const summary = await generateThumbnails(out, [zip], { maxBytes: a.length + 10 });
    expect(summary.created).toBe(1);
  });

  it('does not draw a zip with nothing it can draw', async () => {
    const zip = target('docs.zip', makeZip({ 'a.step': 'x' }), [{ name: 'a.step', size: 1 }]);
    expect(await generateThumbnails(out, [zip])).toEqual({ created: 0, failed: 0, skipped: 1 });
  });

  it('never changes the model files', async () => {
    const stl = target('cone.stl', boxStl());
    const before = readFileSync(stl.path);
    mkdirSync(out, { recursive: true });
    await generateThumbnails(out, [stl]);
    expect(readFileSync(stl.path).equals(before)).toBe(true);
  });
});
