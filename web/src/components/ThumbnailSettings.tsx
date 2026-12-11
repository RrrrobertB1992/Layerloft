import { useState } from 'react';
import {
  detailLabel,
  isSizeId,
  loadDetailSize,
  saveDetailSize,
  SIZE_IDS,
  type SizeId,
} from '../thumbnailSizes';

/** The thumbnail settings. They are saved in this browser, and nowhere else. */
export function ThumbnailSettings() {
  const [size, setSize] = useState<SizeId>(loadDetailSize);

  return (
    <>
      <h3>Thumbnails</h3>
      <label className="field-inline">
        Size on a model’s page
        <select
          value={size}
          onChange={(event) => {
            if (isSizeId(event.target.value)) {
              setSize(event.target.value);
              saveDetailSize(event.target.value);
            }
          }}
        >
          {SIZE_IDS.map((id) => (
            <option key={id} value={id}>
              {detailLabel(id)}
            </option>
          ))}
        </select>
      </label>
      <p className="settings-help">
        This sets the picture at the top of a model’s page, and the pictures next to the pieces of a
        zip, which are a bit smaller. The size of the thumbnails in the library is set with the
        slider above the library. These settings are saved in this browser only.
      </p>
    </>
  );
}
