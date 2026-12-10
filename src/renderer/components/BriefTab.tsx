import { useEffect, useState } from 'react';
import { Md } from './Md';
import { Missing, type EditFn } from './ProjectPage';

/** CLAUDE.md: read as formatted text, edited as plain text. */
export function BriefTab({ text, edit }: { text: string | null; edit: EditFn }) {
  // `base` is the file as it was when editing began; saving is refused if the file has changed since.
  const [base, setBase] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = draft !== null;
  const changedOnDisk = editing && text !== base;

  useEffect(() => {
    if (!editing) setBase(text);
  }, [text, editing]);

  if (text === null && !editing) return <Missing file="CLAUDE.md" />;

  const start = () => {
    setBase(text);
    setDraft((text ?? '').replace(/\r\n/g, '\n'));
  };
  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    const ok = await edit({ kind: 'writeBrief', base, text: draft });
    setSaving(false);
    if (ok) setDraft(null);
  };

  return (
    <div className="brief">
      <div className="row">
        {editing ? (
          <>
            <button className="primary" disabled={saving || changedOnDisk} onClick={() => void save()}>
              Save
            </button>
            <button onClick={() => setDraft(null)}>Cancel</button>
            {changedOnDisk && (
              <span className="bad-text">
                CLAUDE.md changed on disk since you started. Copy anything you want to keep, then Cancel to see the new version.
              </span>
            )}
          </>
        ) : (
          <button onClick={start}>Edit</button>
        )}
      </div>
      {editing ? (
        <textarea
          className="brief-editor"
          autoFocus
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (!changedOnDisk) void save();
            }
          }}
        />
      ) : (
        <div className="brief-view">
          <Md text={text ?? ''} empty="CLAUDE.md is empty." />
        </div>
      )}
    </div>
  );
}
