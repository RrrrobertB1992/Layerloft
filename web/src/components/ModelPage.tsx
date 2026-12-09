import type { Model, ModelFile } from '@layerloft/shared';
import { fileTypeLabel, formatBytes, formatShortDate, parentFolder } from '../format';
import { CubeIcon } from './CubeIcon';
import { missingLabel } from './modelLabels';
import { SampleBadge } from './SampleBadge';

function BackLink() {
  return (
    <a className="back-link" href="#/">
      ← Library
    </a>
  );
}

function FileRows({ model, file }: { model: Model; file: ModelFile }) {
  const missing = file.status === 'missing';
  return (
    <>
      <tr className={missing ? 'row-missing' : undefined}>
        <th scope="row" className="cell-name" title={file.path}>
          {file.name}
          {missing && (
            <span className="file-note cell-missing">
              Missing since {formatShortDate(file.missingSince ?? model.lastSeenAt)}
            </span>
          )}
        </th>
        <td>{fileTypeLabel(file.name)}</td>
        <td>{formatBytes(file.size)}</td>
      </tr>
      {file.parts.map((part) => (
        <tr key={part.id} className="part-row">
          <th scope="row" className="cell-name cell-part" title={part.name}>
            {part.name}
          </th>
          <td>{fileTypeLabel(part.name)}</td>
          <td>{formatBytes(part.size)}</td>
        </tr>
      ))}
    </>
  );
}

/** The detail page of one model. `model` is undefined if it is not in the library. */
export function ModelPage({ model }: { model: Model | undefined }) {
  if (model === undefined) {
    return (
      <section className="detail">
        <BackLink />
        <p className="notice notice-info">This model isn’t in your library.</p>
      </section>
    );
  }

  const missing = missingLabel(model);
  const isSample = model.source === 'sample';
  const partCount = model.files.reduce((count, file) => count + file.parts.length, 0);
  const totalSize = model.files.reduce((total, file) => total + file.size, 0);

  return (
    <section className="detail">
      <BackLink />

      <div className="detail-head">
        <div
          className={missing === null ? 'detail-thumb' : 'detail-thumb detail-thumb-missing'}
          aria-hidden="true"
        >
          <CubeIcon crossedOut={missing !== null} />
          <span className="thumb-type">{fileTypeLabel(model.name)}</span>
        </div>
        <div className="detail-title">
          <h2>
            {model.name}
            {isSample && <SampleBadge />}
          </h2>
          <p className="detail-summary">
            <span className={missing === null ? undefined : 'cell-missing'}>
              {missing ?? 'Present'}
            </span>
            {partCount > 0 && ` · ${partCount} model ${partCount === 1 ? 'file' : 'files'}`}
            {` · ${formatBytes(totalSize)}`}
          </p>
        </div>
      </div>

      {!isSample && (
        <dl className="detail-facts">
          <div>
            <dt>Folder</dt>
            <dd title={parentFolder(model.path)}>{parentFolder(model.path)}</dd>
          </div>
          <div>
            <dt>First seen</dt>
            <dd>{formatShortDate(model.firstSeenAt)}</dd>
          </div>
          <div>
            <dt>Last seen</dt>
            <dd>{formatShortDate(model.lastSeenAt)}</dd>
          </div>
        </dl>
      )}

      <h3>Files</h3>
      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Files in {model.name}</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Type</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {model.files.map((file) => (
              <FileRows key={file.id} model={model} file={file} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
