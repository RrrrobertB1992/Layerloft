import type { Model } from '@layerloft/shared';
import { fileTypeLabel, formatBytes, parentFolder } from '../format';
import { missingLabel } from './modelLabels';
import { NoteIcon } from './NoteIcon';
import { SearchReason } from './SearchReason';
import { SampleBadge } from './SampleBadge';
import { TagList } from './TagList';

export function ModelTable({
  models,
  reasons,
}: {
  models: Model[];
  /** For a search: the files inside zips that made a model match. */
  reasons?: Map<number, string[]> | undefined;
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Models in your library</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Type</th>
            <th scope="col">Size</th>
            <th scope="col">Tags</th>
            <th scope="col">Folder</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {models.map((model) => {
            const missing = missingLabel(model);
            return (
              <tr key={model.id} className={missing === null ? undefined : 'row-missing'}>
                <th scope="row" className="cell-name" title={model.name}>
                  <a className="row-link" href={`#/model/${model.id}`}>
                    {model.name}
                  </a>
                  {model.hasNotes && <NoteIcon />}
                  {model.source === 'sample' && <SampleBadge />}
                  <SearchReason names={reasons?.get(model.id)} />
                </th>
                <td>{fileTypeLabel(model.name)}</td>
                <td>{formatBytes(model.size)}</td>
                <td>
                  <TagList tags={model.tags} />
                </td>
                <td className="cell-folder" title={parentFolder(model.path)}>
                  {parentFolder(model.path)}
                </td>
                <td className={missing === null ? undefined : 'cell-missing'}>
                  {missing ?? 'Present'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
