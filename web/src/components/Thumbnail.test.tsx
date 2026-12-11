import type { Model } from '@layerloft/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelGrid } from './ModelGrid';
import { Thumbnail } from './Thumbnail';

afterEach(cleanup);

const hasCube = (container: HTMLElement) => container.querySelector('svg') !== null;
const picture = (container: HTMLElement) => container.querySelector('img');

describe('Thumbnail', () => {
  it('shows the picture of the model', () => {
    const { container } = render(<Thumbnail url="/api/thumbnails/abc" />);

    expect(picture(container)?.getAttribute('src')).toBe('/api/thumbnails/abc');
    expect(picture(container)?.getAttribute('alt')).toBe('');
    expect(picture(container)?.getAttribute('loading')).toBe('lazy');
    expect(hasCube(container)).toBe(false);
  });

  it('shows the cube instead when there is no picture', () => {
    const { container } = render(<Thumbnail url="/api/thumbnails/abc" />);

    fireEvent.error(picture(container) as HTMLImageElement);

    expect(picture(container)).toBeNull();
    expect(hasCube(container)).toBe(true);
  });

  it('tries again when the library changed', () => {
    const { container, rerender } = render(<Thumbnail url="/t" retryKey={1} />);
    fireEvent.error(picture(container) as HTMLImageElement);
    expect(picture(container)).toBeNull();

    rerender(<Thumbnail url="/t" retryKey={1} />);
    expect(picture(container)).toBeNull();

    rerender(<Thumbnail url="/t" retryKey={2} />);
    expect(picture(container)?.getAttribute('src')).toBe('/t');
  });

  it('shows a faded picture for a model that is missing', () => {
    const { container } = render(<Thumbnail url="/t" crossedOut />);
    expect(picture(container)?.className).toContain('thumb-image-missing');
  });
});

describe('ModelGrid thumbnails', () => {
  const model = (id: number, hash: string): Model => ({
    id,
    path: `/m/${hash}.stl`,
    name: `${hash}.stl`,
    size: 10,
    mtimeMs: 1,
    hash,
    status: 'present',
    source: 'scan',
    firstSeenAt: '2026-01-01T00:00:00.000Z',
    lastSeenAt: '2026-01-01T00:00:00.000Z',
    missingSince: null,
    files: [],
    tags: [],
    hasNotes: false,
  });

  it('gives each card the thumbnail of its own model', () => {
    const { container } = render(
      <ModelGrid
        models={[model(1, 'aaa'), model(2, 'bbb')]}
        thumbnailUrl={(m) => `/thumbs/${m.hash}`}
        retryKey={0}
      />,
    );

    const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(sources).toEqual(['/thumbs/aaa', '/thumbs/bbb']);
    expect(screen.getByText('aaa.stl')).toBeTruthy();
  });

  it('shows the cube only on the card whose picture is missing', () => {
    const { container } = render(
      <ModelGrid
        models={[model(1, 'aaa'), model(2, 'bbb')]}
        thumbnailUrl={(m) => `/thumbs/${m.hash}`}
        retryKey={0}
      />,
    );

    fireEvent.error(container.querySelectorAll('img')[1] as HTMLImageElement);

    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelectorAll('.thumb svg')).toHaveLength(1);
  });
});
