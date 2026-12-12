import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPictureSize, loadPieceSize } from '../thumbnailSizes';
import { ThumbnailSettings } from './ThumbnailSettings';

const api = {
  getSettings: async () => ({ thumbnailMaxMb: 50 }),
  saveSettings: async (settings: { thumbnailMaxMb: number }) => ({ settings }),
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const picture = () => screen.getByLabelText('Picture on a model’s page') as HTMLSelectElement;
const pieces = () =>
  screen.getByLabelText('Pictures next to the pieces of a zip') as HTMLSelectElement;

describe('ThumbnailSettings', () => {
  it('has a choice for each, with five named sizes, starting at Tiny', () => {
    render(<ThumbnailSettings api={api} />);

    for (const select of [picture(), pieces()]) {
      expect([...select.options].map((option) => option.textContent)).toEqual([
        'Tiny',
        'Small',
        'Medium',
        'Large',
        'Huge',
      ]);
      expect(select.value).toBe('tiny');
    }
  });

  it('saves each choice on its own', () => {
    render(<ThumbnailSettings api={api} />);

    fireEvent.change(picture(), { target: { value: 'large' } });

    expect(loadPictureSize()).toBe('large');
    expect(loadPieceSize()).toBe('tiny');
    expect(picture().value).toBe('large');
    expect(pieces().value).toBe('tiny');

    fireEvent.change(pieces(), { target: { value: 'huge' } });

    expect(loadPieceSize()).toBe('huge');
    expect(loadPictureSize()).toBe('large');
  });

  it('starts from what was saved', () => {
    window.localStorage.setItem('layerloft.pictureThumbnailSize', 'huge');
    window.localStorage.setItem('layerloft.pieceThumbnailSize', 'small');
    render(<ThumbnailSettings api={api} />);

    expect(picture().value).toBe('huge');
    expect(pieces().value).toBe('small');
  });
});
