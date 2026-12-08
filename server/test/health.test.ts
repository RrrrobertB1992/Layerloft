import { describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.js';
import { loadConfig } from '../src/config.js';

describe('GET /api/health', () => {
  it('reports that the server is running', async () => {
    const app = buildServer();
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', name: 'Layerloft' });

    await app.close();
  });
});

describe('loadConfig', () => {
  it('listens on localhost only by default', () => {
    expect(loadConfig({})).toEqual({ host: '127.0.0.1', port: 3000 });
  });

  it('reads the host and port from the environment', () => {
    expect(loadConfig({ LAYERLOFT_HOST: '0.0.0.0', LAYERLOFT_PORT: '8080' })).toEqual({
      host: '0.0.0.0',
      port: 8080,
    });
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ LAYERLOFT_PORT: 'abc' })).toThrow('Invalid LAYERLOFT_PORT');
    expect(() => loadConfig({ LAYERLOFT_PORT: '70000' })).toThrow('Invalid LAYERLOFT_PORT');
  });
});
