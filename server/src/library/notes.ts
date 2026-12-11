import { cleanNotes, type NoteEntry } from '@layerloft/shared';
import type { Db } from '../db/database.js';

/** Why a note could not be read or saved. */
export type NotesError = 'invalid' | 'missing';

/** The note of a model, or 'missing' if there is no such model. An empty string means no note. */
export function getNotes(db: Db, modelId: number): string | NotesError {
  const row = db.prepare('SELECT notes FROM models WHERE id = ?').get(modelId) as
    { notes: string } | undefined;
  return row === undefined ? 'missing' : row.notes;
}

/**
 * Saves the note of a model, replacing the old one. An empty note removes it.
 * Returns the note as stored, or an error. Only Layerloft's own data changes,
 * never the model file.
 */
export function setNotes(db: Db, modelId: number, text: string): string | NotesError {
  const cleaned = cleanNotes(text);
  if (cleaned === null) {
    return 'invalid';
  }
  const result = db.prepare('UPDATE models SET notes = ? WHERE id = ?').run(cleaned, modelId);
  return result.changes === 0 ? 'missing' : cleaned;
}

/** Every note that is not empty, for searching in the browser. */
export function listNotes(db: Db): NoteEntry[] {
  return db
    .prepare("SELECT id, notes FROM models WHERE notes <> '' ORDER BY id")
    .all() as NoteEntry[];
}
