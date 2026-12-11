import { MAX_TAG_NAME_LENGTH, type Tag } from '@layerloft/shared';
import { useId, useState, type FormEvent } from 'react';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The tags of one model, with a way to add and remove them. `known` are all
 * the tags that exist, offered while typing. Tags are Layerloft's own data:
 * the model file is never changed.
 */
export function TagEditor({
  tags,
  known,
  onAdd,
  onRemove,
}: {
  tags: Tag[];
  known: Tag[];
  onAdd: (name: string) => Promise<void>;
  onRemove: (tag: Tag) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listId = useId();
  const suggestions = known.filter((tag) => !tags.some((own) => own.id === tag.id));

  async function run(action: () => Promise<void>, failure: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(`${failure} ${errorMessage(caught)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const wanted = name.trim();
    if (wanted === '') {
      return;
    }
    if (await run(() => onAdd(wanted), 'Couldn’t add this tag.')) {
      setName('');
    }
  }

  return (
    <div className="tag-editor">
      {tags.length > 0 && (
        <ul className="tag-list" aria-label="Tags on this model">
          {tags.map((tag) => (
            <li key={tag.id} className="tag">
              {tag.name}
              <button
                type="button"
                className="tag-remove"
                aria-label={`Remove tag ${tag.name}`}
                disabled={busy}
                onClick={() => void run(() => onRemove(tag), 'Couldn’t remove this tag.')}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="tag-add" onSubmit={(event) => void submit(event)}>
        <input
          type="text"
          value={name}
          maxLength={MAX_TAG_NAME_LENGTH}
          list={listId}
          placeholder="Add a tag"
          aria-label="Add a tag"
          onChange={(event) => setName(event.target.value)}
        />
        <datalist id={listId}>
          {suggestions.map((tag) => (
            <option key={tag.id} value={tag.name} />
          ))}
        </datalist>
        <button type="submit" disabled={busy}>
          Add tag
        </button>
      </form>
      {error !== null && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
