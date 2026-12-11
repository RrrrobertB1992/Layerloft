import type { Model } from '@layerloft/shared';
import type { CSSProperties } from 'react';
import { DEFAULT_GRID_SIZE, GRID_COLUMNS, type SizeId } from '../thumbnailSizes';
import { fileTypeLabel, folderName, formatBytes, parentFolder } from '../format';
import { missingLabel } from './modelLabels';
import { NoteIcon } from './NoteIcon';
import { SearchReason } from './SearchReason';
import { SampleBadge } from './SampleBadge';
import { TagList } from './TagList';
import { Thumbnail } from './Thumbnail';

export function ModelGrid({
  models,
  thumbnailUrl,
  retryKey,
  size = DEFAULT_GRID_SIZE,
  reasons,
}: {
  models: Model[];
  thumbnailUrl: (model: Model) => string;
  /** Changes when the library changed, so thumbnails that were not there yet are tried again. */
  retryKey: number;
  /** How many cards are in a row. */
  size?: SizeId;
  /** For a search: the files inside zips that made a model match. */
  reasons?: Map<number, string[]> | undefined;
}) {
  return (
    <ul className="grid" style={{ '--grid-columns': GRID_COLUMNS[size] } as CSSProperties}>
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
                {model.hasNotes && <NoteIcon />}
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
              <SearchReason names={reasons?.get(model.id)} />
              <TagList tags={model.tags} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
