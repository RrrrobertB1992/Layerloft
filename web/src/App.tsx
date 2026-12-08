import { APP_NAME, type Model, type ScanSummary } from '@layerloft/shared';
import { useCallback, useEffect, useState } from 'react';
import type { LibraryApi } from './api';
import { EmptyState, type EmptyKind } from './components/EmptyState';
import { ModelGrid } from './components/ModelGrid';
import { ModelTable } from './components/ModelTable';
import { summarizeScan } from './format';

type Filter = 'all' | 'present' | 'missing';
type View = 'grid' | 'list';

const VIEW_STORAGE_KEY = 'layerloft.view';

function readStoredView(): View {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    // Storage can be unavailable (private browsing, blocked cookies).
    return 'grid';
  }
}

function storeView(view: View): void {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Not being able to remember the choice is fine.
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function App({ api }: { api: LibraryApi }) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View>(readStoredView);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<ScanSummary | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setModels(await api.listModels());
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    api.listModels().then(
      (list) => {
        if (!cancelled) {
          setModels(list);
          setLoadError(null);
        }
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(errorMessage(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  function retry() {
    setLoadError(null);
    void refresh();
  }

  async function runScan() {
    setScanning(true);
    setScanError(null);
    setLastScan(null);
    try {
      setLastScan(await api.scan());
      await refresh();
    } catch (error) {
      setScanError(errorMessage(error));
    } finally {
      setScanning(false);
    }
  }

  function chooseView(next: View) {
    setView(next);
    storeView(next);
  }

  const presentCount = models?.filter((model) => model.status === 'present').length ?? 0;
  const missingCount = models?.filter((model) => model.status === 'missing').length ?? 0;
  const visible =
    models === null ? [] : filter === 'all' ? models : models.filter((m) => m.status === filter);

  let emptyKind: EmptyKind | null = null;
  if (models !== null && visible.length === 0) {
    emptyKind =
      models.length === 0 ? 'library' : filter === 'missing' ? 'no-missing' : 'no-present';
  }

  const tabs: { filter: Filter; label: string; count: number }[] = [
    { filter: 'all', label: 'All', count: models?.length ?? 0 },
    { filter: 'present', label: 'Present', count: presentCount },
    { filter: 'missing', label: 'Missing', count: missingCount },
  ];

  return (
    <div className="app">
      <header className="header">
        <h1>{APP_NAME}</h1>
        <div className="header-actions">
          {lastScan !== null && (
            <span className="scan-note" role="status">
              Scan finished: {summarizeScan(lastScan)}
            </span>
          )}
          <button type="button" onClick={() => void runScan()} disabled={scanning}>
            {scanning ? 'Scanning…' : 'Scan now'}
          </button>
        </div>
      </header>

      {scanError !== null && (
        <div className="notice notice-error" role="alert">
          <p>Couldn’t scan your folders. {scanError}</p>
        </div>
      )}

      {lastScan !== null && lastScan.errors.length > 0 && (
        <div className="notice notice-warning" role="alert">
          <p>Some problems came up during the scan:</p>
          <ul>
            {lastScan.errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {loadError !== null && (
        <div className="notice notice-error" role="alert">
          <p>
            Couldn’t load your models. Make sure the Layerloft server is running, then try again.
          </p>
          <p className="notice-detail">{loadError}</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </div>
      )}

      {models === null && loadError === null && (
        <p className="loading" role="status">
          Loading your library…
        </p>
      )}

      {models !== null && (
        <>
          <div className="toolbar">
            <div className="segmented" role="group" aria-label="Filter models">
              {tabs.map((tab) => (
                <button
                  key={tab.filter}
                  type="button"
                  aria-pressed={filter === tab.filter}
                  onClick={() => setFilter(tab.filter)}
                >
                  {tab.label} <span className="count">{tab.count}</span>
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label="View">
              <button
                type="button"
                aria-pressed={view === 'grid'}
                onClick={() => chooseView('grid')}
              >
                Grid
              </button>
              <button
                type="button"
                aria-pressed={view === 'list'}
                onClick={() => chooseView('list')}
              >
                List
              </button>
            </div>
          </div>

          {emptyKind !== null ? (
            <EmptyState kind={emptyKind} />
          ) : view === 'grid' ? (
            <ModelGrid models={visible} />
          ) : (
            <ModelTable models={visible} />
          )}
        </>
      )}
    </div>
  );
}
