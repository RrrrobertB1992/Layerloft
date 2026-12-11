import type { Model } from '@layerloft/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    expect(tagsOf('traffic-cone-orca.3mf')).toEqual(['Traffic cone', 'Multicolor', 'Print-tested']);
    expect(tagsOf('traffic-cone-all-in-one.zip')).toEqual(['Traffic cone', 'Multicolor']);
    expect(tagsOf('traffic-cone.3mf')).toEqual(['Traffic cone', 'Print-tested']);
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

  it('shows them read-only on a model page, with nothing to add or remove', async () => {
    render(<App api={createDemoApi()} demo />);
    await screen.findByText('traffic-cone.stl');
    act(() => {
      window.location.hash = '#/model/-4';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await screen.findByRole('heading', { name: /traffic-cone-orca\.3mf/ });
    expect(screen.getByRole('heading', { name: 'Tags' })).toBeTruthy();
    expect(screen.getByText('Multicolor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /remove|add/i })).toBeNull();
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
