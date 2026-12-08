import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('shows the app name and that the server is connected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', name: 'Layerloft' }),
      }),
    );

    render(<App />);

    expect(screen.getByRole('heading', { name: 'Layerloft' })).toBeTruthy();
    expect(await screen.findByText('Server: connected')).toBeTruthy();
  });

  it('shows that the server is unreachable when the request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    render(<App />);

    expect(await screen.findByText('Server: unreachable')).toBeTruthy();
  });
});
