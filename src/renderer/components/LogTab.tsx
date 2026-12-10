import { useState } from 'react';
import { parseLog, type LogEntry } from '@shared/log';
import { Md } from './Md';
import { Missing, type EditFn } from './ProjectPage';

export function LogEntryView({ entry }: { entry: LogEntry }) {
  // The Source line is shown as a chip rather than in the body.
  const body = entry.body
    .split('\n')
    .filter((l) => !/^\s*Source:/i.test(l))
    .join('\n');
  return (
    <article className="log-entry">
      <header>
        {entry.date && <span className="log-date">{entry.date}</span>}
        <span className="log-title">{entry.title}</span>
        {entry.source && <span className="chip">{entry.source}</span>}
      </header>
      <Md text={body} empty="" />
    </article>
  );
}

export function LogTab({ text, edit }: { text: string | null; edit: EditFn }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  if (text === null) return <Missing file=".studio/LOG.md" />;
  const entries = parseLog(text);

  const save = async () => {
    if (!title.trim()) return;
    setSaving(true);
    const ok = await edit({ kind: 'addLogEntry', title, bullets: notes.split('\n') });
    setSaving(false);
    if (ok) {
      setAdding(false);
      setTitle('');
      setNotes('');
    }
  };

  return (
    <div className="log">
      {adding ? (
        <div className="editor log-form">
          <input autoFocus placeholder="Title, e.g. Playtest notes" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea
            placeholder={'What happened, one line each.\nEach line becomes a bullet.'}
            rows={5}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
            }}
          />
          <div className="row">
            <button className="primary" disabled={saving || !title.trim()} onClick={() => void save()}>
              Add entry
            </button>
            <button onClick={() => setAdding(false)}>Cancel</button>
            <span className="muted small">Added at the top with today's date and Source: manual.</span>
          </div>
        </div>
      ) : (
        <button className="primary" onClick={() => setAdding(true)}>
          Add entry
        </button>
      )}
      {entries.length === 0 ? <p className="muted">No entries yet.</p> : entries.map((e, i) => <LogEntryView key={i} entry={e} />)}
    </div>
  );
}
