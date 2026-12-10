import {
  LIBRARY_CHANGED_EVENT,
  type BrowseResponse,
  type Folder,
  type ModelFile,
  type ModelPart,
  type FolderSummary,
  type FoldersResponse,
  type Model,
  type ModelsResponse,
  type RemoveFolderResponse,
  type SamplesResponse,
  type ScanResponse,
  type ScanSummary,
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
  /** Turns automatic scanning of a folder on or off. */
  setFolderAutoScan(id: number, autoScan: boolean): Promise<FolderSummary>;
  /**
   * Calls `onChange` whenever the library or the watched folders change on the
   * server, for example after an automatic scan. Returns a function that stops
   * listening.
   */
  subscribe(onChange: () => void): () => void;
  /** Where the bytes of a model file can be loaded from, for the 3D preview. */
  fileUrl(file: ModelFile): string;
  /** Where the bytes of one model file inside a zip can be loaded from. */
  partUrl(file: ModelFile, part: ModelPart): string;
  /** Where the thumbnail of a model is, if it has one. A model without one gives a 404. */
  thumbnailUrl(model: Model): string;
  /** Where the thumbnail of a piece of a zip is. */
  partThumbnailUrl(part: ModelPart): string;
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
  async setFolderAutoScan(id, autoScan) {
    return await request<FolderSummary>(`/api/folders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoScan }),
    });
  },
  subscribe(onChange) {
    // The browser reconnects by itself if the connection drops.
    const source = new EventSource('/api/events');
    source.addEventListener(LIBRARY_CHANGED_EVENT, onChange);
    return () => source.close();
  },
  fileUrl(file) {
    return `/api/files/${file.id}/content`;
  },
  partUrl(_file, part) {
    return `/api/parts/${part.id}/content`;
  },
  thumbnailUrl(model) {
    return `/api/thumbnails/${model.hash}`;
  },
  partThumbnailUrl(part) {
    return `/api/thumbnails/${part.thumbnail}`;
  },
  async browse(path) {
    const query = path === undefined ? '' : `?path=${encodeURIComponent(path)}`;
    return await request<BrowseResponse>(`/api/browse${query}`);
  },
};
