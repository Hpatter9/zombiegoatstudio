// Starting a Claude Code cloud session from the app: the prompt (prefilled from a task or an art request, and editable),
// and a check that Claude Code on this PC is signed in with Hunter's Claude account, so it uses his subscription.

import { useEffect, useState } from 'react';
import type { ClaudeSetup, CloudSessionRecord } from '@shared/types';

export interface StartRequest {
  prompt: string;
  taskId?: string;
  requestId?: string;
}

export function SetupLine({ setup, onSetup }: { setup: ClaudeSetup | null; onSetup: (s: ClaudeSetup) => void }) {
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      onSetup(await window.studio.claudeSetup());
    } finally {
      setChecking(false);
    }
  };
  const choose = async (clear?: boolean) => {
    const s = await window.studio.claudeChoosePath(clear);
    if (s) onSetup(s);
  };
  if (!setup) return <p className="muted small">Checking Claude Code on this PC…</p>;
  return (
    <div className={`claude-setup${setup.problem ? ' bad' : ''}`}>
      {setup.problem ? (
        <p>{setup.problem}</p>
      ) : (
        <p>
          ✓ Claude Code {setup.version?.replace(/\s*\(Claude Code\)/, '') ?? ''} is signed in with your Claude account{setup.account ? ` (${setup.account})` : ''}, so
          sessions use your subscription.
          {setup.apiKeyOnPc && ' An Anthropic API key is set on this PC; the app leaves it out of the sessions it starts.'}
        </p>
      )}
      <div className="claude-setup-actions">
        <button className="link small" onClick={() => void check()} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
        {(setup.problem || !setup.path) && (
          <button className="link small" onClick={() => void choose()}>
            Choose claude.exe…
          </button>
        )}
        {setup.path && (
          <span className="muted small ellipsis" title={setup.path}>
            {setup.path}
          </span>
        )}
      </div>
    </div>
  );
}

export function StartSession({
  projectPath,
  projectName,
  start,
  setup,
  onSetup,
  onStarted,
  onClose,
}: {
  projectPath: string;
  projectName: string;
  start: StartRequest;
  setup: ClaudeSetup | null;
  onSetup: (s: ClaudeSetup) => void;
  onStarted: (s: CloudSessionRecord) => void;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState(start.prompt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, busy]);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      onStarted(await window.studio.cloudStart(projectPath, prompt, { taskId: start.taskId, requestId: start.requestId }));
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="palette dialog start-session" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Start a Claude session">
        <div className="dialog-head">
          <h2>Start a Claude session · {projectName}</h2>
          <span className="spacer" />
          <button className="icon close" onClick={onClose} disabled={busy} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="dialog-body">
          <p className="muted small">
            Runs in the cloud on the project’s GitHub repo, like a session started at claude.ai/code. Replies show there; the app keeps the session’s link and lets
            you send it follow-ups.
          </p>
          <textarea className="start-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={12} autoFocus placeholder="What should Claude do?" />
          <SetupLine setup={setup} onSetup={onSetup} />
          {error && <p className="bad-text small">{error}</p>}
          <div className="dialog-actions">
            <button onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="primary" onClick={() => void go()} disabled={busy || !prompt.trim() || !setup || !!setup.problem}>
              {busy ? 'Starting… (up to a minute)' : 'Start in the cloud'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
