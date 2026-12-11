import { cleanTagName, type Tag, type TagSummary } from '@layerloft/shared';
import type { Db } from '../db/database.js';

interface TagRow {
  id: number;
  name: string;
}

/** Why a tag could not be made or renamed. */
export type TagError = 'invalid' | 'taken' | 'missing';

/** The tags on every model that has any, by model id, each list sorted by name. */
export function tagsOfAllModels(db: Db): Map<number, Tag[]> {
  const rows = db
    .prepare(
      `SELECT model_tags.model_id AS model_id, tags.id AS id, tags.name AS name
         FROM model_tags JOIN tags ON tags.id = model_tags.tag_id
        ORDER BY tags.name COLLATE NOCASE, tags.id`,
    )
    .all() as (TagRow & { model_id: number })[];
  const byModel = new Map<number, Tag[]>();
  for (const row of rows) {
    const tags = byModel.get(row.model_id) ?? [];
    tags.push({ id: row.id, name: row.name });
    byModel.set(row.model_id, tags);
  }
  return byModel;
}

/** Every tag with how many models have it, sorted by name. */
export function listTags(db: Db): TagSummary[] {
  const rows = db
    .prepare(
      `SELECT tags.id AS id, tags.name AS name, COUNT(model_tags.model_id) AS model_count
         FROM tags LEFT JOIN model_tags ON model_tags.tag_id = tags.id
        GROUP BY tags.id
        ORDER BY tags.name COLLATE NOCASE, tags.id`,
    )
    .all() as (TagRow & { model_count: number })[];
  return rows.map((row) => ({ id: row.id, name: row.name, modelCount: row.model_count }));
}

function findTag(db: Db, name: string): Tag | null {
  const row = db.prepare('SELECT id, name FROM tags WHERE name = ?').get(name) as
    TagRow | undefined;
  return row === undefined ? null : { id: row.id, name: row.name };
}

/** Makes a tag. Names are not case sensitive, so "Cosplay" and "cosplay" are the same tag. */
export function createTag(db: Db, name: string, now: Date): Tag | TagError {
  const cleaned = cleanTagName(name);
  if (cleaned === null) {
    return 'invalid';
  }
  if (findTag(db, cleaned) !== null) {
    return 'taken';
  }
  const result = db
    .prepare('INSERT INTO tags (name, created_at) VALUES (?, ?)')
    .run(cleaned, now.toISOString());
  return { id: Number(result.lastInsertRowid), name: cleaned };
}

/** Renames a tag. Changing only the upper and lower case of a name is allowed. */
export function renameTag(db: Db, id: number, name: string): Tag | TagError {
  const cleaned = cleanTagName(name);
  if (cleaned === null) {
    return 'invalid';
  }
  const existing = findTag(db, cleaned);
  if (existing !== null && existing.id !== id) {
    return 'taken';
  }
  const result = db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(cleaned, id);
  return result.changes === 0 ? 'missing' : { id, name: cleaned };
}

/**
 * Deletes a tag and takes it off every model. No model is changed. Returns
 * how many models had the tag, or null if there is no such tag.
 */
export function deleteTag(db: Db, id: number): number | null {
  return db.transaction(() => {
    const count = db.prepare('SELECT COUNT(*) AS n FROM model_tags WHERE tag_id = ?').get(id) as {
      n: number;
    };
    return db.prepare('DELETE FROM tags WHERE id = ?').run(id).changes > 0 ? count.n : null;
  })();
}

/** The tags of one model, sorted by name. */
export function tagsOfModel(db: Db, modelId: number): Tag[] {
  return tagsOfAllModels(db).get(modelId) ?? [];
}

function modelExists(db: Db, modelId: number): boolean {
  return db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId) !== undefined;
}

/**
 * Puts a tag on a model, making the tag first if it doesn't exist (a tag that
 * differs only in upper and lower case is the same tag). Putting a tag on a
 * model that already has it changes nothing. Returns the model's tags, or an
 * error.
 */
export function addTagToModel(db: Db, modelId: number, name: string, now: Date): Tag[] | TagError {
  const cleaned = cleanTagName(name);
  if (cleaned === null) {
    return 'invalid';
  }
  if (!modelExists(db, modelId)) {
    return 'missing';
  }
  db.transaction(() => {
    const tag = findTag(db, cleaned);
    const id = tag !== null ? tag.id : (createTag(db, cleaned, now) as Tag).id;
    db.prepare('INSERT OR IGNORE INTO model_tags (model_id, tag_id) VALUES (?, ?)').run(
      modelId,
      id,
    );
  })();
  return tagsOfModel(db, modelId);
}

/** Takes a tag off a model. The tag itself stays. Returns the model's tags, or 'missing' if the model doesn't exist. */
export function removeTagFromModel(db: Db, modelId: number, tagId: number): Tag[] | TagError {
  if (!modelExists(db, modelId)) {
    return 'missing';
  }
  db.prepare('DELETE FROM model_tags WHERE model_id = ? AND tag_id = ?').run(modelId, tagId);
  return tagsOfModel(db, modelId);
}
