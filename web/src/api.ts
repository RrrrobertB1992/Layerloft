import type {
  BrowseResponse,
  Folder,
  FolderSummary,
  FoldersResponse,
  Model,
  ModelsResponse,
  RemoveFolderResponse,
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
  /** The watched folders, with how many models are in each. */
  listFolders(): Promise<FolderSummary[]>;
  /** Starts watching a folder on the server. Rejects if it does not exist. */
  addFolder(path: string, recursive: boolean): Promise<Folder>;
  /** Stops watching a folder and removes its models from the library. No file is touched. */
  removeFolder(id: number): Promise<RemoveFolderResponse>;
  /** The sub-folders of a folder on the server. Starts at the home folder without a path. */
  browse(path?: string): Promise<BrowseResponse>;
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
  async listFolders() {
    return (await request<FoldersResponse>('/api/folders')).folders;
  },
  async addFolder(path, recursive) {
    return await request<Folder>('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, recursive }),
    });
  },
  async removeFolder(id) {
    return await request<RemoveFolderResponse>(`/api/folders/${id}`, { method: 'DELETE' });
  },
  async browse(path) {
    const query = path === undefined ? '' : `?path=${encodeURIComponent(path)}`;
    return await request<BrowseResponse>(`/api/browse${query}`);
  },
};
