import type { FolderSummary } from '@layerloft/shared';
import { useCallback, useEffect, useState } from 'react';
import type { LibraryApi } from '../api';
import { FolderPicker } from './FolderPicker';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function describeFolder(folder: FolderSummary): string {
  const parts = [folder.recursive ? 'Includes subfolders' : 'This folder only'];
  parts.push(plural(folder.modelCount, 'model'));
  if (folder.missingCount > 0) {
    parts.push(`${folder.missingCount} missing`);
  }
  return parts.join(' · ');
}

export function SettingsPage({
  api,
  hasSamples,
  showSamples,
  onShowSamplesChange,
  onLibraryChanged,
}: {
  api: LibraryApi;
  /** Whether Layerloft has sample models to show. */
  hasSamples: boolean;
  showSamples: boolean;
  onShowSamplesChange: (show: boolean) => void;
  /** Called after a folder is added or removed, so the library can reload. */
  onLibraryChanged: () => void;
}) {
  const [folders, setFolders] = useState<FolderSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFolders(await api.listFolders());
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    api.listFolders().then(
      (list) => {
        if (!cancelled) {
          setFolders(list);
          setLoadError(null);
        }
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(errorMessage(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function folderAdded() {
    setPicking(false);
    setNote('Folder added. Select Scan now to find its models.');
    await load();
    onLibraryChanged();
  }

  async function remove(folder: FolderSummary) {
    setRemoveError(null);
    try {
      const { removedModels } = await api.removeFolder(folder.id);
      setConfirmingId(null);
      setNote(
        `Folder removed. ${plural(removedModels, 'model')} removed from Layerloft. No files were deleted.`,
      );
      await load();
      onLibraryChanged();
    } catch (error) {
      setRemoveError(`Couldn’t remove this folder. ${errorMessage(error)}`);
    }
  }

  return (
    <section className="settings" aria-labelledby="settings-title">
      <h2 id="settings-title">Settings</h2>

      <h3>Watched folders</h3>
      <p className="settings-help">
        Layerloft scans these folders for models. Your files are only read, never changed.
      </p>

      {note !== null && (
        <p className="notice notice-info" role="status">
          {note}
        </p>
      )}

      {loadError !== null && (
        <div className="notice notice-error" role="alert">
          <p>Couldn’t load your watched folders. {loadError}</p>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {removeError !== null && (
        <p className="notice notice-error" role="alert">
          {removeError}
        </p>
      )}

      {folders !== null && (
        <ul className="folder-list" aria-label="Watched folders">
          {folders.length === 0 && (
            <li className="folder-empty">No watched folders yet. Add one to start your library.</li>
          )}
          {folders.map((folder) => (
            <li key={folder.id} className="folder-row">
              <div className="folder-info">
                <p className="folder-path">{folder.path}</p>
                <p className="folder-meta">{describeFolder(folder)}</p>
                {confirmingId === folder.id && (
                  <p className="folder-confirm" role="alert">
                    Remove this folder? Its {plural(folder.modelCount, 'model')} will be removed
                    from Layerloft’s library. Your files stay where they are.
                  </p>
                )}
              </div>
              {confirmingId === folder.id ? (
                <div className="folder-actions">
                  <button type="button" onClick={() => setConfirmingId(null)}>
                    Cancel
                  </button>
                  <button type="button" className="danger" onClick={() => void remove(folder)}>
                    Remove folder
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingId(folder.id);
                    setRemoveError(null);
                    setNote(null);
                  }}
                  aria-label={`Remove ${folder.path}`}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!picking && (
        <button
          type="button"
          className="add-folder"
          onClick={() => {
            setPicking(true);
            setNote(null);
          }}
        >
          Add folder
        </button>
      )}
      {picking && (
        <FolderPicker
          api={api}
          onAdded={() => void folderAdded()}
          onCancel={() => setPicking(false)}
        />
      )}

      {hasSamples && (
        <>
          <h3>Sample models</h3>
          <label className="switch">
            <input
              type="checkbox"
              checked={showSamples}
              onChange={(event) => onShowSamplesChange(event.target.checked)}
            />
            Show samples
          </label>
          <p className="settings-help">
            Samples always show while your library is empty. Once your own models appear, they hide
            unless this is on.
          </p>
        </>
      )}
    </section>
  );
}
