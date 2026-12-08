import type { Folder, ModelsResponse, ScanResponse } from '@layerloft/shared';
import type { FastifyInstance } from 'fastify';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.js';
import { openDatabase } from '../src/db/database.js';

let app: FastifyInstance;
let root: string;

beforeEach(() => {
  app = buildServer({ db: openDatabase(':memory:') });
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-api-'));
});

afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

function addFolder(payload: unknown) {
  return app.inject({ method: 'POST', url: '/api/folders', payload: payload as object });
}

describe('POST /api/folders', () => {
  it('adds a folder with the default settings', async () => {
    const response = await addFolder({ path: root });

    expect(response.statusCode).toBe(201);
    expect(response.json<Folder>()).toMatchObject({
      path: root,
      recursive: true,
      extensions: ['.stl', '.3mf', '.obj', '.step', '.stp'],
    });
  });

  it('normalizes the file extensions', async () => {
    const response = await addFolder({
      path: root,
      recursive: false,
      extensions: ['STL', '.3MF', 'stl'],
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<Folder>()).toMatchObject({
      recursive: false,
      extensions: ['.stl', '.3mf'],
    });
  });

  it('rejects a folder that is already in the library', async () => {
    await addFolder({ path: root });

    const response = await addFolder({ path: root });

    expect(response.statusCode).toBe(409);
  });

  it('rejects paths that are not an existing absolute folder', async () => {
    const file = path.join(root, 'a.stl');
    writeFileSync(file, 'a');

    expect((await addFolder({ path: 'relative/folder' })).statusCode).toBe(400);
    expect((await addFolder({ path: path.join(root, 'does-not-exist') })).statusCode).toBe(400);
    expect((await addFolder({ path: file })).statusCode).toBe(400);
  });

  it('rejects malformed requests', async () => {
    expect((await addFolder({})).statusCode).toBe(400);
    expect((await addFolder({ path: root, extra: true })).statusCode).toBe(400);
    expect((await addFolder({ path: root, extensions: [] })).statusCode).toBe(400);
    expect((await addFolder({ path: root, extensions: ['st/l'] })).statusCode).toBe(400);
  });
});

describe('GET /api/folders', () => {
  it('lists the watched folders', async () => {
    const second = path.join(root, 'second');
    mkdirSync(second);
    await addFolder({ path: root });
    await addFolder({ path: second });

    const response = await app.inject({ method: 'GET', url: '/api/folders' });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ folders: Folder[] }>().folders.map((f) => f.path)).toEqual([
      root,
      second,
    ]);
  });
});

describe('POST /api/scan and GET /api/models', () => {
  it('starts empty', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/models' });

    expect(response.statusCode).toBe(200);
    expect(response.json<ModelsResponse>()).toEqual({ models: [] });
  });

  it('scans the watched folders and lists the models', async () => {
    writeFileSync(path.join(root, 'benchy.stl'), 'benchy');
    writeFileSync(path.join(root, 'readme.txt'), 'not a model');
    await addFolder({ path: root });

    const scan = await app.inject({ method: 'POST', url: '/api/scan' });
    const models = await app.inject({ method: 'GET', url: '/api/models' });

    expect(scan.statusCode).toBe(200);
    expect(scan.json<ScanResponse>().summary).toMatchObject({ added: 1, errors: [] });
    expect(models.json<ModelsResponse>().models).toMatchObject([
      { name: 'benchy.stl', status: 'present', source: 'scan' },
    ]);
  });

  it('filters models by status', async () => {
    const file = path.join(root, 'a.stl');
    writeFileSync(file, 'a');
    writeFileSync(path.join(root, 'b.stl'), 'b');
    await addFolder({ path: root });
    await app.inject({ method: 'POST', url: '/api/scan' });
    unlinkSync(file);
    await app.inject({ method: 'POST', url: '/api/scan' });

    const missing = await app.inject({ method: 'GET', url: '/api/models?status=missing' });
    const present = await app.inject({ method: 'GET', url: '/api/models?status=present' });
    const all = await app.inject({ method: 'GET', url: '/api/models' });

    expect(missing.json<ModelsResponse>().models.map((m) => m.name)).toEqual(['a.stl']);
    expect(present.json<ModelsResponse>().models.map((m) => m.name)).toEqual(['b.stl']);
    expect(all.json<ModelsResponse>().models).toHaveLength(2);
  });

  it('rejects an unknown status filter', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/models?status=bogus' });

    expect(response.statusCode).toBe(400);
  });
});
