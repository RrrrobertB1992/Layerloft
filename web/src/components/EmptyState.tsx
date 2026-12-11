export type EmptyKind = 'library' | 'no-missing' | 'no-present' | 'no-tag-match' | 'no-untagged';

export function EmptyState({ kind }: { kind: EmptyKind }) {
  if (kind === 'library') {
    return (
      <div className="empty">
        <h2>Start your library</h2>
        <p>Layerloft lists the models it finds in your watched folders.</p>
        <p>
          Add a folder in <a href="#/settings">Settings</a>, then select Scan now.
        </p>
      </div>
    );
  }

  if (kind === 'no-missing') {
    return (
      <div className="empty">
        <h2>Nothing is missing</h2>
        <p>Every model in your library was found the last time Layerloft looked.</p>
      </div>
    );
  }

  if (kind === 'no-untagged') {
    return (
      <div className="empty">
        <h2>Every model has a tag</h2>
        <p>There are no models without a tag.</p>
      </div>
    );
  }

  if (kind === 'no-tag-match') {
    return (
      <div className="empty">
        <h2>No models have all of these tags</h2>
        <p>Remove a tag from the filter to see more models.</p>
      </div>
    );
  }

  return (
    <div className="empty">
      <h2>No models are present</h2>
      <p>None of the models in your library could be found.</p>
    </div>
  );
}
