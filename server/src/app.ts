import { createReadStream, existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { lstat, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  APP_NAME,
  DEFAULT_FOLDER_EXTENSIONS,
  LIBRARY_CHANGED_EVENT,
  type AddFolderRequest,
  type BrowseResponse,
  type FolderSummary,
  type FoldersResponse,
  type HealthResponse,
  type Model,
  type ModelStatus,
  type ModelsResponse,
  type RemoveFolderResponse,
  type SamplesResponse,
  type ScanResponse,
  type ScanSummary,
  type UpdateFolderRequest,
} from '@layerloft/shared';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db/database.js';
import {
  addFolder,
  folderCovers,
  getFileRecord,
  listFolderSummaries,
  listFolders,
  listModels,
  removeFolder,
  setFolderAutoScan,
} from './library/repository.js';
import { listSamples } from './library/samples.js';
import { scanLibrary } from './library/scanner.js';
import { FolderWatchers } from './library/watcher.js';

export interface ServerOptions {
  /** The library database. The server closes it when the server closes. */
  db: Db;
  logger?: boolean;
  /** Folder with the sample models. Without it there are no samples. */
  samplesDir?: string;
  /** Folder with the built web UI. It is served at / if the folder exists. */
  webDir?: string;
  /**
   * Watch the folders that have auto-scan on, and scan them when they change.
   * Off by default, so tests and tools that just use the API start no watchers.
   */
  watch?: boolean;
  /** How long to wait after the last change before an automatic scan. Default 2000. */
  autoScanDelayMs?: number;
  /** Changes inside this folder never cause a scan. Use Layerloft's own data folder. */
  ignoreChangesIn?: string;
}

function normalizeExtensions(extensions: readonly string[]): string[] {
  const normalized = extensions.map((extension) => {
    const lower = extension.toLowerCase();
    return lower.startsWith('.') ? lower : `.${lower}`;
  });
  return [...new Set(normalized)];
}

export function buildServer(options: ServerOptions): FastifyInstance {
  const { db } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    // By default Fastify silently drops unknown fields instead of rejecting
    // them, so a typo like "recursve" would be ignored. Reject them instead.
    ajv: { customOptions: { removeAdditional: false } },
  });
  let scanning = false;
  // The samples never change while the server runs, so look at them once.
  let samples: Promise<Model[]> | undefined;

  app.addHook('onClose', async () => {
    db.close();
  });

  const autoScanDelayMs = options.autoScanDelayMs ?? 2000;
  const eventClients = new Set<ServerResponse>();
  let autoScanTimer: NodeJS.Timeout | undefined;
  let rescanWanted = false;
  let closing = false;

  /** Tells every open page that the library or the folder list changed. */
  function notifyChanged(): void {
    for (const client of eventClients) {
      client.write(`event: ${LIBRARY_CHANGED_EVENT}\ndata: {}\n\n`);
    }
  }

  function scanChangedSomething(summary: ScanSummary): boolean {
    const { added, updated, moved, restored, markedMissing } = summary;
    return added + updated + moved + restored + markedMissing > 0;
  }

  /** Scans soon, once changes settle. A burst of changes causes one scan. */
  function scheduleAutoScan(): void {
    if (closing) {
      return;
    }
    clearTimeout(autoScanTimer);
    autoScanTimer = setTimeout(() => void runAutoScan(), autoScanDelayMs);
  }

  function scanFinished(): void {
    scanning = false;
    if (rescanWanted) {
      // Something changed while the scan was running. Scan again.
      rescanWanted = false;
      scheduleAutoScan();
    }
  }

  async function runAutoScan(): Promise<void> {
    if (scanning) {
      rescanWanted = true;
      return;
    }
    scanning = true;
    try {
      const summary = await scanLibrary(db);
      for (const message of summary.errors) {
        app.log.warn(message);
      }
      if (scanChangedSomething(summary)) {
        notifyChanged();
      }
    } catch (error) {
      app.log.error(error, 'The automatic scan failed');
    } finally {
      scanFinished();
    }
  }

  const watchers = new FolderWatchers(db, scheduleAutoScan, options.ignoreChangesIn);

  function syncWatchers(): void {
    if (options.watch === true) {
      watchers.sync();
    }
  }

  function folderSummaries(): FolderSummary[] {
    return listFolderSummaries(db).map((folder) => {
      const status = watchers.status(folder.id);
      return { ...folder, watching: status.watching, watchError: status.error };
    });
  }

  app.addHook('onClose', async () => {
    // Registered after the database hook, so it runs first.
    closing = true;
    clearTimeout(autoScanTimer);
    watchers.close();
    for (const client of eventClients) {
      client.end();
    }
    eventClients.clear();
  });

  if (options.watch === true) {
    app.addHook('onReady', async () => {
      watchers.sync();
      // Catch up on whatever changed while the server was not running.
      if (listFolders(db).some((folder) => folder.autoScan)) {
        scheduleAutoScan();
      }
    });
  }

  // A page keeps this stream open and reloads when the library changes.
  app.get('/api/events', (request, reply) => {
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    eventClients.add(response);
    const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), 25_000);
    request.raw.on('close', () => {
      clearInterval(keepAlive);
      eventClients.delete(response);
    });
  });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { status: 'ok', name: APP_NAME };
  });

  app.get('/api/folders', async (): Promise<FoldersResponse> => {
    return { folders: folderSummaries() };
  });

  app.post<{ Body: AddFolderRequest }>(
    '/api/folders',
    {
      schema: {
        body: {
          type: 'object',
          required: ['path'],
          additionalProperties: false,
          properties: {
            path: { type: 'string', minLength: 1 },
            recursive: { type: 'boolean' },
            autoScan: { type: 'boolean' },
            extensions: {
              type: 'array',
              minItems: 1,
              maxItems: 50,
              items: { type: 'string', pattern: '^\\.?[A-Za-z0-9]{1,16}$' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { path: requestedPath, recursive = true, autoScan = true, extensions } = request.body;

      if (!path.isAbsolute(requestedPath)) {
        return reply.code(400).send({ error: 'path must be an absolute path' });
      }
      const folderPath = path.resolve(requestedPath);

      const stats = await stat(folderPath).catch(() => null);
      if (stats === null || !stats.isDirectory()) {
        return reply.code(400).send({ error: 'path is not a folder that the server can read' });
      }

      try {
        const folder = addFolder(
          db,
          {
            path: folderPath,
            recursive,
            extensions: normalizeExtensions(extensions ?? DEFAULT_FOLDER_EXTENSIONS),
            autoScan,
          },
          new Date(),
        );
        syncWatchers();
        if (autoScan && options.watch === true) {
          scheduleAutoScan();
        }
        notifyChanged();
        return reply.code(201).send(folder);
      } catch (error) {
        if ((error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return reply.code(409).send({ error: 'this folder is already in the library' });
        }
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: number } }>(
    '/api/folders/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (request, reply): Promise<RemoveFolderResponse | void> => {
      const result = removeFolder(db, request.params.id);
      if (result === null) {
        return reply.code(404).send({ error: 'there is no watched folder with this id' });
      }
      syncWatchers();
      notifyChanged();
      return result;
    },
  );

  app.patch<{ Params: { id: number }; Body: UpdateFolderRequest }>(
    '/api/folders/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer', minimum: 1 } },
        },
        body: {
          type: 'object',
          required: ['autoScan'],
          additionalProperties: false,
          properties: { autoScan: { type: 'boolean' } },
        },
      },
    },
    async (request, reply): Promise<FolderSummary | void> => {
      const { autoScan } = request.body;
      const folder = setFolderAutoScan(db, request.params.id, autoScan);
      if (folder === null) {
        return reply.code(404).send({ error: 'there is no watched folder with this id' });
      }
      syncWatchers();
      if (autoScan && options.watch === true) {
        // Catch up on whatever changed while auto-scan was off.
        scheduleAutoScan();
      }
      notifyChanged();
      return folderSummaries().find((summary) => summary.id === folder.id);
    },
  );

  // Lists the sub-folders of a folder on the server, so the UI can offer a
  // folder picker. It only reads directory names, never files.
  app.get<{ Querystring: { path?: string } }>(
    '/api/browse',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { path: { type: 'string', minLength: 1 } },
        },
      },
    },
    async (request, reply): Promise<BrowseResponse | void> => {
      const requested = request.query.path ?? os.homedir();
      if (!path.isAbsolute(requested)) {
        return reply.code(400).send({ error: 'path must be an absolute path' });
      }
      const folderPath = path.resolve(requested);

      const stats = await stat(folderPath).catch(() => null);
      if (stats === null || !stats.isDirectory()) {
        return reply.code(400).send({ error: 'path is not a folder that the server can read' });
      }

      let entries;
      try {
        entries = await readdir(folderPath, { withFileTypes: true });
      } catch {
        return reply.code(400).send({ error: 'path is not a folder that the server can read' });
      }
      const folders = entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      const parent = path.dirname(folderPath);
      return { path: folderPath, parent: parent === folderPath ? null : parent, folders };
    },
  );

  app.get<{ Querystring: { status?: ModelStatus } }>(
    '/api/models',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { status: { type: 'string', enum: ['present', 'missing'] } },
        },
      },
    },
    async (request): Promise<ModelsResponse> => {
      return { models: listModels(db, request.query.status) };
    },
  );

  /**
   * The bytes of one model file, for the viewer in the browser. Only a file id
   * that the library knows is served, never a path from the request, and only
   * while the file is still where the scan found it. The file is only read.
   */
  app.get<{ Params: { id: number } }>(
    '/api/files/:id/content',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer' } },
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      let filePath: string | undefined;

      if (id < 0) {
        // A sample file, from the samples folder.
        if (options.samplesDir !== undefined) {
          samples ??= listSamples(options.samplesDir);
          for (const model of await samples) {
            filePath ??= model.files.find((file) => file.id === id)?.path;
          }
        }
      } else {
        const record = getFileRecord(db, id);
        if (record !== null && record.status === 'present') {
          const covered = listFolders(db).some((folder) => folderCovers(folder, record.path));
          filePath = covered ? record.path : undefined;
        }
      }

      if (filePath === undefined) {
        return reply.code(404).send({ error: 'that file is not in the library' });
      }

      let info;
      try {
        info = await lstat(filePath);
      } catch {
        return reply.code(404).send({ error: 'the file is no longer there' });
      }
      if (!info.isFile()) {
        // A symbolic link, or something that is not a file, is never served.
        return reply.code(404).send({ error: 'the file is no longer there' });
      }

      return reply
        .header('Content-Type', 'application/octet-stream')
        .header('Content-Length', info.size)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'no-cache')
        .send(createReadStream(filePath));
    },
  );

  app.get('/api/samples', async (): Promise<SamplesResponse> => {
    if (options.samplesDir === undefined) {
      return { samples: [] };
    }
    samples ??= listSamples(options.samplesDir);
    return { samples: await samples };
  });

  app.post('/api/scan', async (_request, reply): Promise<ScanResponse | void> => {
    if (scanning) {
      return reply.code(409).send({ error: 'a scan is already running' });
    }
    scanning = true;
    try {
      const summary = await scanLibrary(db);
      if (scanChangedSomething(summary)) {
        notifyChanged();
      }
      return { summary };
    } finally {
      scanFinished();
    }
  });

  if (options.webDir !== undefined && existsSync(options.webDir)) {
    void app.register(fastifyStatic, { root: options.webDir });
  }

  return app;
}
