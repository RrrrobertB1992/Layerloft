import {
  MAX_THUMBNAIL_MAX_MB,
  MIN_THUMBNAIL_MAX_MB,
  validThumbnailMaxMb,
  type ServerSettings,
} from '@layerloft/shared';
import { useEffect, useState } from 'react';
import type { LibraryApi } from '../api';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The biggest model that gets a drawn thumbnail. The server keeps it, because
 * the server draws the thumbnails. It is saved when the field loses focus or
 * Enter is pressed, so typing 200 does not save 2 and 20 on the way.
 */
export function ThumbnailLimit({ api }: { api: Pick<LibraryApi, 'getSettings' | 'saveSettings'> }) {
  const [saved, setSaved] = useState<ServerSettings | null>(null);
  const [text, setText] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.getSettings().then(
      (settings) => {
        if (current) {
          setSaved(settings);
          setText(String(settings.thumbnailMaxMb));
        }
      },
      (error: unknown) => {
        if (current) setLoadError(errorMessage(error));
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  const value = text.trim() === '' ? null : validThumbnailMaxMb(Number(text));
  const valid = value !== null;

  async function save() {
    if (saved === null || value === null || value === saved.thumbnailMaxMb) {
      return;
    }
    const raised = value > saved.thumbnailMaxMb;
    setSaveError(null);
    setNote(null);
    try {
      const next = await api.saveSettings({ ...saved, thumbnailMaxMb: value });
      setSaved(next);
      setText(String(next.thumbnailMaxMb));
      setNote(
        raised
          ? 'Saved. Models up to the new limit are getting thumbnails now.'
          : 'Saved. Thumbnails that are already there stay.',
      );
    } catch (error) {
      setSaveError(`The limit was not saved. ${errorMessage(error)}`);
    }
  }

  if (loadError !== null) {
    return (
      <p className="settings-error" role="alert">
        Can’t load the thumbnail size limit. {loadError}
      </p>
    );
  }
  if (saved === null) {
    return null;
  }
  return (
    <>
      <label className="field-inline">
        Draw thumbnails for models up to
        <input
          type="number"
          inputMode="numeric"
          min={MIN_THUMBNAIL_MAX_MB}
          max={MAX_THUMBNAIL_MAX_MB}
          step={1}
          value={text}
          aria-invalid={!valid}
          aria-describedby={valid ? 'thumbnail-limit-help' : 'thumbnail-limit-error'}
          onChange={(event) => {
            setText(event.target.value);
            setNote(null);
          }}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void save();
            }
          }}
        />
        MB
      </label>
      {!valid && (
        <p id="thumbnail-limit-error" className="settings-error" role="alert">
          Enter a whole number from {MIN_THUMBNAIL_MAX_MB} to {MAX_THUMBNAIL_MAX_MB}.
        </p>
      )}
      {saveError !== null && (
        <p className="settings-error" role="alert">
          {saveError}
        </p>
      )}
      {note !== null && (
        <p className="settings-help" role="status">
          {note}
        </p>
      )}
      <p id="thumbnail-limit-help" className="settings-help">
        A bigger model keeps the cube, unless it has a picture of its own, like a 3MF preview. A
        higher limit draws the models that were skipped. A lower one keeps the thumbnails that are
        already there. This limit is kept by the server, for every browser.
      </p>
    </>
  );
}
