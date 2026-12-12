import {
  DEFAULT_SERVER_SETTINGS,
  validThumbnailMaxMb,
  type ServerSettings,
} from '@layerloft/shared';
import type { Db } from '../db/database.js';

interface SettingRow {
  key: string;
  value: string;
}

/**
 * The settings the server uses. A setting that was never changed, or whose
 * saved value is no longer allowed, has its default.
 */
export function getServerSettings(db: Db): ServerSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as SettingRow[];
  const saved = new Map(rows.map((row) => [row.key, row.value]));
  return {
    thumbnailMaxMb:
      validThumbnailMaxMb(Number(saved.get('thumbnailMaxMb'))) ??
      DEFAULT_SERVER_SETTINGS.thumbnailMaxMb,
  };
}

/** Saves the settings. The caller checks the values first. */
export function saveServerSettings(db: Db, settings: ServerSettings): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('thumbnailMaxMb', ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  ).run(String(settings.thumbnailMaxMb));
}
