import {
  hasThreeMfInfo,
  type FileInfoResponse,
  type ModelFile,
  type ModelPart,
  type ProjectPicture,
} from '@layerloft/shared';
import { useEffect, useMemo, useState } from 'react';
import { choosePictures, loadPictureSettings, type PictureSettings } from '../projectPictures';

/** A date as the file wrote it, shortened to the day when it is a full date and time. */
const dateText = (value: string): string =>
  /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;

const isThreeMfName = (name: string): boolean => name.toLowerCase().endsWith('.3mf');
const isThreeMf = (file: ModelFile): boolean => isThreeMfName(file.name);

/** True if there is anything to show for a file. */
const hasContent = (response: FileInfoResponse): boolean =>
  (response.info !== null && hasThreeMfInfo(response.info)) || response.pictures.length > 0;

/** One 3MF to show: a file of the model, or a 3MF inside one of its zips. */
interface Subject {
  /** Tells subjects apart: `file-<id>` or `part-<id>`. */
  key: string;
  /** What is shown above the information: the name of the file, or of the zip and the piece. */
  label: string;
  /** True for a 3MF inside a zip. Its name is always shown, so it is clear where it is from. */
  nested: boolean;
  load: () => Promise<FileInfoResponse>;
  pictureUrl: (picture: ProjectPicture) => string;
}

function SubjectInfo({
  subject,
  response,
  settings,
  showName,
}: {
  subject: Subject;
  response: FileInfoResponse;
  settings: PictureSettings;
  showName: boolean;
}) {
  const { info, pictures } = response;
  const facts: [string, string][] =
    info === null
      ? []
      : [
          ['Title', info.title],
          ['Designer', info.designer],
          ['License', info.license],
          ['Copyright', info.copyright],
          ['Created', dateText(info.creationDate)],
          ['Modified', dateText(info.modificationDate)],
          ['Made with', info.application],
          ['Units', info.unit],
        ];
  const shownFacts = facts.filter(([, value]) => value !== '');
  const { shown, hidden } = choosePictures(pictures, settings);

  return (
    <div className="project-info">
      {showName && <p className="project-info-file">{subject.label}</p>}
      {shownFacts.length > 0 && (
        <dl className="detail-facts">
          {shownFacts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd title={value}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {info !== null && info.description !== '' && (
        // Plain text only: React escapes it, and the style keeps its line breaks.
        <p className="project-description">{info.description}</p>
      )}
      {shown.length > 0 && (
        <ul className="project-pictures" aria-label="Project pictures">
          {shown.map((picture) => (
            <li key={picture.index}>
              <a href={subject.pictureUrl(picture)} target="_blank" rel="noopener noreferrer">
                <img
                  src={subject.pictureUrl(picture)}
                  alt={`Project picture: ${picture.name}`}
                  loading="lazy"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <p className="settings-help">
          {hidden} more {hidden === 1 ? 'picture is' : 'pictures are'} not shown because of the
          limits in <a href="#/settings">Settings</a>.
        </p>
      )}
    </div>
  );
}

/**
 * What the 3MF files of a model say about themselves (title, designer,
 * license, and so on) and the pictures stored in their projects. That includes
 * the 3MF files inside its zips, when `loadPartInfo` is given. Nothing is
 * shown, not even the heading, for a model without 3MF files or for a 3MF that
 * has none of it. This is read-only: Layerloft never changes the file.
 *
 * This is a plain first layout. The model page is planned to be redone, and
 * this section moves into the new design.
 */
export function ProjectInfo({
  files,
  loadFileInfo,
  pictureUrl,
  loadPartInfo,
  partPictureUrl,
  retryKey,
}: {
  files: ModelFile[];
  loadFileInfo: (file: ModelFile) => Promise<FileInfoResponse>;
  pictureUrl: (file: ModelFile, picture: ProjectPicture) => string;
  loadPartInfo?: ((part: ModelPart) => Promise<FileInfoResponse>) | undefined;
  partPictureUrl?: ((part: ModelPart, picture: ProjectPicture) => string) | undefined;
  retryKey: number;
}) {
  const [responses, setResponses] = useState<ReadonlyMap<string, FileInfoResponse>>(new Map());
  // The picture limits are chosen in Settings, so they are read when the page opens.
  const [settings] = useState(loadPictureSettings);

  const subjects = useMemo((): Subject[] => {
    const present = files.filter((file) => file.status === 'present');
    const list: Subject[] = present.filter(isThreeMf).map((file) => ({
      key: `file-${file.id}`,
      label: file.name,
      nested: false,
      load: () => loadFileInfo(file),
      pictureUrl: (picture) => pictureUrl(file, picture),
    }));
    if (loadPartInfo !== undefined && partPictureUrl !== undefined) {
      for (const file of present) {
        for (const part of file.parts.filter((candidate) => isThreeMfName(candidate.name))) {
          list.push({
            key: `part-${part.id}`,
            label: `${file.name} › ${part.name}`,
            nested: true,
            load: () => loadPartInfo(part),
            pictureUrl: (picture) => partPictureUrl(part, picture),
          });
        }
      }
    }
    return list;
  }, [files, loadFileInfo, pictureUrl, loadPartInfo, partPictureUrl]);

  useEffect(() => {
    let current = true;
    for (const subject of subjects) {
      subject.load().then(
        (loaded) => {
          if (current) {
            setResponses((before) => new Map(before).set(subject.key, loaded));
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
    // Read again when the files change, or when the library changed (a file may have just been read).
  }, [subjects, retryKey]);

  const withContent = subjects.filter((subject) => {
    const response = responses.get(subject.key);
    return response !== undefined && hasContent(response);
  });
  if (withContent.length === 0) {
    return null;
  }
  return (
    <>
      <h3>3MF information</h3>
      {withContent.map((subject) => (
        <SubjectInfo
          key={subject.key}
          subject={subject}
          response={responses.get(subject.key) as FileInfoResponse}
          settings={settings}
          showName={withContent.length > 1 || subject.nested}
        />
      ))}
    </>
  );
}
