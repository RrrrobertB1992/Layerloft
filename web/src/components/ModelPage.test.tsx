import type { Model, ModelFile, ModelPart } from '@layerloft/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelPage } from './ModelPage';

const scene = { reset: vi.fn(), redraw: vi.fn(), dispose: vi.fn() };
const loadModelObject = vi.hoisted(() => vi.fn());
const createViewerScene = vi.hoisted(() => vi.fn());
const buildPlate = vi.hoisted(() => vi.fn());
const hasSlicerObject = vi.hoisted(() => vi.fn());
const showSlicerColors = vi.hoisted(() => vi.fn());

vi.mock('../viewer/loadModel', () => ({ loadModelObject }));
vi.mock('../viewer/scene', () => ({ createViewerScene }));
vi.mock('../viewer/plate', () => ({ buildPlate }));
vi.mock('../viewer/slicerMesh', () => ({ hasSlicerObject, showSlicerColors }));

const MB = 1024 * 1024;

function file(id: number, name: string, extra: Partial<ModelFile> = {}): ModelFile {
  return {
    id,
    path: `/models/${name}`,
    name,
    size: 1000,
    mtimeMs: 1,
    hash: `hash${id}`,
    status: 'present',
    missingSince: null,
    parts: [],
    ...extra,
  };
}

function model(files: ModelFile[]): Model {
  const [first] = files;
  return {
    id: 1,
    path: first?.path ?? '',
    name: 'cone',
    size: first?.size ?? 0,
    mtimeMs: 1,
    hash: 'h',
    status: 'present',
    source: 'scan',
    firstSeenAt: '2026-01-01T00:00:00.000Z',
    lastSeenAt: '2026-01-02T00:00:00.000Z',
    missingSince: null,
    files,
    tags: [],
    hasNotes: false,
  };
}

const fileUrl = (f: ModelFile) => `/api/files/${f.id}/content`;
const partUrl = (_f: ModelFile, p: ModelPart) => `/api/parts/${p.id}/content`;
const thumbnailUrl = (m: Model) => `/api/thumbnails/${m.hash}`;
const partThumbnailUrl = (p: ModelPart) => `/api/thumbnails/${p.thumbnail}`;

function show(files: ModelFile[]) {
  render(
    <ModelPage
      model={model(files)}
      fileUrl={fileUrl}
      partUrl={partUrl}
      thumbnailUrl={thumbnailUrl}
      partThumbnailUrl={partThumbnailUrl}
    />,
  );
}

function previewSettings(settings: { enabled?: boolean; maxSizeMb?: number; autoLoad?: boolean }) {
  window.localStorage.setItem(
    'layerloft.previewSettings',
    JSON.stringify({ enabled: true, maxSizeMb: 25, autoLoad: true, ...settings }),
  );
}

beforeEach(() => {
  // Most of these tests are about the viewer, so it loads by itself unless a test says otherwise.
  previewSettings({});
  loadModelObject.mockResolvedValue({});
  createViewerScene.mockReturnValue(scene);
  buildPlate.mockReturnValue({ plate: true });
  hasSlicerObject.mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('the colors switch of the viewer', () => {
  const colors = () => screen.queryByRole('button', { name: 'Colors' });

  it('is not there for a file without slicer colors', async () => {
    show([file(1, 'cone.stl')]);
    await screen.findByText('Viewing cone.stl');
    await waitFor(() => expect(createViewerScene).toHaveBeenCalled());

    expect(colors()).toBeNull();
  });

  it('is on at first for a slicer file, and turns the colors off and on again', async () => {
    hasSlicerObject.mockReturnValue(true);
    show([file(1, 'orca.3mf')]);
    const button = await screen.findByRole('button', { name: 'Colors' });
    expect(showSlicerColors).toHaveBeenLastCalledWith({}, true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(button);

    expect(showSlicerColors).toHaveBeenLastCalledWith({}, false);
    expect(scene.redraw).toHaveBeenCalledTimes(1);
    expect(colors()?.getAttribute('aria-pressed')).toBe('false');
    expect(window.localStorage.getItem('layerloft.slicerColors')).toBe('false');

    fireEvent.click(colors() as HTMLElement);
    expect(showSlicerColors).toHaveBeenLastCalledWith({}, true);
    expect(colors()?.getAttribute('aria-pressed')).toBe('true');
  });

  it('starts off if it was turned off before', async () => {
    window.localStorage.setItem('layerloft.slicerColors', 'false');
    hasSlicerObject.mockReturnValue(true);
    show([file(1, 'orca.3mf')]);

    const button = await screen.findByRole('button', { name: 'Colors' });

    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(showSlicerColors).toHaveBeenCalledWith({}, false);
  });
});

describe('the preview on the model page', () => {
  it('shows the first STL or OBJ file', async () => {
    show([file(1, 'cone.zip'), file(2, 'cone.stl'), file(3, 'cone.obj')]);

    expect(await screen.findByText('Viewing cone.stl')).toBeTruthy();
    await waitFor(() => expect(createViewerScene).toHaveBeenCalledTimes(1));
    expect(loadModelObject).toHaveBeenCalledWith(
      '/api/files/2/content',
      'stl',
      expect.any(AbortSignal),
    );
    expect(createViewerScene).toHaveBeenCalledWith(expect.any(HTMLElement), {});
  });

  it('switches to another file when its name is selected', async () => {
    show([file(1, 'cone.stl'), file(2, 'cone.obj')]);
    await screen.findByText('Viewing cone.stl');
    await waitFor(() => expect(createViewerScene).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'cone.obj' }));

    expect(await screen.findByText('Viewing cone.obj')).toBeTruthy();
    await waitFor(() => expect(scene.dispose).toHaveBeenCalledTimes(1));
    expect(loadModelObject).toHaveBeenLastCalledWith(
      '/api/files/2/content',
      'obj',
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('button', { name: 'cone.obj' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('only makes the files it can show selectable', async () => {
    show([file(1, 'cone.stl'), file(2, 'cone.step'), file(3, 'parts.zip')]);
    await screen.findByText('Viewing cone.stl');

    expect(screen.queryByRole('button', { name: 'cone.step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'parts.zip' })).toBeNull();
  });

  it('resets the view and frees the scene when the page closes', async () => {
    const { unmount } = render(
      <ModelPage
        model={model([file(1, 'cone.stl')])}
        fileUrl={fileUrl}
        partUrl={partUrl}
        thumbnailUrl={thumbnailUrl}
        partThumbnailUrl={partThumbnailUrl}
      />,
    );
    await waitFor(() => expect(createViewerScene).toHaveBeenCalled());
    const reset = screen.getByRole('button', { name: 'Reset view' });
    await waitFor(() => expect((reset as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(reset);
    expect(scene.reset).toHaveBeenCalledTimes(1);

    unmount();
    expect(scene.dispose).toHaveBeenCalledTimes(1);
  });

  it('shows why a file could not be previewed', async () => {
    loadModelObject.mockRejectedValue(new Error('This file has no shape to show.'));
    show([file(1, 'cone.stl')]);

    expect((await screen.findByRole('alert')).textContent).toContain(
      'This file has no shape to show.',
    );
    expect(createViewerScene).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Reset view' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('says so when the browser cannot draw 3D', async () => {
    createViewerScene.mockImplementation(() => {
      throw new Error('no webgl');
    });
    show([file(1, 'cone.stl')]);

    expect((await screen.findByRole('alert')).textContent).toContain('can’t show 3D previews');
  });

  it('does not show a file that is missing', () => {
    show([file(1, 'cone.stl', { status: 'missing', missingSince: '2026-01-03T00:00:00.000Z' })]);

    expect(screen.getByText(/nothing to preview yet/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('says that G-code is not shown in 3D', () => {
    show([file(1, 'cone.gcode')]);

    expect(screen.getByText(/G-code can’t be shown in 3D/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it.each([['parts.zip'], ['cone.step']])('says %s has nothing to preview yet', (name) => {
    show([file(1, name)]);

    expect(screen.getByText(/nothing to preview yet/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();
  });
});

describe('the load button', () => {
  const load = () => screen.queryByRole('button', { name: 'Load 3D preview' });

  it('shows the thumbnail and the download size, and downloads nothing until it is pressed', async () => {
    previewSettings({ autoLoad: false });
    show([file(1, 'cone.stl', { size: 3 * MB })]);

    expect(load()).toBeTruthy();
    expect(screen.getByText('3.1 MB will be downloaded.')).toBeTruthy();
    expect(document.querySelector('.preview-gate-stage img')?.getAttribute('src')).toBe(
      '/api/thumbnails/h',
    );
    expect(screen.queryByText(/This one is big/)).toBeNull();
    expect(loadModelObject).not.toHaveBeenCalled();
    expect(createViewerScene).not.toHaveBeenCalled();

    fireEvent.click(load() as HTMLElement);

    expect(await screen.findByText('Viewing cone.stl')).toBeTruthy();
    expect(loadModelObject).toHaveBeenCalledTimes(1);
    expect(load()).toBeNull();
  });

  it('is there for a small file too', () => {
    previewSettings({ autoLoad: false });
    show([file(1, 'tiny.stl', { size: 10 })]);

    expect(load()).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('shows the thumbnail of the piece that is chosen', () => {
    previewSettings({ autoLoad: false });
    show([
      zip([
        [11, 'a.stl'],
        [12, 'b.stl'],
      ]),
    ]);
    expect(document.querySelector('.preview-gate-stage img')?.getAttribute('src')).toBe(
      '/api/thumbnails/thumb11',
    );

    fireEvent.click(screen.getByRole('button', { name: 'b.stl' }));

    expect(document.querySelector('.preview-gate-stage img')?.getAttribute('src')).toBe(
      '/api/thumbnails/thumb12',
    );
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('shows the cube when there is no thumbnail yet', () => {
    previewSettings({ autoLoad: false });
    show([file(1, 'cone.stl')]);

    fireEvent.error(document.querySelector('.preview-gate-stage img') as HTMLElement);

    expect(document.querySelector('.preview-gate-stage svg')).toBeTruthy();
    expect(load()).toBeTruthy();
  });

  it('warns on a big file, and still loads it on request', async () => {
    previewSettings({ autoLoad: false });
    show([file(1, 'big.stl', { size: 30 * MB })]);

    expect(screen.getByText('This one is big')).toBeTruthy();
    expect(screen.getByText(/over your limit of 25 MB/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change the limit' }).getAttribute('href')).toBe(
      '#/settings',
    );
    fireEvent.click(load() as HTMLElement);

    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
  });

  it('asks again when another file is chosen, and remembers the one that was loaded', async () => {
    previewSettings({ autoLoad: false });
    show([file(1, 'a.stl'), file(2, 'b.stl')]);
    fireEvent.click(load() as HTMLElement);
    await screen.findByText('Viewing a.stl');

    fireEvent.click(screen.getByRole('button', { name: 'b.stl' }));

    expect(load()).toBeTruthy();
    expect(loadModelObject).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'a.stl' }));
    expect(await screen.findByText('Viewing a.stl')).toBeTruthy();
  });

  it('is skipped by automatic loading, except for a big file', async () => {
    previewSettings({ autoLoad: true });
    show([file(1, 'a.stl'), file(2, 'big.stl', { size: 30 * MB })]);
    expect(await screen.findByText('Viewing a.stl')).toBeTruthy();
    expect(load()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'big.stl' }));

    expect(load()).toBeTruthy();
    expect(screen.getByText('This one is big')).toBeTruthy();
  });
});

describe('the preview settings', () => {
  it('turn the preview off', () => {
    previewSettings({ enabled: false });
    show([file(1, 'cone.stl')]);

    expect(screen.getByText(/3D previews are turned off/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('#/settings');
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('ask before loading a file over the limit, and load it on request', async () => {
    show([file(1, 'big.stl', { size: 30 * MB })]);

    expect(screen.getByText(/over your limit of 25 MB/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Load 3D preview' }));

    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
    expect(loadModelObject).toHaveBeenCalledTimes(1);
  });

  it('load a file at exactly the limit without asking', async () => {
    show([file(1, 'edge.stl', { size: 25 * MB })]);

    expect(await screen.findByText('Viewing edge.stl')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load 3D preview' })).toBeNull();
  });

  it('use the limit that was chosen', async () => {
    previewSettings({ maxSizeMb: 100 });
    show([file(1, 'big.stl', { size: 30 * MB })]);

    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
  });

  it('keep asking for another large file', async () => {
    show([file(1, 'a.stl', { size: 30 * MB }), file(2, 'b.stl', { size: 40 * MB })]);
    fireEvent.click(screen.getByRole('button', { name: 'Load 3D preview' }));
    await screen.findByText('Viewing a.stl');

    fireEvent.click(screen.getByRole('button', { name: 'b.stl' }));

    expect(screen.getByText(/over your limit of 25 MB/)).toBeTruthy();
  });
});

function zip(parts: [number, string, number?][], extra: Partial<ModelFile> = {}): ModelFile {
  return file(9, 'puzzle.zip', {
    ...extra,
    parts: parts.map(([id, name, size]) => ({
      id,
      name,
      size: size ?? 500,
      thumbnail: `thumb${id}`,
    })),
  });
}

describe('the size of the pictures on the page', () => {
  afterEach(() => window.localStorage.clear());
  const sizes = () => {
    const section = document.querySelector('section.detail') as HTMLElement;
    return [
      section.style.getPropertyValue('--detail-picture'),
      section.style.getPropertyValue('--detail-piece'),
    ];
  };

  it('is the smallest size until it is changed in Settings', () => {
    show([zip([[11, 'a.stl']])]);

    expect(sizes()).toEqual(['5.5rem', '2.5rem']);
  });

  it('follows the two sizes chosen in Settings, each on its own', () => {
    window.localStorage.setItem('layerloft.pictureThumbnailSize', 'large');
    window.localStorage.setItem('layerloft.pieceThumbnailSize', 'small');
    show([zip([[11, 'a.stl']])]);

    expect(sizes()).toEqual(['16rem', '5rem']);
  });
});

describe('the pieces of a zip', () => {
  it('shows a thumbnail of each piece before its name, not of the zip itself', () => {
    const { container } = render(
      <ModelPage
        model={model([
          zip([
            [11, 'a.stl'],
            [12, 'b.3mf'],
          ]),
        ])}
        fileUrl={fileUrl}
        partUrl={partUrl}
        thumbnailUrl={thumbnailUrl}
        partThumbnailUrl={partThumbnailUrl}
      />,
    );

    const rows = [...container.querySelectorAll('tr.part-row')];
    expect(rows.map((row) => row.querySelector('img')?.getAttribute('src'))).toEqual([
      '/api/thumbnails/thumb11',
      '/api/thumbnails/thumb12',
    ]);
    expect(container.querySelectorAll('tr:not(.part-row) .part-thumb')).toHaveLength(0);
  });

  it('shows the cube instead where a piece has no thumbnail yet', () => {
    const { container } = render(
      <ModelPage
        model={model([zip([[11, 'a.stl']])])}
        fileUrl={fileUrl}
        partUrl={partUrl}
        thumbnailUrl={thumbnailUrl}
        partThumbnailUrl={partThumbnailUrl}
      />,
    );
    const image = container.querySelector('tr.part-row img') as HTMLImageElement;

    fireEvent.error(image);

    expect(container.querySelector('tr.part-row img')).toBeNull();
    expect(container.querySelector('tr.part-row .part-thumb svg')).not.toBeNull();
  });

  it('opens a model that is only a zip with its first viewable piece', async () => {
    show([
      zip([
        [11, 'docs/readme.txt'],
        [12, 'parts/base.stl'],
      ]),
    ]);

    expect(await screen.findByText('Viewing parts/base.stl')).toBeTruthy();
    expect(loadModelObject).toHaveBeenCalledWith(
      '/api/parts/12/content',
      'stl',
      expect.any(AbortSignal),
    );
  });

  it('switches between the pieces, and between a piece and a whole file', async () => {
    show([
      file(1, 'cone.stl'),
      zip([
        [11, 'a.stl'],
        [12, 'b.3mf'],
      ]),
    ]);
    await screen.findByText('Viewing cone.stl');

    fireEvent.click(screen.getByRole('button', { name: 'b.3mf' }));
    expect(await screen.findByText('Viewing b.3mf')).toBeTruthy();
    expect(loadModelObject).toHaveBeenLastCalledWith(
      '/api/parts/12/content',
      '3mf',
      expect.any(AbortSignal),
    );

    fireEvent.click(screen.getByRole('button', { name: 'a.stl' }));
    expect(await screen.findByText('Viewing a.stl')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'cone.stl' }));
    expect(await screen.findByText('Viewing cone.stl')).toBeTruthy();
    expect(loadModelObject).toHaveBeenLastCalledWith(
      '/api/files/1/content',
      'stl',
      expect.any(AbortSignal),
    );
  });

  it('only makes the pieces it can show selectable', async () => {
    show([
      zip([
        [11, 'a.stl'],
        [12, 'box.step'],
        [13, 'notes/readme.txt'],
      ]),
    ]);
    await screen.findByText('Viewing a.stl');

    expect(screen.getByRole('button', { name: 'a.stl' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'box.step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'readme.txt' })).toBeNull();
    expect(screen.getByText('box.step')).toBeTruthy();
  });

  it('marks the piece that is being viewed', async () => {
    show([
      zip([
        [11, 'a.stl'],
        [12, 'b.stl'],
      ]),
    ]);
    await screen.findByText('Viewing a.stl');

    expect(screen.getByRole('button', { name: 'a.stl' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'b.stl' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('says there is nothing to preview in a zip with no viewable piece', () => {
    show([
      zip([
        [11, 'box.step'],
        [12, 'notes.txt'],
      ]),
    ]);

    expect(screen.getByText(/nothing to preview yet/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('does not offer pieces of a zip that is missing', () => {
    show([zip([[11, 'a.stl']], { status: 'missing', missingSince: '2026-01-03T00:00:00.000Z' })]);

    expect(screen.queryByRole('button', { name: 'a.stl' })).toBeNull();
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('asks before loading a big piece, by the size of the piece and not of the zip', async () => {
    show([
      zip(
        [
          [11, 'small.stl', 1000],
          [12, 'big.stl', 30 * MB],
        ],
        { size: 2000 },
      ),
    ]);
    await screen.findByText('Viewing small.stl');

    fireEvent.click(screen.getByRole('button', { name: 'big.stl' }));

    expect(screen.getByText(/over your limit of 25 MB/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load 3D preview' }));
    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
  });

  it('keeps asking about one big piece and not about another with the same name elsewhere', async () => {
    show([
      zip([
        [11, 'x/big.stl', 30 * MB],
        [12, 'y/big.stl', 30 * MB],
      ]),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'x/big.stl' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load 3D preview' }));
    await screen.findByText('Viewing x/big.stl');

    fireEvent.click(screen.getByRole('button', { name: 'y/big.stl' }));

    expect(screen.getByText(/over your limit of 25 MB/)).toBeTruthy();
  });
  describe('all the pieces together', () => {
    const pieces: [number, string, number?][] = [
      [11, 'a.stl'],
      [12, 'b.3mf'],
      [13, 'notes.txt'],
    ];

    it('opens on the first piece, not on all of them', async () => {
      show([zip(pieces)]);

      expect(await screen.findByText('Viewing a.stl')).toBeTruthy();
      await waitFor(() => expect(createViewerScene).toHaveBeenCalledTimes(1));
      expect(loadModelObject).toHaveBeenCalledTimes(1);
      expect(loadModelObject).toHaveBeenCalledWith(
        '/api/parts/11/content',
        'stl',
        expect.any(AbortSignal),
      );
      expect(buildPlate).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'puzzle.zip' }).getAttribute('aria-pressed')).toBe(
        'false',
      );
    });

    it('shows the zip with all of its pieces on a plate when the zip is selected', async () => {
      show([zip(pieces)]);
      await screen.findByText('Viewing a.stl');

      fireEvent.click(screen.getByRole('button', { name: 'puzzle.zip' }));

      expect(await screen.findByText('Viewing all 2 pieces of puzzle.zip')).toBeTruthy();
      await waitFor(() => expect(buildPlate).toHaveBeenCalledTimes(1));
      expect(loadModelObject).toHaveBeenCalledWith(
        '/api/parts/11/content',
        'stl',
        expect.any(AbortSignal),
      );
      expect(loadModelObject).toHaveBeenCalledWith(
        '/api/parts/12/content',
        '3mf',
        expect.any(AbortSignal),
      );
      expect(buildPlate.mock.calls[0]?.[0]).toHaveLength(2);
      expect(createViewerScene).toHaveBeenLastCalledWith(expect.any(HTMLElement), { plate: true });
      expect(screen.getByRole('button', { name: 'puzzle.zip' }).getAttribute('aria-pressed')).toBe(
        'true',
      );
    });

    it('goes back and forth between the plate and a piece', async () => {
      show([zip(pieces)]);
      await screen.findByText('Viewing a.stl');
      fireEvent.click(screen.getByRole('button', { name: 'puzzle.zip' }));
      await screen.findByText('Viewing all 2 pieces of puzzle.zip');

      fireEvent.click(screen.getByRole('button', { name: 'b.3mf' }));
      expect(await screen.findByText('Viewing b.3mf')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'puzzle.zip' }).getAttribute('aria-pressed')).toBe(
        'false',
      );

      fireEvent.click(screen.getByRole('button', { name: 'puzzle.zip' }));
      expect(await screen.findByText('Viewing all 2 pieces of puzzle.zip')).toBeTruthy();
    });

    it('does not use a plate for one piece', async () => {
      show([
        zip([
          [11, 'a.stl'],
          [12, 'notes.txt'],
        ]),
      ]);

      expect(await screen.findByText('Viewing a.stl')).toBeTruthy();
      await waitFor(() => expect(createViewerScene).toHaveBeenCalled());
      expect(buildPlate).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'puzzle.zip' })).toBeNull();
    });

    it('asks first when the pieces together are over the size limit', async () => {
      show([
        zip([
          [11, 'a.stl', 20 * MB],
          [12, 'b.stl', 20 * MB],
        ]),
      ]);

      await screen.findByText('Viewing a.stl');
      fireEvent.click(screen.getByRole('button', { name: 'puzzle.zip' }));

      expect(screen.getByText(/41.9 MB will be downloaded/)).toBeTruthy();
      expect(buildPlate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Load 3D preview' }));
      expect(await screen.findByText('Viewing all 2 pieces of puzzle.zip')).toBeTruthy();
    });

    it('names the piece that could not be loaded', async () => {
      loadModelObject.mockImplementation((url: string) =>
        url.endsWith('/12/content')
          ? Promise.reject(new Error('This file couldn’t be read as a 3D model.'))
          : Promise.resolve({}),
      );
      show([zip(pieces)]);
      await screen.findByText('Viewing a.stl');
      await waitFor(() => expect(createViewerScene).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('button', { name: 'puzzle.zip' }));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('b.3mf: This file couldn’t be read as a 3D model.');
      expect(createViewerScene).toHaveBeenCalledTimes(1); // only a.stl, from before
      expect(buildPlate).not.toHaveBeenCalled();
    });

    it('does not use a plate for a zip with too many pieces', async () => {
      const many: [number, string][] = Array.from({ length: 51 }, (_, i) => [100 + i, `p${i}.stl`]);
      show([zip(many)]);

      expect(await screen.findByText('Viewing p0.stl')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'puzzle.zip' })).toBeNull();
    });
  });
});
