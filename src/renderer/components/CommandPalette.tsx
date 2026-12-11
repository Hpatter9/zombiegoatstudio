// Ctrl+K: jump to any project, tab or screen, or run an action, by typing a few letters.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectSummary } from '@shared/types';
import { Kbd, nameOf, TABS, type View } from '../ui';

export interface Command {
  id: string;
  label: string;
  hint?: string;
  color?: string;
  icon?: string;
  run(): void;
}

/** Every command the palette offers. */
export function buildCommands(projects: ProjectSummary[], go: (v: View) => void, actions: { addProject(): void; addLibrary(): void; help(): void }): Command[] {
  const out: Command[] = [
    { id: 'home', label: 'Home', hint: 'Screen', run: () => go({ kind: 'home' }) },
    { id: 'today', label: 'Today', hint: 'Screen', run: () => go({ kind: 'today' }) },
    { id: 'art', label: 'Art queue', hint: 'Screen', run: () => go({ kind: 'art' }) },
  ];
  for (const p of projects) {
    const name = nameOf(p);
    const color = p.project?.color;
    const icon = p.insight?.icon;
    out.push({ id: `p:${p.path}`, label: name, hint: 'Project', color, icon, run: () => go({ kind: 'project', path: p.path, tab: 'Overview' }) });
    for (const tab of TABS.filter((t) => t !== 'Overview'))
      out.push({ id: `p:${p.path}:${tab}`, label: `${name} › ${tab}`, hint: 'Project tab', color, icon, run: () => go({ kind: 'project', path: p.path, tab }) });
  }
  out.push(
    { id: 'add-project', label: 'Add project…', hint: 'Action', run: actions.addProject },
    { id: 'add-library', label: 'Add asset library…', hint: 'Action', run: actions.addLibrary },
    { id: 'help', label: 'Keyboard shortcuts', hint: 'Help', run: actions.help },
  );
  return out;
}

/** Scores a label against the query: every query letter must appear in order. Lower is better; null is no match. */
export function fuzzy(label: string, query: string): number | null {
  const l = label.toLowerCase();
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return 0;
  const at = l.indexOf(query.toLowerCase().trim());
  if (at >= 0) return at;
  let pos = -1;
  let gaps = 0;
  for (const ch of q) {
    const next = l.indexOf(ch, pos + 1);
    if (next < 0) return null;
    gaps += next - pos - 1;
    pos = next;
  }
  return 100 + gaps;
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose(): void }) {
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    return commands
      .map((c) => ({ c, s: fuzzy(c.label, query) }))
      .filter((x): x is { c: Command; s: number } => x.s !== null)
      .sort((a, b) => a.s - b.s)
      .slice(0, 40)
      .map((x) => x.c);
  }, [commands, query]);

  useEffect(() => setSel(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command menu">
        <div className="palette-search">
        <input
          autoFocus
          placeholder="Search projects, tabs and actions…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(results[sel]);
            } else if (e.key === 'Escape') onClose();
          }}
        />
          <button className="icon close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="palette-list" ref={listRef}>
          {results.length === 0 && <div className="muted palette-empty">Nothing matches.</div>}
          {results.map((c, i) => (
            <button key={c.id} className={`palette-item${i === sel ? ' on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => run(c)}>
              {c.icon ? <img className="palette-icon" src={c.icon} alt="" /> : <span className="dot" style={{ background: c.color ?? 'transparent' }} />}
              <span className="ellipsis">{c.label}</span>
              <span className="spacer" />
              {c.hint && <span className="muted small">{c.hint}</span>}
            </button>
          ))}
        </div>
        <div className="palette-foot muted small">
          Click a result to open it, or use <Kbd>↑</Kbd> <Kbd>↓</Kbd> and <Kbd>Enter</Kbd>
        </div>
      </div>
    </div>
  );
}

export const SHORTCUTS: [string[], string][] = [
  [['Ctrl', 'K'], 'Command menu: jump to anything'],
  [['Alt', '1…9'], 'Open project 1 to 9 in the sidebar'],
  [['Ctrl', '1…6'], 'Switch project tab: Overview, Backlog, Claude, Art, Log, Brief'],
  [['G', 'H'], 'Go home'],
  [['G', 'T'], 'Go to Today'],
  [['N'], 'New task (on the Backlog tab)'],
  [['B'], 'Board or list view (on the Backlog tab)'],
  [['Ctrl', 'Enter'], 'Save the text you are editing'],
  [['Esc'], 'Cancel editing, close a menu'],
  [['?'], 'This list'],
];

export function ShortcutHelp({ onClose }: { onClose(): void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette help" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
        <div className="dialog-head bare">
          <h2>Keyboard shortcuts</h2>
          <div className="spacer" />
          <button className="icon close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <p className="muted small">Optional. Everything here also has a button or menu.</p>
        <dl className="shortcuts">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={what}>
              <dt>
                {keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
