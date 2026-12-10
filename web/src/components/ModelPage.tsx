import type { Model, ModelFile } from '@layerloft/shared';
import { lazy, Suspense, useState } from 'react';
import { fileTypeLabel, formatBytes, formatShortDate, parentFolder } from '../format';
import { CubeIcon } from './CubeIcon';
import { missingLabel } from './modelLabels';
import { SampleBadge } from './SampleBadge';
import { viewableFormat } from '../viewer/formats';
import { loadPreviewSettings } from '../viewer/settings';

// three.js is big, so it is only downloaded when a preview is shown.
const ModelViewer = lazy(() => import('./ModelViewer'));

function BackLink() {
  return (
    <a className="back-link" href="#/">
      ← Library
    </a>
  );
}

function FileRows({
  model,
  file,
  viewing,
  onView,
}: {
  model: Model;
  file: ModelFile;
  viewing: boolean;
  onView: (() => void) | undefined;
}) {
  const missing = file.status === 'missing';
  return (
    <>
      <tr className={missing ? 'row-missing' : undefined}>
        <th scope="row" className="cell-name" title={file.path}>
          {onView === undefined ? (
            file.name
          ) : (
            <button type="button" className="file-link" aria-pressed={viewing} onClick={onView}>
              {file.name}
            </button>
          )}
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

/** The 3D preview of a model, or the reason there isn't one. */
function Preview({
  files,
  selected,
  fileUrl,
}: {
  files: ModelFile[];
  selected: ModelFile | undefined;
  fileUrl: (file: ModelFile) => string;
}) {
  const [settings] = useState(loadPreviewSettings);
  // Files that the person chose to load although they are over the size limit.
  const [allowed, setAllowed] = useState<ReadonlySet<number>>(new Set());

  if (!settings.enabled) {
    return (
      <p className="notice notice-info">
        3D previews are turned off. You can turn them on in <a href="#/settings">Settings</a>.
      </p>
    );
  }
  if (selected === undefined) {
    return (
      <p className="preview-note">
        {files.length === 0
          ? 'There is no file to preview.'
          : 'There’s nothing to preview yet. STL, OBJ, and 3MF files that are present can be previewed.'}
      </p>
    );
  }

  const format = viewableFormat(selected.name);
  const limit = settings.maxSizeMb * 1024 * 1024;
  if (format === null) {
    return null;
  }
  if (selected.size > limit && !allowed.has(selected.id)) {
    return (
      <div className="notice notice-info">
        <p>
          {selected.name} is {formatBytes(selected.size)}, over your preview limit of{' '}
          {settings.maxSizeMb} MB. A large file can take a while to load.
        </p>
        <button type="button" onClick={() => setAllowed(new Set([...allowed, selected.id]))}>
          View anyway
        </button>{' '}
        <a href="#/settings">Change the limit</a>
      </div>
    );
  }

  return (
    <Suspense fallback={<p className="preview-note">Loading the preview…</p>}>
      <ModelViewer
        key={selected.id}
        url={fileUrl(selected)}
        format={format}
        label={selected.name}
      />
    </Suspense>
  );
}

/**
 * The detail page of one model. `model` is undefined if it is not in the
 * library. `fileUrl` says where the bytes of a file can be loaded from.
 */
export function ModelPage({
  model,
  fileUrl,
}: {
  model: Model | undefined;
  fileUrl: (file: ModelFile) => string;
}) {
  if (model === undefined) {
    return (
      <section className="detail">
        <BackLink />
        <p className="notice notice-info">This model isn’t in your library.</p>
      </section>
    );
  }
  return <ModelDetail model={model} fileUrl={fileUrl} />;
}

function ModelDetail({ model, fileUrl }: { model: Model; fileUrl: (file: ModelFile) => string }) {
  const [chosenId, setChosenId] = useState<number | null>(null);
  const viewable = model.files.filter(
    (file) => file.status === 'present' && viewableFormat(file.name) !== null,
  );
  const selected = viewable.find((file) => file.id === chosenId) ?? viewable[0];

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

      <h3>Preview</h3>
      <Preview files={model.files} selected={selected} fileUrl={fileUrl} />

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
              <FileRows
                key={file.id}
                model={model}
                file={file}
                viewing={selected?.id === file.id}
                onView={
                  viewable.some((candidate) => candidate.id === file.id)
                    ? () => setChosenId(file.id)
                    : undefined
                }
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
