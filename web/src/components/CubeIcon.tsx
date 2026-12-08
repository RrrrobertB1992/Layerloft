/** Placeholder for a model preview until real thumbnails exist. */
export function CubeIcon({ crossedOut = false }: { crossedOut?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" />
      <path d="M4 7.5 12 12l8-4.5M12 12v9" />
      {crossedOut && <path d="M3 3l18 18" />}
    </svg>
  );
}
