// Adding a project: pick a folder on this PC, or a repo on GitHub.

import { useEffect, useMemo, useState } from 'react';
import type { GitHubRepoChoice, GitHubStatus, RegisterResult } from '@shared/types';
import { ago } from '../ui';

interface Props {
  start?: 'choose' | 'github';
  onClose(): void;
  onFolder(): void;
  onAdded(r: RegisterResult): void;
}

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function AddProject({ start = 'choose', onClose, onFolder, onAdded }: Props) {
  const [mode, setMode] = useState<'choose' | 'github'>(start);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Add project">
        <div className="dialog-head">
          <h2>{mode === 'choose' ? 'Add a project' : 'Add from GitHub'}</h2>
          <div className="spacer" />
          {mode === 'github' && (
            <button className="link" onClick={() => setMode('choose')}>
              Back
            </button>
          )}
          <button className="icon close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {mode === 'choose' ? (
          <div className="choices">
            <button
              className="choice"
              onClick={() => {
                onClose();
                onFolder();
              }}
            >
              <span className="choice-icon">📁</span>
              <span className="choice-title">Folder on this PC</span>
              <span className="muted small">Reads the files straight from disk and updates the moment they change. Needed later for launching Claude Code.</span>
            </button>
            <button className="choice" onClick={() => setMode('github')}>
              <span className="choice-icon">🐙</span>
              <span className="choice-title">Repo on GitHub</span>
              <span className="muted small">No folder needed. Reads the repo through GitHub; each change you make in the app is saved as a small commit.</span>
            </button>
          </div>
        ) : (
          <GitHubPanel
            onAdded={(r) => {
              onAdded(r);
              onClose();
            }}
          />
        )}
      </div>
    </div>
  );
}

function GitHubPanel({ onAdded }: { onAdded(r: RegisterResult): void }) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repos, setRepos] = useState<GitHubRepoChoice[] | null>(null);
  const [query, setQuery] = useState('');
  const [branch, setBranch] = useState('');

  const loadRepos = async () => {
    try {
      setRepos(await window.studio.githubListRepos());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    void window.studio.githubStatus().then((s) => {
      setStatus(s);
      if (s.connected) void loadRepos();
    });
  }, []);

  const connect = async () => {
    setBusy('connect');
    setError(null);
    const s = await window.studio.githubConnect(token);
    setBusy(null);
    setStatus(s);
    if (s.connected) {
      setToken('');
      void loadRepos();
    } else setError(s.error ?? 'GitHub did not accept the token.');
  };

  const add = async (repo: string) => {
    setBusy(repo);
    setError(null);
    const r = await window.studio.addGithubProject(repo, branch || undefined);
    setBusy(null);
    if (r.ok) onAdded(r);
    else setError(r.error ?? 'Could not add that repo.');
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (repos ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }, [repos, query]);

  if (status === null) return <div className="dialog-body muted">Checking GitHub…</div>;

  if (!status.connected)
    return (
      <div className="dialog-body">
        <p>
          Connect GitHub once with a <strong>fine-grained personal access token</strong>. It is checked with GitHub, then stored encrypted on this PC.
        </p>
        <ol className="steps">
          <li>
            Open{' '}
            <a href={TOKEN_URL} target="_blank" rel="noreferrer">
              github.com → Settings → Personal access tokens
            </a>{' '}
            and generate a new fine-grained token.
          </li>
          <li>Repository access: all repositories, or just your game repos.</li>
          <li>
            Permissions → Repository → <strong>Contents: Read and write</strong> (Metadata: read is added with it).
          </li>
          <li>Copy the token and paste it here.</li>
        </ol>
        <div className="row">
          <input
            className="grow"
            type="password"
            placeholder="github_pat_…"
            value={token}
            autoFocus
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void connect()}
          />
          <button className="primary" disabled={!token.trim() || busy !== null} onClick={() => void connect()}>
            {busy ? 'Checking…' : 'Connect'}
          </button>
        </div>
        <p className="muted small">If the GitHub CLI is installed and signed in (gh auth login), the app uses that instead and you can skip this.</p>
        {(error || status.error) && <p className="bad-text">{error ?? status.error}</p>}
      </div>
    );

  return (
    <div className="dialog-body">
      <div className="row gh-who">
        <span className="health active">
          <span className="health-dot" />
          Connected
        </span>
        <span>
          as <strong>{status.login}</strong>
          {status.via === 'gh-cli' && <span className="muted"> (through the GitHub CLI)</span>}
        </span>
        <div className="spacer" />
        {status.via === 'app' && (
          <button
            className="link small"
            onClick={async () => {
              await window.studio.githubDisconnect();
              setStatus(await window.studio.githubStatus());
              setRepos(null);
            }}
          >
            Disconnect
          </button>
        )}
      </div>
      {status.note && <p className="muted small">{status.note}</p>}
      <div className="row">
        <input
          className="grow"
          autoFocus
          placeholder="Search your repos, or paste owner/name or a github.com link"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.includes('/')) void add(query);
          }}
        />
        <input className="branch-input" placeholder="branch (default)" value={branch} onChange={(e) => setBranch(e.target.value)} title="Leave empty to use the repo's default branch" />
      </div>
      <div className="repo-list">
        {repos === null && !error && <div className="muted small">Loading your repos…</div>}
        {shown.map((r) => (
          <div key={r.fullName} className="repo-row">
            <div className="repo-main">
              <span className="repo-name">
                {r.fullName}
                {r.private && <span className="chip">private</span>}
              </span>
              <span className="muted small ellipsis">
                {r.defaultBranch} · pushed {ago(r.pushedAt.slice(0, 10))}
                {r.description ? ` · ${r.description}` : ''}
              </span>
            </div>
            {r.added ? (
              <span className="muted small">Added</span>
            ) : (
              <button className="primary small-btn" disabled={busy !== null} onClick={() => void add(r.fullName)}>
                {busy === r.fullName ? 'Adding…' : 'Add'}
              </button>
            )}
          </div>
        ))}
        {repos !== null && shown.length === 0 && (
          <div className="muted small">
            No repo matches.{' '}
            {query.includes('/') && (
              <button className="link" onClick={() => void add(query)}>
                Add {query}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="muted small">Any Studio files the repo is missing are added in one commit. Files it already has are left alone.</p>
      {error && <p className="bad-text">{error}</p>}
    </div>
  );
}
