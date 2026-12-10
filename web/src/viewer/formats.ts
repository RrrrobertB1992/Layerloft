export type ViewableFormat = 'stl' | 'obj' | '3mf';

/** The format the viewer can show for a file, going by its name, or null if it can't show it. */
export function viewableFormat(name: string): ViewableFormat | null {
  const dot = name.lastIndexOf('.');
  const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
  return extension === 'stl' || extension === 'obj' || extension === '3mf' ? extension : null;
}
