import type { FileInfoResponse, ModelFile, ModelPart, ThreeMfInfo } from '@layerloft/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectInfo } from './ProjectInfo';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const MB = 1024 * 1024;

function file(id: number, name: string, status: ModelFile['status'] = 'present'): ModelFile {
  return {
    id,
    path: `/models/${name}`,
    name,
    size: 1000,
    mtimeMs: 1,
    hash: `hash${id}`,
    status,
    missingSince: null,
    parts: [],
  };
}

const info = (extra: Partial<ThreeMfInfo> = {}): ThreeMfInfo => ({
  title: '',
  designer: '',
  description: '',
  license: '',
  copyright: '',
  creationDate: '',
  modificationDate: '',
  application: '',
  unit: 'millimeter',
  ...extra,
});

const pictureUrl = (f: ModelFile, p: { index: number }) => `/api/files/${f.id}/pictures/${p.index}`;

function show(files: ModelFile[], load: (f: ModelFile) => Promise<FileInfoResponse>) {
  return render(
    <ProjectInfo files={files} loadFileInfo={load} pictureUrl={pictureUrl} retryKey={0} />,
  );
}

describe('ProjectInfo', () => {
  it('shows what the 3MF says about itself, and leaves out what is empty', async () => {
    show([file(1, 'duck.3mf')], () =>
      Promise.resolve({
        info: info({
          title: 'Bao bun',
          designer: '3D10',
          license: 'BY-SA',
          creationDate: '2026-12-08T22:50:27Z',
          application: 'BambuStudio',
        }),
        pictures: [],
      }),
    );

    expect(await screen.findByRole('heading', { name: '3MF information' })).toBeTruthy();
    expect(screen.getByText('Bao bun')).toBeTruthy();
    expect(screen.getByText('3D10')).toBeTruthy();
    expect(screen.getByText('BY-SA')).toBeTruthy();
    expect(screen.getByText('2026-12-08')).toBeTruthy();
    expect(screen.getByText('BambuStudio')).toBeTruthy();
    expect(screen.getByText('millimeter')).toBeTruthy();
    expect(screen.queryByText('Copyright')).toBeNull();
    expect(screen.queryByText('Modified')).toBeNull();
  });

  it('shows a description as plain text, never as HTML', async () => {
    const { container } = show([file(1, 'duck.3mf')], () =>
      Promise.resolve({
        info: info({ description: 'Line one\n<img src=x onerror=alert(1)>' }),
        pictures: [],
      }),
    );
    await screen.findByText(/Line one/);
    expect(container.querySelector('.project-description img')).toBeNull();
    expect(container.querySelector('.project-description')?.textContent).toContain('<img src=x');
  });

  it('shows the pictures of the project, as links to the full picture', async () => {
    show([file(7, 'duck.3mf')], () =>
      Promise.resolve({
        info: null,
        pictures: [
          { index: 0, name: 'front.webp', size: 1000 },
          { index: 1, name: 'back.png', size: 1000 },
        ],
      }),
    );
    const images = await screen.findAllByRole('img');
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      '/api/files/7/pictures/0',
      '/api/files/7/pictures/1',
    ]);
    expect(images[0]?.getAttribute('alt')).toBe('Project picture: front.webp');
    const link = images[0]?.closest('a');
    expect(link?.getAttribute('href')).toBe('/api/files/7/pictures/0');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
  });

  it('shows only the first 5 pictures by default and says how many are left out', async () => {
    const pictures = Array.from({ length: 7 }, (_, index) => ({
      index,
      name: `p${index}.png`,
      size: 1000,
    }));
    show([file(1, 'a.3mf')], () => Promise.resolve({ info: null, pictures }));
    expect(await screen.findAllByRole('img')).toHaveLength(5);
    expect(screen.getByText(/2 more pictures are not shown/)).toBeTruthy();
  });

  it('follows the count and size chosen in Settings', async () => {
    window.localStorage.setItem(
      'layerloft.projectPictures',
      JSON.stringify({ maxCount: 2, maxSizeMb: 1 }),
    );
    show([file(1, 'a.3mf')], () =>
      Promise.resolve({
        info: null,
        pictures: [
          { index: 0, name: 'big.png', size: 3 * MB },
          { index: 1, name: 'a.png', size: 100 },
          { index: 2, name: 'b.png', size: 100 },
          { index: 3, name: 'c.png', size: 100 },
        ],
      }),
    );
    const images = await screen.findAllByRole('img');
    expect(images.map((image) => image.getAttribute('alt'))).toEqual([
      'Project picture: a.png',
      'Project picture: b.png',
    ]);
    expect(screen.getByText(/2 more pictures are not shown/)).toBeTruthy();
  });

  it('shows nothing, not even the heading, for a 3MF with nothing to show', async () => {
    const load = vi.fn().mockResolvedValue({ info: info(), pictures: [] });
    show([file(1, 'plain.3mf')], load);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('asks only for files that are 3MF and present', async () => {
    const load = vi.fn().mockResolvedValue({ info: info({ title: 'Duck' }), pictures: [] });
    show([file(1, 'cone.stl'), file(2, 'gone.3mf', 'missing'), file(3, 'DUCK.3MF')], load);
    await screen.findByText('Duck');
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]?.[0]).toMatchObject({ id: 3 });
  });

  it('names each file when a model has several 3MF files', async () => {
    show([file(1, 'a.3mf'), file(2, 'b.3mf')], (f) =>
      Promise.resolve({ info: info({ title: `Title of ${f.name}` }), pictures: [] }),
    );
    expect(await screen.findByText('Title of a.3mf')).toBeTruthy();
    expect(await screen.findByText('Title of b.3mf')).toBeTruthy();
    expect(screen.getByText('a.3mf')).toBeTruthy();
    expect(screen.getByText('b.3mf')).toBeTruthy();
  });

  it('shows nothing when the information cannot be loaded', async () => {
    const load = vi.fn().mockRejectedValue(new Error('down'));
    show([file(1, 'a.3mf')], load);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.queryByRole('heading')).toBeNull();
  });

  describe('3MF files inside zips', () => {
    const zip = (
      id: number,
      names: string[],
      status: ModelFile['status'] = 'present',
    ): ModelFile => ({
      ...file(id, 'set.zip', status),
      parts: names.map((name, index) => ({
        id: id * 100 + index,
        name,
        size: 10,
        thumbnail: '',
      })),
    });
    const partPictureUrl = (part: ModelPart, picture: { index: number }) =>
      `/api/parts/${part.id}/pictures/${picture.index}`;

    function showParts(
      files: ModelFile[],
      loadPartInfo: ((part: ModelPart) => Promise<FileInfoResponse>) | undefined,
    ) {
      return render(
        <ProjectInfo
          files={files}
          loadFileInfo={() => Promise.resolve({ info: null, pictures: [] })}
          pictureUrl={pictureUrl}
          loadPartInfo={loadPartInfo}
          partPictureUrl={partPictureUrl}
          retryKey={0}
        />,
      );
    }

    it('shows the information of each 3MF in a zip, named by the zip and the piece, even when it is the only one', async () => {
      showParts([zip(1, ['a/duck.3mf'])], (part) =>
        Promise.resolve({
          info: info({ title: `Title of ${part.name}` }),
          pictures: [{ index: 0, name: 'front.png', size: 10 }],
        }),
      );
      expect(await screen.findByText('Title of a/duck.3mf')).toBeTruthy();
      expect(screen.getByText('set.zip › a/duck.3mf')).toBeTruthy();
      expect(
        screen.getByRole('img', { name: 'Project picture: front.png' }).getAttribute('src'),
      ).toBe('/api/parts/100/pictures/0');
    });

    it('asks only for the 3MF pieces of present zips', async () => {
      const load = vi.fn().mockResolvedValue({ info: info({ title: 'Duck' }), pictures: [] });
      showParts([zip(1, ['a.stl', 'b.3MF', 'c.obj']), zip(2, ['gone.3mf'], 'missing')], load);
      await screen.findByText('Duck');
      expect(load).toHaveBeenCalledTimes(1);
      expect(load.mock.calls[0]?.[0]).toMatchObject({ name: 'b.3MF' });
    });

    it('is left out when the page has no way to load it', async () => {
      const loadFileInfo = vi.fn().mockResolvedValue({ info: null, pictures: [] });
      render(
        <ProjectInfo
          files={[zip(1, ['a.3mf'])]}
          loadFileInfo={loadFileInfo}
          pictureUrl={pictureUrl}
          retryKey={0}
        />,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByRole('heading')).toBeNull();
    });

    it('shows nothing for a piece with nothing in it, or that cannot be loaded', async () => {
      const load = vi
        .fn()
        .mockResolvedValueOnce({ info: info(), pictures: [] })
        .mockRejectedValueOnce(new Error('down'));
      showParts([zip(1, ['a.3mf', 'b.3mf'])], load);
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      expect(screen.queryByRole('heading')).toBeNull();
    });
  });
});
