export type EmptyKind = 'library' | 'no-missing' | 'no-present';

export function EmptyState({ kind }: { kind: EmptyKind }) {
  if (kind === 'library') {
    return (
      <div className="empty">
        <h2>Start your library</h2>
        <p>Layerloft lists the models it finds in your watched folders.</p>
        <p>
          Adding folders from this screen is coming soon. For now, add one with the API (see the
          README), then select Scan now.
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

  return (
    <div className="empty">
      <h2>No models are present</h2>
      <p>None of the models in your library could be found.</p>
    </div>
  );
}
