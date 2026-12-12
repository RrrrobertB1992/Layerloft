/** The strip at the top of every page of the demo. */
export function DemoBanner() {
  return (
    <p className="demo-banner" role="note">
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      Demo: the sample models stand in for a folder on your computer, and everything works as in
      Layerloft. Nothing is saved, so reloading the page starts over.
    </p>
  );
}
