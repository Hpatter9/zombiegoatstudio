import { useEffect, useRef, useState, type DragEvent } from 'react';
import { parseBacklog, splitTitle, type Task } from '@shared/backlog';
import { Missing, type EditFn } from './ProjectPage';
import { isTyping } from '../ui';

type Layout = 'board' | 'list';

const DRAG_TYPE = 'application/x-studio-task';

interface Props {
  text: string | null;
  edit: EditFn;
  /** A task to scroll to and highlight, when the backlog is opened from Today. */
  focusTask?: string;
  inToday: Set<string>;
  onToggleToday(taskId: string, on: boolean): void;
  /** Starts a Claude session on a task. */
  onClaude(task: Task): void;
}

export function BacklogTab({ text, edit, focusTask, inToday, onToggleToday, onClaude }: Props) {
  const [dropAt, setDropAt] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(() => localStorage.getItem('backlog.showDone') !== 'no');
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem('backlog.layout') as Layout) || 'board');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const firstAdd = useRef<HTMLInputElement>(null);

  const saveLayout = (l: Layout) => {
    setLayout(l);
    localStorage.setItem('backlog.layout', l);
  };
  const saveShowDone = (v: boolean) => {
    setShowDone(v);
    localStorage.setItem('backlog.showDone', v ? 'yes' : 'no');
  };

  // Opened from Today: show that task, even if a filter or "Show ticked" would hide it.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!focusTask) return;
    setQuery('');
    setTag(null);
    setFlash(focusTask);
    const t = setTimeout(() => document.querySelector(`[data-task="${focusTask}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
    const off = setTimeout(() => setFlash(null), 2400);
    return () => {
      clearTimeout(t);
      clearTimeout(off);
    };
  }, [focusTask]);

  // N adds a task, B switches board and list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
      if (e.key === 'n') {
        e.preventDefault();
        firstAdd.current?.focus();
      } else if (e.key === 'b') {
        setLayout((l) => {
          const next = l === 'board' ? 'list' : 'board';
          localStorage.setItem('backlog.layout', next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (text === null) return <Missing file=".studio/BACKLOG.md" />;
  const backlog = parseBacklog(text);
  const groupNames = backlog.groups.map((g) => g.name);
  const allTags = [...new Set(backlog.groups.flatMap((g) => g.tasks.flatMap((t) => t.tags)))].sort();
  const q = query.trim().toLowerCase();
  const visible = (t: Task) =>
    t.id === flash ||
    ((showDone || !t.done) &&
    (!tag || t.tags.includes(tag)) &&
    (!q || `${t.id} ${t.title} ${t.notes} ${t.tags.join(' ')}`.toLowerCase().includes(q)));

  const drop = (e: DragEvent, group: string, beforeId?: string) => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setDropAt(null);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    void edit({ kind: 'moveTask', id, group, beforeId });
  };
  const over = (e: DragEvent, key: string) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropAt !== key) setDropAt(key);
  };

  return (
    <div className={`backlog ${layout}`}>
      <div className="toolbar">
        <button className="primary" onClick={() => firstAdd.current?.focus()}>
          + New task
        </button>
        <div className="segmented" aria-label="Layout">
          <button className={layout === 'board' ? 'on' : ''} onClick={() => saveLayout('board')}>
            ▥ Board
          </button>
          <button className={layout === 'list' ? 'on' : ''} onClick={() => saveLayout('list')}>
            ☰ List
          </button>
        </div>
        <input className="filter-input" placeholder="Filter tasks…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {allTags.length > 0 && (
          <div className="tag-filter">
            {allTags.map((t) => (
              <button key={t} className={`chip tag${tag === t ? ' on' : ''}${t === 'review' ? ' review' : ''}`} onClick={() => setTag(tag === t ? null : t)}>
                #{t}
              </button>
            ))}
          </div>
        )}
        <div className="spacer" />
        <label className="muted small check">
          <input type="checkbox" checked={showDone} onChange={(e) => saveShowDone(e.target.checked)} /> Show ticked
        </label>
      </div>
      <div className="groups">
        {backlog.groups.map((g, gi) => {
          const tasks = g.tasks.filter(visible);
          const open = g.tasks.filter((t) => !t.done).length;
          return (
            <section
              key={g.name}
              className={`group group-${g.name.toLowerCase()}${dropAt === `group:${g.name}` ? ' drop' : ''}`}
              onDragOver={(e) => over(e, `group:${g.name}`)}
              onDragLeave={() => setDropAt(null)}
              onDrop={(e) => drop(e, g.name)}
            >
              <h2 className="label-head group-head">
                <span className="group-dot" />
                {g.name} <span className="count">{open}</span>
              </h2>
              <div className="group-tasks">
                {tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    groups={groupNames}
                    edit={edit}
                    flash={flash === t.id}
                    today={inToday.has(t.id)}
                    onToday={(on) => onToggleToday(t.id, on)}
                    onClaude={() => onClaude(t)}
                    dropHere={dropAt === `task:${t.id}`}
                    onDragOver={(e) => over(e, `task:${t.id}`)}
                    onDrop={(e) => drop(e, g.name, t.id)}
                  />
                ))}
                {tasks.length === 0 && <p className="muted small empty-group">{g.tasks.length ? 'Nothing matches.' : 'Drop tasks here.'}</p>}
              </div>
              <AddTask group={g.name} edit={edit} inputRef={gi === 0 ? firstAdd : undefined} />
            </section>
          );
        })}
      </div>
      <p className="muted small footer-hint">
        Move a task with its Move menu, or drag it to another group. Tags go in the title, like #bug.
      </p>
    </div>
  );
}

interface RowProps {
  task: Task;
  groups: string[];
  edit: EditFn;
  flash: boolean;
  today: boolean;
  onToday(on: boolean): void;
  onClaude(): void;
  dropHere: boolean;
  onDragOver(e: DragEvent): void;
  onDrop(e: DragEvent): void;
}

function TaskRow({ task, groups, edit, flash, today, onToday, onClaude, dropHere, onDragOver, onDrop }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div
      data-task={task.id}
      className={`task${task.done ? ' done' : ''}${dropHere ? ' drop-before' : ''}${flash ? ' flash' : ''}${today ? ' in-today' : ''}`}
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, task.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {editing ? (
        <TaskEditor task={task} groups={groups} edit={edit} onClose={() => setEditing(false)} />
      ) : (
        <>
          <div className="task-line">
            <input
              type="checkbox"
              checked={task.done}
              title={task.done ? 'Untick' : 'Tick off'}
              onChange={(e) => void edit({ kind: 'setDone', id: task.id, done: e.target.checked })}
            />
            <span className="task-id">{task.id}</span>
            <span className="task-title" onDoubleClick={() => setEditing(true)}>
              {task.title}
            </span>
            {task.tags.map((t) => (
              <span key={t} className={`chip tag${t === 'review' ? ' review' : ''}`}>
                {t === 'review' ? 'Ready for review' : `#${t}`}
              </span>
            ))}
            {today && (
              <span className="chip today-chip" title="On your Today list">
                ☀ Today
              </span>
            )}
            {task.notes && !open && (
              <span className="note-flag" title="Has notes">
                ≡
              </span>
            )}
            <div className="spacer" />
            <span className="task-actions">
              {task.notes && (
                <button className="link small" onClick={() => setOpen(!open)}>
                  {open ? 'Hide notes' : 'Notes'}
                </button>
              )}
              <button className="link small" onClick={() => setEditing(true)}>
                Edit
              </button>
              {!task.done && (
                <button className="link small" onClick={onClaude} title="Start a Claude cloud session on this task">
                  ✦ Send to Claude
                </button>
              )}
              {!task.done && (
                <button className="link small" onClick={() => onToday(!today)} title={today ? 'Take off Today' : 'Add to Today'}>
                  {today ? '☀ Remove from Today' : '☀ Add to Today'}
                </button>
              )}
              <select
                className="move-select"
                value=""
                title="Move to another group"
                onChange={(e) => e.target.value && void edit({ kind: 'moveTask', id: task.id, group: e.target.value })}
              >
                <option value="">Move…</option>
                {groups
                  .filter((g) => g.toLowerCase() !== task.group.toLowerCase())
                  .map((g) => (
                    <option key={g} value={g}>
                      To {g}
                    </option>
                  ))}
              </select>
            </span>
          </div>
          {open && task.notes && <pre className="task-notes">{task.notes}</pre>}
        </>
      )}
    </div>
  );
}

function TaskEditor({ task, groups, edit, onClose }: { task: Task; groups: string[]; edit: EditFn; onClose(): void }) {
  const [title, setTitle] = useState([task.title, ...task.tags.map((t) => `#${t}`)].join(' '));
  const [notes, setNotes] = useState(task.notes);
  const [group, setGroup] = useState(groups.find((g) => g.toLowerCase() === task.group.toLowerCase()) ?? groups[0]);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const parts = splitTitle(title);
    if (!parts.title) return;
    setSaving(true);
    let ok = await edit({ kind: 'editTask', id: task.id, title: parts.title, tags: parts.tags, notes });
    if (ok && group.toLowerCase() !== task.group.toLowerCase()) ok = await edit({ kind: 'moveTask', id: task.id, group });
    setSaving(false);
    if (ok) onClose();
  };
  return (
    <div className="editor task-editor" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="row">
        <span className="task-id">{task.id}</span>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
        <select value={group} onChange={(e) => setGroup(e.target.value)} title="Group">
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <textarea placeholder="Notes (optional)" rows={Math.max(2, notes.split('\n').length)} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={saving || !splitTitle(title).title} onClick={() => void save()}>
          Save
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function AddTask({ group, edit, inputRef }: { group: string; edit: EditFn; inputRef?: React.Ref<HTMLInputElement> }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!splitTitle(title).title || busy) return;
    setBusy(true);
    if (await edit({ kind: 'addTask', group, title })) setTitle('');
    setBusy(false);
  };
  return (
    <div className="add-task">
      <input
        ref={inputRef}
        placeholder={`+ Add a task to ${group}`}
        value={title}
        disabled={busy}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void add();
          if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
        }}
      />
      {title.trim() && (
        <div className="row add-task-buttons">
          <button className="primary small-btn" disabled={busy || !splitTitle(title).title} onClick={() => void add()}>
            Add task
          </button>
          <button className="small-btn" onClick={() => setTitle('')}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
