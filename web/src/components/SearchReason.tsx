import { describeReasons } from '../search';

/** Says which files inside a zip made a model match the search. */
export function SearchReason({ names }: { names: string[] | undefined }) {
  if (names === undefined || names.length === 0) {
    return null;
  }
  return <span className="search-reason">Matches: {describeReasons(names)}</span>;
}
