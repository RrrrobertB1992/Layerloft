import type { LibraryApi } from '../api';
import type { SearchMode } from '../search';
import { PreviewSettings } from './PreviewSettings';
import { SearchSettings } from './SearchSettings';
import { TagSettings } from './TagSettings';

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
      Demo: these are the sample models. You can try tags and notes, but changes stay in this page
      only and are gone when you reload.
    </p>
  );
}

/** The Settings page of the demo. There are no folders to watch. */
export function DemoSettings({
  api,
  searchMode,
  onSearchModeChange,
  onLibraryChanged,
  changeCount,
}: {
  api: LibraryApi;
  searchMode: SearchMode;
  onSearchModeChange: (mode: SearchMode) => void;
  /** Called after a tag was made, renamed or deleted, so the library can reload. */
  onLibraryChanged: () => void;
  changeCount: number;
}) {
  return (
    <section className="settings" aria-labelledby="settings-title">
      <h2 id="settings-title">Settings</h2>

      <h3>Watched folders</h3>
      <p className="settings-help">
        Watched folders aren’t available in the demo. A web page can’t read the folders on your
        computer. Run Layerloft yourself to use your own models.
      </p>

      <TagSettings api={api} changeCount={changeCount} onChanged={onLibraryChanged} />

      <SearchSettings mode={searchMode} onChange={onSearchModeChange} />
      <PreviewSettings />
    </section>
  );
}
