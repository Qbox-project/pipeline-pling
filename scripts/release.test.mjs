import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prepareTag, promoteRelease } from './release.mjs';

describe('release tags', () => {
  const root = mkdtempSync(join(tmpdir(), 'pling-release-'));
  const origin = join(root, 'origin.git');
  const cwd = join(root, 'checkout');
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const remote = (tag) => git('ls-remote', '--refs', 'origin', 'refs/tags/' + tag).split('\t')[0];
  const manifest = (version) => writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }));
  const bundle = join(cwd, 'dist/index.js');
  const commitVersion = (version) => {
    manifest(version);
    git('add', 'package.json');
    git('commit', '--quiet', '-m', version, '--', 'package.json');
  };

  beforeAll(() => {
    // Keep Git commands inside the fixture even when run from a Git hook.
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
      vi.stubEnv(key, undefined);
    }
    mkdirSync(cwd);
    git('init', '--quiet', '--bare', origin);
    git('init', '--quiet', '--initial-branch=main');
    git('remote', 'add', 'origin', origin);
    git('config', 'user.name', 'Release Test');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'commit.gpgSign', 'false');
    git('config', 'tag.gpgSign', 'false');
    git('config', 'core.autocrlf', 'false');
    commitVersion('1.5.0');
    git('tag', 'v1.5.0');
    mkdirSync(join(cwd, 'dist'));
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['01.0.0', '1.0.0-rc.01', '1.0.0-', '1.0.0-beta_test'])(
    'rejects malformed version %s before touching tags',
    (version) => {
      manifest(version);
      expect(() => prepareTag(cwd, 'v' + version)).toThrow('matching package.json');
    },
  );

  it('only tags a complete build and never moves a published version', () => {
    commitVersion('1.6.0');
    writeFileSync(bundle, '');
    expect(() => prepareTag(cwd, 'v1.6.0')).toThrow('Empty action bundle');
    expect(remote('v1.6.0')).toBe('');
    writeFileSync(bundle, 'console.log("built");');
    expect(() => prepareTag(cwd, 'v1.5.0')).toThrow('matching package.json');
    manifest('1.6.1');
    expect(() => prepareTag(cwd, 'v1.6.1')).toThrow('source changed');
    manifest('1.6.0');

    prepareTag(cwd, 'v1.6.0');
    const original = remote('v1.6.0');
    expect(original).not.toBe(git('rev-parse', 'HEAD'));
    expect(git('show', original + ':dist/index.js')).toContain('built');
    expect(git('rev-parse', original + '^')).toBe(git('rev-parse', 'HEAD'));
    prepareTag(cwd, 'v1.6.0');
    writeFileSync(bundle, 'different');
    expect(() => prepareTag(cwd, 'v1.6.0')).toThrow('Refusing to replace');
    expect(remote('v1.6.0')).toBe(original);
  }, 20000);

  it('promotes only stable releases in numeric order, ignoring other Git tags', () => {
    const build = (version) => {
      commitVersion(version);
      writeFileSync(bundle, 'bundle ' + version);
      prepareTag(cwd, 'v' + version);
      return remote('v' + version);
    };
    const rc = build('2.10.0-rc.1');
    const previous = build('2.9.9');
    const stable = build('2.10.0');
    git('tag', 'v2.11.0'); // Unpublished.
    const releases = ['v2.9.9', 'v2.10.0-rc.1', 'v3.0.0'];
    expect(promoteRelease(cwd, 'v2.10.0-rc.1', rc, releases)).toBe(false);
    expect(remote('v2')).toBe('');
    expect(promoteRelease(cwd, 'v2.9.9', previous, releases)).toBe(true);
    expect(remote('v2')).toBe(previous);
    expect(() => promoteRelease(cwd, 'v2.10.0', stable, releases)).toThrow('Missing published');
    releases.push('v2.10.0');
    expect(promoteRelease(cwd, 'v2.10.0', stable, releases)).toBe(true);
    expect(promoteRelease(cwd, 'v2.9.9', previous, releases)).toBe(false);
    expect(promoteRelease(cwd, 'v2.10.0', stable, releases)).toBe(false);
    expect(remote('v2')).toBe(stable);
    expect(remote('v2.9.9')).toBe(previous);
  }, 30000);

  it('rejects mismatched package versions and tags moved after publication', () => {
    git('tag', 'v4.0.0');
    const head = git('rev-parse', 'HEAD');
    expect(() => promoteRelease(cwd, 'v4.0.0', 'different', ['v4.0.0'])).toThrow('moved');
    expect(() => promoteRelease(cwd, 'v4.0.0', head, ['v4.0.0'])).toThrow('matching package version');
    expect(remote('v4')).toBe('');
  });

  it('refuses to promote a source tag without the action bundle', () => {
    const source = git('rev-parse', 'v1.5.0');
    expect(() => promoteRelease(cwd, 'v1.5.0', source, ['v1.5.0'])).toThrow(/dist\/index\.js/);
    expect(remote('v1')).toBe('');
  });
});
