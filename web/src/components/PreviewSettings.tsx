import { useState } from 'react';
import {
  loadPreviewSettings,
  MAX_PREVIEW_SIZE_MB,
  MIN_PREVIEW_SIZE_MB,
  savePreviewSettings,
  validMaxSizeMb,
  type PreviewSettings as Settings,
} from '../viewer/settings';

/** The 3D preview settings. They are saved in this browser, and nowhere else. */
export function PreviewSettings() {
  const [settings, setSettings] = useState<Settings>(loadPreviewSettings);
  const [sizeText, setSizeText] = useState(String(settings.maxSizeMb));
  const sizeValid = validMaxSizeMb(Number(sizeText)) !== null && sizeText.trim() !== '';

  function change(next: Settings) {
    setSettings(next);
    savePreviewSettings(next);
  }

  return (
    <>
      <h3>3D previews</h3>
      <label className="switch">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => change({ ...settings, enabled: event.target.checked })}
        />
        Show 3D previews
      </label>
      <label className="field-inline">
        Ask before loading files over
        <input
          type="number"
          inputMode="numeric"
          min={MIN_PREVIEW_SIZE_MB}
          max={MAX_PREVIEW_SIZE_MB}
          value={sizeText}
          aria-invalid={!sizeValid}
          aria-describedby={sizeValid ? undefined : 'preview-size-error'}
          onChange={(event) => {
            setSizeText(event.target.value);
            const size =
              event.target.value.trim() === '' ? null : validMaxSizeMb(Number(event.target.value));
            if (size !== null) {
              change({ ...settings, maxSizeMb: size });
            }
          }}
        />
        MB
      </label>
      {!sizeValid && (
        <p id="preview-size-error" className="settings-error" role="alert">
          Enter a size from {MIN_PREVIEW_SIZE_MB} to {MAX_PREVIEW_SIZE_MB} MB.
        </p>
      )}
      <p className="settings-help">
        A large model can make the page slow, so files over this size ask before they load. These
        settings are saved in this browser only.
      </p>
    </>
  );
}
