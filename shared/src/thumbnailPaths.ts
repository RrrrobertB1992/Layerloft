const HASH = /^[0-9a-f]{64}$/;

/**
 * True for the name of a thumbnail: the hash of a file, or, for a piece of a
 * zip, `<hash of the zip>/<hash of the name of the piece>`.
 */
export function isThumbnailKey(key: string): boolean {
  const names = key.split('/');
  return (names.length === 1 || names.length === 2) && names.every((name) => HASH.test(name));
}

/**
 * The folder that holds a thumbnail, relative to the folder of the per-file
 * data, with `/` between the names: `<first two letters of the hash>/<hash>`
 * for a file, and `<first two letters>/<zip hash>/parts/<piece hash>` for a
 * piece of a zip, inside the folder of the zip. The thumbnail is
 * `thumbnail.png` in it. Null if `key` is not a thumbnail name.
 */
export function thumbnailFolder(key: string): string | null {
  if (!isThumbnailKey(key)) {
    return null;
  }
  const [file = '', piece] = key.split('/');
  const folder = `${file.slice(0, 2)}/${file}`;
  return piece === undefined ? folder : `${folder}/parts/${piece}`;
}
