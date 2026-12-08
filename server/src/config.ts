import path from 'node:path';

export interface Config {
  host: string;
  port: number;
  /** Folder where Layerloft keeps its own data (the library database). */
  dataDir: string;
  /** Folder with the sample models that ship with Layerloft. */
  samplesDir: string;
  /** Folder with the built web UI. The UI is only served if it exists. */
  webDir: string;
}

// This file lives in server/src (or server/dist), so the project root is two folders up.
const projectRoot = path.resolve(import.meta.dirname, '..', '..');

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

  const samplesDir = path.resolve(env.LAYERLOFT_SAMPLES_DIR ?? path.join(projectRoot, 'samples'));
  const webDir = path.resolve(env.LAYERLOFT_WEB_DIR ?? path.join(projectRoot, 'web', 'dist'));

  return { host, port, dataDir, samplesDir, webDir };
}
