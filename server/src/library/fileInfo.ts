import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  pictureFileExtension,
  type FileInfoResponse,
  type ProjectPicture,
  type ThreeMfInfo,
} from '@layerloft/shared';
import type { Db } from '../db/database.js';
import { INFO_READER_VERSION, type ThreeMfContents } from './threeMfInfo.js';

/** A 3MF file in the library that has not been read with the current reader, or has changed since. */
export interface FileToRead {
  id: number;
  path: string;
  hash: string;
}

interface InfoRow {
  ok: number;
  title: string;
  designer: string;
  description: string;
  license: string;
  copyright: string;
  creation_date: string;
  modification_date: string;
  application: string;
  unit: string;
}

interface PictureRow {
  position: number;
  name: string;
  size: number;
}

const isThreeMf = (name: string): boolean => name.toLowerCase().endsWith('.3mf');

/**
 * The present 3MF files that need reading: never read, changed since they were
 * read (the hash differs), or read by an older version of the reader.
 */
export function listFilesToRead(db: Db): FileToRead[] {
  const rows = db
    .prepare(
      `SELECT f.id, f.path, f.hash, f.name
         FROM model_files f
         LEFT JOIN file_info i ON i.file_id = f.id
        WHERE f.status = 'present'
          AND (i.file_id IS NULL OR i.file_hash <> f.hash OR i.reader_version < ?)
        ORDER BY f.id`,
    )
    .all(INFO_READER_VERSION) as { id: number; path: string; hash: string; name: string }[];
  return rows
    .filter((row) => isThreeMf(row.name))
    .map(({ id, path: p, hash }) => ({ id, path: p, hash }));
}

/** A 3MF inside a zip that has not been read with the current reader, or whose zip has changed since. */
export interface PartToRead {
  id: number;
  /** The zip, and the name of the piece in it. */
  zipPath: string;
  name: string;
  size: number;
  /** The hash of the zip. */
  hash: string;
}

/** At most this many 3MF pieces of one zip are read, in the order of their names. */
export const MAX_PARTS_PER_ZIP = 50;
/** A 3MF inside a zip bigger than this is not read: it is unpacked in memory. */
export const MAX_NESTED_THREE_MF_BYTES = 100 * 1024 * 1024;

/**
 * The 3MF pieces of present zips that need reading: never read, the zip
 * changed since they were read (its hash differs), or read by an older version
 * of the reader. Only the first `MAX_PARTS_PER_ZIP` 3MF pieces of each zip.
 */
export function listPartsToRead(db: Db): PartToRead[] {
  return db
    .prepare(
      `SELECT p.id, f.path AS zipPath, p.name, p.size, f.hash
         FROM (SELECT id, file_id, name, size,
                      ROW_NUMBER() OVER (PARTITION BY file_id ORDER BY name) AS number
                 FROM model_parts
                WHERE lower(name) LIKE '%.3mf') p
         JOIN model_files f ON f.id = p.file_id
         LEFT JOIN part_info i ON i.part_id = p.id
        WHERE f.status = 'present'
          AND p.number <= ?
          AND (i.part_id IS NULL OR i.file_hash <> f.hash OR i.reader_version < ?)
        ORDER BY p.id`,
    )
    .all(MAX_PARTS_PER_ZIP, INFO_READER_VERSION) as PartToRead[];
}

/** Where what was read is kept: for a file of the library, or for a piece of a zip. */
interface Subject {
  infoTable: 'file_info' | 'part_info';
  pictureTable: 'file_pictures' | 'part_pictures';
  idColumn: 'file_id' | 'part_id';
}

const FILE: Subject = {
  infoTable: 'file_info',
  pictureTable: 'file_pictures',
  idColumn: 'file_id',
};
const PART: Subject = {
  infoTable: 'part_info',
  pictureTable: 'part_pictures',
  idColumn: 'part_id',
};

function save(
  db: Db,
  subject: Subject,
  target: { id: number; hash: string },
  contents: ThreeMfContents | null,
  now: Date,
): void {
  const { infoTable, pictureTable, idColumn } = subject;
  const info = contents?.info;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO ${infoTable} (${idColumn}, file_hash, reader_version, read_at, ok, title,
                                 designer, description, license, copyright, creation_date,
                                 modification_date, application, unit)
       VALUES (@id, @hash, @version, @readAt, @ok, @title, @designer, @description, @license,
               @copyright, @creationDate, @modificationDate, @application, @unit)
       ON CONFLICT (${idColumn}) DO UPDATE SET
         file_hash = excluded.file_hash, reader_version = excluded.reader_version,
         read_at = excluded.read_at, ok = excluded.ok, title = excluded.title,
         designer = excluded.designer, description = excluded.description,
         license = excluded.license, copyright = excluded.copyright,
         creation_date = excluded.creation_date, modification_date = excluded.modification_date,
         application = excluded.application, unit = excluded.unit`,
    ).run({
      id: target.id,
      hash: target.hash,
      version: INFO_READER_VERSION,
      readAt: now.toISOString(),
      ok: info === undefined ? 0 : 1,
      title: info?.title ?? '',
      designer: info?.designer ?? '',
      description: info?.description ?? '',
      license: info?.license ?? '',
      copyright: info?.copyright ?? '',
      creationDate: info?.creationDate ?? '',
      modificationDate: info?.modificationDate ?? '',
      application: info?.application ?? '',
      unit: info?.unit ?? '',
    });
    db.prepare(`DELETE FROM ${pictureTable} WHERE ${idColumn} = ?`).run(target.id);
    const insert = db.prepare(
      `INSERT INTO ${pictureTable} (${idColumn}, position, name, size) VALUES (?, ?, ?, ?)`,
    );
    (contents?.pictures ?? []).forEach((picture, position) => {
      insert.run(target.id, position, picture.name, picture.size);
    });
  })();
}

/**
 * Keeps what was read from a file. `null` means the file could not be read:
 * that is kept too, so it is not tried again on every scan. The old pictures
 * of the file are replaced.
 */
export function saveFileInfo(
  db: Db,
  file: { id: number; hash: string },
  contents: ThreeMfContents | null,
  now: Date,
): void {
  save(db, FILE, file, contents, now);
}

/**
 * The same for a 3MF inside a zip. `hash` is the hash of the zip, so the piece
 * is read again when the zip changes.
 */
export function savePartInfo(
  db: Db,
  part: { id: number; hash: string },
  contents: ThreeMfContents | null,
  now: Date,
): void {
  save(db, PART, part, contents, now);
}

const baseName = (entryName: string): string => entryName.slice(entryName.lastIndexOf('/') + 1);

function get(db: Db, subject: Subject, id: number): FileInfoResponse {
  const { infoTable, pictureTable, idColumn } = subject;
  const row = db.prepare(`SELECT * FROM ${infoTable} WHERE ${idColumn} = ?`).get(id) as
    InfoRow | undefined;
  if (row === undefined || row.ok !== 1) {
    return { info: null, pictures: [] };
  }
  const info: ThreeMfInfo = {
    title: row.title,
    designer: row.designer,
    description: row.description,
    license: row.license,
    copyright: row.copyright,
    creationDate: row.creation_date,
    modificationDate: row.modification_date,
    application: row.application,
    unit: row.unit,
  };
  const pictures = (
    db
      .prepare(
        `SELECT position, name, size FROM ${pictureTable} WHERE ${idColumn} = ? ORDER BY position`,
      )
      .all(id) as PictureRow[]
  ).map((picture): ProjectPicture => ({
    index: picture.position,
    name: baseName(picture.name),
    size: picture.size,
  }));
  return { info, pictures };
}

function entryName(db: Db, subject: Subject, id: number, index: number): string | null {
  const row = db
    .prepare(
      `SELECT name FROM ${subject.pictureTable} WHERE ${subject.idColumn} = ? AND position = ?`,
    )
    .get(id, index) as { name: string } | undefined;
  return row?.name ?? null;
}

/** What was read from a file, or `info: null` if nothing was read from it (yet). */
export function getFileInfo(db: Db, fileId: number): FileInfoResponse {
  return get(db, FILE, fileId);
}

/** The name inside the 3MF of one listed picture, or null if there is no such picture. */
export function getPictureEntryName(db: Db, fileId: number, index: number): string | null {
  return entryName(db, FILE, fileId, index);
}

/** What was read from a 3MF inside a zip, by the id of its piece. */
export function getPartInfo(db: Db, partId: number): FileInfoResponse {
  return get(db, PART, partId);
}

/** The name inside the 3MF of one listed picture of a 3MF inside a zip. */
export function getPartPictureEntryName(db: Db, partId: number, index: number): string | null {
  return entryName(db, PART, partId, index);
}

const HASH = /^[0-9a-f]{64}$/;

/**
 * Where the picture cache keeps a project picture, outside the model folders:
 * `<root>/<first two letters of the hash>/<hash>/pictures/<number>.<type>`. A
 * folder for each file, inside a folder for the first two letters of its hash,
 * so no folder ever holds thousands of entries, and everything about one file
 * (pictures now, other things later) lives in one place. The folder is named
 * by the hash of the file, not by its name, so renaming or moving a model never
 * breaks it, and identical copies share it. Null if the hash is not a hash.
 */
export function cachedPicturePath(
  root: string,
  fileHash: string,
  index: number,
  entryName: string,
): string | null {
  const extension = pictureFileExtension(entryName);
  if (!HASH.test(fileHash) || extension === null || !Number.isInteger(index) || index < 0) {
    return null;
  }
  return path.join(root, fileHash.slice(0, 2), fileHash, 'pictures', `${index}.${extension}`);
}

/**
 * The same for a picture of a 3MF inside a zip. It lives in the folder of the
 * zip, in `parts/<hash of the name of the piece>/pictures/`, so everything
 * about a zip stays together. Null if the hash is not a hash.
 */
export function cachedPartPicturePath(
  root: string,
  zipHash: string,
  partName: string,
  index: number,
  entryName: string,
): string | null {
  const file = cachedPicturePath(root, zipHash, index, entryName);
  if (file === null) {
    return null;
  }
  const piece = createHash('sha256').update(partName).digest('hex');
  return path.join(
    root,
    zipHash.slice(0, 2),
    zipHash,
    'parts',
    piece,
    'pictures',
    path.basename(file),
  );
}

/** The cached picture, or null if it is not cached. */
export async function readCachedPicture(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

/** Keeps a picture in the cache. Written to a temporary name first, so a half-written picture is never served. */
export async function writeCachedPicture(file: string, data: Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, file);
}
