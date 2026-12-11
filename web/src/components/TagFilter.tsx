import type { TagSummary } from '@layerloft/shared';

/**
 * The tags to filter the library by. Select one or more: only models that
 * have every selected tag are shown. "Untagged" comes first and shows the
 * models that have no tag yet.
 */
export function TagFilter({
  tags,
  selected,
  untaggedCount,
  untaggedSelected,
  onToggle,
  onToggleUntagged,
  onClear,
}: {
  tags: TagSummary[];
  selected: number[];
  /** How many models have no tag yet. */
  untaggedCount: number;
  /** Showing only the models with no tag. It can't be combined with a tag. */
  untaggedSelected: boolean;
  onToggle: (id: number) => void;
  onToggleUntagged: () => void;
  onClear: () => void;
}) {
  return (
    <div className="tag-filter" role="group" aria-label="Filter by tag">
      <span className="tag-filter-label">Tags</span>
      <button
        type="button"
        className="tag-toggle"
        aria-pressed={untaggedSelected}
        onClick={onToggleUntagged}
      >
        Untagged <span className="count">{untaggedCount}</span>
      </button>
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
      {(selected.length > 0 || untaggedSelected) && (
        <button type="button" className="tag-clear" onClick={onClear}>
          Clear tags
        </button>
      )}
    </div>
  );
}
