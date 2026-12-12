import { DEFAULT_DIRECTION, isSortKey, SORT_KEYS, SORT_LABELS, type Sort } from '../sort';

/** Chooses what the library is sorted by, and which way. */
export function SortControl({ sort, onChange }: { sort: Sort; onChange: (sort: Sort) => void }) {
  const descending = sort.direction === 'desc';
  return (
    <div className="sort-control">
      <label htmlFor="sort-key">Sort by</label>
      <select
        id="sort-key"
        value={sort.key}
        onChange={(event) => {
          const key = event.target.value;
          if (isSortKey(key)) {
            onChange({ key, direction: DEFAULT_DIRECTION[key] });
          }
        }}
      >
        {SORT_KEYS.map((key) => (
          <option key={key} value={key}>
            {SORT_LABELS[key]}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label={
          descending ? 'Descending, select for ascending' : 'Ascending, select for descending'
        }
        title={descending ? 'Descending' : 'Ascending'}
        onClick={() => onChange({ ...sort, direction: descending ? 'asc' : 'desc' })}
      >
        {descending ? '↓' : '↑'}
      </button>
    </div>
  );
}
