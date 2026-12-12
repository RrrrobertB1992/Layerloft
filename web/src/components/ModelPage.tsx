import {
  isGcodeName,
  type FileInfoResponse,
  type GcodeInfoResponse,
  type Model,
  type ModelFile,
  type ModelPart,
  type ProjectPicture,
  type Tag,
} from '@layerloft/shared';
import { loadPictureSize, loadPieceSize, PICTURE_REM, PIECE_REM } from '../thumbnailSizes';
import { lazy, Suspense, useState, type CSSProperties } from 'react';
import { fileTypeLabel, formatBytes, formatShortDate, parentFolder } from '../format';
import { missingLabel } from './modelLabels';
import { SampleBadge } from './SampleBadge';
import { NotesEditor, type NotesEditing } from './NotesEditor';
import { GcodeInfoSection } from './GcodeInfo';
import { ProjectInfo } from './ProjectInfo';
import { TagEditor } from './TagEditor';
import { TagList } from './TagList';
import { Thumbnail } from './Thumbnail';
import { viewableFormat } from '../viewer/formats';
import type { ViewerSource } from './ModelViewer';
import { loadPreviewSettings } from '../viewer/settings';

// three.js is big, so it is only downloaded when a preview is shown.
const ModelViewer = lazy(() => import('./ModelViewer'));

/** A zip with more pieces than this is not shown all at once. */
const MAX_PLATE_PIECES = 50;

function BackLink({ href }: { href: string }) {
  return (
    <a className="back-link" href={href}>
      ← Library
    </a>
  );
}

/** Something the viewer can show: a whole file, one piece of a zip, or all the pieces of a zip. */
interface PreviewItem {
  /** `f<id>` for a file, `p<id>` for a piece of a zip, `z<id>` for all the pieces of a zip. */
  key: string;
  name: string;
  /** True for all the pieces of a zip together. It is only shown when it is chosen. */
  together?: true;
  /** What has to be loaded for this, added up. */
  size: number;
  /** The picture shown until the 3D view is loaded. */
  thumbnailUrl: string;
  sources: ViewerSource[];
}

/** What the model page needs to let the person change a model's tags. */
export interface TagEditing {
  /** Every tag that exists, offered while typing. */
  known: Tag[];
  onAdd: (name: string) => Promise<void>;
  onRemove: (tag: Tag) => Promise<void>;
}

type Urls = {
  fileUrl: (file: ModelFile) => string;
  partUrl: (file: ModelFile, part: ModelPart) => string;
};

const fileKey = (file: ModelFile) => `f${file.id}`;
const partKey = (part: ModelPart) => `p${part.id}`;
const plateKey = (file: ModelFile) => `z${file.id}`;

/** The files and zip pieces of a model that can be previewed now, in the order of the list. */
function previewItems(
  model: Model,
  urls: Urls,
  thumbnailUrl: string,
  partThumbnailUrl: (part: ModelPart) => string,
): PreviewItem[] {
  const items: PreviewItem[] = [];
  for (const file of model.files) {
    if (file.status !== 'present') {
      continue;
    }
    const format = viewableFormat(file.name);
    if (format !== null) {
      items.push({
        key: fileKey(file),
        name: file.name,
        size: file.size,
        thumbnailUrl,
        sources: [{ name: file.name, url: urls.fileUrl(file), format }],
      });
    }
    const pieces: PreviewItem[] = [];
    for (const part of file.parts) {
      const partFormat = viewableFormat(part.name);
      if (partFormat !== null) {
        pieces.push({
          key: partKey(part),
          name: part.name,
          size: part.size,
          thumbnailUrl: partThumbnailUrl(part),
          sources: [{ name: part.name, url: urls.partUrl(file, part), format: partFormat }],
        });
      }
    }
    if (pieces.length > 1 && pieces.length <= MAX_PLATE_PIECES) {
      // The zip itself shows all of its pieces together, on a plate.
      items.push({
        key: plateKey(file),
        together: true,
        name: `all ${pieces.length} pieces of ${file.name}`,
        size: pieces.reduce((total, piece) => total + piece.size, 0),
        thumbnailUrl,
        sources: pieces.flatMap((piece) => piece.sources),
      });
    }
    items.push(...pieces);
  }
  return items;
}

function FileRows({
  model,
  file,
  selectedKey,
  viewableKeys,
  onView,
  partThumbnailUrl,
  retryKey,
}: {
  model: Model;
  file: ModelFile;
  selectedKey: string | undefined;
  viewableKeys: ReadonlySet<string>;
  onView: (key: string) => void;
  partThumbnailUrl: (part: ModelPart) => string;
  retryKey: number;
}) {
  const missing = file.status === 'missing';
  // A file shows itself; a zip with several pieces shows all of them together.
  const ownKey = [fileKey(file), plateKey(file)].find((key) => viewableKeys.has(key));
  return (
    <>
      <tr className={missing ? 'row-missing' : undefined}>
        <th scope="row" className="cell-name" title={file.path}>
          {ownKey !== undefined ? (
            <button
              type="button"
              className="file-link"
              aria-pressed={selectedKey === ownKey}
              onClick={() => onView(ownKey)}
            >
              {file.name}
            </button>
          ) : (
            file.name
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
            <span className="part-thumb" aria-hidden="true">
              <Thumbnail url={partThumbnailUrl(part)} retryKey={retryKey} />
            </span>
            {viewableKeys.has(partKey(part)) ? (
              <button
                type="button"
                className="file-link"
                aria-pressed={selectedKey === partKey(part)}
                onClick={() => onView(partKey(part))}
              >
                {part.name}
              </button>
            ) : (
              part.name
            )}
          </th>
          <td>{fileTypeLabel(part.name)}</td>
          <td>{formatBytes(part.size)}</td>
        </tr>
      ))}
    </>
  );
}

/**
 * The 3D preview of a model, or the reason there isn't one. Nothing is
 * downloaded until the person asks: the thumbnail shows first, with a button
 * that loads the 3D view. That keeps mobile data safe, so only people who
 * turned on automatic loading get the view without a click, and files over
 * the size limit always wait for the button.
 */
function Preview({
  hasFiles,
  onlyGcode,
  selected,
  retryKey,
}: {
  hasFiles: boolean;
  onlyGcode: boolean;
  selected: PreviewItem | undefined;
  retryKey: number;
}) {
  const [settings] = useState(loadPreviewSettings);
  // Items whose 3D view the person asked for. It stays loaded if they come back to it.
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());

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
        {!hasFiles
          ? 'There is no file to preview.'
          : onlyGcode
            ? 'G-code can’t be shown in 3D. A picture the slicer saved in the file is used as its thumbnail.'
            : 'There’s nothing to preview yet. STL, OBJ, and 3MF files that are present, also inside a zip, can be previewed.'}
      </p>
    );
  }

  const big = selected.size > settings.maxSizeMb * 1024 * 1024;
  if (loaded.has(selected.key) || (settings.autoLoad && !big)) {
    return (
      <Suspense fallback={<p className="preview-note">Loading the preview…</p>}>
        <ModelViewer key={selected.key} sources={selected.sources} label={selected.name} />
      </Suspense>
    );
  }

  return (
    <div className="preview-gate">
      <div className="preview-gate-stage">
        <Thumbnail key={selected.key} url={selected.thumbnailUrl} retryKey={retryKey} />
      </div>
      <div className="preview-gate-bar">
        <p className="preview-gate-label">{selected.name}</p>
        <button type="button" onClick={() => setLoaded(new Set([...loaded, selected.key]))}>
          Load 3D preview
        </button>
      </div>
      <p className="preview-gate-note">
        {formatBytes(selected.size)} will be downloaded.
        {big && (
          <>
            {' '}
            <strong>This one is big</strong>, over your limit of {settings.maxSizeMb} MB, and can
            take a while to load. <a href="#/settings">Change the limit</a>
          </>
        )}
      </p>
    </div>
  );
}

/**
 * The detail page of one model. `model` is undefined if it is not in the
 * library. `fileUrl` and `partUrl` say where the bytes of a file, and of a
 * piece of a zip, can be loaded from.
 */
export function ModelPage({
  model,
  fileUrl,
  partUrl,
  thumbnailUrl,
  partThumbnailUrl,
  tagEditing,
  notesEditing,
  loadFileInfo,
  pictureUrl,
  loadPartInfo,
  partPictureUrl,
  loadGcodeInfo,
  copies,
  retryKey = 0,
  libraryHref = '#/',
}: {
  model: Model | undefined;
  fileUrl: Urls['fileUrl'];
  partUrl: Urls['partUrl'];
  thumbnailUrl: (model: Model) => string;
  /** Where the thumbnail of a piece of a zip is. */
  partThumbnailUrl: (part: ModelPart) => string;
  /** Set where tags can be changed (not for samples and not in the demo). Otherwise they are only shown. */
  tagEditing?: TagEditing | undefined;
  /** Set where notes can be changed, like `tagEditing`. */
  notesEditing?: NotesEditing | undefined;
  /** Set to show what 3MF files say about themselves. Without it the section is left out. */
  loadFileInfo?: ((file: ModelFile) => Promise<FileInfoResponse>) | undefined;
  /** Where one project picture of a 3MF is loaded from. Used with `loadFileInfo`. */
  pictureUrl?: ((file: ModelFile, picture: ProjectPicture) => string) | undefined;
  /** Like `loadFileInfo`, for the 3MF files inside zips. */
  loadPartInfo?: ((part: ModelPart) => Promise<FileInfoResponse>) | undefined;
  /** Where one project picture of a 3MF inside a zip is loaded from. Used with `loadPartInfo`. */
  partPictureUrl?: ((part: ModelPart, picture: ProjectPicture) => string) | undefined;
  /** Set to show what the slicer wrote in G-code files. Without it the section is left out. */
  loadGcodeInfo?: ((file: ModelFile) => Promise<GcodeInfoResponse>) | undefined;
  /** The other models that hold an identical file, if there are any. */
  copies?: Model[] | undefined;
  /** Changes when the library changed, so a thumbnail that was not there yet is tried again. */
  retryKey?: number;
  /** Where the Library link goes: the library with the search and tab it had. */
  libraryHref?: string;
}) {
  if (model === undefined) {
    return (
      <section className="detail">
        <BackLink href={libraryHref} />
        <p className="notice notice-info">This model isn’t in your library.</p>
      </section>
    );
  }
  return (
    <ModelDetail
      model={model}
      urls={{ fileUrl, partUrl }}
      thumbnailUrl={thumbnailUrl(model)}
      partThumbnailUrl={partThumbnailUrl}
      tagEditing={tagEditing}
      notesEditing={notesEditing}
      loadFileInfo={loadFileInfo}
      pictureUrl={pictureUrl}
      loadPartInfo={loadPartInfo}
      partPictureUrl={partPictureUrl}
      loadGcodeInfo={loadGcodeInfo}
      copies={copies}
      retryKey={retryKey}
      libraryHref={libraryHref}
    />
  );
}

function ModelDetail({
  model,
  urls,
  thumbnailUrl,
  partThumbnailUrl,
  tagEditing,
  notesEditing,
  loadFileInfo,
  pictureUrl,
  loadPartInfo,
  partPictureUrl,
  loadGcodeInfo,
  copies,
  retryKey,
  libraryHref,
}: {
  model: Model;
  urls: Urls;
  thumbnailUrl: string;
  partThumbnailUrl: (part: ModelPart) => string;
  tagEditing: TagEditing | undefined;
  notesEditing: NotesEditing | undefined;
  loadFileInfo: ((file: ModelFile) => Promise<FileInfoResponse>) | undefined;
  pictureUrl: ((file: ModelFile, picture: ProjectPicture) => string) | undefined;
  loadPartInfo: ((part: ModelPart) => Promise<FileInfoResponse>) | undefined;
  partPictureUrl: ((part: ModelPart, picture: ProjectPicture) => string) | undefined;
  loadGcodeInfo: ((file: ModelFile) => Promise<GcodeInfoResponse>) | undefined;
  copies: Model[] | undefined;
  retryKey: number;
  libraryHref: string;
}) {
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  // The size is chosen in Settings, so it is read when the page opens.
  const [sizes] = useState(() => ({
    picture: PICTURE_REM[loadPictureSize()],
    piece: PIECE_REM[loadPieceSize()],
  }));
  const items = previewItems(model, urls, thumbnailUrl, partThumbnailUrl);
  const viewableKeys = new Set(items.map((item) => item.key));
  // Until something is chosen, the first file or piece is shown, not all the pieces together.
  const selected =
    items.find((item) => item.key === chosenKey) ?? items.find((item) => item.together !== true);

  const missing = missingLabel(model);
  const isSample = model.source === 'sample';
  const partCount = model.files.reduce((count, file) => count + file.parts.length, 0);
  const totalSize = model.files.reduce((total, file) => total + file.size, 0);

  return (
    <section
      className="detail"
      style={
        {
          '--detail-picture': `${sizes.picture}rem`,
          '--detail-piece': `${sizes.piece}rem`,
        } as CSSProperties
      }
    >
      <BackLink href={libraryHref} />

      <div className="detail-head">
        <div
          className={missing === null ? 'detail-thumb' : 'detail-thumb detail-thumb-missing'}
          aria-hidden="true"
        >
          <Thumbnail url={thumbnailUrl} crossedOut={missing !== null} retryKey={retryKey} />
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

      {copies !== undefined && copies.length > 0 && (
        <>
          <h3>Identical copies</h3>
          <p className="settings-help">
            {copies.length === 1 ? 'Another model holds' : `${copies.length} other models hold`} a
            file with exactly the same content.
          </p>
          <ul className="copy-list" aria-label="Models with an identical file">
            {copies.map((copy) => (
              <li key={copy.id}>
                <a href={`#/model/${copy.id}`}>{copy.name}</a>
                <span className="copy-folder" title={parentFolder(copy.path)}>
                  {parentFolder(copy.path)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {tagEditing !== undefined ? (
        <>
          <h3>Tags</h3>
          <TagEditor
            tags={model.tags}
            known={tagEditing.known}
            onAdd={tagEditing.onAdd}
            onRemove={tagEditing.onRemove}
          />
        </>
      ) : (
        model.tags.length > 0 && (
          <>
            <h3>Tags</h3>
            <TagList tags={model.tags} />
          </>
        )
      )}

      {notesEditing !== undefined && (
        <>
          <h3>Notes</h3>
          <NotesEditor key={model.id} modelId={model.id} notes={notesEditing} />
        </>
      )}

      {loadFileInfo !== undefined && pictureUrl !== undefined && (
        <ProjectInfo
          files={model.files}
          loadFileInfo={loadFileInfo}
          pictureUrl={pictureUrl}
          loadPartInfo={loadPartInfo}
          partPictureUrl={partPictureUrl}
          retryKey={retryKey}
        />
      )}

      {loadGcodeInfo !== undefined && (
        <GcodeInfoSection files={model.files} loadGcodeInfo={loadGcodeInfo} retryKey={retryKey} />
      )}

      <h3>Preview</h3>
      <Preview
        hasFiles={model.files.length > 0}
        onlyGcode={model.files.length > 0 && model.files.every((f) => isGcodeName(f.name))}
        selected={selected}
        retryKey={retryKey}
      />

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
                selectedKey={selected?.key}
                viewableKeys={viewableKeys}
                onView={setChosenKey}
                partThumbnailUrl={partThumbnailUrl}
                retryKey={retryKey}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
