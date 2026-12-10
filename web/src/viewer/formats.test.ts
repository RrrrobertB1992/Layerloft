import { describe, expect, it } from 'vitest';
import { viewableFormat } from './formats';

describe('viewableFormat', () => {
  it.each([
    ['cone.stl', 'stl'],
    ['CONE.STL', 'stl'],
    ['a.b.obj', 'obj'],
  ])('knows %s', (name, format) => {
    expect(viewableFormat(name)).toBe(format);
  });

  it.each(['cone.3mf', 'cone.zip', 'cone.step', 'stl', 'cone.', '.stl.bak', ''])(
    'does not know %j',
    (name) => {
      expect(viewableFormat(name)).toBeNull();
    },
  );
});
