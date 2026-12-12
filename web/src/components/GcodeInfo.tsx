import {
  hasGcodeInfo,
  isGcodeName,
  type GcodeInfo,
  type GcodeInfoResponse,
  type ModelFile,
} from '@layerloft/shared';
import { useEffect, useMemo, useState } from 'react';

/** A print time as `2 h 5 min`, `45 min`, or `1 d 3 h`. */
export function printTimeText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) {
    return 'under 1 min';
  }
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  }
  if (hours > 0) {
    return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  }
  return `${rest} min`;
}

const round = (value: number, digits: number): string =>
  value.toLocaleString(undefined, { maximumFractionDigits: digits });

/** The filament used, as grams and meters when both are known: `12.3 g (4.12 m)`. */
export function filamentText(info: GcodeInfo): string {
  const grams = info.filamentGrams === null ? null : `${round(info.filamentGrams, 1)} g`;
  const meters = info.filamentMm === null ? null : `${round(info.filamentMm / 1000, 2)} m`;
  if (grams !== null && meters !== null) {
    return `${grams} (${meters})`;
  }
  return grams ?? meters ?? '';
}

function Facts({ info }: { info: GcodeInfo }) {
  const facts: [string, string][] = [
    ['Print time', info.printSeconds === null ? '' : printTimeText(info.printSeconds)],
    ['Filament', filamentText(info)],
    ['Layer height', info.layerHeightMm === null ? '' : `${round(info.layerHeightMm, 3)} mm`],
    ['Sliced with', info.slicer ?? ''],
  ];
  return (
    <dl className="detail-facts">
      {facts
        .filter(([, value]) => value !== '')
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd title={value}>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/**
 * What the slicer wrote about the print in the G-code files of a model: the
 * print time, the filament used, the layer height, and the slicer. Nothing is
 * shown, not even the heading, for a model without G-code files or a file
 * that says none of it. This is read-only: Layerloft never changes the file.
 *
 * Like the 3MF information, this is a plain first layout that moves into the
 * redesigned model page.
 */
export function GcodeInfoSection({
  files,
  loadGcodeInfo,
  retryKey,
}: {
  files: ModelFile[];
  loadGcodeInfo: (file: ModelFile) => Promise<GcodeInfoResponse>;
  retryKey: number;
}) {
  const [responses, setResponses] = useState<ReadonlyMap<number, GcodeInfo>>(new Map());
  const gcodeFiles = useMemo(
    () => files.filter((file) => file.status === 'present' && isGcodeName(file.name)),
    [files],
  );

  useEffect(() => {
    let current = true;
    for (const file of gcodeFiles) {
      loadGcodeInfo(file).then(
        ({ info }) => {
          if (current && info !== null) {
            setResponses((before) => new Map(before).set(file.id, info));
          }
        },
        () => {
          // The information is only extra. A page without it is still complete.
        },
      );
    }
    return () => {
      current = false;
    };
  }, [gcodeFiles, loadGcodeInfo, retryKey]);

  const shown = gcodeFiles.filter((file) => {
    const info = responses.get(file.id);
    return info !== undefined && hasGcodeInfo(info);
  });
  if (shown.length === 0) {
    return null;
  }
  return (
    <>
      <h3>G-code information</h3>
      {shown.map((file) => (
        <div className="project-info" key={file.id}>
          {shown.length > 1 && <p className="project-info-file">{file.name}</p>}
          <Facts info={responses.get(file.id) as GcodeInfo} />
        </div>
      ))}
    </>
  );
}
