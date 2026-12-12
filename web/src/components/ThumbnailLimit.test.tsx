import type { ServerSettings } from '@layerloft/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThumbnailLimit } from './ThumbnailLimit';

afterEach(cleanup);

function fakeApi(start = 50) {
  let saved: ServerSettings = { thumbnailMaxMb: start };
  return {
    getSettings: vi.fn(async () => saved),
    saveSettings: vi.fn(async (settings: ServerSettings) => {
      saved = settings;
      return saved;
    }),
  };
}

const field = async () =>
  (await screen.findByLabelText(/Draw thumbnails for models up to/)) as HTMLInputElement;

async function type(input: HTMLInputElement, text: string, end: 'blur' | 'enter' = 'blur') {
  fireEvent.change(input, { target: { value: text } });
  await act(async () => {
    if (end === 'blur') {
      fireEvent.blur(input);
    } else {
      fireEvent.keyDown(input, { key: 'Enter' });
    }
  });
}

describe('ThumbnailLimit', () => {
  it('shows the limit the server keeps', async () => {
    render(<ThumbnailLimit api={fakeApi(120)} />);
    expect((await field()).value).toBe('120');
  });

  it('saves a higher limit when the field is left, and says the skipped models are drawn', async () => {
    const api = fakeApi();
    render(<ThumbnailLimit api={api} />);
    await type(await field(), '200');
    expect(api.saveSettings).toHaveBeenCalledWith({ thumbnailMaxMb: 200 });
    expect(screen.getByRole('status').textContent).toMatch(/getting thumbnails now/);
  });

  it('saves a lower limit on Enter, and says the thumbnails stay', async () => {
    const api = fakeApi();
    render(<ThumbnailLimit api={api} />);
    await type(await field(), '10', 'enter');
    expect(api.saveSettings).toHaveBeenCalledWith({ thumbnailMaxMb: 10 });
    expect(screen.getByRole('status').textContent).toMatch(/already there stay/);
  });

  it('only saves while typing ends, not on every key', async () => {
    const api = fakeApi();
    render(<ThumbnailLimit api={api} />);
    const input = await field();
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.change(input, { target: { value: '20' } });
    expect(api.saveSettings).not.toHaveBeenCalled();
    await type(input, '200');
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
  });

  it.each([['0'], ['501'], ['2.5'], [''], ['abc']])(
    'does not save %j, and says what is allowed',
    async (text) => {
      const api = fakeApi();
      render(<ThumbnailLimit api={api} />);
      await type(await field(), text);
      expect(api.saveSettings).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toBe('Enter a whole number from 1 to 500.');
    },
  );

  it('does not save the same limit again', async () => {
    const api = fakeApi();
    render(<ThumbnailLimit api={api} />);
    await type(await field(), '50');
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it('says when the limit could not be saved', async () => {
    const api = fakeApi();
    api.saveSettings.mockRejectedValueOnce(new Error('This is not available in the demo.'));
    render(<ThumbnailLimit api={api} />);
    await type(await field(), '80');
    expect(screen.getByRole('alert').textContent).toBe(
      'The limit was not saved. This is not available in the demo.',
    );
  });

  it('says when the limit could not be loaded', async () => {
    const api = fakeApi();
    api.getSettings.mockRejectedValueOnce(new Error('offline'));
    render(<ThumbnailLimit api={api} />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Can’t load the thumbnail size limit. offline',
    );
  });
});
