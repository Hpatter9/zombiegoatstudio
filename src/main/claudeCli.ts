// Starting and messaging Claude Code cloud sessions by running Hunter's own, unmodified Claude Code, signed in with his
// Claude account, so the sessions count against his subscription. Plain Node, so it can be tested with a stand-in.
//
// Documented commands used (code.claude.com/docs/en/claude-code-on-the-web, cli-reference, headless):
//   claude --version
//   claude auth status                       JSON with authMethod: none | claude.ai | oauth_token | api_key | ...
//   claude --cloud "<task>"                  a new cloud session for the current folder's GitHub repo and branch
//   claude -p --cloud <session> --output-format json   (message on stdin) queues a message: {ok, session_id, url}
// No flag that skips permission checks is ever passed.

import { execFile, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClaudeSetup } from '../shared/types';

/** Settings that would send a session's usage to the API (billed per token) instead of the subscription. */
const BILLING_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
];

/** The environment Claude Code runs with: this PC's, without anything that would bill the API. */
export function cleanEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!BILLING_ENV.includes(k.toUpperCase())) out[k] = v;
  return out;
}

export function apiKeyOnPc(env: NodeJS.ProcessEnv = process.env): boolean {
  return Object.keys(env).some((k) => BILLING_ENV.includes(k.toUpperCase()) && !!env[k]);
}

/** Where Claude Code usually is. The native installer puts it in ~/.local/bin on every system. */
export function claudeCandidates(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string[] {
  const home = env.USERPROFILE || env.HOME || os.homedir();
  const exe = platform === 'win32' ? 'claude.exe' : 'claude';
  const out = [path.join(home, '.local', 'bin', exe)];
  if (platform === 'win32' && env.APPDATA) out.push(path.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
  if (platform !== 'win32') out.push('/usr/local/bin/claude', '/opt/homebrew/bin/claude');
  return out;
}

/**
 * Finds Claude Code: the path Hunter set, the usual install places, then the PATH. A Windows .cmd launcher (an npm
 * install) is followed to the claude.exe it runs, because a prompt must never pass through cmd.exe.
 */
export async function findClaude(preferred?: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): Promise<string | null> {
  const isFile = async (p: string) => !!(await fs.stat(p).catch(() => null))?.isFile();
  const viaCmd = async (p: string) => {
    if (!/\.(cmd|bat|ps1)$/i.test(p)) return p;
    const exe = path.join(path.dirname(p), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    return (await isFile(exe)) ? exe : null;
  };
  if (preferred) return (await isFile(preferred)) ? viaCmd(preferred) : null;
  for (const c of claudeCandidates(env, platform)) if (await isFile(c)) return c;
  const dirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const d of dirs)
    for (const n of names) {
      const p = path.join(d, n);
      if (await isFile(p)) {
        const r = await viaCmd(p);
        if (r) return r;
      }
    }
  return null;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs Claude Code with arguments passed straight to it (no shell), optional text on stdin, and a time limit. */
export function runClaude(exe: string, args: string[], opts: { cwd?: string; input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(exe, args, {
      cwd: opts.cwd,
      env: opts.env ?? cleanEnv(),
      windowsHide: true,
      shell: false,
      stdio: [opts.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, opts.timeoutMs ?? 60_000);
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr + e.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}

/** Reads `claude auth status`'s JSON. */
export function readAuthStatus(stdout: string): Pick<ClaudeSetup, 'login' | 'account'> {
  let j: any;
  try {
    j = JSON.parse(stdout.slice(stdout.indexOf('{')));
  } catch {
    return { login: 'unknown' };
  }
  const m = String(j?.authMethod ?? '');
  const login: ClaudeSetup['login'] = m === 'claude.ai' || m === 'oauth_token' ? 'claude-account' : m === 'none' ? 'none' : m ? 'api-key' : j?.loggedIn === false ? 'none' : 'unknown';
  const account = [j?.email, j?.subscriptionType ?? j?.plan].filter((x) => typeof x === 'string' && x).join(' · ') || undefined;
  return { login, account };
}

/** Is the app able to start sessions on Hunter's subscription? */
export async function checkSetup(preferred?: string): Promise<ClaudeSetup> {
  const onPc = apiKeyOnPc();
  const exe = await findClaude(preferred);
  if (!exe)
    return {
      path: null,
      version: null,
      login: 'unknown',
      apiKeyOnPc: onPc,
      problem: preferred
        ? `Claude Code isn't at ${preferred}. Choose claude.exe again, or clear the path so the app looks for it.`
        : 'Claude Code isn’t installed on this PC (or the app can’t find it). Install it, then sign in with your Claude account.',
    };
  const v = await runClaude(exe, ['--version'], { timeoutMs: 20_000 });
  const version = v.code === 0 ? v.stdout.trim().split('\n')[0] || null : null;
  const a = await runClaude(exe, ['auth', 'status'], { timeoutMs: 20_000 });
  const auth = readAuthStatus(a.stdout);
  if (a.code === 1 && auth.login === 'unknown') auth.login = 'none';
  const problem =
    auth.login === 'none'
      ? 'Claude Code isn’t signed in. Open a terminal, run `claude auth login`, and sign in with your Claude account (not the Console).'
      : auth.login === 'api-key'
        ? 'Claude Code is signed in with an API key, which is billed per use. Run `claude auth logout`, then `claude auth login` and choose your Claude account.'
        : auth.login === 'unknown'
          ? `Couldn’t tell how Claude Code is signed in${version ? '' : ' (it didn’t answer)'}. Run \`claude auth status\` in a terminal to check.`
          : undefined;
  return { path: exe, version, apiKeyOnPc: onPc, ...auth, problem };
}

const SESSION_URL = /https:\/\/claude\.ai\/code\/((?:session|cse)_[A-Za-z0-9_-]+)/;
const SESSION_ID = /\b((?:session|cse)_[A-Za-z0-9_-]{6,})\b/;

/** The new session's id and address in what `claude --cloud` printed. */
export function findSession(text: string): { id: string; url: string } | null {
  const u = SESSION_URL.exec(text);
  if (u) return { id: u[1], url: u[0] };
  const i = SESSION_ID.exec(text);
  return i ? { id: i[1], url: `https://claude.ai/code/${i[1]}` } : null;
}

/** Claude Code's error text, cleaned up for a notice. */
export function errorText(r: RunResult): string {
  if (r.timedOut) return 'Claude Code didn’t finish in time. Check claude.ai/code: the session may have started anyway.';
  const text = (r.stderr.trim() || r.stdout.trim()).split('\n').filter(Boolean).slice(-3).join(' ');
  return text.replace(/^Error:\s*/, '') || `Claude Code stopped (exit code ${r.code}).`;
}

/** The longest prompt the app sends; Windows caps a command line at 32,767 characters. */
export const MAX_PROMPT = 20_000;

/** Starts a cloud session on the GitHub repo and branch of `cwd`. */
export async function startCloudSession(exe: string, cwd: string, prompt: string): Promise<{ id: string; url: string; output: string }> {
  const text = prompt.trim();
  if (!text) throw new Error('Write what Claude should do first.');
  if (text.length > MAX_PROMPT) throw new Error(`That prompt is too long (${text.length.toLocaleString()} characters; the most is ${MAX_PROMPT.toLocaleString()}).`);
  // A prompt starting with "-" would read as an option; a leading space keeps it text.
  const r = await runClaude(exe, ['--cloud', text.startsWith('-') ? ` ${text}` : text], { cwd, timeoutMs: 120_000 });
  const output = `${r.stdout}\n${r.stderr}`.trim();
  const found = findSession(output);
  if (r.code !== 0 || r.timedOut) throw new Error(errorText(r));
  if (!found) throw new Error(`Claude Code started, but didn’t say which session it made. It said: ${output.slice(0, 300) || 'nothing'}`);
  return { ...found, output };
}

/** Queues a message into a cloud session. Claude Code exits without waiting for the reply. */
export async function messageCloudSession(exe: string, cwd: string, sessionId: string, message: string): Promise<{ url: string }> {
  const text = message.trim();
  if (!text) throw new Error('Write a message first.');
  if (!/^(?:session|cse)_[A-Za-z0-9_-]+$/.test(sessionId)) throw new Error('That isn’t a cloud session id.');
  const r = await runClaude(exe, ['-p', '--cloud', sessionId, '--output-format', 'json'], { cwd, input: text, timeoutMs: 60_000 });
  let j: any = null;
  try {
    j = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  } catch {
    // Configuration errors are printed without JSON.
  }
  if (j?.ok === true) return { url: typeof j.url === 'string' ? j.url : `https://claude.ai/code/${sessionId}` };
  if (j && typeof j.error === 'string') throw new Error(j.error);
  throw new Error(errorText(r));
}

// ---- The empty copy a GitHub project's sessions are started from ----

const git = (args: string[], cwd?: string, env?: NodeJS.ProcessEnv) =>
  new Promise<{ ok: boolean; out: string }>((resolve) =>
    execFile('git', args, { cwd, env: env ?? process.env, timeout: 120_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: err ? `${stderr || err.message}`.trim() : stdout.trim() }),
    ),
  );

/** Git settings for one command that let it read a private GitHub repo with the app's token, kept out of argv and disk. */
export function tokenEnv(token: string | null, base = 'https://github.com/'): NodeJS.ProcessEnv {
  if (!token) return { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${base}.extraheader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

/**
 * A folder that holds only the git history of a GitHub repo's branch (no files), so `claude --cloud` run in it starts a
 * session on that repo and branch. It is made once (a shallow, blobless clone) and brought up to the branch's newest
 * commit before each use. `remoteUrl` is the repo's plain https address, which is what Claude Code reads.
 */
export async function launchFolder(root: string, owner: string, repo: string, branch: string, token: string | null, remoteUrl = `https://github.com/${owner}/${repo}.git`): Promise<string> {
  const dir = path.join(root, `${owner}--${repo}`.replace(/[^\w.-]/g, '_'));
  const env = tokenEnv(token, remoteUrl.replace(/[^/]+\/[^/]+$/, ''));
  const has = await fs.stat(path.join(dir, '.git')).catch(() => null);
  if (!has) {
    await fs.mkdir(root, { recursive: true });
    await fs.rm(dir, { recursive: true, force: true });
    const c = await git(['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', '--branch', branch, remoteUrl, dir], undefined, env);
    if (!c.ok) throw new Error(`Couldn’t get ${owner}/${repo} from GitHub to start the session from: ${c.out}`);
    // A sparse checkout that matches no file: the folder stays empty, yet git sees a clean, up-to-date branch.
    const s1 = await git(['sparse-checkout', 'set', '--no-cone', '/.zombie-goat-studio-nothing'], dir, env);
    const s2 = await git(['checkout', '-q', branch], dir, env);
    if (!s1.ok || !s2.ok) throw new Error(`Couldn’t set up ${owner}/${repo} to start sessions from: ${s1.out || s2.out}`);
    return dir;
  }
  const f = await git(['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], dir, env);
  if (!f.ok) throw new Error(`Couldn’t update ${owner}/${repo} from GitHub: ${f.out}`);
  const r = await git(['checkout', '-q', '-B', branch, `refs/remotes/origin/${branch}`], dir, env);
  if (!r.ok) throw new Error(`Couldn’t move ${owner}/${repo} to ${branch}: ${r.out}`);
  return dir;
}
