import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDetailSize } from '../thumbnailSizes';
import { ThumbnailSettings } from './ThumbnailSettings';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const select = () => screen.getByRole('combobox') as HTMLSelectElement;

describe('ThumbnailSettings', () => {
  it('offers five sizes, and starts at Tiny', () => {
    render(<ThumbnailSettings />);

    expect([...select().options].map((option) => option.textContent)).toEqual([
      'Tiny (88 px)',
      'Small (128 px)',
      'Medium (192 px)',
      'Large (256 px)',
      'Huge (384 px)',
    ]);
    expect(select().value).toBe('tiny');
  });

  it('saves the size that is chosen', () => {
    render(<ThumbnailSettings />);

    fireEvent.change(select(), { target: { value: 'large' } });

    expect(loadDetailSize()).toBe('large');
    expect(select().value).toBe('large');
  });

  it('starts from what was saved', () => {
    window.localStorage.setItem('layerloft.detailThumbnailSize', 'huge');
    render(<ThumbnailSettings />);

    expect(select().value).toBe('huge');
  });
});
