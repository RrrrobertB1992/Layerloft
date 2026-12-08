import type { Model, ScanSummary } from '@layerloft/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { LibraryApi } from './api';

function model(overrides: Partial<Model> & Pick<Model, 'id' | 'name'>): Model {
  return {
    path: `/models/boats/${overrides.name}`,
    size: 4_200_000,
    mtimeMs: 1_700_000_000_000,
    hash: `hash-${overrides.id}`,
    status: 'present',
    source: 'scan',
    firstSeenAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-08T10:00:00.000Z',
    missingSince: null,
    ...overrides,
  };
}

const benchy = model({ id: 1, name: 'benchy.stl' });
const gear = model({
  id: 2,
  name: 'gear-set.3mf',
  size: 1_800_000,
  path: '/models/mech/gear-set.3mf',
});
const clip = model({
  id: 3,
  name: 'cable-clip.stl',
  status: 'missing',
  missingSince: '2026-12-05T12:00:00.000Z',
});

const noChanges: ScanSummary = {
  added: 0,
  updated: 0,
  moved: 0,
  restored: 0,
  markedMissing: 0,
  unchanged: 0,
  errors: [],
};

function fakeApi(overrides: Partial<LibraryApi> = {}): LibraryApi {
  return {
    listModels: vi.fn().mockResolvedValue([benchy, gear, clip]),
    listSamples: vi.fn().mockResolvedValue([]),
    scan: vi.fn().mockResolvedValue(noChanges),
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('library view', () => {
  it('shows a loading message, then the models as cards with counts on the tabs', async () => {
    render(<App api={fakeApi()} />);

    expect(screen.getByRole('status').textContent).toBe('Loading your library…');
    expect(await screen.findByText('benchy.stl')).toBeTruthy();
    expect(screen.getByText('gear-set.3mf')).toBeTruthy();
    expect(screen.getByText('cable-clip.stl')).toBeTruthy();

    expect(screen.getByRole('button', { name: 'All 3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Present 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Missing 1' })).toBeTruthy();
    expect(screen.getByText('4.2 MB')).toBeTruthy();
    expect(screen.getAllByText('boats')).toHaveLength(2);
    expect(screen.getByText('mech')).toBeTruthy();
  });

  it('marks missing models with the date they went missing', async () => {
    render(<App api={fakeApi()} />);

    expect(await screen.findByText(/^Missing since /)).toBeTruthy();
  });

  it('filters by status', async () => {
    render(<App api={fakeApi()} />);
    await screen.findByText('benchy.stl');

    fireEvent.click(screen.getByRole('button', { name: 'Missing 1' }));
    expect(screen.queryByText('benchy.stl')).toBeNull();
    expect(screen.getByText('cable-clip.stl')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Present 2' }));
    expect(screen.getByText('benchy.stl')).toBeTruthy();
    expect(screen.queryByText('cable-clip.stl')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All 3' }));
    expect(screen.getByText('cable-clip.stl')).toBeTruthy();
  });

  it('switches to a list and remembers the choice', async () => {
    const first = render(<App api={fakeApi()} />);
    await screen.findByText('benchy.stl');
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'List' }));

    const table = screen.getByRole('table');
    expect(within(table).getByText('benchy.stl')).toBeTruthy();
    expect(within(table).getByText('/models/mech')).toBeTruthy();
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe('true');

    first.unmount();
    render(<App api={fakeApi()} />);
    expect(await screen.findByRole('table')).toBeTruthy();
  });
});

describe('empty states', () => {
  it('invites you to start a library when there are no models', async () => {
    render(<App api={fakeApi({ listModels: vi.fn().mockResolvedValue([]) })} />);

    expect(await screen.findByRole('heading', { name: 'Start your library' })).toBeTruthy();
  });

  it('says so when nothing is missing', async () => {
    render(<App api={fakeApi({ listModels: vi.fn().mockResolvedValue([benchy]) })} />);
    await screen.findByText('benchy.stl');

    fireEvent.click(screen.getByRole('button', { name: 'Missing 0' }));

    expect(screen.getByRole('heading', { name: 'Nothing is missing' })).toBeTruthy();
  });
});

describe('scanning', () => {
  it('scans, reports what changed, and shows the new models', async () => {
    const newModel = model({ id: 4, name: 'phone-stand.stl' });
    const listModels = vi
      .fn()
      .mockResolvedValueOnce([benchy])
      .mockResolvedValue([benchy, newModel]);
    const scan = vi.fn().mockResolvedValue({ ...noChanges, added: 1 });
    render(<App api={fakeApi({ listModels, scan })} />);
    await screen.findByText('benchy.stl');

    fireEvent.click(screen.getByRole('button', { name: 'Scan now' }));

    expect(await screen.findByText('Scan finished: 1 added')).toBeTruthy();
    expect(await screen.findByText('phone-stand.stl')).toBeTruthy();
    expect(scan).toHaveBeenCalledTimes(1);
    expect(listModels).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Scan now' })).toBeTruthy();
  });

  it('shows problems the scan ran into', async () => {
    const scan = vi
      .fn()
      .mockResolvedValue({ ...noChanges, errors: ['Cannot read folder /mnt/nas: EACCES'] });
    render(<App api={fakeApi({ scan })} />);
    await screen.findByText('benchy.stl');

    fireEvent.click(screen.getByRole('button', { name: 'Scan now' }));

    expect(await screen.findByText('Cannot read folder /mnt/nas: EACCES')).toBeTruthy();
  });

  it('shows why a scan failed', async () => {
    const scan = vi.fn().mockRejectedValue(new Error('a scan is already running'));
    render(<App api={fakeApi({ scan })} />);
    await screen.findByText('benchy.stl');

    fireEvent.click(screen.getByRole('button', { name: 'Scan now' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('a scan is already running');
  });
});

describe('when the server cannot be reached', () => {
  it('explains the problem and recovers when you try again', async () => {
    const listModels = vi
      .fn()
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValue([benchy]);
    render(<App api={fakeApi({ listModels })} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Couldn’t load your models');
    expect(alert.textContent).toContain('Failed to fetch');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('benchy.stl')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('sample models', () => {
  const cone = model({
    id: -1,
    name: 'traffic-cone.stl',
    path: '/app/samples/traffic-cone.stl',
    source: 'sample',
  });

  it('shows the samples, with a note, while the library is empty', async () => {
    const api = fakeApi({
      listModels: vi.fn().mockResolvedValue([]),
      listSamples: vi.fn().mockResolvedValue([cone]),
    });
    render(<App api={api} />);

    expect(await screen.findByText('traffic-cone.stl')).toBeTruthy();
    expect(screen.getByText('Sample')).toBeTruthy();
    expect(screen.getByText(/These are sample models/)).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Show samples' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Start your library' })).toBeNull();
  });

  it('hides the samples once the library has models, unless you turn them on', async () => {
    const api = fakeApi({ listSamples: vi.fn().mockResolvedValue([cone]) });
    render(<App api={api} />);
    await screen.findByText('benchy.stl');

    expect(screen.queryByText('traffic-cone.stl')).toBeNull();
    expect(screen.queryByText(/These are sample models/)).toBeNull();
    expect(screen.getByRole('button', { name: 'All 3' })).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show samples' }));

    expect(screen.getByText('traffic-cone.stl')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All 4' })).toBeTruthy();
    expect(screen.queryByText(/These are sample models/)).toBeNull();
  });

  it('remembers that you turned the samples on', async () => {
    const api = fakeApi({ listSamples: vi.fn().mockResolvedValue([cone]) });
    const first = render(<App api={api} />);
    await screen.findByText('benchy.stl');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show samples' }));
    first.unmount();

    render(<App api={api} />);

    expect(await screen.findByText('traffic-cone.stl')).toBeTruthy();
  });

  it('marks samples in the list view too', async () => {
    const api = fakeApi({
      listModels: vi.fn().mockResolvedValue([]),
      listSamples: vi.fn().mockResolvedValue([cone]),
    });
    localStorage.setItem('layerloft.view', 'list');
    render(<App api={api} />);

    const table = await screen.findByRole('table');

    expect(within(table).getByText('Sample')).toBeTruthy();
  });

  it('still shows the library when the samples cannot be loaded', async () => {
    const api = fakeApi({ listSamples: vi.fn().mockRejectedValue(new Error('nope')) });
    render(<App api={api} />);

    expect(await screen.findByText('benchy.stl')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
