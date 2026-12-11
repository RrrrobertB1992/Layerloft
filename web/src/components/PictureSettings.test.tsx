import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPictureSettings } from '../projectPictures';
import { PictureSettings } from './PictureSettings';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const count = () => screen.getByRole('spinbutton', { name: /Show up to/ }) as HTMLInputElement;
const size = () =>
  screen.getByRole('spinbutton', { name: /Skip pictures over/ }) as HTMLInputElement;

describe('PictureSettings', () => {
  it('shows the defaults', () => {
    render(<PictureSettings />);
    expect(count().value).toBe('5');
    expect(size().value).toBe('4');
  });

  it('saves a new count and a new size', () => {
    render(<PictureSettings />);
    fireEvent.change(count(), { target: { value: '8' } });
    fireEvent.change(size(), { target: { value: '6' } });
    expect(loadPictureSettings()).toEqual({ maxCount: 8, maxSizeMb: 6 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['', '0', '21', '2.5', 'abc'])('does not save the count %j, and says why', (value) => {
    render(<PictureSettings />);
    fireEvent.change(count(), { target: { value } });
    expect(loadPictureSettings().maxCount).toBe(5);
    expect(screen.getByRole('alert').textContent).toContain('1 to 20');
  });

  it.each(['', '0', '11', 'abc'])('does not save the size %j, and says why', (value) => {
    render(<PictureSettings />);
    fireEvent.change(size(), { target: { value } });
    expect(loadPictureSettings().maxSizeMb).toBe(4);
    expect(screen.getByRole('alert').textContent).toContain('1 to 10 MB');
  });
});
