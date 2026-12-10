import { useState } from 'react';
import { CubeIcon } from './CubeIcon';

/**
 * The picture of a model, or the cube icon if there is none yet. A picture
 * that failed to load is tried again when `retryKey` changes, which is when
 * the library changed, since the server draws thumbnails after a scan.
 */
export function Thumbnail({
  url,
  crossedOut = false,
  retryKey = 0,
}: {
  url: string;
  crossedOut?: boolean;
  retryKey?: number;
}) {
  const [failedAt, setFailedAt] = useState<number | null>(null);
  if (failedAt === retryKey) {
    return <CubeIcon crossedOut={crossedOut} />;
  }
  return (
    <img
      className={crossedOut ? 'thumb-image thumb-image-missing' : 'thumb-image'}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailedAt(retryKey)}
    />
  );
}
