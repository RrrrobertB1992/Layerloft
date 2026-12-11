import type { FileInfoResponse, SamplesResponse } from '@layerloft/shared';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  demoInfoPath,
  demoPartInfoPath,
  demoPartMaterialsPath,
  demoPartPath,
  demoPartPicturePath,
  demoPicturePath,
} from '@layerloft/shared';
import { DEMO_DATA_FILE, exportDemoData } from '../src/library/demoData.js';
import { encodePng } from '../src/thumbnails/png.js';
import { boxStl } from './helpers/mesh.js';
import { makeZip } from './helpers/zip.js';

let root: string;
let samples: string;
let out: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-demo-'));
  samples = path.join(root, 'samples');
  out = path.join(root, 'out');
  mkdirSync(samples);
  writeFileSync(path.join(samples, 'cone.stl'), 'solid cone');
  writeFileSync(path.join(samples, 'parts.zip'), makeZip({ 'a.3mf': 'a', 'b.3mf': 'bb' }));
  writeFileSync(path.join(samples, 'README.md'), 'License: CC BY 4.0');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function readData(): SamplesResponse {
  return JSON.parse(readFileSync(path.join(out, DEMO_DATA_FILE), 'utf8')) as SamplesResponse;
}

describe('exportDemoData', () => {
  it('writes the sample list as the server would answer it, with the zip parts', async () => {
    const count = await exportDemoData(samples, out);

    expect(count).toBe(2);
    const { samples: list } = readData();
    expect(list.map((sample) => [sample.id, sample.name, sample.source])).toEqual([
      [-1, 'cone.stl', 'sample'],
      [-2, 'parts.zip', 'sample'],
    ]);
    expect(list[1]?.files[0]?.parts.map(({ name, size }) => ({ name, size }))).toEqual([
      { name: 'a.3mf', size: 1 },
      { name: 'b.3mf', size: 2 },
    ]);
  });

  it('uses relative paths, so no folder of the build machine ends up in the data', async () => {
    await exportDemoData(samples, out);

    const { samples: list } = readData();
    expect(list.map((sample) => sample.path)).toEqual(['samples/cone.stl', 'samples/parts.zip']);
    expect(list.map((sample) => sample.files[0]?.path)).toEqual([
      'samples/cone.stl',
      'samples/parts.zip',
    ]);
    expect(readFileSync(path.join(out, DEMO_DATA_FILE), 'utf8')).not.toContain(root);
  });

  it('copies the sample files next to the data, and leaves the originals alone', async () => {
    await exportDemoData(samples, out);

    expect(readFileSync(path.join(out, 'samples', 'cone.stl'), 'utf8')).toBe('solid cone');
    expect(existsSync(path.join(out, 'samples', 'parts.zip'))).toBe(true);
    expect(readFileSync(path.join(out, 'samples', 'README.md'), 'utf8')).toBe('License: CC BY 4.0');
    expect(readFileSync(path.join(samples, 'cone.stl'), 'utf8')).toBe('solid cone');
  });

  it('unpacks each piece of a sample zip into the demo, named by its id', async () => {
    await exportDemoData(samples, out);

    const parts = readData().samples[1]?.files[0]?.parts ?? [];
    expect(parts).toHaveLength(2);
    const [a, b] = parts;
    expect(demoPartPath(a!)).toMatch(/^parts\/-\d+\.3mf$/);
    expect(readFileSync(path.join(out, demoPartPath(a!)), 'utf8')).toBe('a');
    expect(readFileSync(path.join(out, demoPartPath(b!)), 'utf8')).toBe('bb');
  });

  it('draws a thumbnail of each sample it can, in the folder of its file, and leaves the others out', async () => {
    writeFileSync(path.join(samples, 'box.stl'), boxStl());

    await exportDemoData(samples, out);

    const { samples: list } = readData();
    const hashOf = (name: string) => list.find((sample) => sample.name === name)?.hash ?? '';
    const png = path.join(
      out,
      'files',
      hashOf('box.stl').slice(0, 2),
      hashOf('box.stl'),
      'thumbnail.png',
    );
    expect(readFileSync(png).subarray(1, 4).toString('ascii')).toBe('PNG');
    // not a model, so no thumbnail, and the export still worked
    expect(
      existsSync(
        path.join(
          out,
          'files',
          hashOf('cone.stl').slice(0, 2),
          hashOf('cone.stl'),
          'thumbnail.png',
        ),
      ),
    ).toBe(false);
  });

  it('never names a file after what is inside the zip', async () => {
    writeFileSync(
      path.join(samples, 'evil.zip'),
      makeZip({ '../../escape.stl': 'bad', 'sub/../x.stl': 'x' }),
    );

    await exportDemoData(samples, out);

    expect(existsSync(path.join(root, 'escape.stl'))).toBe(false);
    expect(existsSync(path.join(out, '..', 'escape.stl'))).toBe(false);
    expect(
      readdirSync(path.join(out, 'parts')).every((name) => /^-\d+\.stl$|^-\d+\.3mf$/.test(name)),
    ).toBe(true);
  });

  it('can run again into the same folder', async () => {
    await exportDemoData(samples, out);

    await expect(exportDemoData(samples, out)).resolves.toBe(2);
  });
});

describe('demoPartPath', () => {
  it.each([
    [{ id: -10001, name: 'parts/Lid.STL' }, 'parts/-10001.stl'],
    [{ id: 5, name: 'a.3mf' }, 'parts/5.3mf'],
    [{ id: 6, name: 'dir.v2/model' }, 'parts/6'],
    [{ id: 7, name: '.stl' }, 'parts/7'],
    [{ id: 8, name: 'x.st l/..' }, 'parts/8'],
    [{ id: 9, name: 'weird.stl/../../x.verylongextension' }, 'parts/9'],
  ])('names %j as %s, from the id and a plain extension only', (part, expected) => {
    expect(demoPartPath(part)).toBe(expected);
  });

  it('unpacks the material library of each OBJ in a sample zip, found like the server finds it', async () => {
    const obj = (library: string) => `mtllib ${library}\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n`;
    writeFileSync(
      path.join(samples, 'colors.zip'),
      makeZip({
        'next/a.obj': obj('a.mtl'),
        'next/a.mtl': 'newmtl a\nKd 1 0 0\n',
        'top/b.obj': obj('shared.mtl'),
        'shared.mtl': 'newmtl b\nKd 0 0 1\n',
        'none/c.obj': obj('gone.mtl'),
        'plain/d.obj': 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
      }),
    );

    await exportDemoData(samples, out);

    const zip = readData().samples.find((sample) => sample.name === 'colors.zip')!;
    const materials = (name: string) => {
      const part = zip.files[0]!.parts.find((candidate) => candidate.name === name)!;
      const file = path.join(out, demoPartMaterialsPath(part));
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    };
    expect(materials('next/a.obj')).toBe('newmtl a\nKd 1 0 0\n');
    expect(materials('top/b.obj')).toBe('newmtl b\nKd 0 0 1\n');
    expect(materials('none/c.obj')).toBeNull();
    expect(materials('plain/d.obj')).toBeNull();
  });

  it('writes what a sample 3MF says about itself, and its project pictures', async () => {
    const picture = encodePng(16, 16, new Uint8Array(16 * 16 * 4).fill(200));
    writeFileSync(
      path.join(samples, 'orca.3mf'),
      makeZip({
        '3D/3dmodel.model':
          '<model unit="millimeter"><metadata name="Title">Orca cone</metadata><resources/></model>',
        'Auxiliaries/Model Pictures/front.png': picture,
        'Metadata/plate_1.png': picture,
      }),
    );
    await exportDemoData(samples, out);

    const orca = readData().samples.find((sample) => sample.name === 'orca.3mf');
    const fileId = orca?.files[0]?.id as number;
    const response = JSON.parse(
      readFileSync(path.join(out, demoInfoPath(fileId)), 'utf8'),
    ) as FileInfoResponse;
    expect(response.info?.title).toBe('Orca cone');
    expect(response.pictures).toEqual([{ index: 0, name: 'front.png', size: picture.length }]);
    const unpacked = readFileSync(path.join(out, demoPicturePath(fileId, response.pictures[0]!)));
    expect(unpacked.equals(picture)).toBe(true);
    // Nothing is written for files that are not 3MF.
    const cone = readData().samples.find((sample) => sample.name === 'cone.stl');
    expect(existsSync(path.join(out, demoInfoPath(cone?.files[0]?.id as number)))).toBe(false);
  });

  it('writes what a 3MF inside a sample zip says about itself, and its project pictures', async () => {
    const picture = encodePng(16, 16, new Uint8Array(16 * 16 * 4).fill(200));
    writeFileSync(
      path.join(samples, 'set.zip'),
      makeZip({
        'duck.3mf': makeZip({
          '3D/3dmodel.model':
            '<model unit="millimeter"><metadata name="Title">Zip duck</metadata><resources/></model>',
          'Auxiliaries/Model Pictures/front.png': picture,
        }),
        'cone.stl': 'solid cone',
      }),
    );
    await exportDemoData(samples, out);

    const set = readData().samples.find((sample) => sample.name === 'set.zip');
    const parts = set?.files[0]?.parts ?? [];
    const duck = parts.find((part) => part.name === 'duck.3mf')!;
    const response = JSON.parse(
      readFileSync(path.join(out, demoPartInfoPath(duck.id)), 'utf8'),
    ) as FileInfoResponse;
    expect(response.info?.title).toBe('Zip duck');
    expect(response.pictures).toEqual([{ index: 0, name: 'front.png', size: picture.length }]);
    const unpacked = readFileSync(
      path.join(out, demoPartPicturePath(duck.id, response.pictures[0]!)),
    );
    expect(unpacked.equals(picture)).toBe(true);
    // Nothing is written for pieces that are not 3MF.
    const stl = parts.find((part) => part.name === 'cone.stl')!;
    expect(existsSync(path.join(out, demoPartInfoPath(stl.id)))).toBe(false);
  });
});
