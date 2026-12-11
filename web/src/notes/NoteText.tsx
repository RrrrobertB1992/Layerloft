import type { ReactNode } from 'react';

type Block = { kind: 'p'; lines: string[] } | { kind: 'ul' | 'ol'; items: string[] };

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** Splits a note into paragraphs, bullet lists, and numbered lists. */
export function parseNote(text: string): Block[] {
  const blocks: Block[] = [];
  let current = null as Block | null;
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      current = null;
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet === null ? NUMBERED.exec(line) : null;
    const listKind = bullet !== null ? 'ul' : numbered !== null ? 'ol' : null;
    if (listKind !== null) {
      const item = (bullet ?? numbered)?.[1] ?? '';
      if (current?.kind === listKind) {
        current.items.push(item);
      } else {
        current = { kind: listKind, items: [item] };
        blocks.push(current);
      }
    } else if (current?.kind === 'p') {
      current.lines.push(line);
    } else {
      current = { kind: 'p', lines: [line] };
      blocks.push(current);
    }
  }
  return blocks;
}

// **bold**, *italic*, and _italic_ (not inside a word, so snake_case_names stay as they are).
const INLINE = /\*\*([^*\n]+?)\*\*|\*([^*\s][^*\n]*?)\*|(?<!\w)_([^_\s][^_\n]*?)_(?!\w)/g;

/** The text of one line, with bold and italic. Everything else, links included, stays plain text. */
function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const [, bold, star, underscore] = match;
    nodes.push(
      bold !== undefined ? (
        <strong key={match.index}>{bold}</strong>
      ) : (
        <em key={match.index}>{star ?? underscore}</em>
      ),
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

/**
 * A note, with simple formatting: **bold**, *italic*, bullet lists (`- `),
 * numbered lists (`1. `), and line breaks. Links, pictures, and HTML are not
 * understood, so they show as the plain text that was typed. The note is
 * built from React elements, never inserted as HTML.
 */
export function NoteText({ text }: { text: string }) {
  return (
    <div className="note-text">
      {parseNote(text).map((block, index) => {
        if (block.kind === 'p') {
          return (
            <p key={index}>
              {block.lines.map((line, lineIndex) => (
                <span key={lineIndex}>
                  {lineIndex > 0 && <br />}
                  {inline(line)}
                </span>
              ))}
            </p>
          );
        }
        const Tag = block.kind;
        return (
          <Tag key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{inline(item)}</li>
            ))}
          </Tag>
        );
      })}
    </div>
  );
}
