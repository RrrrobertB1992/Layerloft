import type { Model } from '@layerloft/shared';

/** The sample names the demo is built with, in the order the demo data lists them. */
export const SAMPLE_NAMES = [
  'traffic-cone-all-in-one.zip',
  'traffic-cone-materials.obj',
  'traffic-cone-orca.3mf',
  'traffic-cone-parts.zip',
  'traffic-cone-vertex-colors.obj',
  'traffic-cone.3mf',
  'traffic-cone.obj',
  'traffic-cone.stl',
];

/** Samples shaped like the ones in `demo-data.json`. */
export function demoSamples(): Model[] {
  return SAMPLE_NAMES.map((name, index) => {
    const id = -(index + 1);
    const path = `samples/${name}`;
    const hash = `${String(index + 1).padStart(2, '0')}${'a'.repeat(62)}`;
    return {
      id,
      path,
      name,
      size: 1000 * (index + 1),
      mtimeMs: 1,
      hash,
      status: 'present',
      source: 'sample',
      firstSeenAt: '2026-12-01T10:00:00.000Z',
      lastSeenAt: '2026-12-01T10:00:00.000Z',
      missingSince: null,
      files: [
        {
          id,
          path,
          name,
          size: 1000,
          mtimeMs: 1,
          hash,
          status: 'present',
          missingSince: null,
          parts: [],
        },
      ],
      tags: [],
      hasNotes: false,
    } as Model;
  });
}
