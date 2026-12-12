import type { Model } from '@layerloft/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createDemoApi } from './demoApi';

const NAMES = [
  'traffic-cone.3mf',
  'traffic-cone.obj',
  'traffic-cone.stl',
  'traffic-cone-orca.3mf',
  'traffic-cone-parts.zip',
  'traffic-cone-all-in-one.zip',
  'traffic-cone-materials.obj',
  'traffic-cone-vertex-colors.obj',
];

function sample(id: number, name: string): Model {
  return {
    id,
    path: `samples/${name}`,
    name,
    size: 10,
    mtimeMs: 1,
    hash: `h${id}`,
    status: 'present',
    source: 'sample',
    firstSeenAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-01T10:00:00.000Z',
    missingSince: null,
    files: [],
    tags: [],
    hasNotes: false,
  } as Model;
}

function goToModel(id: number) {
  act(() => {
    window.location.hash = `#/model/${id}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

const samples = NAMES.map((name, index) => sample(-(index + 1), name));

function stubDemoData() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ samples }) }),
  );
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  stubDemoData();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('demo tags', () => {
  it('puts tags on the samples, and leaves the obj and stl without any', async () => {
    const listed = await createDemoApi().listSamples();
    const tagsOf = (name: string) => listed.find((m) => m.name === name)?.tags.map((t) => t.name);
    expect(tagsOf('traffic-cone.obj')).toEqual([]);
    expect(tagsOf('traffic-cone.stl')).toEqual([]);
    expect(tagsOf('traffic-cone-orca.3mf')).toEqual(['Multicolor', 'Print-tested', 'Traffic cone']);
    expect(tagsOf('traffic-cone-all-in-one.zip')).toEqual(['Multicolor', 'Traffic cone']);
    expect(tagsOf('traffic-cone.3mf')).toEqual(['Print-tested', 'Traffic cone']);
  });

  it('counts the models of each tag, in name order', async () => {
    expect(await createDemoApi().listTags()).toEqual([
      { id: 2, name: 'Multicolor', modelCount: 4 },
      { id: 3, name: 'Print-tested', modelCount: 2 },
      { id: 1, name: 'Traffic cone', modelCount: 6 },
    ]);
  });

  it('does not change the sample list the server would send', async () => {
    expect(samples.every((m) => m.tags.length === 0)).toBe(true);
    await createDemoApi().listSamples();
    expect(samples.every((m) => m.tags.length === 0)).toBe(true);
  });

  it('shows the tags on the cards and filters by them', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    const filter = screen.getByRole('group', { name: 'Filter by tag' });
    fireEvent.click(within(filter).getByRole('button', { name: /^Multicolor/ }));
    expect(screen.queryByText('traffic-cone.stl')).toBeNull();
    expect(screen.getByText('traffic-cone-orca.3mf')).toBeTruthy();
    const card = screen.getByText('traffic-cone-orca.3mf').closest('li')!;
    expect(within(card).getByText('Print-tested')).toBeTruthy();
    fireEvent.click(within(filter).getByRole('button', { name: /^Print-tested/ }));
    expect(screen.queryByText('traffic-cone-all-in-one.zip')).toBeNull();
    expect(screen.getByText('traffic-cone-orca.3mf')).toBeTruthy();
  });

  it('has an Untagged choice that shows the models without a demo tag', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    const filter = screen.getByRole('group', { name: 'Filter by tag' });
    const untagged = within(filter).getByRole('button', { name: /^Untagged/ });
    expect(untagged.textContent).toContain('2');
    fireEvent.click(untagged);
    expect(screen.getByText('traffic-cone.stl')).toBeTruthy();
    expect(screen.getByText('traffic-cone.obj')).toBeTruthy();
    expect(screen.queryByText('traffic-cone.3mf')).toBeNull();
  });

  it('adds and removes tags on a model page, and the library follows', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    goToModel(-3);
    await screen.findByRole('heading', { name: /traffic-cone\.stl/ });

    fireEvent.change(screen.getByLabelText('Add a tag'), { target: { value: 'Favorite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    await screen.findByRole('button', { name: 'Remove tag Favorite' });

    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Favorite' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Remove tag Favorite' })).toBeNull(),
    );
  });

  it('keeps changes in memory only: a new demo starts as built', async () => {
    const api = createDemoApi();
    await api.addModelTag(-3, 'Favorite');
    await api.removeModelTag(-1, 1);
    expect((await api.listTags()).map((t) => t.name)).toContain('Favorite');
    expect((await api.listSamples()).find((m) => m.id === -3)?.tags.map((t) => t.name)).toEqual([
      'Favorite',
    ]);

    const fresh = createDemoApi();
    expect((await fresh.listTags()).map((t) => t.name)).not.toContain('Favorite');
    expect((await fresh.listSamples()).find((m) => m.id === -1)?.tags).toHaveLength(2);
  });

  it('treats names like the server: case does not matter, bad names are refused', async () => {
    const api = createDemoApi();
    const added = await api.addModelTag(-3, '  multicolor ');
    expect(added.map((t) => t.name)).toEqual(['Multicolor']);
    await expect(api.createTag('MULTICOLOR')).rejects.toThrow(/already exists/);
    await expect(api.createTag('   ')).rejects.toThrow(/1 to 40/);
    await expect(api.addModelTag(-99, 'x')).rejects.toThrow(/isn’t in the demo/);
    await expect(api.renameTag(2, 'print-tested')).rejects.toThrow(/already exists/);
    expect(await api.renameTag(2, 'Colors')).toEqual({ id: 2, name: 'Colors' });
  });

  it('deletes a tag from every model and says how many had it', async () => {
    const api = createDemoApi();
    expect(await api.deleteTag(3)).toEqual({ modelCount: 2 });
    expect((await api.listTags()).map((t) => t.name)).toEqual(['Multicolor', 'Traffic cone']);
    expect((await api.listSamples()).every((m) => m.tags.every((t) => t.id !== 3))).toBe(true);
    await expect(api.deleteTag(3)).rejects.toThrow(/doesn’t exist/);
  });

  it('manages tags in Settings', async () => {
    window.location.hash = '#/settings';
    render(<App api={createDemoApi()} demo />);
    const list = await screen.findByRole('list', { name: 'Tags' });
    expect(within(list).getByText('Multicolor')).toBeTruthy();
  });

  it('saves a note on a model page and shows the note icon on its card', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    goToModel(-3);
    fireEvent.click(await screen.findByRole('button', { name: 'Add notes' }));
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Print slowly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));
    await screen.findByText('Print slowly');
    act(() => {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const card = (await screen.findByText('traffic-cone.stl')).closest('li')!;
    expect(within(card).getByRole('img', { name: 'Has notes' })).toBeTruthy();
  });

  it('is found by the search', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search models' }), {
      target: { value: 'print-tested' },
    });
    expect(screen.getByText('traffic-cone.3mf')).toBeTruthy();
    expect(screen.queryByText('traffic-cone.stl')).toBeNull();
  });
});
