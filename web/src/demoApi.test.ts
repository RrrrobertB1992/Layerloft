import type { Model, ModelFile, ModelPart } from '@layerloft/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoApi } from './demoApi';

const sample = {
  id: -1,
  name: 'traffic-cone.stl',
  path: 'samples/traffic-cone.stl',
  hash: 'h1',
  source: 'sample',
  status: 'present',
  firstSeenAt: '2026-12-01T10:00:00.000Z',
  files: [{ id: -1, name: 'traffic-cone.stl', path: 'samples/traffic-cone.stl' }],
} as Model;

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Partial<Response>) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('demo API', () => {
  it('lists the samples from the demo data, and loads them only once', async () => {
    const fetchMock = stubFetch({ ok: true, json: () => Promise.resolve({ samples: [sample] }) });
    const api = createDemoApi('./data.json');

    expect(await api.listSamples()).toEqual([{ ...sample, tags: [], hasNotes: false }]);
    expect(await api.listSamples()).toEqual([{ ...sample, tags: [], hasNotes: false }]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('./data.json');
  });

  it('loads a file from the sample files next to the page', () => {
    const api = createDemoApi();

    expect(api.fileUrl({ path: 'samples/traffic-cone.stl' } as ModelFile)).toBe(
      'samples/traffic-cone.stl',
    );
  });

  it('loads a piece of a sample zip from the files unpacked into the demo', () => {
    const api = createDemoApi();
    const zip = { path: 'samples/parts.zip' } as ModelFile;

    expect(api.partUrl(zip, { id: -10001, name: 'parts/Lid.STL', size: 1, thumbnail: 'x' })).toBe(
      'parts/-10001.stl',
    );
  });

  it('finds the thumbnail of a model by its hash, next to the page', () => {
    const api = createDemoApi();

    const hash = 'ab'.repeat(32);
    expect(api.thumbnailUrl({ hash } as Model)).toBe(`files/ab/${hash}/thumbnail.png`);
  });

  it('finds the thumbnail of a piece of a zip by its name, next to the page', () => {
    const api = createDemoApi();
    const zip = 'cd'.repeat(32);
    const piece = 'ef'.repeat(32);
    const part = { id: 1, name: 'a.stl', size: 1, thumbnail: `${zip}/${piece}` };

    expect(api.partThumbnailUrl(part)).toBe(`files/cd/${zip}/parts/${piece}/thumbnail.png`);
  });

  it('starts with the samples in a watched folder, already scanned', async () => {
    stubFetch({ ok: true, json: () => Promise.resolve({ samples: [sample] }) });
    const api = createDemoApi();

    const [cone] = await api.listModels();
    expect(cone).toMatchObject({
      id: 1,
      name: 'traffic-cone.stl',
      path: '/home/demo/Models/traffic-cone.stl',
      source: 'scan',
    });
    expect((await api.listFolders()).map((folder) => folder.path)).toEqual(['/home/demo/Models']);
    // Its bytes are the sample file copied next to the page.
    expect(api.fileUrl(cone!.files[0]!)).toBe('samples/traffic-cone.stl');
  });

  it('refuses what the server would refuse, with a rejected promise', async () => {
    stubFetch({ ok: true, json: () => Promise.resolve({ samples: [sample] }) });
    const api = createDemoApi();

    await expect(api.addFolder('/nowhere', true)).rejects.toThrow('not a folder');
    await expect(api.removeFolder(9)).rejects.toThrow('not in the library');
    await expect(api.addModelTag(-1, 'Sample')).rejects.toThrow('not in the library');
    await expect(api.saveSettings({ thumbnailMaxMb: 600 })).rejects.toThrow('1 to 500');
  });

  it('listens for nothing, and can stop listening', () => {
    const stop = createDemoApi().subscribe(() => undefined);

    expect(stop()).toBeUndefined();
  });

  it('says so when the demo data cannot be loaded, and tries again next time', async () => {
    const fetchMock = stubFetch({ ok: false, status: 404 });
    const api = createDemoApi();

    await expect(api.listSamples()).rejects.toThrow('could not be loaded (status 404)');

    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ samples: [sample] }) });
    expect(await api.listSamples()).toEqual([{ ...sample, tags: [], hasNotes: false }]);
  });

  it('reads what a sample 3MF says about itself from the file written when the demo was built', async () => {
    const response = { info: { title: 'Cone' }, pictures: [{ index: 0, name: 'a.png', size: 5 }] };
    const fetchMock = stubFetch({ ok: true, json: () => Promise.resolve(response) });
    const api = createDemoApi();

    expect(await api.getFileInfo({ id: -4, name: 'cone.3MF' } as ModelFile)).toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith('info/4.json');
  });

  it('has no information for other files, or when the file is not there', async () => {
    const fetchMock = stubFetch({ ok: false });
    const api = createDemoApi();

    expect(await api.getFileInfo({ id: -1, name: 'cone.stl' } as ModelFile)).toEqual({
      info: null,
      pictures: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await api.getFileInfo({ id: -2, name: 'cone.3mf' } as ModelFile)).toEqual({
      info: null,
      pictures: [],
    });
  });

  it('loads a project picture from the pictures written when the demo was built', () => {
    const api = createDemoApi();

    expect(api.pictureUrl({ id: -4 } as ModelFile, { index: 1, name: 'front.JPG', size: 1 })).toBe(
      'pictures/4/1.jpg',
    );
  });

  it('reads the information of a 3MF inside a sample zip from what was written when the demo was built', async () => {
    const response = { info: null, pictures: [{ index: 0, name: 'a.png', size: 5 }] };
    const fetchMock = stubFetch({ ok: true, json: () => Promise.resolve(response) });
    const api = createDemoApi();

    expect(await api.getPartInfo({ id: -7, name: 'x/cone.3MF' } as ModelPart)).toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith('part-info/7.json');
    expect(api.partPictureUrl({ id: -7 } as ModelPart, { index: 2, name: 'a.JPG', size: 1 })).toBe(
      'part-pictures/7/2.jpg',
    );
  });

  it('has no information for other pieces, or when the file is not there', async () => {
    const fetchMock = stubFetch({ ok: false });
    const api = createDemoApi();

    expect(await api.getPartInfo({ id: -1, name: 'cone.stl' } as ModelPart)).toEqual({
      info: null,
      pictures: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await api.getPartInfo({ id: -2, name: 'cone.3mf' } as ModelPart)).toEqual({
      info: null,
      pictures: [],
    });
  });
});
