import {
  demoInfoPath,
  demoPartInfoPath,
  demoPartPicturePath,
  demoPartPath,
  demoPicturePath,
  type FileInfoResponse,
  type SamplesResponse,
  thumbnailFolder,
} from '@layerloft/shared';
import type { LibraryApi } from './api';
import { createDemoLibrary, type DemoLibrary } from './demoLibrary';

/** Where the demo keeps the thumbnail with this name (see `thumbnailFolder`). A name without one gives a 404. */
function demoThumbnailUrl(key: string): string {
  const folder = thumbnailFolder(key);
  return folder === null ? 'files/no-thumbnail.png' : `files/${folder}/thumbnail.png`;
}

/**
 * The library for the static demo. It has no server: the sample models, read
 * from `demo-data.json` next to the page, stand in for a folder of models (see
 * `createDemoLibrary`), so everything works as with a Layerloft server. Changes
 * are kept in memory only and are gone when the page is reloaded. Nothing is
 * saved anywhere, and nothing is sent anywhere except requests for the demo's
 * own files.
 */
export function createDemoApi(dataUrl = './demo-data.json'): LibraryApi {
  let loading: Promise<DemoLibrary> | undefined;
  let library: DemoLibrary | undefined;

  async function loadLibrary(): Promise<DemoLibrary> {
    const response = await fetch(dataUrl);
    if (!response.ok) {
      throw new Error(`The demo data could not be loaded (status ${response.status}).`);
    }
    library = createDemoLibrary(((await response.json()) as SamplesResponse).samples);
    return library;
  }

  /** The demo library, loaded the first time it is needed. */
  function ready(): Promise<DemoLibrary> {
    loading ??= loadLibrary();
    // Try again next time if loading failed.
    loading.catch(() => {
      loading = undefined;
    });
    return loading;
  }

  /** Runs a call on the library. A refusal comes back as a rejected promise, like from the server. */
  async function run<T>(call: (current: DemoLibrary) => T): Promise<T> {
    return call(await ready());
  }

  /** The address of a file's bytes: the sample file it stands for, copied next to the page. */
  function samplePath(filePath: string): string {
    return library?.sampleFor(filePath)?.path ?? filePath;
  }

  return {
    listModels: () => run((current) => current.listModels()),
    listSamples: () => run((current) => current.listSamples()),
    scan: () => run((current) => current.scan()),
    listFolders: () => run((current) => current.listFolders()),
    addFolder: (path, recursive) => run((current) => current.addFolder(path, recursive)),
    removeFolder: (id) => run((current) => current.removeFolder(id)),
    browse: (path) => run((current) => current.browse(path)),
    setFolderAutoScan: (id, autoScan) => run((current) => current.setFolderAutoScan(id, autoScan)),
    updateFolder: (id, changes) => run((current) => current.updateFolder(id, changes)),
    // Every change is made in this page, so there is nothing else to listen to.
    subscribe: () => () => undefined,
    listNotes: () => run((current) => current.listNotes()),
    getNotes: (modelId) => run((current) => current.getNotes(modelId)),
    setNotes: (modelId, text) => run((current) => current.setNotes(modelId, text)),
    listTags: () => run((current) => current.listTags()),
    createTag: (name) => run((current) => current.createTag(name)),
    renameTag: (id, name) => run((current) => current.renameTag(id, name)),
    deleteTag: (id) => run((current) => current.deleteTag(id)),
    addModelTag: (modelId, name) => run((current) => current.addModelTag(modelId, name)),
    removeModelTag: (modelId, tagId) => run((current) => current.removeModelTag(modelId, tagId)),
    getSettings: () => run((current) => current.getSettings()),
    saveSettings: (settings) => run((current) => current.saveSettings(settings)),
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
    fileUrl: (file) => samplePath(file.path),
    // The pieces of the sample zips are unpacked into the demo when it is built.
    partUrl: (_file, part) => demoPartPath(part),
    // The demo's thumbnails are drawn when it is built, in the folder of each file.
    thumbnailUrl: (model) => demoThumbnailUrl(model.hash),
    partThumbnailUrl: (part) => demoThumbnailUrl(part.thumbnail),
  };
}
