// Edit details: the project's name, type and colour, saved into .studio/project.json (only those lines change).

import { useEffect, useState } from 'react';
import type { ProjectSummary, ProjectType } from '@shared/types';
import type { EditFn } from './ProjectPage';
import { nameOf, ProjectIcon } from '../ui';

const SWATCHES = ['#e8794a', '#5fb3a1', '#8f7cf0', '#d9b44a', '#e06a8a', '#5a9fe0', '#9cc35a', '#c0c6d4'];

export function DetailsDialog({ summary, edit, onClose }: { summary: ProjectSummary; edit: EditFn; onClose(): void }) {
  const p = summary.project;
  const [name, setName] = useState(nameOf(summary));
  const [type, setType] = useState<ProjectType>(summary.insight?.type ?? p?.type ?? 'game');
  const [color, setColor] = useState(/^#[0-9a-f]{6}$/i.test(p?.color ?? '') ? p!.color : '#8f7cf0');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const save = async () => {
    const fields: { name?: string; type?: ProjectType; color?: string } = {};
    if (name.trim() !== p?.name) fields.name = name.trim();
    if (type !== p?.type) fields.type = type;
    if (color.toLowerCase() !== p?.color?.toLowerCase()) fields.color = color;
    if (!Object.keys(fields).length) return onClose();
    setSaving(true);
    const ok = await edit({ kind: 'setDetails', fields });
    setSaving(false);
    if (ok) onClose();
  };

  const i = summary.insight;
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette dialog details" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit project details">
        <div className="dialog-head">
          <h2>Edit details</h2>
          <div className="spacer" />
          <button className="icon close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="dialog-body">
          <label className="field">
            <span className="label-mini">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />
            {i?.nameFromRepo && <span className="muted small">Read from the repo. project.json says “{p?.name}”.</span>}
          </label>
          <div className="field">
            <span className="label-mini">Type</span>
            <div className="segmented">
              {(['game', 'app'] as const).map((t) => (
                <button key={t} className={type === t ? 'on' : ''} onClick={() => setType(t)}>
                  {t === 'game' ? 'Game' : 'App'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="label-mini">Colour</span>
            <div className="swatches">
              {SWATCHES.map((c) => (
                <button key={c} className={`swatch${c === color.toLowerCase() ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
              ))}
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Any colour" />
            </div>
          </div>
          <div className="field">
            <span className="label-mini">Icon</span>
            <div className="row">
              <ProjectIcon p={summary} size={40} />
              <span className="muted small">
                {i?.iconPath
                  ? `From ${i.iconPath} in the repo.`
                  : 'No icon found in the repo. Add an icon.png or icon.svg at the root (or set "icon" in project.json to a path).'}
              </span>
            </div>
          </div>
          <div className="row">
            <button className="primary" disabled={saving || !name.trim()} onClick={() => void save()}>
              {saving ? 'Saving…' : summary.github ? 'Save (one commit)' : 'Save'}
            </button>
            <button onClick={onClose}>Cancel</button>
            <span className="muted small">Only the changed lines of .studio/project.json are written.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
