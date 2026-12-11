import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain JS helper shared with the UI checks
import { startFakeGitHub } from './fake-github.mjs';
import { GitHubClient } from '../src/main/github';
import { FolderReader, GitHubReader, InsightCache, listFolder, readInsight } from '../src/main/insight';
import { readProjectJson } from '../src/shared/summary';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';
const icon = (b: Buffer, ext: string) => `data:${ext};len=${b.length}`;
const NOW = new Date('2026-12-11T15:00:00Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

let dir: string;
let gh: any;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-insight-'));
  gh = await startFakeGitHub({
    'Hpatter9/chronos-godot': {
      files: {
        'README.md': '# Chronos Settlement\n\nA pixel-art town-building game.\n',
        'game/project.godot': '[application]\nconfig/name="Chronos Settlement"\nconfig/features=PackedStringArray("4.7", "C#")\nconfig/icon="res://icon.svg"\n',
        'game/icon.svg': SVG,
        'docs/notes/icons.png': 'not this one',
        '.studio/project.json': JSON.stringify({ id: 'chronos-godot', name: 'Chronos godot', type: 'game' }),
      },
      date: day(0),
      history: [
        { message: 'Raids: defenders follow the founder\n\nLonger body', date: day(1), author: 'Hunter' },
        { message: 'Seasons', date: day(3), author: 'Claude' },
        { message: 'Old work', date: day(40), author: 'Hunter' },
      ],
      pulls: [{ number: 12, title: 'Sickness spreads by house', branch: 'claude/sickness', draft: false }],
      openIssues: 3,
    },
  });
});
afterEach(async () => {
  await gh.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('reading a repo for the app', () => {
  it('reads a GitHub repo: real name, icon, tech, commits and pull requests', async () => {
    const client = new GitHubClient('test-token', gh.url);
    const head = async () => gh.state.repos['Hpatter9/chronos-godot'].head;
    const reader = new GitHubReader(client, 'Hpatter9', 'chronos-godot', 'main', head);
    const project = readProjectJson({ id: 'chronos-godot', name: 'Chronos godot', type: 'game' }, 'chronos-godot');
    const i = await readInsight(reader, project, 'chronos-godot', icon, NOW);
    expect(i).toMatchObject({
      name: 'Chronos Settlement',
      nameFromRepo: true,
      type: 'game',
      typeFromRepo: false,
      description: 'A pixel-art town-building game.',
      iconPath: 'game/icon.svg',
      icon: `data:svg;len=${SVG.length}`,
      tech: ['Godot 4.7', 'C#'],
      commitsWeek: 3,
      openIssues: 2,
      repoUrl: 'https://github.com/Hpatter9/chronos-godot',
    });
    expect(i.commits.map((c) => c.message)).toEqual(['initial', 'Raids: defenders follow the founder', 'Seasons', 'Old work']);
    expect(i.commitDays.slice(-4)).toEqual([1, 0, 1, 1]);
    expect(i.lastCommit).toBe(day(0));
    expect(i.pulls?.map((p) => p.number)).toEqual([12]);
    expect(i.problem).toBeUndefined();

    // A name Hunter chose is kept.
    const named = await readInsight(reader, readProjectJson({ name: 'Chronos (working title)' }, 'chronos-godot'), 'chronos-godot', icon, NOW);
    expect(named).toMatchObject({ name: 'Chronos (working title)', nameFromRepo: false });

    // The tree is fetched once per head.
    expect(gh.state.treeLookups).toBe(1);
  });

  it('still reads a huge repo whose whole file list GitHub will not give', async () => {
    const big = await startFakeGitHub({
      'Hpatter9/legends-of-the-fall': {
        files: {
          'README.md': '# Legends of the Last Keep\n\nA roguelite about a falling kingdom.\n',
          'package.json': JSON.stringify({ name: 'legends-of-the-fall', dependencies: { phaser: '3' } }),
          'src/main.ts': 'x',
          'public/icons/icon-512.png': 'png-bytes',
          'art-source/deep/a/b/c/icon.png': 'not this one',
          '.studio/project.json': JSON.stringify({ id: 'legends-of-the-fall', name: 'Legends of the fall', type: 'game' }),
        },
        treeFails: true,
      },
      'Hpatter9/chronos-godot': {
        files: {
          'README.md': '# Chronos\n',
          'game/project.godot': '[application]\nconfig/name="Chronos Settlement"\nconfig/features=PackedStringArray("4.5", "C#")\nconfig/icon="res://art/logo.svg"\n',
          'game/art/logo.svg': SVG,
        },
        treeFails: true,
      },
    });
    try {
      const client = new GitHubClient('test-token', big.url);
      const legends = new GitHubReader(client, 'Hpatter9', 'legends-of-the-fall', 'main', async () => big.state.repos['Hpatter9/legends-of-the-fall'].head);
      const project = readProjectJson({ id: 'legends-of-the-fall', name: 'Legends of the fall', type: 'game' }, 'legends-of-the-fall');
      const l = await readInsight(legends, project, 'legends-of-the-fall', icon, NOW);
      expect(l).toMatchObject({ name: 'Legends of the Last Keep', description: 'A roguelite about a falling kingdom.', iconPath: 'public/icons/icon-512.png' });
      expect(l.tech).toContain('Phaser');
      expect(l.problem).toBeUndefined();

      // project.godot one folder down, and the icon it names deeper still, are found without the whole tree.
      const chronos = new GitHubReader(client, 'Hpatter9', 'chronos-godot', 'main', async () => big.state.repos['Hpatter9/chronos-godot'].head);
      const c = await readInsight(chronos, readProjectJson({ id: 'chronos-godot', name: 'Chronos godot' }, 'chronos-godot'), 'chronos-godot', icon, NOW);
      expect(c).toMatchObject({ name: 'Chronos Settlement', iconPath: 'game/art/logo.svg', tech: ['Godot 4.5', 'C#'] });
    } finally {
      await big.close();
    }
  });

  it('caches by head and reads again when the head moves', async () => {
    const client = new GitHubClient('test-token', gh.url);
    let headSha = 'a';
    const reader = { stamp: async () => headSha } as any;
    const cache = new InsightCache();
    let builds = 0;
    const build = async () => ({ name: `n${++builds}` }) as any;
    await cache.get('k', reader, build);
    expect((await cache.get('k', reader, build)).name).toBe('n1');
    headSha = 'b';
    expect((await cache.get('k', reader, build)).name).toBe('n2');
    cache.drop('k');
    expect((await cache.get('k', reader, build)).name).toBe('n3');
    void client;
  });

  it('reads a local folder with git, without GitHub', async () => {
    await fs.mkdir(path.join(dir, 'node_modules', 'x'), { recursive: true });
    await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(dir, 'node_modules', 'x', 'icon.png'), 'nope');
    await fs.writeFile(path.join(dir, 'assets', 'icon.png'), 'png-bytes');
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'forefront-hub', version: '0.1.0', dependencies: { electron: '1' } }));
    await fs.writeFile(path.join(dir, 'README.md'), '# Keystone\n\nOne place to run a job.\n');
    expect((await listFolder(dir)).sort()).toEqual(['README.md', 'assets/icon.png', 'package.json']);

    const git = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { env: { ...process.env, GIT_AUTHOR_DATE: day(1), GIT_COMMITTER_DATE: day(1) } });
    git('init', '-q');
    git('-c', 'user.name=Hunter', '-c', 'user.email=h@example.com', 'add', '.');
    git('-c', 'user.name=Hunter', '-c', 'user.email=h@example.com', 'commit', '-q', '-m', 'First commit');

    const reader = new FolderReader(dir, null, null);
    const i = await readInsight(reader, readProjectJson({ name: 'Forefront hub', type: 'game' }, 'forefront-hub'), 'forefront-hub', icon, NOW);
    expect(i).toMatchObject({
      name: 'Keystone',
      nameFromRepo: true,
      type: 'app',
      typeFromRepo: true,
      tech: ['Electron', 'JavaScript'],
      version: '0.1.0',
      iconPath: 'assets/icon.png',
      commitsWeek: 1,
      pulls: null,
    });
    expect(i.commits[0]).toMatchObject({ message: 'First commit', author: 'Hunter' });
    expect(i.repoUrl).toBeUndefined();
  });

  it('copes with an empty folder that is not a repo', async () => {
    const i = await readInsight(new FolderReader(dir, null, null), null, 'my-thing', icon, NOW);
    expect(i).toMatchObject({ name: 'My thing', commits: [], commitsWeek: 0, tech: [], icon: undefined });
    expect(i.commitDays).toHaveLength(14);
  });
});

describe('big repos', () => {
  it('finds the name, type and icon even when the file listing is cut short by a huge folder', async () => {
    // Like chronos-godot: a big folder that sorts first, and the Godot project inside a subfolder.
    await fs.mkdir(path.join(dir, 'assets-huge'), { recursive: true });
    for (let n = 0; n < 60; n++) await fs.writeFile(path.join(dir, 'assets-huge', `f${n}.png.import`), '');
    await fs.mkdir(path.join(dir, 'game', 'aaa-many'), { recursive: true });
    for (let n = 0; n < 60; n++) await fs.writeFile(path.join(dir, 'game', 'aaa-many', `f${n}.tres`), '');
    await fs.writeFile(path.join(dir, 'game', 'project.godot'), '[application]\nconfig/name="Chronos Settlement"\nconfig/icon="res://icon.svg"\n');
    await fs.writeFile(path.join(dir, 'game', 'icon.svg'), SVG);
    await fs.writeFile(path.join(dir, 'README.md'), '# Chronos Settlement\n\nA town builder.\n');

    const reader = new FolderReader(dir, null, null, { maxFiles: 30 });
    const i = await readInsight(reader, readProjectJson({ name: 'Chronos godot', type: 'game' }, 'chronos-godot'), 'chronos-godot', icon, NOW);
    expect(i).toMatchObject({ name: 'Chronos Settlement', type: 'game', iconPath: 'game/icon.svg', description: 'A town builder.' });
  });

  it('like legends: package.json at the root after big folders', async () => {
    for (const d of ['art-source', 'docs']) {
      await fs.mkdir(path.join(dir, d), { recursive: true });
      for (let n = 0; n < 40; n++) await fs.writeFile(path.join(dir, d, `x${n}.png`), '');
    }
    await fs.mkdir(path.join(dir, 'docs', 'store'), { recursive: true });
    await fs.writeFile(path.join(dir, 'docs', 'store', 'icon-512.png'), 'png');
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'legends-of-the-fall', productName: 'Legends of the Last Keep', dependencies: { 'pixi.js': '8' } }));
    const reader = new FolderReader(dir, null, null, { maxFiles: 30 });
    const i = await readInsight(reader, readProjectJson({ name: 'Legends of the fall' }, 'legends-of-the-fall'), 'legends-of-the-fall', icon, NOW);
    expect(i).toMatchObject({ name: 'Legends of the Last Keep', type: 'game', iconPath: 'docs/store/icon-512.png' });
  });
});

describe('folder behind GitHub', () => {
  it('says so when GitHub has a commit the folder lacks, and stays quiet without git', async () => {
    const client = new GitHubClient('test-token', gh.url);
    const remote = { owner: 'Hpatter9', repo: 'chronos-godot' };
    const notRepo = await readInsight(new FolderReader(dir, remote, client), null, 'x', icon, NOW);
    expect(notRepo.behind).toBeUndefined();

    await fs.writeFile(path.join(dir, 'README.md'), '# X\n');
    const g = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=H', '-c', 'user.email=h@example.com', ...a]);
    g('init', '-q');
    g('add', '.');
    g('commit', '-q', '-m', 'local');
    const i = await readInsight(new FolderReader(dir, remote, client), null, 'x', icon, NOW);
    expect(i.behind).toBe(true);
    expect(i.nameSource).toBe('README.md');
  });
});

describe('placeholder names', () => {
  it('replaces the repo-made name even when the folder on this PC is named differently', async () => {
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ productName: 'Legends of the Last Keep' }));
    const pj = readProjectJson({ id: 'legends-of-the-fall', name: 'Legends of the fall' }, 'Legends');
    const i = await readInsight(new FolderReader(dir, null, null), pj, 'Legends', icon, NOW);
    expect(i).toMatchObject({ name: 'Legends of the Last Keep', nameFromRepo: true, nameSource: 'package.json' });
  });

  it('keeps a name Hunter chose, even one that differs only in capitals from the id', async () => {
    await fs.writeFile(path.join(dir, 'project.godot'), '[application]\nconfig/name="Scrap Fall"\n');
    const i = await readInsight(new FolderReader(dir, null, null), readProjectJson({ id: 'scrapfall', name: 'SCRAPFALL' }, 'mechs'), 'mechs', icon, NOW);
    expect(i).toMatchObject({ name: 'SCRAPFALL', nameFromRepo: false, nameSource: '.studio/project.json' });
  });
});
