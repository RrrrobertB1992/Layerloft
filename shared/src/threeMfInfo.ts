/**
 * What a 3MF says about itself: the standard metadata at the top of its model
 * file, and the pictures a person stored in the project (OrcaSlicer and Bambu
 * Studio keep them in `Auxiliaries/Model Pictures/`). Everything here only
 * reads text. Nothing is fetched, and no HTML is ever kept.
 */

/** The standard information of a 3MF. An empty string means the file has none of it. */
export interface ThreeMfInfo {
  title: string;
  designer: string;
  /** Plain text. A description that was written as HTML is turned into text, and its links and images are dropped. */
  description: string;
  license: string;
  copyright: string;
  /** As written in the file. Slicers rarely fill it in, and the format is free-form. */
  creationDate: string;
  modificationDate: string;
  /** The program that saved the file. */
  application: string;
  /** The unit of the model, for example `millimeter`. */
  unit: string;
}

/** One picture stored in the project. Its bytes are read from the 3MF when it is shown. */
export interface ProjectPicture {
  /** Position in the list, sorted by name. The picture is asked for by this number. */
  index: number;
  /** The name of the picture, without its folder. */
  name: string;
  /** Size in bytes, unpacked. */
  size: number;
}

/** Response body of `GET /api/files/:id/info`. */
export interface FileInfoResponse {
  /** Null if the file is not a 3MF, or has not been read yet, or could not be read. */
  info: ThreeMfInfo | null;
  pictures: ProjectPicture[];
}

/**
 * The folder in a 3MF where slicers keep the pictures of the project. Only
 * this folder counts: the previews that a slicer draws itself (`Metadata/`,
 * `Auxiliaries/.thumbnails/`) and the designer's profile picture are not
 * project pictures.
 */
export const PROJECT_PICTURE_FOLDER = 'Auxiliaries/Model Pictures/';

/** The picture types that are shown. SVG is left out on purpose, because it can carry scripts. */
const PICTURE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** At most this many pictures are listed for one file, whatever the settings allow. */
export const MAX_LISTED_PICTURES = 50;
/** A picture bigger than this is never unpacked, whatever the settings allow. */
export const HARD_MAX_PICTURE_BYTES = 10 * 1024 * 1024;

/** The content type of a picture file name, or null if it is not a type that is shown. */
export function pictureContentType(name: string): string | null {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? null : (PICTURE_TYPES[name.slice(dot).toLowerCase()] ?? null);
}

/** The file extension to keep a picture under (`png`, `jpg` or `webp`), or null if it is not a type that is shown. */
export function pictureFileExtension(name: string): 'png' | 'jpg' | 'webp' | null {
  const type = pictureContentType(name);
  return type === 'image/png'
    ? 'png'
    : type === 'image/jpeg'
      ? 'jpg'
      : type === 'image/webp'
        ? 'webp'
        : null;
}

/** Where the static demo keeps what a sample 3MF says about itself, next to `demo-data.json`. */
export function demoInfoPath(fileId: number): string {
  return `info/${Math.abs(fileId)}.json`;
}

/** Where the static demo keeps one project picture of a sample 3MF. Named by numbers and type only. */
export function demoPicturePath(fileId: number, picture: { index: number; name: string }): string {
  return `pictures/${Math.abs(fileId)}/${picture.index}.${pictureFileExtension(picture.name) ?? 'png'}`;
}

/** Where the static demo keeps what a 3MF inside a sample zip says about itself. Named by the number of the piece. */
export function demoPartInfoPath(partId: number): string {
  return `part-info/${Math.abs(partId)}.json`;
}

/** Where the static demo keeps one project picture of a 3MF inside a sample zip. */
export function demoPartPicturePath(
  partId: number,
  picture: { index: number; name: string },
): string {
  return `part-pictures/${Math.abs(partId)}/${picture.index}.${pictureFileExtension(picture.name) ?? 'png'}`;
}

/** True for a zip entry that is a project picture: a picture directly inside the picture folder. */
export function isProjectPictureEntry(entryName: string): boolean {
  if (!entryName.startsWith(PROJECT_PICTURE_FOLDER)) {
    return false;
  }
  const base = entryName.slice(PROJECT_PICTURE_FOLDER.length);
  return (
    base !== '' && !base.includes('/') && !base.startsWith('.') && pictureContentType(base) !== null
  );
}

/** True if the picture magic bytes match the type its name claims. */
export function pictureBytesMatch(name: string, head: Uint8Array): boolean {
  const type = pictureContentType(name);
  const at = (i: number) => head[i];
  if (type === 'image/png') {
    return (
      head.length >= 8 &&
      at(0) === 0x89 &&
      at(1) === 0x50 &&
      at(2) === 0x4e &&
      at(3) === 0x47 &&
      at(4) === 0x0d &&
      at(5) === 0x0a &&
      at(6) === 0x1a &&
      at(7) === 0x0a
    );
  }
  if (type === 'image/jpeg') {
    return head.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
  }
  if (type === 'image/webp') {
    // "RIFF", four bytes of size, then "WEBP".
    return (
      head.length >= 12 &&
      at(0) === 0x52 &&
      at(1) === 0x49 &&
      at(2) === 0x46 &&
      at(3) === 0x46 &&
      at(8) === 0x57 &&
      at(9) === 0x45 &&
      at(10) === 0x42 &&
      at(11) === 0x50
    );
  }
  return false;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const ENTITY = /&(?:(amp|lt|gt|quot|apos|nbsp)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi;

/** Replaces `&amp;`, `&#34;` and the like, once. Anything that is not a real character is dropped. */
function decodeEntities(text: string): string {
  return text.replace(ENTITY, (_match, named?: string, decimal?: string, hex?: string) => {
    if (named !== undefined) {
      return NAMED_ENTITIES[named.toLowerCase()] ?? '';
    }
    const code = decimal !== undefined ? Number(decimal) : Number.parseInt(hex ?? '', 16);
    const printable = code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
    return printable || code === 0x09 || code === 0x0a ? String.fromCodePoint(code) : '';
  });
}

const NON_BREAKING_SPACE = new RegExp('\\u00a0', 'g');

const HAS_ENTITY = /&(?:amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/i;

/**
 * A description as plain text. Slicers and model sites often save it as HTML,
 * and sometimes the HTML is escaped again inside the XML, so the text is
 * decoded until no entities are left (a few times at most), and then the tags
 * are turned into line breaks or dropped. Pictures and links are never kept
 * or loaded.
 */
export function descriptionToText(raw: string): string {
  let text = decodeEntities(raw);
  for (let pass = 0; pass < 3 && HAS_ENTITY.test(text); pass++) {
    text = decodeEntities(text);
  }
  text = text
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|ul|ol|tr)\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]*>/g, '')
    .replace(NON_BREAKING_SPACE, ' ')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

const LIMITS = {
  title: 200,
  designer: 200,
  description: 4000,
  license: 200,
  copyright: 300,
  date: 64,
  application: 120,
  unit: 20,
} as const;

/** A short value, trimmed and cut. Slicers write `[]` for an empty list. */
function shortValue(raw: string | undefined, limit: number): string {
  const text = decodeEntities(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '[]' ? '' : text.slice(0, limit);
}

function unwrapCdata(text: string): string {
  const match = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
  // CDATA text is not escaped, so it is escaped here to be decoded like the rest.
  return match === null ? text : (match[1] ?? '').replace(/&/g, '&amp;');
}

const METADATA = /<metadata\b([^>]*?)(?:\/>|>([\s\S]*?)<\/metadata\s*>)/gi;
const NAME_ATTRIBUTE = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

/**
 * Reads the standard information from the start of a 3MF's model file (the
 * text before `<resources`). A file that is cut off in the middle still gives
 * what came before the cut. A file with none of it gives empty fields, so
 * check `hasThreeMfInfo`.
 */
export function parseThreeMfMetadata(head: string): ThreeMfInfo {
  const resources = head.search(/<resources\b|<build\b/i);
  const region = resources < 0 ? head : head.slice(0, resources);
  const rootTag = /<model\b[^>]*>/i.exec(region)?.[0] ?? '';
  const unit = /\bunit\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(rootTag);

  // The first non-empty value of a key wins, and keys are case sensitive.
  const values = new Map<string, string>();
  for (const match of region.matchAll(METADATA)) {
    const nameMatch = NAME_ATTRIBUTE.exec(match[1] ?? '');
    const name = nameMatch?.[1] ?? nameMatch?.[2];
    const value = unwrapCdata(match[2] ?? '');
    if (name !== undefined && value.trim() !== '' && !values.has(name)) {
      values.set(name, value);
    }
  }
  const first = (...names: string[]): string | undefined =>
    names.map((name) => values.get(name)).find((value) => value !== undefined);

  const description = descriptionToText(first('Description') ?? '');
  return {
    title: shortValue(first('Title'), LIMITS.title),
    designer: shortValue(first('Designer'), LIMITS.designer),
    description: description.slice(0, LIMITS.description),
    license: shortValue(first('License', 'LicenseTerms'), LIMITS.license),
    copyright: shortValue(first('Copyright', 'CopyRight'), LIMITS.copyright),
    creationDate: shortValue(first('CreationDate'), LIMITS.date),
    modificationDate: shortValue(first('ModificationDate'), LIMITS.date),
    application: shortValue(first('Application'), LIMITS.application),
    unit: shortValue(unit?.[1] ?? unit?.[2], LIMITS.unit),
  };
}

/** True if the file says anything about itself. The unit alone does not count. */
export function hasThreeMfInfo(info: ThreeMfInfo): boolean {
  return (
    info.title !== '' ||
    info.designer !== '' ||
    info.description !== '' ||
    info.license !== '' ||
    info.copyright !== '' ||
    info.creationDate !== '' ||
    info.modificationDate !== '' ||
    info.application !== ''
  );
}
