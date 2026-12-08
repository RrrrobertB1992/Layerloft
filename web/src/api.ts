import type {
  Model,
  ModelsResponse,
  SamplesResponse,
  ScanResponse,
  ScanSummary,
} from '@layerloft/shared';

/**
 * Everything the UI needs from the library. The UI only talks to this
 * interface, so it can be backed by the real server, by fake data in tests, or
 * (later) by static demo data.
 */
export interface LibraryApi {
  listModels(): Promise<Model[]>;
  /** The sample models that ship with Layerloft. */
  listSamples(): Promise<Model[]>;
  scan(): Promise<ScanSummary>;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);

  if (!response.ok) {
    let detail = `The server answered with status ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string; message?: string };
      detail = body.error ?? body.message ?? detail;
    } catch {
      // The body was not JSON. Keep the generic message.
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

/** The real library, served by the Layerloft server. */
export const httpApi: LibraryApi = {
  async listModels() {
    return (await request<ModelsResponse>('/api/models')).models;
  },
  async listSamples() {
    return (await request<SamplesResponse>('/api/samples')).samples;
  },
  async scan() {
    return (await request<ScanResponse>('/api/scan', { method: 'POST' })).summary;
  },
};
