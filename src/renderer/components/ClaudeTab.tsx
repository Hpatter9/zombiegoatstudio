// What Claude is doing on this project in the cloud: the sessions the app started (with a box to send each one a
// follow-up), and the claude/ branches every cloud session pushes to.

import { useState } from 'react';
import type { CloudBranch, ProjectClaude } from '@shared/claude';
import type { CloudSessionRecord } from '@shared/types';
import { agoTime, ClaudeBadge } from '../ui';

export function ClaudeTab({
  data,
  sessions,
  onStart,
  onSessions,
  onNotice,
}: {
  data: ProjectClaude | undefined;
  sessions: CloudSessionRecord[];
  onStart: () => void;
  onSessions: (list: CloudSessionRecord[]) => void;
  onNotice: (text: string, bad?: boolean) => void;
}) {
  // A session's branch is the one whose newest commit links back to it.
  const branchOf = (s: CloudSessionRecord) => data?.cloud.find((b) => b.sessionUrl && (b.sessionUrl === s.url || b.sessionUrl.endsWith('/' + s.id)));
  return (
    <div className="claude-cols one">
      <section className="claude-col">
        <div className="claude-col-head">
          <h2 className="label-head">Started from the app</h2>
          <span className="muted small">Replies are at claude.ai/code; send follow-ups here.</span>
          <span className="spacer" />
          <button className="primary small" onClick={onStart}>
            ✦ Start a session
          </button>
        </div>
        {sessions.length === 0 ? (
          <div className="claude-empty muted small">
            None yet. Start one here, or with Send to Claude on a backlog task or an art request. It runs in the cloud on your subscription.
          </div>
        ) : (
          sessions.map((s) => <SessionRow key={s.id} s={s} branch={branchOf(s)} onSessions={onSessions} onNotice={onNotice} />)
        )}
      </section>
      <section className="claude-col">
        <div className="claude-col-head">
          <h2 className="label-head">In the cloud</h2>
          <span className="muted small">{data?.repo ? `claude/ branches on ${data.repo}, checked every 40 s` : 'claude/ branches on GitHub'}</span>
        </div>
        {!data ? (
          <p className="muted small">Looking for Claude sessions…</p>
        ) : data.cloud.length === 0 ? (
          <div className="claude-empty muted small">{data.cloudNote ?? `No claude/ branches on ${data.repo} yet. Cloud sessions push to one when they start committing.`}</div>
        ) : (
          data.cloud.map((b) => <CloudRow key={b.branch} b={b} />)
        )}
        {data && data.cloud.length > 0 && data.cloudNote && <div className="bad-text small">{data.cloudNote}</div>}
      </section>
    </div>
  );
}

function SessionRow({
  s,
  branch,
  onSessions,
  onNotice,
}: {
  s: CloudSessionRecord;
  branch: CloudBranch | undefined;
  onSessions: (list: CloudSessionRecord[]) => void;
  onNotice: (text: string, bad?: boolean) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      onSessions(await window.studio.cloudSend(s.id, text));
      setText('');
      onNotice('Sent. Claude picks it up when it finishes what it is doing.');
    } catch (e) {
      onNotice((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
    } finally {
      setBusy(false);
    }
  };
  const forget = async () => {
    if (!window.confirm('Take this session off the app’s list? The session itself stays on claude.ai.')) return;
    onSessions(await window.studio.cloudForget(s.id));
  };
  const msgs = showAll ? s.messages : s.messages.slice(-2);
  return (
    <article className={`claude-row session ${branch?.state ?? 'idle'}`}>
      <header>
        {branch ? <ClaudeBadge state={branch.state} label={branch.state === 'waiting' ? 'Pushed today' : undefined} /> : <span className="chip">Started</span>}
        <a className="claude-title ellipsis" href={s.url} target="_blank" rel="noreferrer" title={s.title}>
          {s.title}
        </a>
        <span className="spacer" />
        <span className="muted small nowrap">{agoTime(s.startedAt)}</span>
      </header>
      <div className="claude-meta small">
        {s.taskId && <span className="chip">{s.taskId}</span>}
        {s.requestId && <span className="chip art">{s.requestId}</span>}
        <a className="chip" href={s.url} target="_blank" rel="noreferrer">
          Open on claude.ai ↗
        </a>
        {branch && (
          <span className="muted ellipsis">
            ⎇ {branch.branch.replace(/^claude\//, '')}: {branch.message}
          </span>
        )}
        {branch?.pr && (
          <a className="chip pr" href={branch.pr.url} target="_blank" rel="noreferrer">
            {branch.pr.draft ? 'Draft PR' : 'PR'} #{branch.pr.number}
          </a>
        )}
      </div>
      <ol className="session-msgs">
        {s.messages.length > 2 && !showAll && (
          <li>
            <button className="link small" onClick={() => setShowAll(true)}>
              Show all {s.messages.length} messages you sent
            </button>
          </li>
        )}
        {msgs.map((m, i) => (
          <li key={i}>
            <span className="muted small nowrap">{agoTime(m.at)}</span>
            <span className="session-msg">{m.text}</span>
          </li>
        ))}
      </ol>
      <div className="session-send">
        <textarea
          rows={2}
          placeholder="Send a follow-up…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && !busy) void send();
          }}
        />
        <div className="session-send-actions">
          <button className="primary small" onClick={() => void send()} disabled={busy || !text.trim()}>
            {busy ? 'Sending…' : 'Send'}
          </button>
          <button className="link small" onClick={() => void forget()}>
            Remove from list
          </button>
        </div>
      </div>
    </article>
  );
}

function CloudRow({ b }: { b: CloudBranch }) {
  return (
    <article className={`claude-row ${b.state}`}>
      <header>
        <ClaudeBadge state={b.state} label={b.state === 'waiting' ? 'Pushed today' : undefined} />
        <a className="claude-title ellipsis" href={b.url} target="_blank" rel="noreferrer" title={b.branch}>
          {b.branch.replace(/^claude\//, '')}
        </a>
        <span className="spacer" />
        <span className="muted small nowrap">pushed {agoTime(b.date)}</span>
      </header>
      <div className="claude-action">
        <span className="label-mini">Last commit</span> {b.message}
      </div>
      <div className="claude-meta small">
        {b.pr && (
          <a className="chip pr" href={b.pr.url} target="_blank" rel="noreferrer">
            {b.pr.draft ? 'Draft PR' : 'PR'} #{b.pr.number}
          </a>
        )}
        {b.sessionUrl && (
          <a className="chip" href={b.sessionUrl} target="_blank" rel="noreferrer">
            Open the session ↗
          </a>
        )}
      </div>
    </article>
  );
}
