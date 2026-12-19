import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

export function prepareTag(cwd, tag) {
  const { version } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const [base] = tag.split('-', 1);
  const suffix = tag.slice(base.length + 1).split('.');
  if (tag !== 'v' + version || !stableTag.test(base) ||
      (tag !== base && suffix.some((id) => !/^[0-9A-Za-z-]+$/.test(id) || /^0\d+$/.test(id)))) {
    throw new Error('Expected a version tag matching package.json, e.g. v1.5.1 or v1.6.0-rc.1');
  }
  if (!statSync(join(cwd, 'dist/index.js')).size) throw new Error('Empty action bundle');
  if (git(cwd, 'diff', '--name-only', 'HEAD', '--', '.', ':(exclude)dist/index.js')) {
    throw new Error('Release source changed during the build');
  }

  git(cwd, 'add', '-f', '--', 'dist/index.js');
  const tree = git(cwd, 'write-tree');
  const ref = 'refs/tags/' + tag;

  // A retry after a failed draft creation can reuse an identical build.
  if (git(cwd, 'tag', '--list', tag)) {
    if (git(cwd, 'rev-parse', ref + '^{tree}') !== tree) {
      throw new Error('Refusing to replace existing tag ' + tag);
    }
  } else {
    const commit = git(cwd,
      '-c', 'user.name=github-actions[bot]',
      '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit-tree', tree, '-p', 'HEAD', '-m', 'build: add dist for ' + tag,
    );
    git(cwd, 'tag', '--no-sign', tag, commit);
  }
  git(cwd, 'push', '--quiet', 'origin', ref);
}

export function promoteRelease(cwd, tag, sha, publishedTags) {
  const version = tag.match(stableTag);
  if (!version) return false;
  const [, major, minor, patch] = version;
  if (!publishedTags.includes(tag)) throw new Error('Missing published stable release ' + tag);
  for (const candidate of publishedTags) {
    const other = candidate.match(stableTag);
    if (!other || other[1] !== major) continue;
    if (BigInt(other[2]) > BigInt(minor) ||
        (other[2] === minor && BigInt(other[3]) > BigInt(patch))) {
      return false;
    }
  }

  const ref = 'refs/tags/' + tag;
  if (git(cwd, 'rev-parse', ref + '^{commit}') !== sha) {
    throw new Error('Release tag moved since publication');
  }
  const manifest = JSON.parse(git(cwd, 'show', ref + ':package.json'));
  const size = git(cwd, 'ls-tree', '--format=%(objectsize)', ref, '--', 'dist/index.js');
  if ('v' + manifest.version !== tag || !(Number(size) > 0)) {
    throw new Error('Release must contain a matching package version and a nonempty dist/index.js');
  }

  const target = 'refs/tags/v' + major;
  const [previous] = git(cwd, 'ls-remote', '--refs', 'origin', target).split('\t');
  if (previous === sha) return false;
  git(cwd, 'push', '--quiet', '--force-with-lease=' + target + ':' + previous, 'origin', sha + ':' + target);
  return true;
}

if (import.meta.main) {
  const tag = process.env.RELEASE_TAG;
  const cwd = process.cwd();
  if (process.argv[2] === 'prepare') {
    prepareTag(cwd, tag);
    execFileSync('gh', [
      'release', 'create', tag, '--verify-tag', '--draft', '--generate-notes',
      ...(tag.includes('-') ? ['--prerelease'] : []),
    ], { stdio: 'inherit' });
  } else if (process.argv[2] === 'promote') {
    const releases = execFileSync('gh', [
      'api', '--paginate', 'repos/{owner}/{repo}/releases?per_page=100',
      '--jq', '.[] | select(.draft == false and .prerelease == false and .published_at != null) | .tag_name',
    ], { encoding: 'utf8' });
    const updated = promoteRelease(cwd, tag, process.env.GITHUB_SHA, releases.trim().split(/\r?\n/));
    console.log(updated ? 'Promoted ' + tag : 'Leaving major tag unchanged for ' + tag);
  } else {
    throw new Error('Expected prepare or promote');
  }
}
