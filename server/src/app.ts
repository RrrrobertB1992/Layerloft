import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  APP_NAME,
  DEFAULT_MODEL_EXTENSIONS,
  type AddFolderRequest,
  type BrowseResponse,
  type FoldersResponse,
  type HealthResponse,
  type Model,
  type ModelStatus,
  type ModelsResponse,
  type RemoveFolderResponse,
  type SamplesResponse,
  type ScanResponse,
} from '@layerloft/shared';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db/database.js';
import { addFolder, listFolderSummaries, listModels, removeFolder } from './library/repository.js';
import { listSamples } from './library/samples.js';
import { scanLibrary } from './library/scanner.js';

export interface ServerOptions {
  /** The library database. The server closes it when the server closes. */
  db: Db;
  logger?: boolean;
  /** Folder with the sample models. Without it there are no samples. */
  samplesDir?: string;
  /** Folder with the built web UI. It is served at / if the folder exists. */
  webDir?: string;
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

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { status: 'ok', name: APP_NAME };
  });

  app.get('/api/folders', async (): Promise<FoldersResponse> => {
    return { folders: listFolderSummaries(db) };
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
      const { path: requestedPath, recursive = true, extensions } = request.body;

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
            extensions: normalizeExtensions(extensions ?? DEFAULT_MODEL_EXTENSIONS),
          },
          new Date(),
        );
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
      const result = removeFolder(db, request.params.id, new Date());
      if (result === null) {
        return reply.code(404).send({ error: 'there is no watched folder with this id' });
      }
      return result;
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
      return { summary: await scanLibrary(db) };
    } finally {
      scanning = false;
    }
  });

  if (options.webDir !== undefined && existsSync(options.webDir)) {
    void app.register(fastifyStatic, { root: options.webDir });
  }

  return app;
}
