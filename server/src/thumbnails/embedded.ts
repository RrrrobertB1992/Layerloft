import { XMLParser } from 'fast-xml-parser';
import yauzl from 'yauzl';

/** The picture of a 3MF is only a small PNG. Anything bigger than this is not used. */
const MAX_PICTURE_BYTES = 4 * 1024 * 1024;
/** The biggest `_rels/.rels` that is read. */
const MAX_RELS_BYTES = 256 * 1024;
const MAX_ENTRIES = 20_000;
/** The smallest and biggest picture, in pixels, on each side. */
const MIN_SIDE = 16;
const MAX_SIDE = 4096;

/** The relationship type of the preview picture of a package, in the 3MF and OPC standards. */
const THUMBNAIL_TYPE = /\/relationships\/metadata\/thumbnail$/i;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const relationships = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  isArray: (name) => name === 'Relationship',
});

/** True if the bytes are a PNG of a sensible size. The picture itself is not decoded. */
export function isUsablePng(data: Buffer): boolean {
  if (data.length < 33 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return false;
  }
  // The first chunk is always IHDR: 4 bytes of length, its name, then the width and the height.
  if (data.readUInt32BE(8) !== 13 || data.toString('latin1', 12, 16) !== 'IHDR') {
    return false;
  }
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  return width >= MIN_SIDE && width <= MAX_SIDE && height >= MIN_SIDE && height <= MAX_SIDE;
}

/** The type of a picture, read from its first bytes, or null if it is not a PNG, JPEG, or WebP. */
export function pictureType(data: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    data.length >= 12 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * True if the bytes are a picture a zip may use as its thumbnail: a PNG of a
 * sensible size (see `isUsablePng`), a JPEG, or a WebP. Only the start of the
 * picture is looked at.
 */
export function isUsablePicture(data: Buffer): boolean {
  const type = pictureType(data);
  return type === 'image/png' ? isUsablePng(data) : type !== null;
}

/** The file that `_rels/.rels` names as the preview picture of the package, without a leading slash. */
function pictureName(rels: Buffer): string | null {
  const parsed = relationships.parse(rels) as Record<string, unknown>;
  const root = parsed['Relationships'];
  const list =
    typeof root === 'object' && root !== null
      ? (root as Record<string, unknown>)['Relationship']
      : undefined;
  if (!Array.isArray(list)) {
    return null;
  }
  for (const relationship of list as Record<string, unknown>[]) {
    const type = relationship['@_Type'];
    const target = relationship['@_Target'];
    if (typeof type === 'string' && typeof target === 'string' && THUMBNAIL_TYPE.test(type)) {
      return target.replace(/^\/+/, '');
    }
  }
  return null;
}

/**
 * The preview picture that a 3MF carries, as slicers like OrcaSlicer, Bambu
 * Studio, and PrusaSlicer save it, or null if there is none or it can't be
 * used. `source` is the path of the file, or its bytes (for a 3MF inside a zip).
 * Only the zip's index and that one picture are read: the model is not
 * loaded, nothing is written, and the file is never modified.
 */
export function readEmbeddedPicture(source: string | Buffer): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const callback = (openError: Error | null, zip: yauzl.ZipFile | undefined) => {
      if (openError !== null || zip === undefined) {
        reject(openError ?? new Error('The zip could not be opened.'));
        return;
      }
      const finish = (value: Buffer | null) => {
        zip.close();
        resolve(value);
      };
      if (zip.entryCount > MAX_ENTRIES) {
        finish(null);
        return;
      }

      const read = (entry: yauzl.Entry | undefined, limit: number): Promise<Buffer | null> =>
        new Promise((done) => {
          if (entry === undefined || entry.isEncrypted() || entry.uncompressedSize > limit) {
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
            stream.on('data', (chunk: Buffer) => {
              total += chunk.length;
              if (total > limit) {
                stream.destroy();
                done(null);
                return;
              }
              chunks.push(chunk);
            });
            stream.on('error', () => done(null));
            stream.on('end', () => done(Buffer.concat(chunks)));
          });
        });

      const entries = new Map<string, yauzl.Entry>();
      zip.on('error', (error) => {
        zip.close();
        reject(error);
      });
      zip.on('entry', (entry: yauzl.Entry) => {
        if (!entries.has(entry.fileName)) {
          entries.set(entry.fileName, entry);
        }
        zip.readEntry();
      });
      zip.on('end', () => {
        void (async () => {
          const rels = await read(entries.get('_rels/.rels'), MAX_RELS_BYTES);
          const name = rels === null ? null : pictureName(rels);
          const picture = name === null ? null : await read(entries.get(name), MAX_PICTURE_BYTES);
          finish(picture !== null && isUsablePng(picture) ? picture : null);
        })().catch((error: unknown) => {
          zip.close();
          reject(error);
        });
      });
      zip.readEntry();
    };
    if (typeof source === 'string') {
      yauzl.open(source, { lazyEntries: true, autoClose: false }, callback);
    } else {
      yauzl.fromBuffer(source, { lazyEntries: true }, callback);
    }
  });
}
