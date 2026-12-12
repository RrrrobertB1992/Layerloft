import { describe, expect, it } from 'vitest';
import { createDemoLibrary, DEMO_MODELS_FOLDER } from './demoLibrary';
import { demoSamples } from './demoSamples.testData';

function library() {
  let minute = 0;
  return createDemoLibrary(demoSamples(), () => new Date(Date.UTC(2026, 11, 12, 10, minute++)));
}

const names = (models: { name: string }[]) => models.map((model) => model.name).sort();

describe('the demo library', () => {
  it('starts with every sample in the watched Models folder, the zips in a subfolder', () => {
    const demo = library();
    const models = demo.listModels();
    expect(models).toHaveLength(8);
    expect(models.every((model) => model.source === 'scan' && model.id > 0)).toBe(true);
    expect(models.find((model) => model.name === 'traffic-cone-parts.zip')?.path).toBe(
      `${DEMO_MODELS_FOLDER}/Zips/traffic-cone-parts.zip`,
    );
    expect(demo.listFolders()).toMatchObject([
      { id: 1, path: DEMO_MODELS_FOLDER, recursive: true, modelCount: 8, watching: true },
    ]);
    // The samples stay samples: they show while the library is empty, like on the server.
    expect(demo.listSamples().every((sample) => sample.source === 'sample')).toBe(true);
  });

  it('starts with the demo tags, and leaves the obj and the stl untagged', () => {
    const demo = library();
    const tagsOf = (name: string) =>
      demo
        .listModels()
        .find((model) => model.name === name)
        ?.tags.map((tag) => tag.name);
    expect(tagsOf('traffic-cone.obj')).toEqual([]);
    expect(tagsOf('traffic-cone.stl')).toEqual([]);
    expect(tagsOf('traffic-cone-orca.3mf')).toEqual(['Multicolor', 'Print-tested', 'Traffic cone']);
    expect(demo.listTags()).toEqual([
      { id: 2, name: 'Multicolor', modelCount: 4 },
      { id: 3, name: 'Print-tested', modelCount: 2 },
      { id: 1, name: 'Traffic cone', modelCount: 6 },
    ]);
  });

  it('browses the pretend computer, starting at home', () => {
    const demo = library();
    expect(demo.browse()).toEqual({
      path: '/home/demo',
      parent: '/home',
      folders: ['Downloads', 'Models'],
    });
    expect(demo.browse('/')).toEqual({ path: '/', parent: null, folders: ['home'] });
    expect(demo.browse('/home/demo/Models/')).toMatchObject({ folders: ['Zips'] });
    expect(() => demo.browse('/etc')).toThrow('not a folder');
    expect(() => demo.browse('relative')).toThrow('absolute');
  });

  it('removes a folder with its models, tags and notes, and adds it back with new ids', () => {
    const demo = library();
    const stl = demo.listModels().find((model) => model.name === 'traffic-cone.stl')!;
    demo.setNotes(stl.id, 'Print slowly');
    expect(demo.removeFolder(1)).toEqual({ removedModels: 8 });
    expect(demo.listModels()).toEqual([]);
    expect(demo.listNotes()).toEqual([]);
    expect(demo.listTags().every((tag) => tag.modelCount === 0)).toBe(true);

    const folder = demo.addFolder(DEMO_MODELS_FOLDER, true);
    expect(folder.id).toBe(2);
    const again = demo.listModels();
    expect(again).toHaveLength(8);
    // Ids are never used twice, so an old link can't open another model.
    expect(Math.min(...again.map((model) => model.id))).toBe(9);
    expect(again.every((model) => model.tags.length === 0 && !model.hasNotes)).toBe(true);
    expect(() => demo.addFolder(`${DEMO_MODELS_FOLDER}/`, true)).toThrow('already in the library');
    expect(() => demo.addFolder('/home/demo/Nope', true)).toThrow('not a folder');
  });

  it('scans: a folder without subfolders finds only the top files', () => {
    const demo = library();
    demo.removeFolder(1);
    demo.addFolder(DEMO_MODELS_FOLDER, false);
    expect(names(demo.listModels())).not.toContain('traffic-cone-parts.zip');
    expect(demo.listModels()).toHaveLength(6);
    expect(demo.scan()).toMatchObject({ added: 0, unchanged: 6 });
    demo.addFolder(`${DEMO_MODELS_FOLDER}/Zips`, true);
    expect(demo.listModels()).toHaveLength(8);
  });

  it('changes folder options like the server, with a dry run that changes nothing', () => {
    const demo = library();
    expect(demo.updateFolder(1, { recursive: false, dryRun: true })).toMatchObject({
      recursive: true,
      removedModels: 2,
    });
    expect(demo.listModels()).toHaveLength(8);
    expect(demo.updateFolder(1, { recursive: false })).toMatchObject({
      recursive: false,
      removedModels: 2,
      modelCount: 6,
    });
    expect(demo.updateFolder(1, { extensions: ['STL', '3mf', '.zip'] })).toMatchObject({
      extensions: ['.stl', '.3mf', '.zip'],
      removedModels: 3,
    });
    expect(names(demo.listModels())).toEqual([
      'traffic-cone-orca.3mf',
      'traffic-cone.3mf',
      'traffic-cone.stl',
    ]);
    // Widening finds nothing new until a scan, like the server.
    demo.updateFolder(1, { recursive: true, extensions: ['.stl', '.obj', '.3mf', '.zip'] });
    expect(demo.listModels()).toHaveLength(3);
    expect(demo.scan()).toMatchObject({ added: 5, unchanged: 3 });
    expect(() => demo.updateFolder(1, { extensions: ['../x'] })).toThrow('File types');
    expect(() => demo.updateFolder(1, {})).toThrow('Nothing to change');
    expect(() => demo.updateFolder(9, { recursive: true })).toThrow('not in the library');
  });

  it('keeps a model another folder still scans', () => {
    const demo = library();
    demo.addFolder(`${DEMO_MODELS_FOLDER}/Zips`, true);
    expect(demo.updateFolder(1, { recursive: false })).toMatchObject({ removedModels: 0 });
    expect(demo.listModels()).toHaveLength(8);
  });

  it('turns auto-scan off and on', () => {
    const demo = library();
    expect(demo.setFolderAutoScan(1, false)).toMatchObject({ autoScan: false, watching: false });
    expect(demo.setFolderAutoScan(1, true)).toMatchObject({ autoScan: true, watching: true });
  });

  it('treats tags and notes like the server, and refuses samples', () => {
    const demo = library();
    const stl = demo.listModels().find((model) => model.name === 'traffic-cone.stl')!;
    expect(demo.addModelTag(stl.id, '  multicolor ').map((tag) => tag.name)).toEqual([
      'Multicolor',
    ]);
    expect(() => demo.createTag('MULTICOLOR')).toThrow('already exists');
    expect(() => demo.createTag('   ')).toThrow('1 to 40');
    expect(() => demo.renameTag(2, 'print-tested')).toThrow('already exists');
    expect(demo.renameTag(2, 'Colors')).toEqual({ id: 2, name: 'Colors' });
    expect(demo.deleteTag(3)).toEqual({ modelCount: 2 });
    expect(() => demo.deleteTag(3)).toThrow('doesn’t exist');
    expect(() => demo.addModelTag(-1, 'x')).toThrow('not in the library');
    expect(() => demo.setNotes(-1, 'x')).toThrow('not in the library');
    expect(demo.setNotes(stl.id, ' Print slowly \r\n')).toBe('Print slowly');
    expect(demo.listNotes()).toEqual([{ id: stl.id, notes: 'Print slowly' }]);
    expect(demo.listModels().find((model) => model.id === stl.id)?.hasNotes).toBe(true);
    demo.setNotes(stl.id, '');
    expect(demo.listNotes()).toEqual([]);
  });

  it('keeps the thumbnail size limit in memory, with the server’s limits', () => {
    const demo = library();
    expect(demo.getSettings()).toEqual({ thumbnailMaxMb: 50 });
    expect(demo.saveSettings({ thumbnailMaxMb: 2 })).toEqual({ settings: { thumbnailMaxMb: 2 } });
    expect(demo.getSettings()).toEqual({ thumbnailMaxMb: 2 });
    // Every demo model has its thumbnail, so a higher limit has nothing to draw.
    expect(demo.saveSettings({ thumbnailMaxMb: 300 })).toEqual({
      settings: { thumbnailMaxMb: 300 },
      drawing: 0,
    });
    expect(() => demo.saveSettings({ thumbnailMaxMb: 600 })).toThrow('1 to 500');
    expect(library().getSettings()).toEqual({ thumbnailMaxMb: 50 });
  });
});
