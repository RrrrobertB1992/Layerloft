/** Types and constants shared by the Layerloft server and web UI. */

export const APP_NAME = 'Layerloft';

/** File extensions treated as 3D models when scanning a folder. */
export const DEFAULT_MODEL_EXTENSIONS: readonly string[] = [
  '.stl',
  '.3mf',
  '.obj',
  '.step',
  '.stp',
];

/** Response body of `GET /api/health`. */
export interface HealthResponse {
  status: 'ok';
  name: typeof APP_NAME;
}

/** A folder that Layerloft scans for models. */
export interface Folder {
  id: number;
  /** Absolute path on the machine that runs the server. */
  path: string;
  recursive: boolean;
  /** Lowercase file extensions with a leading dot, for example `.stl`. */
  extensions: string[];
  createdAt: string;
}

/** Request body of `POST /api/folders`. */
export interface AddFolderRequest {
  path: string;
  recursive?: boolean;
  extensions?: string[];
}

export interface FoldersResponse {
  folders: Folder[];
}

/**
 * `present`: the file was there the last time it was checked.
 * `missing`: the file could not be found. Its tags and notes are kept, and it
 * is restored automatically if the same file shows up again.
 */
export type ModelStatus = 'present' | 'missing';

/**
 * `scan`: found by scanning a folder.
 * `manual`: added by hand (not implemented yet).
 * `sample`: ships with Layerloft in its `samples` folder. Samples are never
 * stored in the library database and cannot be changed.
 */
export type ModelSource = 'scan' | 'manual' | 'sample';

export interface Model {
  id: number;
  /** Absolute path of the model file. Layerloft never modifies this file. */
  path: string;
  name: string;
  /** Size in bytes. */
  size: number;
  /** Modification time in milliseconds since the epoch. */
  mtimeMs: number;
  /** SHA-256 of the file content, as hex. */
  hash: string;
  status: ModelStatus;
  source: ModelSource;
  firstSeenAt: string;
  lastSeenAt: string;
  /** When the file was first noticed missing, or null if it is present. */
  missingSince: string | null;
}

export interface ModelsResponse {
  models: Model[];
}

/** Response body of `GET /api/samples`. Sample ids are negative. */
export interface SamplesResponse {
  samples: Model[];
}

/** What a scan changed. */
export interface ScanSummary {
  /** New files added to the library. */
  added: number;
  /** Known files whose content or size changed. */
  updated: number;
  /** Known files found at a new path (matched by content hash). */
  moved: number;
  /** Missing files that were found again. */
  restored: number;
  /** Files that disappeared and were marked missing. */
  markedMissing: number;
  /** Known files that needed no change. */
  unchanged: number;
  /** Problems that did not stop the scan, such as an unreadable folder. */
  errors: string[];
}

export interface ScanResponse {
  summary: ScanSummary;
}
