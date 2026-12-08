import path from 'node:path';

export interface Config {
  host: string;
  port: number;
  /** Folder where Layerloft keeps its own data (the library database). */
  dataDir: string;
}

/**
 * Reads server settings from environment variables.
 *
 * The server listens on localhost only by default. Network access has to be
 * turned on on purpose by setting LAYERLOFT_HOST.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const host = env.LAYERLOFT_HOST ?? '127.0.0.1';
  const rawPort = env.LAYERLOFT_PORT ?? '3000';
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid LAYERLOFT_PORT: "${rawPort}" (expected 1-65535)`);
  }

  const dataDir = path.resolve(env.LAYERLOFT_DATA_DIR ?? 'data');

  return { host, port, dataDir };
}
