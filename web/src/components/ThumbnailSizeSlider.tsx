import { SIZE_IDS, SIZE_LABELS, type SizeId } from '../thumbnailSizes';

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
        aria-valuetext={SIZE_LABELS[size]}
        onChange={(event) => {
          const next = SIZE_IDS[Number(event.target.value)];
          if (next !== undefined) {
            onChange(next);
          }
        }}
      />
      <span className="size-slider-value" aria-hidden="true">
        {SIZE_LABELS[size]}
      </span>
    </div>
  );
}
