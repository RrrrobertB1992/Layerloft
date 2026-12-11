import {
  hasThreeMfInfo,
  type FileInfoResponse,
  type ModelFile,
  type ProjectPicture,
} from '@layerloft/shared';
import { useEffect, useState } from 'react';
import { choosePictures, loadPictureSettings, type PictureSettings } from '../projectPictures';

/** A date as the file wrote it, shortened to the day when it is a full date and time. */
const dateText = (value: string): string =>
  /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;

const isThreeMf = (file: ModelFile): boolean => file.name.toLowerCase().endsWith('.3mf');

/** True if there is anything to show for a file. */
const hasContent = (response: FileInfoResponse): boolean =>
  (response.info !== null && hasThreeMfInfo(response.info)) || response.pictures.length > 0;

function FileProjectInfo({
  file,
  response,
  settings,
  pictureUrl,
  showName,
}: {
  file: ModelFile;
  response: FileInfoResponse;
  settings: PictureSettings;
  pictureUrl: (file: ModelFile, picture: ProjectPicture) => string;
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
      {showName && <p className="project-info-file">{file.name}</p>}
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
              <a href={pictureUrl(file, picture)} target="_blank" rel="noopener noreferrer">
                <img
                  src={pictureUrl(file, picture)}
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
 * license, and so on) and the pictures stored in their projects. Nothing is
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
  retryKey,
}: {
  files: ModelFile[];
  loadFileInfo: (file: ModelFile) => Promise<FileInfoResponse>;
  pictureUrl: (file: ModelFile, picture: ProjectPicture) => string;
  retryKey: number;
}) {
  const [responses, setResponses] = useState<ReadonlyMap<number, FileInfoResponse>>(new Map());
  // The picture limits are chosen in Settings, so they are read when the page opens.
  const [settings] = useState(loadPictureSettings);
  const threeMf = files.filter((file) => isThreeMf(file) && file.status === 'present');

  useEffect(() => {
    let current = true;
    for (const file of files.filter((f) => isThreeMf(f) && f.status === 'present')) {
      loadFileInfo(file).then(
        (loaded) => {
          if (current) {
            setResponses((before) => new Map(before).set(file.id, loaded));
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
  }, [files, loadFileInfo, retryKey]);

  const withContent = threeMf.filter((file) => {
    const response = responses.get(file.id);
    return response !== undefined && hasContent(response);
  });
  if (withContent.length === 0) {
    return null;
  }
  return (
    <>
      <h3>3MF information</h3>
      {withContent.map((file) => (
        <FileProjectInfo
          key={file.id}
          file={file}
          response={responses.get(file.id) as FileInfoResponse}
          settings={settings}
          pictureUrl={pictureUrl}
          showName={withContent.length > 1}
        />
      ))}
    </>
  );
}
