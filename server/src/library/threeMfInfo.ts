import { XMLParser } from 'fast-xml-parser';
import yauzl from 'yauzl';
import {
  HARD_MAX_PICTURE_BYTES,
  MAX_LISTED_PICTURES,
  isProjectPictureEntry,
  parseThreeMfMetadata,
  pictureBytesMatch,
  type ThreeMfInfo,
} from '@layerloft/shared';

/**
 * Changes when the reader would find something different in a file, so files
 * that were read with an older version are read again.
 */
export const INFO_READER_VERSION = 1;

/** Only this much of the model file is read: the metadata is at the very top. */
const MODEL_HEAD_BYTES = 256 * 1024;
const MAX_RELS_BYTES = 256 * 1024;
/** A zip with more entries than this is not read, so a hostile file cannot use up memory. */
const MAX_ENTRIES = 20_000;

const DEFAULT_MODEL_ENTRY = '3D/3dmodel.model';
const MODEL_RELATIONSHIP = /\/3dmodel$/i;

/** A project picture inside a 3MF. */
export interface PictureEntry {
  /** The full name of the entry, for example `Auxiliaries/Model Pictures/front.png`. */
  name: string;
  /** Unpacked size in bytes, as the zip says. */
  size: number;
}

/** What was found in a 3MF. */
export interface ThreeMfContents {
  info: ThreeMfInfo;
  /** Sorted by name, at most `MAX_LISTED_PICTURES`. */
  pictures: PictureEntry[];
}

const relationships = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  isArray: (name) => name === 'Relationship',
});

/** The model file that `_rels/.rels` points to, without a leading slash. */
function modelEntryName(rels: Buffer | null): string {
  if (rels === null) {
    return DEFAULT_MODEL_ENTRY;
  }
  try {
    const parsed = relationships.parse(rels) as Record<string, unknown>;
    const root = parsed['Relationships'];
    const list =
      typeof root === 'object' && root !== null
        ? (root as Record<string, unknown>)['Relationship']
        : undefined;
    if (Array.isArray(list)) {
      for (const relationship of list as Record<string, unknown>[]) {
        const type = relationship['@_Type'];
        const target = relationship['@_Target'];
        if (
          typeof type === 'string' &&
          typeof target === 'string' &&
          MODEL_RELATIONSHIP.test(type)
        ) {
          return target.replace(/^\/+/, '');
        }
      }
    }
  } catch {
    // Fall through to the usual place.
  }
  return DEFAULT_MODEL_ENTRY;
}

/**
 * Reads up to `limit` bytes of an entry. With `wholeOnly`, an entry that is
 * bigger than `limit` gives null, and without it only the first `limit` bytes
 * are returned and the rest is never unpacked.
 */
function readEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry | undefined,
  limit: number,
  wholeOnly: boolean,
): Promise<Buffer | null> {
  return new Promise((done) => {
    if (
      entry === undefined ||
      entry.isEncrypted() ||
      (wholeOnly && entry.uncompressedSize > limit)
    ) {
      done(null);
      return;
    }
    zip.openReadStream(entry, (streamError, stream) => {
      if (streamError !== null) {
        done(null);
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      let finished = false;
      const finish = (value: Buffer | null) => {
        if (!finished) {
          finished = true;
          done(value);
        }
      };
      stream.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > limit) {
          chunks.push(chunk.subarray(0, chunk.length - (total - limit)));
          stream.destroy();
          finish(wholeOnly ? null : Buffer.concat(chunks));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', () => finish(wholeOnly ? null : Buffer.concat(chunks)));
      stream.on('end', () => finish(Buffer.concat(chunks)));
    });
  });
}

/**
 * Opens a 3MF, collects its entries, and gives them to `use` while the zip is
 * still open. The file is only read.
 */
function withEntries<T>(
  source: string | Buffer,
  use: (zip: yauzl.ZipFile, entries: Map<string, yauzl.Entry>) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const options = { lazyEntries: true, autoClose: false };
    const callback = (openError: Error | null, zip: yauzl.ZipFile | undefined) => {
      if (openError !== null || zip === undefined) {
        reject(openError ?? new Error('The 3MF could not be opened.'));
        return;
      }
      if (zip.entryCount > MAX_ENTRIES) {
        zip.close();
        reject(new Error(`The 3MF has too many entries (more than ${MAX_ENTRIES}).`));
        return;
      }
      const entries = new Map<string, yauzl.Entry>();
      zip.on('error', (error) => {
        zip.close();
        reject(error);
      });
      zip.on('entry', (entry: yauzl.Entry) => {
        // A zip may repeat a name. Keep the first one.
        if (!entries.has(entry.fileName)) {
          entries.set(entry.fileName, entry);
        }
        zip.readEntry();
      });
      zip.on('end', () => {
        use(zip, entries).then(
          (value) => {
            zip.close();
            resolve(value);
          },
          (error: unknown) => {
            zip.close();
            reject(error);
          },
        );
      });
      zip.readEntry();
    };
    if (typeof source === 'string') {
      yauzl.open(source, options, callback);
    } else {
      yauzl.fromBuffer(source, options, callback);
    }
  });
}

/**
 * Reads what a 3MF says about itself: the standard information at the top of
 * its model file, and the list of pictures stored in the project. Only the
 * zip's index, the small relationships file, and the first part of the model
 * file are read. Nothing is written, and the file is never modified. `source`
 * is the path of the file, or the file itself when it comes out of another zip.
 * Rejects if it is not a readable zip.
 */
export function readThreeMfContents(source: string | Buffer): Promise<ThreeMfContents> {
  return withEntries(source, async (zip, entries) => {
    const rels = await readEntry(zip, entries.get('_rels/.rels'), MAX_RELS_BYTES, true);
    const head = await readEntry(zip, entries.get(modelEntryName(rels)), MODEL_HEAD_BYTES, false);
    const info = parseThreeMfMetadata(head === null ? '' : head.toString('utf8'));

    const pictures: PictureEntry[] = [];
    for (const [name, entry] of entries) {
      if (
        isProjectPictureEntry(name) &&
        !entry.isEncrypted() &&
        entry.uncompressedSize > 0 &&
        entry.uncompressedSize <= HARD_MAX_PICTURE_BYTES
      ) {
        pictures.push({ name, size: entry.uncompressedSize });
      }
    }
    pictures.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    return { info, pictures: pictures.slice(0, MAX_LISTED_PICTURES) };
  });
}

/**
 * One project picture of a 3MF, unpacked in memory, or null if it is not
 * there, is too big, or its bytes are not the picture type its name says. Only
 * a name that `readThreeMfContents` could list is read.
 */
export function readThreeMfPicture(
  source: string | Buffer,
  entryName: string,
): Promise<Buffer | null> {
  if (!isProjectPictureEntry(entryName)) {
    return Promise.resolve(null);
  }
  return withEntries(source, async (zip, entries) => {
    const data = await readEntry(zip, entries.get(entryName), HARD_MAX_PICTURE_BYTES, true);
    return data !== null && data.length > 0 && pictureBytesMatch(entryName, data) ? data : null;
  });
}
