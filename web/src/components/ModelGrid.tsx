import type { Model } from '@layerloft/shared';
import { fileTypeLabel, folderName, formatBytes, parentFolder } from '../format';
import { CubeIcon } from './CubeIcon';
import { missingLabel } from './modelLabels';

export function ModelGrid({ models }: { models: Model[] }) {
  return (
    <ul className="grid">
      {models.map((model) => {
        const missing = missingLabel(model);
        return (
          <li key={model.id} className={missing === null ? 'card' : 'card card-missing'}>
            <div className="thumb" aria-hidden="true">
              <CubeIcon crossedOut={missing !== null} />
              <span className="thumb-type">{fileTypeLabel(model.name)}</span>
            </div>
            <div className="card-body">
              <p className="card-name" title={model.name}>
                {model.name}
              </p>
              <p className={missing === null ? 'card-meta' : 'card-meta card-meta-missing'}>
                {missing ?? formatBytes(model.size)}
              </p>
              <p className="card-folder" title={parentFolder(model.path)}>
                {folderName(model.path)}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
