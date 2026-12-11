import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain JS helper shared with the UI checks
import { startFakeGitHub } from './fake-github.mjs';
import { artCounts, byFolder, gameImages, normaliseStatus, parseRequestsJson, parseRequestsMd, reflowMd } from '../src/shared/art';
import { readArtRequests, readGameArt } from '../src/main/art';
import { GitHubClient } from '../src/main/github';
import { FolderReader, GitHubReader } from '../src/main/insight';
import { readProjectJson } from '../src/shared/summary';

// The shape of Chronos's docs/art-requests/REQUESTS.md, cut down.
const LIST = `# Art requests: the open list

Read README.md first.

---

## 00. The main menu: a white space (the owner, 5 December 2026)

Shared for AR-210 to AR-212:
- **Where:** the main menu only.
- **Background: transparent** (these are laid over white).

### AR-210: the distant horizon (one wide strip)
- **Status:** done ([#565](https://github.com/Hpatter9/chronos-godot/pull/565)). **Spec:** one strip **960 x 80**
  at game size, tiling left to right.
- **Prompt:** "A wide pixel-art silhouette strip of a distant
  medieval countryside horizon."
- **Files:** \`menu_horizon.png\`. **Target:** \`game/art/ui/menu/horizon.png\`.

### AR-214: the three chroniclers' portraits
- **Status:** open. **Where:** the new game's first page.
- **References:** \`game/art/iso/folk/monk_m/\` (his habit), and the style references in \`README.md\`.
- **Prompt (one at a time, CHRONICLER from the list above):** "A pixel-art portrait of CHRONICLER."
- **Files:** \`chronicler_steady.png\`, \`chronicler_monk.png\`. **Target:**
  \`game/art/ui/chronicler/steady.png\`, \`monk.png\` (cut in on the chronicler's page).

## 2. The nine trades' work moves (every crafter now does the same stoop)

Shared for AR-007 to AR-009:
- **Spec:** a body sheet, 6 frames across.
- **Prompt** (fill in the action from the table): "Redraw this sheet: ACTION."
- **Target:** \`game/art/iso/folk/paperdoll/<body>/<move>.png\` (with a \`body.json\` line).

| Id | Status | Body | Move | File |
|---|---|---|---|---|
| AR-007 | drawn, **not delivered**: send the files | worker_m | throw | \`worker_m_throw.png\` |
| AR-008 | hold | worker_f | throw | \`worker_f_throw.png\` |
| AR-009 | open | worker_m | knead | \`worker_m_knead.png\` |

### AR-099: withdrawn thing
- **Status:** withdrawn (the owner changed their mind).
`;

describe('reading art requests', () => {
  it('reads headed requests: status, prompt, files, targets and references', () => {
    const r = parseRequestsMd(LIST, 'docs/art-requests/REQUESTS.md');
    expect(r.map((x) => [x.id, x.status])).toEqual([
      ['AR-210', 'done'],
      ['AR-214', 'open'],
      ['AR-007', 'drawn'],
      ['AR-008', 'hold'],
      ['AR-009', 'open'],
      ['AR-099', 'withdrawn'],
    ]);
    const [horizon, portraits] = r;
    expect(horizon).toMatchObject({
      title: 'the distant horizon (one wide strip)',
      group: '00. The main menu: a white space (the owner, 5 December 2026)',
      prompt: '"A wide pixel-art silhouette strip of a distant medieval countryside horizon."',
      files: ['menu_horizon.png'],
      targets: ['game/art/ui/menu/horizon.png'],
      line: 13,
    });
    expect(horizon.shared).toContain('Shared for AR-210');
    // A bare name after a path sits in the same folder; a folder reference is kept, a stray README isn't.
    expect(portraits.targets).toEqual(['game/art/ui/chronicler/steady.png', 'game/art/ui/chronicler/monk.png']);
    expect(portraits.refs).toEqual(['game/art/iso/folk/monk_m/']);
    expect(portraits.prompt).toBe('"A pixel-art portrait of CHRONICLER."');
  });

  it('reads a table of requests, filling the shared target from each row', () => {
    const r = parseRequestsMd(LIST, 'x.md');
    const throwM = r.find((x) => x.id === 'AR-007')!;
    expect(throwM).toMatchObject({
      title: 'worker_m · throw',
      statusText: 'drawn, not delivered: send the files',
      files: ['worker_m_throw.png'],
      targets: ['game/art/iso/folk/paperdoll/worker_m/throw.png', 'game/art/iso/folk/paperdoll/worker_m/body.json'],
      prompt: '"Redraw this sheet: ACTION."',
    });
    expect(throwM.body).toContain('**Move:** throw');
    expect(artCounts(r)).toEqual({ open: 2, hold: 1, drawn: 1, done: 1, withdrawn: 1 });
  });

  it('ignores the example in a code block, so a new list starts empty', async () => {
    const starter = await fs.readFile(path.join(__dirname, '..', 'templates', 'studio', 'art', 'REQUESTS.md'), 'utf8');
    expect(parseRequestsMd(starter, '.studio/art/REQUESTS.md')).toEqual([]);
    // Without the fence the same text is one request.
    expect(parseRequestsMd(starter.replace(/```/g, ''), 'x.md').map((x) => x.id)).toEqual(['AR-001']);
  });

  it('reads the older requests.json too', () => {
    const r = parseRequestsJson(JSON.stringify([{ id: 'AR-1', title: 'Crates', status: 'generated', target: 'assets/props', files: ['crates.png'] }]), '.studio/art/requests.json');
    expect(r[0]).toMatchObject({ id: 'AR-1', status: 'drawn', targets: ['assets/props/crates.png'] });
  });

  it('understands the usual ways of writing a status', () => {
    expect(['open', 'needed', 'Done (#12)', 'approved', 'in-game', 'hold', 'generated', 'drawn, not delivered', 'withdrawn'].map(normaliseStatus)).toEqual([
      'open', 'open', 'done', 'done', 'done', 'hold', 'drawn', 'drawn', 'withdrawn',
    ]);
  });

  it('joins wrapped lines for display', () => {
    expect(reflowMd('- **Status:** done. **Spec:** one strip\n  at game size.\n---\n- **File:** `a.png`')).toBe('- **Status:** done. **Spec:** one strip at game size.\n- **File:** `a.png`');
  });
});

describe('the art a game ships', () => {
  it('takes a Godot project folder, leaving out sources, notes, drafts and .gdignore folders', () => {
    const paths = [
      'game/project.godot',
      'game/icon.png',
      'game/art/ui/menu/horizon.png',
      'game/art/iso/folk/worker_m/walk.png',
      'game/art/iso/folk/drafts/old.png',
      'game/art/raw/.gdignore',
      'game/art/raw/big.png',
      'game/addons/plugin/icon.svg',
      'docs/notes/sheet.png',
      'docs/art-requests/refs/idle.png',
      'tools/test.png',
    ];
    expect(gameImages(paths)).toEqual({
      roots: ['game'],
      images: ['game/art/iso/folk/worker_m/walk.png', 'game/art/ui/menu/horizon.png', 'game/icon.png'],
    });
    expect(byFolder(gameImages(paths).images).map((f) => [f.dir, f.images.length])).toEqual([
      ['game', 1],
      ['game/art/iso/folk/worker_m', 1],
      ['game/art/ui/menu', 1],
    ]);
  });

  it('takes src and public for a web game, not art-source or samples', () => {
    const paths = ['package.json', 'src/art/units/wolf.webp', 'src/main.ts', 'public/icon.png', 'art-source/pixellab/wolf.png', 'docs/samples/a.png', 'test/fixture.png'];
    expect(gameImages(paths)).toEqual({ roots: ['src', 'public'], images: ['public/icon.png', 'src/art/units/wolf.webp'] });
  });
});

let dir: string;
let gh: any;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-art-'));
});
afterEach(async () => {
  await gh?.close();
  gh = null;
  await fs.rm(dir, { recursive: true, force: true });
});

describe('reading a project', () => {
  it('reads a folder: the usual request lists, one project.json names, and the game folder', async () => {
    const put = async (rel: string, text: string) => {
      await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await fs.writeFile(path.join(dir, rel), text);
    };
    await put('docs/art-requests/REQUESTS.md', LIST);
    await put('design/more-art.md', '### AR-500: a banner\n- **Status:** open\n- **Target:** `game/art/banner.png`\n');
    await put('.studio/art/requests.json', '[]');
    await put('game/project.godot', '[application]\n');
    await put('game/art/ui/menu/horizon.png', 'png');
    await put('docs/notes/old.png', 'png');
    const reader = new FolderReader(dir, null, null);
    const reqs = await readArtRequests(reader, readProjectJson({ artRequests: 'design/more-art.md' }, 'x'));
    expect(reqs.files).toEqual(['design/more-art.md', 'docs/art-requests/REQUESTS.md']);
    expect(reqs.requests.map((r) => r.id)).toEqual(['AR-500', 'AR-210', 'AR-214', 'AR-007', 'AR-008', 'AR-009', 'AR-099']);
    expect(await readGameArt(reader)).toEqual({ roots: ['game'], images: ['game/art/ui/menu/horizon.png'], partial: false });
    expect((await reader.image('game/art/ui/menu/horizon.png'))?.toString()).toBe('png');
    // Nothing outside the project folder.
    expect(await reader.image('../outside.png')).toBeNull();
  });

  it('reads a big GitHub repo folder by folder when the whole tree is refused', async () => {
    gh = await startFakeGitHub({
      'Hpatter9/chronos-godot': {
        files: {
          'docs/art-requests/REQUESTS.md': LIST,
          'game/project.godot': '[application]\n',
          'game/art/ui/menu/horizon.png': 'png1',
          'game/art/iso/folk/worker_m/a/b/c/deep.png': 'png2',
          'docs/notes/sheet.png': 'no',
        },
        treeFails: true,
      },
    });
    const client = new GitHubClient('test-token', gh.url);
    const reader = new GitHubReader(client, 'Hpatter9', 'chronos-godot', 'main', async () => gh.state.repos['Hpatter9/chronos-godot'].head);
    const reqs = await readArtRequests(reader, null);
    expect(reqs.counts.open).toBe(2);
    const art = await readGameArt(reader);
    expect(art).toEqual({ roots: ['game'], images: ['game/art/iso/folk/worker_m/a/b/c/deep.png', 'game/art/ui/menu/horizon.png'], partial: false });
    // docs/ is never walked.
    const folders = gh.state.folderLookups;
    expect((await reader.image('game/art/iso/folk/worker_m/a/b/c/deep.png'))?.toString()).toBe('png2');
    // Images are cached on disk by blob sha.
    expect(await reader.contentKey('game/art/ui/menu/horizon.png')).toMatch(/^[0-9a-f]{40}$/);
    // The walk is kept: a second read asks GitHub for nothing more.
    await readGameArt(reader);
    expect(gh.state.folderLookups).toBe(folders);
  });
});
