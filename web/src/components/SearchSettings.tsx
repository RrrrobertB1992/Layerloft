import { useState } from 'react';
import { isSearchMode, SEARCH_MODE_LABELS, SEARCH_MODES, type SearchMode } from '../search';

/** How the search treats files inside zips. It is saved in this browser only. */
export function SearchSettings({
  mode,
  onChange,
}: {
  mode: SearchMode;
  onChange: (mode: SearchMode) => void;
}) {
  const [name] = useState('search-mode');
  return (
    <>
      <h3>Search</h3>
      <div role="radiogroup" aria-label="How to search" className="search-modes">
        {SEARCH_MODES.map((id) => (
          <label key={id} className="search-mode">
            <input
              type="radio"
              name={name}
              value={id}
              checked={mode === id}
              onChange={(event) => {
                if (isSearchMode(event.target.value)) {
                  onChange(event.target.value);
                }
              }}
            />
            <span>
              {SEARCH_MODE_LABELS[id].label}
              <span className="settings-help">{SEARCH_MODE_LABELS[id].help}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="settings-help">This setting is saved in this browser only.</p>
    </>
  );
}
