/** A small note icon for a model that has notes. It never shows the note itself. */
export function NoteIcon() {
  return (
    <svg
      className="note-icon"
      role="img"
      aria-label="Has notes"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 2.5h7l3 3v8H3z" />
      <path d="M10 2.5v3h3" />
      <path d="M5.5 8.5h5M5.5 11h5" />
    </svg>
  );
}
