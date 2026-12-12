import {
  DEFAULT_SERVER_SETTINGS,
  demoInfoPath,
  demoPartInfoPath,
  demoPartPicturePath,
  demoPartPath,
  demoPicturePath,
  type FileInfoResponse,
  type Model,
  type SamplesResponse,
  type Tag,
  type TagSummary,
  thumbnailFolder,
} from '@layerloft/shared';
import type { LibraryApi } from './api';

const NOT_IN_DEMO = 'This is not available in the demo.';

/** Where the demo keeps the thumbnail with this name (see `thumbnailFolder`). A name without one gives a 404. */
function demoThumbnailUrl(key: string): string {
  const folder = thumbnailFolder(key);
  return folder === null ? 'files/no-thumbnail.png' : `files/${folder}/thumbnail.png`;
}

function unavailable(): Promise<never> {
  return Promise.reject(new Error(NOT_IN_DEMO));
}

/**
 * The tags the demo shows, and the sample models that have them. They exist
 * only in the demo, so tags can be previewed. Nothing in the real library has
 * them. `traffic-cone.obj` and `traffic-cone.stl` stay untagged on purpose, so
 * the Untagged choice has something to show.
 */
const DEMO_TAGS: { tag: Tag; models: string[] }[] = [
  {
    tag: { id: 1, name: 'Traffic cone' },
    models: [
      'traffic-cone.3mf',
      'traffic-cone-orca.3mf',
      'traffic-cone-parts.zip',
      'traffic-cone-all-in-one.zip',
      'traffic-cone-materials.obj',
      'traffic-cone-vertex-colors.obj',
    ],
  },
  {
    tag: { id: 2, name: 'Multicolor' },
    models: [
      'traffic-cone-vertex-colors.obj',
      'traffic-cone-materials.obj',
      'traffic-cone-orca.3mf',
      'traffic-cone-all-in-one.zip',
    ],
  },
  { tag: { id: 3, name: 'Print-tested' }, models: ['traffic-cone.3mf', 'traffic-cone-orca.3mf'] },
];

/** The sample models with the demo tags on them. */
function withDemoTags(samples: Model[]): Model[] {
  return samples.map((sample) => ({
    ...sample,
    tags: DEMO_TAGS.filter((entry) => entry.models.includes(sample.name)).map((entry) => entry.tag),
  }));
}

/** The demo tags, with how many samples have each. */
function demoTagSummaries(samples: Model[]): TagSummary[] {
  return DEMO_TAGS.map(({ tag }) => ({
    ...tag,
    modelCount: samples.filter((sample) => sample.tags.some((t) => t.id === tag.id)).length,
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The library for the static demo. It has no server and no library of its own,
 * only the sample models, read from `demo-data.json` next to the page. Nothing
 * is saved anywhere, and nothing is sent anywhere except that one file request.
 */
export function createDemoApi(dataUrl = './demo-data.json'): LibraryApi {
  let samples: Promise<Model[]> | undefined;

  async function loadSamples(): Promise<Model[]> {
    const response = await fetch(dataUrl);
    if (!response.ok) {
      throw new Error(`The demo data could not be loaded (status ${response.status}).`);
    }
    return withDemoTags(((await response.json()) as SamplesResponse).samples);
  }

  const api: LibraryApi = {
    listModels: () => Promise.resolve([]),
    listSamples: () => {
      samples ??= loadSamples();
      // Try again next time if loading failed.
      samples.catch(() => {
        samples = undefined;
      });
      return samples;
    },
    scan: unavailable,
    listFolders: () => Promise.resolve([]),
    addFolder: unavailable,
    removeFolder: unavailable,
    browse: unavailable,
    updateFolder: unavailable,
    setFolderAutoScan: unavailable,
    // The demo has no notes, so there is nothing to search.
    listNotes: () => Promise.resolve([]),
    getNotes: unavailable,
    setNotes: unavailable,
    listTags: async () => demoTagSummaries(await api.listSamples()),
    createTag: unavailable,
    renameTag: unavailable,
    deleteTag: unavailable,
    addModelTag: unavailable,
    removeModelTag: unavailable,
    subscribe: () => () => undefined,
    // What the sample 3MF files say about themselves is read when the demo is built.
    getFileInfo: async (file) => {
      if (!file.name.toLowerCase().endsWith('.3mf')) {
        return { info: null, pictures: [] };
      }
      const response = await fetch(demoInfoPath(file.id));
      if (!response.ok) {
        return { info: null, pictures: [] };
      }
      return (await response.json()) as FileInfoResponse;
    },
    pictureUrl: (file, picture) => demoPicturePath(file.id, picture),
    // The demo has no G-code samples.
    getGcodeInfo: async () => ({ info: null }),
    // The demo draws no thumbnails, so it shows the default and can't change it.
    getSettings: async () => ({ ...DEFAULT_SERVER_SETTINGS }),
    saveSettings: unavailable,
    getPartInfo: async (part) => {
      if (!part.name.toLowerCase().endsWith('.3mf')) {
        return { info: null, pictures: [] };
      }
      const response = await fetch(demoPartInfoPath(part.id));
      if (!response.ok) {
        return { info: null, pictures: [] };
      }
      return (await response.json()) as FileInfoResponse;
    },
    partPictureUrl: (part, picture) => demoPartPicturePath(part.id, picture),
    // The sample files are copied next to the page, and their paths are relative to it.
    fileUrl: (file) => file.path,
    // The pieces of the sample zips are unpacked into the demo when it is built.
    partUrl: (_file, part) => demoPartPath(part),
    // The demo's thumbnails are drawn when it is built, in the folder of each file.
    thumbnailUrl: (model) => demoThumbnailUrl(model.hash),
    partThumbnailUrl: (part) => demoThumbnailUrl(part.thumbnail),
  };
  return api;
}
