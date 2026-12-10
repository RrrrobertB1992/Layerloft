import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const scripts = path.resolve(import.meta.dirname, '../../.github/scripts');
const publish = path.join(scripts, 'publish-demo.sh');
const comment = path.join(scripts, 'comment-preview.sh');

let root: string;
let remote: string;

function run(script: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PAGES_REMOTE: remote, GITHUB_REPOSITORY: 'o/r', ...env },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

function makeSite(name: string, html: string): string {
  const dir = path.join(root, name);
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
  writeFileSync(path.join(dir, 'assets', 'app.js'), `// ${html}`);
  return dir;
}

function git(...args: string[]): string {
  return execFileSync('git', ['--git-dir', remote, ...args], { encoding: 'utf8' }).trim();
}

function files(): string[] {
  return git('ls-tree', '-r', '--name-only', 'gh-pages').split('\n').filter(Boolean);
}

function show(file: string): string {
  return git('show', `gh-pages:${file}`);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-pages-'));
  remote = path.join(root, 'remote.git');
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', remote]);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('publish-demo.sh', () => {
  it('creates the gh-pages branch on the first deploy of main', () => {
    const result = run(publish, ['deploy-main', makeSite('site', 'main v1')]);
    expect(result.status).toBe(0);
    expect(files()).toEqual(['.nojekyll', 'assets/app.js', 'index.html']);
    expect(show('index.html')).toBe('main v1');
    expect(git('log', '-1', '--format=%an', 'gh-pages')).toBe('github-actions[bot]');
  });

  it('publishes a preview under pr/<n> and leaves the root alone', () => {
    run(publish, ['deploy-main', makeSite('main', 'main v1')]);
    const result = run(publish, ['deploy-pr', makeSite('pr', 'pr 7'), '7']);
    expect(result.status).toBe(0);
    expect(show('index.html')).toBe('main v1');
    expect(show('pr/7/index.html')).toBe('pr 7');
    expect(show('pr/7/assets/app.js')).toBe('// pr 7');
  });

  it('replaces a preview on a new push, dropping files that no longer exist', () => {
    run(publish, ['deploy-pr', makeSite('one', 'first'), '7']);
    const second = makeSite('two', 'second');
    rmSync(path.join(second, 'assets'), { recursive: true });
    run(publish, ['deploy-pr', second, '7']);
    expect(show('pr/7/index.html')).toBe('second');
    expect(files()).not.toContain('pr/7/assets/app.js');
  });

  it('keeps previews when main is deployed again, and drops old root files', () => {
    run(publish, ['deploy-main', makeSite('main1', 'main v1')]);
    run(publish, ['deploy-pr', makeSite('pr', 'pr 7'), '7']);
    const next = makeSite('main2', 'main v2');
    rmSync(path.join(next, 'assets'), { recursive: true });
    run(publish, ['deploy-main', next]);
    expect(show('index.html')).toBe('main v2');
    expect(show('pr/7/index.html')).toBe('pr 7');
    expect(files()).not.toContain('assets/app.js');
    expect(files()).toContain('.nojekyll');
  });

  it('removes a preview and leaves the others', () => {
    run(publish, ['deploy-pr', makeSite('a', 'seven'), '7']);
    run(publish, ['deploy-pr', makeSite('b', 'eight'), '8']);
    const result = run(publish, ['remove-pr', '7']);
    expect(result.status).toBe(0);
    expect(files().some((f) => f.startsWith('pr/7/'))).toBe(false);
    expect(show('pr/8/index.html')).toBe('eight');
  });

  it('does not add a commit when nothing changed', () => {
    const site = makeSite('site', 'same');
    run(publish, ['deploy-pr', site, '7']);
    const before = git('rev-parse', 'gh-pages');
    const result = run(publish, ['deploy-pr', site, '7']);
    expect(result.status).toBe(0);
    expect(result.out).toContain('Nothing to publish');
    expect(git('rev-parse', 'gh-pages')).toBe(before);
    expect(git('rev-list', '--count', 'gh-pages')).toBe('1');
  });

  it('adds normal commits and never rewrites history', () => {
    run(publish, ['deploy-pr', makeSite('one', 'first'), '7']);
    const first = git('rev-parse', 'gh-pages');
    run(publish, ['deploy-pr', makeSite('two', 'second'), '7']);
    expect(git('rev-list', '--count', 'gh-pages')).toBe('2');
    expect(git('merge-base', '--is-ancestor', first, 'gh-pages')).toBe('');
  });

  it.each(['abc', '../x', '7/../8', '', '1234567890', '-1', '7 8'])(
    'rejects the pull request number %j',
    (n) => {
      const site = makeSite('site', 'x');
      expect(run(publish, ['deploy-pr', site, n]).status).not.toBe(0);
      expect(run(publish, ['remove-pr', n]).status).not.toBe(0);
      expect(existsSync(path.join(remote, 'refs/heads/gh-pages'))).toBe(false);
    },
  );

  it('rejects a site without index.html', () => {
    const dir = path.join(root, 'empty');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'other.html'), 'x');
    const result = run(publish, ['deploy-main', dir]);
    expect(result.status).not.toBe(0);
    expect(result.out).toContain('index.html');
  });

  it('rejects a site that contains a symbolic link', () => {
    const site = makeSite('site', 'x');
    symlinkSync('/etc/passwd', path.join(site, 'assets', 'link'));
    const result = run(publish, ['deploy-main', site]);
    expect(result.status).not.toBe(0);
    expect(result.out).toContain('symbolic link');
    expect(existsSync(path.join(remote, 'refs/heads/gh-pages'))).toBe(false);
  });

  it('rejects a missing site folder and unknown commands', () => {
    expect(run(publish, ['deploy-main', path.join(root, 'nope')]).status).not.toBe(0);
    expect(run(publish, ['explode']).status).not.toBe(0);
    expect(run(publish, []).status).not.toBe(0);
  });

  it('fails instead of reporting success when the push is refused', () => {
    writeFileSync(
      path.join(remote, 'hooks', 'pre-receive'),
      '#!/bin/sh\necho refused >&2\nexit 1\n',
    );
    chmodSync(path.join(remote, 'hooks', 'pre-receive'), 0o755);
    const result = run(publish, ['deploy-main', makeSite('site', 'x')]);
    expect(result.status).not.toBe(0);
    expect(result.out).toContain('could not publish');
  }, 30_000);

  it('fails when the remote cannot be reached', () => {
    const result = run(publish, ['deploy-main', makeSite('site', 'x')], {
      PAGES_REMOTE: path.join(root, 'missing.git'),
    });
    expect(result.status).not.toBe(0);
  }, 30_000);
});

describe('comment-preview.sh', () => {
  let bin: string;
  let log: string;
  let existing: string;

  beforeEach(() => {
    bin = path.join(root, 'bin');
    log = path.join(root, 'gh.log');
    existing = path.join(root, 'existing');
    mkdirSync(bin);
    writeFileSync(
      path.join(bin, 'gh'),
      [
        '#!/bin/bash',
        'all="$*"',
        'printf "%s\\n" "${all//$\'\\n\'/ }" >> "$GH_LOG"',
        'if [ "$1" = api ] && [ "$2" != -X ]; then cat "$GH_EXISTING" 2>/dev/null || true; fi',
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(path.join(bin, 'gh'), 0o755);
  });

  function runComment(args: string[]) {
    return run(comment, args, {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      GH_LOG: log,
      GH_EXISTING: existing,
    });
  }

  function calls(): string[] {
    return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  }

  it('creates a comment with the link when none exists', () => {
    const result = runComment(['7', 'ready', 'https://o.github.io/r/pr/7/']);
    expect(result.status).toBe(0);
    const post = calls().find((c) => c.includes('-X POST'));
    expect(post).toContain('repos/o/r/issues/7/comments');
    expect(post).toContain('https://o.github.io/r/pr/7/');
    expect(post).toContain('layerloft-demo-preview');
  });

  it('updates the existing comment instead of adding another', () => {
    writeFileSync(existing, '555\n');
    runComment(['7', 'ready', 'https://o.github.io/r/pr/7/']);
    const all = calls();
    expect(all.some((c) => c.includes('-X POST'))).toBe(false);
    expect(all.find((c) => c.includes('-X PATCH'))).toContain('repos/o/r/issues/comments/555');
  });

  it('only looks at comments made by the workflow itself', () => {
    runComment(['7', 'ready', 'https://o.github.io/r/pr/7/']);
    expect(calls()[0]).toContain('github-actions[bot]');
  });

  it('says the preview was removed', () => {
    writeFileSync(existing, '555\n');
    const result = runComment(['7', 'removed']);
    expect(result.status).toBe(0);
    expect(calls().find((c) => c.includes('-X PATCH'))).toContain('was removed');
  });

  it.each([
    [['x', 'ready', 'https://o.github.io/r/pr/7/']],
    [['7', 'ready', 'javascript:alert(1)']],
    [['7', 'ready', 'https://x.io/a b']],
    [['7', 'ready']],
    [['7', 'other']],
  ])('rejects bad input %j without calling gh', (args) => {
    expect(runComment(args).status).not.toBe(0);
    expect(calls()).toEqual([]);
  });
});
