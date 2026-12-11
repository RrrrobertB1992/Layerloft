import { demoPartPath, type Model, type SamplesResponse } from '@layerloft/shared';
import type { LibraryApi } from './api';

const NOT_IN_DEMO = 'This is not available in the demo.';

function unavailable(): Promise<never> {
  return Promise.reject(new Error(NOT_IN_DEMO));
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
    return ((await response.json()) as SamplesResponse).samples;
  }

  return {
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
    setFolderAutoScan: unavailable,
    // The demo has no notes, so there is nothing to search.
    listNotes: () => Promise.resolve([]),
    getNotes: unavailable,
    setNotes: unavailable,
    listTags: () => Promise.resolve([]),
    createTag: unavailable,
    renameTag: unavailable,
    deleteTag: unavailable,
    addModelTag: unavailable,
    removeModelTag: unavailable,
    subscribe: () => () => undefined,
    // The sample files are copied next to the page, and their paths are relative to it.
    fileUrl: (file) => file.path,
    // The pieces of the sample zips are unpacked into the demo when it is built.
    partUrl: (_file, part) => demoPartPath(part),
    // The demo's thumbnails are drawn when it is built, one per file hash.
    thumbnailUrl: (model) => `thumbnails/${model.hash}.png`,
    partThumbnailUrl: (part) => `thumbnails/${part.thumbnail}.png`,
  };
}
