import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPreviewSettings } from '../viewer/settings';
import { PreviewSettings } from './PreviewSettings';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('PreviewSettings', () => {
  it('shows the defaults', () => {
    render(<PreviewSettings />);

    expect(
      (screen.getByRole('checkbox', { name: 'Show 3D previews' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('25');
    expect(
      (screen.getByRole('checkbox', { name: 'Load 3D previews automatically' }) as HTMLInputElement)
        .checked,
    ).toBe(false);
  });

  it('saves turning automatic loading on', () => {
    render(<PreviewSettings />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Load 3D previews automatically' }));

    expect(loadPreviewSettings().autoLoad).toBe(true);
  });

  it('saves turning the preview off', () => {
    render(<PreviewSettings />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show 3D previews' }));

    expect(loadPreviewSettings().enabled).toBe(false);
  });

  it('saves a new size limit', () => {
    render(<PreviewSettings />);

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '80' } });

    expect(loadPreviewSettings().maxSizeMb).toBe(80);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['', '0', '-5', '5000', 'abc'])('does not save the size %j, and says why', (value) => {
    render(<PreviewSettings />);

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value } });

    expect(loadPreviewSettings().maxSizeMb).toBe(25);
    if (value !== 'abc') {
      expect(screen.getByRole('alert').textContent).toContain('Enter a size from 1 to 2000 MB.');
      expect(screen.getByRole('spinbutton').getAttribute('aria-invalid')).toBe('true');
    }
  });

  it('starts from what was saved', () => {
    window.localStorage.setItem(
      'layerloft.previewSettings',
      JSON.stringify({ enabled: false, maxSizeMb: 60 }),
    );
    render(<PreviewSettings />);

    expect(
      (screen.getByRole('checkbox', { name: 'Show 3D previews' }) as HTMLInputElement).checked,
    ).toBe(false);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('60');
  });
});
