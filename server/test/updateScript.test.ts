import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = path.resolve(import.meta.dirname, '../../update.sh');

let root: string;
let remote: string;
let seed: string;
let clone: string;

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** Commits a file in the seed repository and pushes it to `ref` of the remote. */
function publish(ref: string, file: string, content: string): string {
  writeFileSync(path.join(seed, file), content);
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', `${file}: ${content}`);
  const sha = git(seed, 'rev-parse', 'HEAD');
  git(seed, 'push', '-q', '--force', 'origin', `HEAD:${ref}`);
  return sha;
}

function update(args: string[] = [], shell = 'sh') {
  const result = spawnSync(shell, ['./update.sh', ...args], { cwd: clone, encoding: 'utf8', env });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

const branch = () => git(clone, 'symbolic-ref', '--short', 'HEAD');
const read = (file: string) => readFileSync(path.join(clone, file), 'utf8');

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'layerloft-update-'));
  remote = path.join(root, 'remote.git');
  seed = path.join(root, 'seed');
  clone = path.join(root, 'clone');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote], { env });
  execFileSync('git', ['init', '-q', '-b', 'main', seed], { env });
  git(seed, 'remote', 'add', 'origin', remote);
  copyFileSync(script, path.join(seed, 'update.sh'));
  chmodSync(path.join(seed, 'update.sh'), 0o755);
  writeFileSync(path.join(seed, 'start.sh'), '#!/bin/sh\necho started > started.txt\n');
  chmodSync(path.join(seed, 'start.sh'), 0o755);
  publish('main', 'version.txt', 'main 1');
  execFileSync('git', ['clone', '-q', remote, clone], { env });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/**
 * Makes pull request `n` on the remote: one commit on top of main. With
 * `again`, the commit goes on top of the pull request as it is, as a normal
 * push does, and otherwise the pull request is made new, as a force push does.
 */
function makePullRequest(n: number, content: string, again = false): void {
  const base = again ? `refs/remotes/origin/pr-source-${n}` : 'main';
  if (again) {
    git(seed, 'fetch', '-q', 'origin', `+refs/pull/${n}/head:${base}`);
  }
  git(seed, 'checkout', '-q', '-B', `pr-source-${n}`, base);
  publish(`refs/pull/${n}/head`, 'version.txt', content);
  git(seed, 'checkout', '-q', 'main');
}

describe('update.sh', () => {
  it('moves main to the latest commit', () => {
    publish('main', 'version.txt', 'main 2');
    const result = update();
    expect(result.status).toBe(0);
    expect(read('version.txt')).toBe('main 2');
    expect(result.out).toContain('Updated to the latest main');
    expect(branch()).toBe('main');
  });

  it('works with other shells too', () => {
    publish('main', 'version.txt', 'main 2');
    for (const shell of ['dash', 'bash']) {
      git(clone, 'reset', '-q', '--hard', 'HEAD~0');
      expect(update([], shell).status, shell).toBe(0);
    }
    expect(read('version.txt')).toBe('main 2');
  });

  it('switches to a pull request, and follows it when new commits are pushed', () => {
    makePullRequest(5, 'pr 5 first');
    const first = update(['5']);
    expect(first.status).toBe(0);
    expect(branch()).toBe('pr-5');
    expect(read('version.txt')).toBe('pr 5 first');
    expect(first.out).toContain('pull request #5');

    makePullRequest(5, 'pr 5 second', true);
    expect(update(['5']).status).toBe(0);
    expect(read('version.txt')).toBe('pr 5 second');
  });

  it('follows a pull request that was rewritten, when nothing of yours is on the branch', () => {
    makePullRequest(5, 'pr 5 first');
    update(['5']);
    makePullRequest(5, 'pr 5 rewritten');
    expect(update(['5']).status).toBe(0);
    expect(read('version.txt')).toBe('pr 5 rewritten');
  });

  it('keeps your commits on a pr branch, also when the pull request was rewritten', () => {
    makePullRequest(5, 'pr 5 first');
    update(['5']);
    writeFileSync(path.join(clone, 'mine.txt'), 'mine');
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', 'mine');
    makePullRequest(5, 'pr 5 rewritten');
    const result = update(['5']);
    expect(result.status).toBe(1);
    expect(read('version.txt')).toBe('pr 5 first');
    expect(existsSync(path.join(clone, 'mine.txt'))).toBe(true);
  });

  it('goes back to main with no number', () => {
    makePullRequest(5, 'pr 5');
    update(['5']);
    publish('main', 'version.txt', 'main 3');
    expect(update().status).toBe(0);
    expect(branch()).toBe('main');
    expect(read('version.txt')).toBe('main 3');
  });

  it('does not track a remote branch for a pull request', () => {
    makePullRequest(5, 'pr 5');
    update(['5']);
    expect(() => git(clone, 'rev-parse', '--abbrev-ref', 'pr-5@{upstream}')).toThrow();
  });

  it('puts uncommitted changes aside, says so, and they come back with git stash pop', () => {
    makePullRequest(5, 'pr 5');
    writeFileSync(path.join(clone, 'version.txt'), 'my edit');
    writeFileSync(path.join(clone, 'notes.txt'), 'untracked');
    const result = update(['5']);

    expect(result.status).toBe(0);
    expect(branch()).toBe('pr-5');
    expect(read('version.txt')).toBe('pr 5');
    expect(result.out).toContain('git stash');
    expect(result.out).toContain('git checkout main');
    expect(result.out).toContain('git stash pop');
    // Untracked files stay where they are.
    expect(read('notes.txt')).toBe('untracked');

    git(clone, 'checkout', '-q', 'main');
    git(clone, 'stash', 'pop', '-q');
    expect(read('version.txt')).toBe('my edit');
  });

  it('does not mention a stash when there was nothing to put aside', () => {
    publish('main', 'version.txt', 'main 2');
    expect(update().out).not.toContain('stash');
    expect(git(clone, 'stash', 'list')).toBe('');
  });

  it('changes nothing when the pull request does not exist', () => {
    writeFileSync(path.join(clone, 'version.txt'), 'my edit');
    const result = update(['99']);
    expect(result.status).toBe(1);
    expect(result.out).toContain('Could not get pull request #99');
    expect(branch()).toBe('main');
    expect(read('version.txt')).toBe('my edit');
    expect(git(clone, 'stash', 'list')).toBe('');
  });

  it('changes nothing when your main has commits of its own', () => {
    writeFileSync(path.join(clone, 'mine.txt'), 'mine');
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', 'mine');
    publish('main', 'version.txt', 'main 2');
    writeFileSync(path.join(clone, 'version.txt'), 'my edit');
    const result = update();
    expect(result.status).toBe(1);
    expect(result.out).toContain('Nothing was changed');
    expect(read('version.txt')).toBe('my edit');
    expect(git(clone, 'stash', 'list')).toBe('');
  });

  it('does not throw away commits that you added to a pr branch', () => {
    makePullRequest(5, 'pr 5');
    update(['5']);
    writeFileSync(path.join(clone, 'mine.txt'), 'mine');
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', 'mine');
    const result = update(['5']);
    expect(result.status).toBe(1);
    expect(result.out).toContain('git branch -D pr-5');
    expect(existsSync(path.join(clone, 'mine.txt'))).toBe(true);
  });

  it('starts Layerloft only with --start', () => {
    expect(update().status).toBe(0);
    expect(existsSync(path.join(clone, 'started.txt'))).toBe(false);
    expect(update(['--start']).status).toBe(0);
    expect(existsSync(path.join(clone, 'started.txt'))).toBe(true);
  });

  it('accepts the number and --start in either order', () => {
    makePullRequest(5, 'pr 5');
    expect(update(['--start', '5']).status).toBe(0);
    expect(branch()).toBe('pr-5');
    expect(existsSync(path.join(clone, 'started.txt'))).toBe(true);
  });

  it('refuses arguments that make no sense, and prints help', () => {
    for (const args of [['abc'], ['1', '2'], ['--wat'], ['0'], ['1234567890'], ['-5']]) {
      const result = update(args);
      expect(result.status, args.join(' ')).toBe(1);
    }
    const help = update(['--help']);
    expect(help.status).toBe(0);
    expect(help.out).toContain('Usage');
  });

  it('says so when the folder is not a clone', () => {
    const plain = mkdtempSync(path.join(tmpdir(), 'layerloft-plain-'));
    copyFileSync(script, path.join(plain, 'update.sh'));
    const result = spawnSync('sh', ['./update.sh'], { cwd: plain, encoding: 'utf8', env });
    rmSync(plain, { recursive: true, force: true });
    expect(result.status).toBe(1);
    expect(`${result.stderr}`).toContain('not a clone');
  });
});
