import type { Tag } from '@layerloft/shared';

/** The tags of a model as small labels. Shows nothing if there are none. */
export function TagList({ tags }: { tags: Tag[] }) {
  if (tags.length === 0) {
    return null;
  }
  return (
    <ul className="tag-list" aria-label="Tags">
      {tags.map((tag) => (
        <li key={tag.id} className="tag">
          {tag.name}
        </li>
      ))}
    </ul>
  );
}
