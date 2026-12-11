/** The search box above the models. It searches as you type. */
export function SearchBox({
  query,
  onChange,
  shown,
  total,
}: {
  query: string;
  onChange: (query: string) => void;
  /** How many models match, shown while a search is active. */
  shown: number;
  total: number;
}) {
  const searching = query.trim() !== '';
  return (
    <div className="search">
      <input
        type="search"
        className="search-input"
        aria-label="Search models"
        placeholder="Search name, tags, notes…"
        value={query}
        onChange={(event) => onChange(event.target.value)}
      />
      {query !== '' && (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search box"
          onClick={() => onChange('')}
        >
          ×
        </button>
      )}
      {searching && (
        <span className="search-count" role="status">
          {shown} of {total} models
        </span>
      )}
    </div>
  );
}
