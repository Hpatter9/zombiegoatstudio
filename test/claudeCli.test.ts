import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  apiKeyOnPc,
  checkSetup,
  cleanEnv,
  findClaude,
  findSession,
  launchFolder,
  messageCloudSession,
  readAuthStatus,
  startCloudSession,
} from '../src/main/claudeCli';
import { artPrompt, taskPrompt } from '../src/shared/prompts';

const FAKE = path.join(__dirname, 'fake-claude.mjs');
let dir: string;
let logFile: string;
const saved = { ...process.env };
const calls = async () =>
  (await fs.readFile(logFile, 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zgs-cli-'));
  logFile = path.join(dir, 'calls.jsonl');
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODE = 'ok';
});
afterEach(async () => {
  process.env = { ...saved };
  await fs.rm(dir, { recursive: true, force: true });
});

describe('running Claude Code on the subscription', () => {
  it('never passes on an API key or another billing setting', () => {
    const env = cleanEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'sk-x', anthropic_base_url: 'http://x', CLAUDE_CODE_USE_BEDROCK: '1', HOME: '/h' });
    expect(env).toEqual({ PATH: '/bin', HOME: '/h' });
    expect(apiKeyOnPc({ ANTHROPIC_API_KEY: 'sk-x' })).toBe(true);
    expect(apiKeyOnPc({ PATH: '/bin' })).toBe(false);
  });

  it('reads how Claude Code is signed in', () => {
    expect(readAuthStatus('{"loggedIn":true,"authMethod":"claude.ai","email":"h@x.com","subscriptionType":"max"}')).toEqual({ login: 'claude-account', account: 'h@x.com · max' });
    expect(readAuthStatus('{"authMethod":"api_key"}').login).toBe('api-key');
    expect(readAuthStatus('{"authMethod":"api_key_helper"}').login).toBe('api-key');
    expect(readAuthStatus('{"authMethod":"none"}').login).toBe('none');
    expect(readAuthStatus('not json').login).toBe('unknown');
  });

  it('checks the setup, with the API key removed before Claude Code sees it', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-should-not-be-used';
    const s = await checkSetup(FAKE);
    expect(s).toMatchObject({ path: FAKE, version: '2.1.400 (Claude Code)', login: 'claude-account', account: 'h@example.com · max', apiKeyOnPc: true });
    expect(s.problem).toBeUndefined();
    expect((await calls()).every((c) => c.apiKey === null)).toBe(true);

    process.env.FAKE_CLAUDE_MODE = 'apikey';
    expect((await checkSetup(FAKE)).problem).toMatch(/API key/);
    process.env.FAKE_CLAUDE_MODE = 'loggedout';
    expect(await checkSetup(FAKE)).toMatchObject({ login: 'none', problem: expect.stringMatching(/claude auth login/) });
    expect((await checkSetup(path.join(dir, 'missing.exe'))).problem).toMatch(/isn't at|isn’t at/);
  });

  it('finds Claude Code where the installer puts it, or on the PATH', async () => {
    const home = path.join(dir, 'home');
    await fs.mkdir(path.join(home, '.local', 'bin'), { recursive: true });
    await fs.writeFile(path.join(home, '.local', 'bin', 'claude.exe'), '');
    expect(await findClaude(undefined, { USERPROFILE: home, PATH: '' }, 'win32')).toBe(path.join(home, '.local', 'bin', 'claude.exe'));
    // An npm .cmd launcher is followed to the exe it runs, never run through cmd.exe.
    const npm = path.join(dir, 'npm');
    await fs.mkdir(path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin'), { recursive: true });
    await fs.writeFile(path.join(npm, 'claude.cmd'), '');
    await fs.writeFile(path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), '');
    expect(await findClaude(undefined, { USERPROFILE: path.join(dir, 'nobody'), PATH: npm }, 'win32')).toBe(
      path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    );
    expect(await findClaude(undefined, { USERPROFILE: path.join(dir, 'nobody'), PATH: '' }, 'win32')).toBeNull();
  });

  it('starts a cloud session in the given folder and finds its id', async () => {
    const s = await startCloudSession(FAKE, dir, 'Work on T-003: duel waves; don’t break "saves" & $PATH');
    expect(s).toMatchObject({ id: 'session_01AbCdEf123', url: 'https://claude.ai/code/session_01AbCdEf123' });
    const [c] = await calls();
    // The prompt is one argument, exactly as written.
    expect(c.args).toEqual(['--cloud', 'Work on T-003: duel waves; don’t break "saves" & $PATH']);
    expect(await fs.realpath(c.cwd)).toBe(await fs.realpath(dir));
    await expect(startCloudSession(FAKE, dir, '  ')).rejects.toThrow(/Write what Claude should do/);
    process.env.FAKE_CLAUDE_MODE = 'notpushed';
    await expect(startCloudSession(FAKE, dir, 'x')).rejects.toThrow('Branch wip is not on GitHub');
  });

  it('sends a follow-up on stdin and reads the JSON answer', async () => {
    expect(await messageCloudSession(FAKE, dir, 'session_01AbCdEf123', 'Also add a test')).toEqual({ url: 'https://claude.ai/code/session_01AbCdEf123' });
    const [c] = await calls();
    expect(c.args).toEqual(['-p', '--cloud', 'session_01AbCdEf123', '--output-format', 'json']);
    expect(c.input).toBe('Also add a test');
    process.env.FAKE_CLAUDE_MODE = 'archived';
    await expect(messageCloudSession(FAKE, dir, 'session_01AbCdEf123', 'hi')).rejects.toThrow('session is archived');
    await expect(messageCloudSession(FAKE, dir, '--help', 'hi')).rejects.toThrow(/isn’t a cloud session/);
  });

  it('finds a session in what Claude Code printed', () => {
    expect(findSession('Session: https://claude.ai/code/session_abcDEF_12 ready')).toEqual({ id: 'session_abcDEF_12', url: 'https://claude.ai/code/session_abcDEF_12' });
    expect(findSession('started cse_0123456789')).toEqual({ id: 'cse_0123456789', url: 'https://claude.ai/code/cse_0123456789' });
    expect(findSession('nothing here')).toBeNull();
  });
});

describe('the empty copy a GitHub project starts sessions from', () => {
  it('holds the branch with no files, and moves to its newest commit before each use', async () => {
    const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).trim();
    // A stand-in for the GitHub repo.
    const origin = path.join(dir, 'origin');
    await fs.mkdir(origin);
    git(origin, 'init', '-q', '-b', 'main');
    await fs.writeFile(path.join(origin, 'README.md'), '# Chronos\n');
    git(origin, '-c', 'user.name=H', '-c', 'user.email=h@x', 'add', '.');
    git(origin, '-c', 'user.name=H', '-c', 'user.email=h@x', 'commit', '-q', '-m', 'one');
    git(origin, 'config', 'uploadpack.allowFilter', 'true');

    const root = path.join(dir, 'launch');
    const url = 'file://' + origin;
    const d = await launchFolder(root, 'Hpatter9', 'chronos-godot', 'main', null, url);
    expect(path.basename(d)).toBe('Hpatter9--chronos-godot');
    expect((await fs.readdir(d)).filter((f) => f !== '.git')).toEqual([]);
    expect(git(d, 'status', '--porcelain')).toBe('');
    expect(git(d, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(d, 'remote', 'get-url', 'origin')).toBe(url);

    await fs.writeFile(path.join(origin, 'more.md'), 'x');
    git(origin, '-c', 'user.name=H', '-c', 'user.email=h@x', 'add', '.');
    git(origin, '-c', 'user.name=H', '-c', 'user.email=h@x', 'commit', '-q', '-m', 'two');
    await launchFolder(root, 'Hpatter9', 'chronos-godot', 'main', null, url);
    expect(git(d, 'rev-parse', 'HEAD')).toBe(git(origin, 'rev-parse', 'HEAD'));
    expect(git(d, 'status', '--porcelain')).toBe('');
    expect((await fs.readdir(d)).filter((f) => f !== '.git')).toEqual([]);
  });
});

describe('prompts', () => {
  it('builds a task prompt with its notes and the Studio habits', () => {
    const p = taskPrompt({ id: 'T-003', title: 'Duel waves', notes: 'Waves get harder.\nKeep the old save format.' });
    expect(p).toMatch(/^Work on backlog task T-003: Duel waves\n/);
    expect(p).toContain('Keep the old save format.');
    expect(p).toContain('#review');
  });
  it('asks for the right thing for each art request status', () => {
    const r = { id: 'AR-007', title: 'worker_m · throw', source: 'docs/art-requests/REQUESTS.md', files: ['worker_m_throw.png'], targets: [] };
    expect(artPrompt({ ...r, status: 'drawn' })).toMatch(/Cut it into the game/);
    expect(artPrompt({ ...r, status: 'open' })).toMatch(/before it goes to the artist/);
    expect(artPrompt({ ...r, status: 'done' })).toMatch(/Check that its art is in the game/);
  });
});
