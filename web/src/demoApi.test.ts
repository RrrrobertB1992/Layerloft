import type { Model, ModelFile } from '@layerloft/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoApi } from './demoApi';

const sample = { id: -1, name: 'traffic-cone.stl', source: 'sample' } as Model;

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

    expect(await api.listSamples()).toEqual([{ ...sample, tags: [] }]);
    expect(await api.listSamples()).toEqual([{ ...sample, tags: [] }]);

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

    expect(api.thumbnailUrl({ hash: 'abc123' } as Model)).toBe('thumbnails/abc123.png');
  });

  it('finds the thumbnail of a piece of a zip by its name, next to the page', () => {
    const api = createDemoApi();
    const part = { id: 1, name: 'a.stl', size: 1, thumbnail: 'def456' };

    expect(api.partThumbnailUrl(part)).toBe('thumbnails/def456.png');
  });

  it('has an empty library and no folders', async () => {
    const api = createDemoApi();

    expect(await api.listModels()).toEqual([]);
    expect(await api.listFolders()).toEqual([]);
  });

  it('refuses everything that would change or read the server', async () => {
    const api = createDemoApi();

    await expect(api.scan()).rejects.toThrow('not available in the demo');
    await expect(api.addFolder('/models', true)).rejects.toThrow('not available in the demo');
    await expect(api.removeFolder(1)).rejects.toThrow('not available in the demo');
    await expect(api.setFolderAutoScan(1, true)).rejects.toThrow('not available in the demo');
    await expect(api.browse()).rejects.toThrow('not available in the demo');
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
    expect(await api.listSamples()).toEqual([{ ...sample, tags: [] }]);
  });
});
