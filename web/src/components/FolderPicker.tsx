import type { BrowseResponse, Folder } from '@layerloft/shared';
import { useEffect, useState, type FormEvent } from 'react';
import type { LibraryApi } from '../api';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function childPath(parent: string, name: string): string {
  const separator = parent.includes('\\') && !parent.includes('/') ? '\\' : '/';
  return parent.endsWith(separator) ? `${parent}${name}` : `${parent}${separator}${name}`;
}

/** Pick a folder on the server, by browsing or typing its path, and start watching it. */
export function FolderPicker({
  api,
  onAdded,
  onCancel,
}: {
  api: LibraryApi;
  onAdded: (folder: Folder) => void;
  onCancel: () => void;
}) {
  const [listing, setListing] = useState<BrowseResponse | null>(null);
  const [path, setPath] = useState('');
  const [recursive, setRecursive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  async function open(target?: string) {
    try {
      const result = await api.browse(target);
      setListing(result);
      setPath(result.path);
      setError(null);
    } catch (problem) {
      setError(
        target === undefined
          ? `Couldn’t list the folders on the server. ${errorMessage(problem)}`
          : `That folder doesn’t exist or can’t be read. Check the path and try again.`,
      );
    }
  }

  useEffect(() => {
    let cancelled = false;
    api.browse().then(
      (result) => {
        if (!cancelled) {
          setListing(result);
          setPath(result.path);
        }
      },
      (problem: unknown) => {
        if (!cancelled) {
          setError(`Couldn’t list the folders on the server. ${errorMessage(problem)}`);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  function go(event: FormEvent) {
    event.preventDefault();
    void open(path.trim());
  }

  async function add() {
    setAdding(true);
    setError(null);
    try {
      onAdded(await api.addFolder(path.trim(), recursive));
    } catch (problem) {
      setError(`Couldn’t add this folder. ${errorMessage(problem)}`);
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="picker" role="group" aria-label="Choose a folder">
      <h3>Choose a folder</h3>
      <form className="picker-path" onSubmit={go}>
        <input
          type="text"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          aria-label="Folder path"
          spellCheck={false}
        />
        <button type="submit">Open</button>
        <button
          type="button"
          onClick={() => listing?.parent != null && void open(listing.parent)}
          disabled={listing?.parent == null}
        >
          Up
        </button>
      </form>

      {listing !== null && (
        <ul className="picker-list" aria-label="Folders">
          {listing.folders.length === 0 ? (
            <li className="picker-empty">No folders in here.</li>
          ) : (
            listing.folders.map((name) => (
              <li key={name}>
                <button type="button" onClick={() => void open(childPath(listing.path, name))}>
                  {name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}

      <label className="switch picker-option">
        <input
          type="checkbox"
          checked={recursive}
          onChange={(event) => setRecursive(event.target.checked)}
        />
        Include subfolders
      </label>

      {error !== null && (
        <p className="picker-error" role="alert">
          {error}
        </p>
      )}

      <div className="picker-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={() => void add()} disabled={adding}>
          {adding ? 'Adding…' : 'Add folder'}
        </button>
      </div>
    </div>
  );
}
