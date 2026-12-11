import type { TagSummary } from '@layerloft/shared';

/**
 * The tags to filter the library by. Select one or more: only models that
 * have every selected tag are shown.
 */
export function TagFilter({
  tags,
  selected,
  onToggle,
  onClear,
}: {
  tags: TagSummary[];
  selected: number[];
  onToggle: (id: number) => void;
  onClear: () => void;
}) {
  return (
    <div className="tag-filter" role="group" aria-label="Filter by tag">
      <span className="tag-filter-label">Tags</span>
      {tags.map((tag) => (
        <button
          key={tag.id}
          type="button"
          className="tag-toggle"
          aria-pressed={selected.includes(tag.id)}
          onClick={() => onToggle(tag.id)}
        >
          {tag.name} <span className="count">{tag.modelCount}</span>
        </button>
      ))}
      {selected.length > 0 && (
        <button type="button" className="tag-clear" onClick={onClear}>
          Clear tags
        </button>
      )}
    </div>
  );
}
