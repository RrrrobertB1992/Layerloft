import { useState } from 'react';
import {
  loadPictureSettings,
  MAX_PICTURE_COUNT,
  MAX_PICTURE_SIZE_MB,
  MIN_PICTURE_COUNT,
  MIN_PICTURE_SIZE_MB,
  savePictureSettings,
  validPictureCount,
  validPictureSizeMb,
  type PictureSettings as Settings,
} from '../projectPictures';

/** How many project pictures of a 3MF show on a model's page, and how big each may be. Saved in this browser only. */
export function PictureSettings() {
  const [settings, setSettings] = useState<Settings>(loadPictureSettings);
  const [countText, setCountText] = useState(String(settings.maxCount));
  const [sizeText, setSizeText] = useState(String(settings.maxSizeMb));
  const countValid = countText.trim() !== '' && validPictureCount(Number(countText)) !== null;
  const sizeValid = sizeText.trim() !== '' && validPictureSizeMb(Number(sizeText)) !== null;

  function change(next: Settings) {
    setSettings(next);
    savePictureSettings(next);
  }

  return (
    <>
      <h3>Project pictures</h3>
      <label className="field-inline">
        Show up to
        <input
          type="number"
          inputMode="numeric"
          min={MIN_PICTURE_COUNT}
          max={MAX_PICTURE_COUNT}
          value={countText}
          aria-invalid={!countValid}
          aria-describedby={countValid ? undefined : 'picture-count-error'}
          onChange={(event) => {
            setCountText(event.target.value);
            const count =
              event.target.value.trim() === ''
                ? null
                : validPictureCount(Number(event.target.value));
            if (count !== null) {
              change({ ...settings, maxCount: count });
            }
          }}
        />
        pictures
      </label>
      {!countValid && (
        <p id="picture-count-error" className="settings-error" role="alert">
          Enter a whole number from {MIN_PICTURE_COUNT} to {MAX_PICTURE_COUNT}.
        </p>
      )}
      <label className="field-inline">
        Skip pictures over
        <input
          type="number"
          inputMode="decimal"
          min={MIN_PICTURE_SIZE_MB}
          max={MAX_PICTURE_SIZE_MB}
          value={sizeText}
          aria-invalid={!sizeValid}
          aria-describedby={sizeValid ? undefined : 'picture-size-error'}
          onChange={(event) => {
            setSizeText(event.target.value);
            const size =
              event.target.value.trim() === ''
                ? null
                : validPictureSizeMb(Number(event.target.value));
            if (size !== null) {
              change({ ...settings, maxSizeMb: size });
            }
          }}
        />
        MB
      </label>
      {!sizeValid && (
        <p id="picture-size-error" className="settings-error" role="alert">
          Enter a size from {MIN_PICTURE_SIZE_MB} to {MAX_PICTURE_SIZE_MB} MB.
        </p>
      )}
      <p className="settings-help">
        These are the pictures stored inside a 3MF project, such as the ones added in OrcaSlicer or
        Bambu Studio, not the previews that a slicer draws itself. Only the first pictures that fit
        these limits are shown, so a page never loads many large pictures at once. These settings
        are saved in this browser only.
      </p>
    </>
  );
}
