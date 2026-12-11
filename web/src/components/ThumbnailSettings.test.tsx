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
  it('offers five sizes, and starts at the smallest', () => {
    render(<ThumbnailSettings />);

    expect([...select().options].map((option) => option.textContent)).toEqual([
      '88 px',
      '128 px',
      '192 px',
      '256 px',
      '384 px',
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
