import type { Model, ModelFile } from '@layerloft/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelPage } from './ModelPage';

const scene = { reset: vi.fn(), dispose: vi.fn() };
const loadModelObject = vi.hoisted(() => vi.fn());
const createViewerScene = vi.hoisted(() => vi.fn());

vi.mock('../viewer/loadModel', () => ({ loadModelObject }));
vi.mock('../viewer/scene', () => ({ createViewerScene }));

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
  };
}

const fileUrl = (f: ModelFile) => `/api/files/${f.id}/content`;

function show(files: ModelFile[]) {
  render(<ModelPage model={model(files)} fileUrl={fileUrl} />);
}

beforeEach(() => {
  loadModelObject.mockResolvedValue({});
  createViewerScene.mockReturnValue(scene);
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('the preview on the model page', () => {
  it('shows the first STL or OBJ file', async () => {
    show([file(1, 'cone.3mf'), file(2, 'cone.stl'), file(3, 'cone.obj')]);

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
    show([file(1, 'cone.stl'), file(2, 'cone.3mf'), file(3, 'parts.zip')]);
    await screen.findByText('Viewing cone.stl');

    expect(screen.queryByRole('button', { name: 'cone.3mf' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'parts.zip' })).toBeNull();
  });

  it('resets the view and frees the scene when the page closes', async () => {
    const { unmount } = render(
      <ModelPage model={model([file(1, 'cone.stl')])} fileUrl={fileUrl} />,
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

  it.each([['cone.3mf'], ['parts.zip'], ['cone.step']])(
    'says %s has nothing to preview yet',
    (name) => {
      show([file(1, name)]);

      expect(screen.getByText(/nothing to preview yet/)).toBeTruthy();
      expect(loadModelObject).not.toHaveBeenCalled();
    },
  );
});

describe('the preview settings', () => {
  it('turn the preview off', () => {
    window.localStorage.setItem(
      'layerloft.previewSettings',
      JSON.stringify({ enabled: false, maxSizeMb: 25 }),
    );
    show([file(1, 'cone.stl')]);

    expect(screen.getByText(/3D previews are turned off/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('#/settings');
    expect(loadModelObject).not.toHaveBeenCalled();
  });

  it('ask before loading a file over the limit, and load it on request', async () => {
    show([file(1, 'big.stl', { size: 30 * MB })]);

    expect(screen.getByText(/over your preview limit of 25 MB/)).toBeTruthy();
    expect(loadModelObject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'View anyway' }));

    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
    expect(loadModelObject).toHaveBeenCalledTimes(1);
  });

  it('load a file at exactly the limit without asking', async () => {
    show([file(1, 'edge.stl', { size: 25 * MB })]);

    expect(await screen.findByText('Viewing edge.stl')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View anyway' })).toBeNull();
  });

  it('use the limit that was chosen', async () => {
    window.localStorage.setItem(
      'layerloft.previewSettings',
      JSON.stringify({ enabled: true, maxSizeMb: 100 }),
    );
    show([file(1, 'big.stl', { size: 30 * MB })]);

    expect(await screen.findByText('Viewing big.stl')).toBeTruthy();
  });

  it('keep asking for another large file', async () => {
    show([file(1, 'a.stl', { size: 30 * MB }), file(2, 'b.stl', { size: 40 * MB })]);
    fireEvent.click(screen.getByRole('button', { name: 'View anyway' }));
    await screen.findByText('Viewing a.stl');

    fireEvent.click(screen.getByRole('button', { name: 'b.stl' }));

    expect(screen.getByText(/b.stl is .* over your preview limit/)).toBeTruthy();
  });
});
