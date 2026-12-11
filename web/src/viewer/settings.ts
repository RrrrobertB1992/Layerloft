export interface PreviewSettings {
  /** Whether the 3D preview shows at all. */
  enabled: boolean;
  /** Files larger than this get a warning on the load button, in megabytes. */
  maxSizeMb: number;
  /** Load the 3D view without a click. Files over `maxSizeMb` still wait for one. */
  autoLoad: boolean;
}

export const DEFAULT_PREVIEW_SETTINGS: PreviewSettings = {
  enabled: true,
  maxSizeMb: 25,
  autoLoad: false,
};
export const MIN_PREVIEW_SIZE_MB = 1;
export const MAX_PREVIEW_SIZE_MB = 2000;

const STORAGE_KEY = 'layerloft.previewSettings';

/** A size limit that makes sense, or null. */
export function validMaxSizeMb(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_PREVIEW_SIZE_MB &&
    value <= MAX_PREVIEW_SIZE_MB
    ? value
    : null;
}

/**
 * The preview settings of this browser. They are a display preference of the
 * device that views the model, so they live in the browser and are not sent
 * anywhere. Storage can be missing or full, so every access can fail quietly.
 */
export function loadPreviewSettings(): PreviewSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      enabled?: unknown;
      maxSizeMb?: unknown;
      autoLoad?: unknown;
    } | null;
    return {
      enabled:
        typeof stored?.enabled === 'boolean' ? stored.enabled : DEFAULT_PREVIEW_SETTINGS.enabled,
      maxSizeMb: validMaxSizeMb(stored?.maxSizeMb) ?? DEFAULT_PREVIEW_SETTINGS.maxSizeMb,
      autoLoad:
        typeof stored?.autoLoad === 'boolean' ? stored.autoLoad : DEFAULT_PREVIEW_SETTINGS.autoLoad,
    };
  } catch {
    return DEFAULT_PREVIEW_SETTINGS;
  }
}

export function savePreviewSettings(settings: PreviewSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The setting still applies until the page is closed.
  }
}

const COLORS_KEY = 'layerloft.slicerColors';

/** Whether the viewer shows the colors of slicer files. On unless it was turned off. */
export function loadSlicerColorsOn(): boolean {
  try {
    return window.localStorage.getItem(COLORS_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveSlicerColorsOn(on: boolean): void {
  try {
    window.localStorage.setItem(COLORS_KEY, String(on));
  } catch {
    // The choice still applies until the page is closed.
  }
}
