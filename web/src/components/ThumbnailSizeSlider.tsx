import { gridLabel, SIZE_IDS, type SizeId } from '../thumbnailSizes';

/** Chooses how big the thumbnails of the library grid are, in steps. */
export function ThumbnailSizeSlider({
  size,
  onChange,
}: {
  size: SizeId;
  onChange: (size: SizeId) => void;
}) {
  return (
    <div className="size-slider">
      <label htmlFor="thumbnail-size">Thumbnail size</label>
      <input
        id="thumbnail-size"
        type="range"
        min={0}
        max={SIZE_IDS.length - 1}
        step={1}
        value={SIZE_IDS.indexOf(size)}
        aria-valuetext={gridLabel(size)}
        onChange={(event) => {
          const next = SIZE_IDS[Number(event.target.value)];
          if (next !== undefined) {
            onChange(next);
          }
        }}
      />
      <span className="size-slider-value" aria-hidden="true">
        {gridLabel(size)}
      </span>
    </div>
  );
}
