import type { Model } from '@layerloft/shared';
import type { CSSProperties } from 'react';
import { DEFAULT_GRID_SIZE, GRID_CARD_REM, type SizeId } from '../thumbnailSizes';
import { fileTypeLabel, folderName, formatBytes, parentFolder } from '../format';
import { missingLabel } from './modelLabels';
import { SampleBadge } from './SampleBadge';
import { Thumbnail } from './Thumbnail';

export function ModelGrid({
  models,
  thumbnailUrl,
  retryKey,
  size = DEFAULT_GRID_SIZE,
}: {
  models: Model[];
  thumbnailUrl: (model: Model) => string;
  /** Changes when the library changed, so thumbnails that were not there yet are tried again. */
  retryKey: number;
  /** How big the cards are. */
  size?: SizeId;
}) {
  return (
    <ul className="grid" style={{ '--grid-card': `${GRID_CARD_REM[size]}rem` } as CSSProperties}>
      {models.map((model) => {
        const missing = missingLabel(model);
        return (
          <li key={model.id} className={missing === null ? 'card' : 'card card-missing'}>
            <div className="thumb" aria-hidden="true">
              <Thumbnail
                url={thumbnailUrl(model)}
                crossedOut={missing !== null}
                retryKey={retryKey}
              />
              <span className="thumb-type">{fileTypeLabel(model.name)}</span>
            </div>
            <div className="card-body">
              <p className="card-name" title={model.name}>
                <a className="card-link" href={`#/model/${model.id}`}>
                  {model.name}
                </a>
              </p>
              <p className={missing === null ? 'card-meta' : 'card-meta card-meta-missing'}>
                {missing ?? formatBytes(model.size)}
              </p>
              {model.source === 'sample' ? (
                <p className="card-folder">
                  <SampleBadge />
                </p>
              ) : (
                <p className="card-folder" title={parentFolder(model.path)}>
                  {folderName(model.path)}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
