import { APP_NAME, type HealthResponse } from '@layerloft/shared';
import { useEffect, useState } from 'react';

type ServerState = 'checking' | 'connected' | 'unreachable';

export function App() {
  const [serverState, setServerState] = useState<ServerState>('checking');

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/health', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Unexpected status ${response.status}`);
        }
        return response.json() as Promise<HealthResponse>;
      })
      .then((health) => {
        setServerState(health.status === 'ok' ? 'connected' : 'unreachable');
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Health check failed', error);
          setServerState('unreachable');
        }
      });

    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>{APP_NAME}</h1>
      <p>A local-first library for your 3D printer models.</p>
      <p data-testid="server-status">
        Server: {serverState === 'checking' ? 'checking…' : serverState}
      </p>
    </main>
  );
}
