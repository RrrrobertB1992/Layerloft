import {
  cleanNotes,
  cleanTagName,
  DEFAULT_SERVER_SETTINGS,
  demoInfoPath,
  demoPartInfoPath,
  demoPartPicturePath,
  demoPartPath,
  demoPicturePath,
  type FileInfoResponse,
  type Model,
  type NoteEntry,
  type RemoveTagResponse,
  type SamplesResponse,
  type Tag,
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

/**
 * What a visitor changed in the demo: tags and notes. It lives only in memory,
 * so reloading the page puts everything back as it was built. Nothing is saved
 * or sent anywhere.
 */
interface DemoState {
  tags: Tag[];
  /** The tag ids of each sample, by sample id. */
  links: Map<number, Set<number>>;
  notes: Map<number, string>;
  nextTagId: number;
}

function startingState(samples: Model[]): DemoState {
  const links = new Map<number, Set<number>>();
  for (const { tag, models } of DEMO_TAGS) {
    for (const sample of samples.filter((candidate) => models.includes(candidate.name))) {
      links.set(sample.id, (links.get(sample.id) ?? new Set()).add(tag.id));
    }
  }
  return {
    tags: DEMO_TAGS.map((entry) => ({ ...entry.tag })),
    links,
    notes: new Map(),
    nextTagId: Math.max(...DEMO_TAGS.map((entry) => entry.tag.id)) + 1,
  };
}

function byName(a: Tag, b: Tag): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id - b.id;
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * The library for the static demo. It has no server and no library of its own,
 * only the sample models, read from `demo-data.json` next to the page. Tags and
 * notes can be tried: changes are kept in memory only and are gone when the page
 * is reloaded. Nothing is saved anywhere, and nothing is sent anywhere except
 * that one file request.
 */
export function createDemoApi(dataUrl = './demo-data.json'): LibraryApi {
  let samples: Promise<Model[]> | undefined;
  let state: DemoState | undefined;

  async function loadSamples(): Promise<Model[]> {
    const response = await fetch(dataUrl);
    if (!response.ok) {
      throw new Error(`The demo data could not be loaded (status ${response.status}).`);
    }
    const loaded = ((await response.json()) as SamplesResponse).samples;
    state ??= startingState(loaded);
    return loaded;
  }

  /** The loaded samples and the state that goes with them. */
  async function ready(): Promise<{ list: Model[]; state: DemoState }> {
    const list = await api.listSamples();
    return { list, state: state! };
  }

  function tagsOf(current: DemoState, modelId: number): Tag[] {
    const ids = current.links.get(modelId) ?? new Set<number>();
    return current.tags.filter((tag) => ids.has(tag.id)).sort(byName);
  }

  function requireSample(list: Model[], modelId: number): void {
    if (!list.some((sample) => sample.id === modelId)) {
      throw new Error('This model isn’t in the demo.');
    }
  }

  /** The tag with this name, made first if it is new. Names are not case sensitive. */
  function findOrMakeTag(current: DemoState, name: string): Tag {
    const cleaned = cleanTagName(name);
    if (cleaned === null) {
      throw new Error('Tag names are 1 to 40 characters, without control characters.');
    }
    const existing = current.tags.find((tag) => sameName(tag.name, cleaned));
    if (existing !== undefined) {
      return existing;
    }
    const made = { id: current.nextTagId++, name: cleaned };
    current.tags.push(made);
    return made;
  }

  const api: LibraryApi = {
    listModels: () => Promise.resolve([]),
    listSamples: async () => {
      samples ??= loadSamples();
      // Try again next time if loading failed.
      samples.catch(() => {
        samples = undefined;
        state = undefined;
      });
      const loaded = await samples;
      const current = state!;
      return loaded.map((sample) => ({
        ...sample,
        tags: tagsOf(current, sample.id),
        hasNotes: current.notes.has(sample.id),
      }));
    },
    scan: unavailable,
    listFolders: () => Promise.resolve([]),
    addFolder: unavailable,
    removeFolder: unavailable,
    browse: unavailable,
    updateFolder: unavailable,
    setFolderAutoScan: unavailable,
    listNotes: async () => {
      const { list, state: current } = await ready();
      return list.flatMap((sample): NoteEntry[] => {
        const notes = current.notes.get(sample.id);
        return notes === undefined ? [] : [{ id: sample.id, notes }];
      });
    },
    getNotes: async (modelId) => {
      const { list, state: current } = await ready();
      requireSample(list, modelId);
      return current.notes.get(modelId) ?? '';
    },
    setNotes: async (modelId, text) => {
      const { list, state: current } = await ready();
      requireSample(list, modelId);
      const cleaned = cleanNotes(text);
      if (cleaned === null) {
        throw new Error('This note is too long or has characters that aren’t allowed.');
      }
      if (cleaned === '') {
        current.notes.delete(modelId);
      } else {
        current.notes.set(modelId, cleaned);
      }
      return cleaned;
    },
    listTags: async () => {
      const { list, state: current } = await ready();
      return [...current.tags].sort(byName).map((tag) => ({
        ...tag,
        modelCount: list.filter((sample) => current.links.get(sample.id)?.has(tag.id) === true)
          .length,
      }));
    },
    createTag: async (name) => {
      const { state: current } = await ready();
      const cleaned = cleanTagName(name);
      if (cleaned !== null && current.tags.some((tag) => sameName(tag.name, cleaned))) {
        throw new Error('A tag with this name already exists.');
      }
      return { ...findOrMakeTag(current, name) };
    },
    renameTag: async (id, name) => {
      const { state: current } = await ready();
      const tag = current.tags.find((candidate) => candidate.id === id);
      if (tag === undefined) {
        throw new Error('This tag doesn’t exist.');
      }
      const cleaned = cleanTagName(name);
      if (cleaned === null) {
        throw new Error('Tag names are 1 to 40 characters, without control characters.');
      }
      if (current.tags.some((other) => other.id !== id && sameName(other.name, cleaned))) {
        throw new Error('A tag with this name already exists.');
      }
      tag.name = cleaned;
      return { ...tag };
    },
    deleteTag: async (id): Promise<RemoveTagResponse> => {
      const { list, state: current } = await ready();
      const index = current.tags.findIndex((tag) => tag.id === id);
      if (index === -1) {
        throw new Error('This tag doesn’t exist.');
      }
      const removedFrom = list.filter((sample) => current.links.get(sample.id)?.has(id)).length;
      current.tags.splice(index, 1);
      for (const ids of current.links.values()) {
        ids.delete(id);
      }
      return { modelCount: removedFrom };
    },
    addModelTag: async (modelId, name) => {
      const { list, state: current } = await ready();
      requireSample(list, modelId);
      const tag = findOrMakeTag(current, name);
      current.links.set(modelId, (current.links.get(modelId) ?? new Set()).add(tag.id));
      return tagsOf(current, modelId);
    },
    removeModelTag: async (modelId, tagId) => {
      const { list, state: current } = await ready();
      requireSample(list, modelId);
      current.links.get(modelId)?.delete(tagId);
      return tagsOf(current, modelId);
    },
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
