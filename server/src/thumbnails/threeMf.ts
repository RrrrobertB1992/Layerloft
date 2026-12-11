import yauzl from 'yauzl';
import { MeshError, needed3mfFile, parse3mfFiles, type Mesh } from '@layerloft/shared/threeMf';

/** The biggest model description (the XML) that is read from a 3MF. */
const MAX_XML_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 200;

/** Reads some files of a zip into memory. Nothing is written to disk. */
function readZipFiles(
  zipData: Buffer,
  wanted: (name: string) => boolean,
): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipData, { lazyEntries: true }, (openError, zip) => {
      if (openError !== null) {
        reject(openError);
        return;
      }
      const files = new Map<string, Buffer>();
      let total = 0;
      zip.on('error', reject);
      zip.on('end', () => resolve(files));
      zip.on('entry', (entry: yauzl.Entry) => {
        if (!wanted(entry.fileName) || entry.isEncrypted()) {
          zip.readEntry();
          return;
        }
        total += entry.uncompressedSize;
        if (total > MAX_XML_BYTES || files.size >= MAX_FILES) {
          zip.close();
          reject(new MeshError('the 3MF description is too big'));
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError !== null) {
            reject(streamError);
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

/** Reads the shape of a 3MF, with its colors. */
export async function parse3mf(data: Buffer): Promise<Mesh> {
  return parse3mfFiles(await readZipFiles(data, needed3mfFile));
}
