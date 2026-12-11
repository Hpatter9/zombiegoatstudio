// A project's art: its requests (read from the request lists in the repo) and the art its game ships.

import { useEffect, useMemo, useRef, useState } from 'react';
import { artUrl } from '@shared/api';
import { byFolder, reflowMd, type ArtRequest, type ArtStatus } from '@shared/art';
import type { ProjectArtImages, ProjectArtRequests } from '@shared/types';
import { Md } from './Md';

export const STATUS_LABEL: Record<ArtStatus, string> = { open: 'Open', drawn: 'Drawn', hold: 'On hold', done: 'Done', withdrawn: 'Withdrawn' };
const STATUS_ORDER: ArtStatus[] = ['open', 'drawn', 'hold', 'done', 'withdrawn'];

/** The web address of a file in the repo, when the project is on GitHub. */
export type FileLink = (rel: string) => string | null;

export function ArtStatusPill({ status, text }: { status: ArtStatus; text?: string }) {
  return (
    <span className={`art-status ${status}`} title={text && text.toLowerCase() !== status ? text : undefined}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ArtTab({
  projectPath,
  data,
  fileLink,
  focus,
  onNotice,
  onClaude,
}: {
  projectPath: string;
  data: ProjectArtRequests | undefined;
  fileLink: FileLink;
  focus?: string;
  onNotice: (text: string, bad?: boolean) => void;
  /** Starts a Claude session on a request. */
  onClaude: (r: ArtRequest) => void;
}) {
  const [view, setView] = useState<'requests' | 'game'>('requests');
  const [images, setImages] = useState<ProjectArtImages | null | undefined>(undefined);
  const [imageError, setImageError] = useState<string | null>(null);

  // The game's images: needed for both views (a done request shows the art it brought into the game).
  useEffect(() => {
    let alive = true;
    setImages(undefined);
    setImageError(null);
    window.studio
      .artImages(projectPath)
      .then((r) => alive && setImages(r))
      .catch((e: Error) => {
        if (!alive) return;
        setImages(null);
        setImageError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [projectPath]);

  const inGame = useMemo(() => new Set(images?.images ?? []), [images]);
  const total = images?.images.length;

  return (
    <div className="art-tab">
      <div className="art-head">
        <div className="segmented" role="tablist">
          <button className={view === 'requests' ? 'on' : ''} onClick={() => setView('requests')}>
            Requests{data ? ` (${data.requests.length})` : ''}
          </button>
          <button className={view === 'game' ? 'on' : ''} onClick={() => setView('game')}>
            In the game{total !== undefined ? ` (${total.toLocaleString()})` : ''}
          </button>
        </div>
      </div>
      {view === 'requests' ? (
        <Requests data={data} inGame={images ? inGame : null} projectPath={projectPath} fileLink={fileLink} focus={focus} onNotice={onNotice} onClaude={onClaude} />
      ) : (
        <GameArt images={images} error={imageError} projectPath={projectPath} fileLink={fileLink} />
      )}
    </div>
  );
}

function Requests({
  data,
  inGame,
  projectPath,
  fileLink,
  focus,
  onNotice,
  onClaude,
}: {
  data: ProjectArtRequests | undefined;
  inGame: Set<string> | null;
  projectPath: string;
  fileLink: FileLink;
  focus?: string;
  onNotice: (text: string, bad?: boolean) => void;
  onClaude: (r: ArtRequest) => void;
}) {
  const [filter, setFilter] = useState<ArtStatus | 'all' | 'todo'>('todo');
  const [query, setQuery] = useState('');
  useEffect(() => {
    // Opened on one request (from the Art queue): make sure it is in the list shown.
    if (focus) setFilter('all');
  }, [focus]);

  if (!data) return <p className="muted">Reading the request lists…</p>;
  if (!data.requests.length) return <NoRequests data={data} fileLink={fileLink} />;

  const q = query.trim().toLowerCase();
  const shown = data.requests.filter(
    (r) =>
      (filter === 'all' || (filter === 'todo' ? r.status === 'open' || r.status === 'drawn' : r.status === filter)) &&
      (!q || `${r.id} ${r.title} ${r.group ?? ''} ${r.files.join(' ')} ${r.targets.join(' ')}`.toLowerCase().includes(q)),
  );
  const groups: { name: string | null; items: ArtRequest[] }[] = [];
  for (const r of shown) {
    const last = groups[groups.length - 1];
    if (last && last.name === r.group) last.items.push(r);
    else groups.push({ name: r.group, items: [r] });
  }

  return (
    <>
      <div className="art-sources muted small">
        Read from{' '}
        {data.files.map((f, i) => {
          const link = fileLink(f);
          return (
            <span key={f}>
              {i > 0 && ', '}
              {link ? (
                <a href={link} target="_blank" rel="noreferrer">
                  <code>{f}</code> ↗
                </a>
              ) : (
                <code>{f}</code>
              )}
              {link && (
                <button
                  className="link small"
                  title="Copy the file's GitHub address, to give to ChatGPT or another artist"
                  onClick={() => void navigator.clipboard.writeText(link).then(() => onNotice(`Copied the link to ${f}.`))}
                >
                  Copy link
                </button>
              )}
            </span>
          );
        })}
        . Claude adds requests there; the app shows them as they are pushed.
        {data.problem && <span className="bad-text"> {data.problem}</span>}
      </div>
      <div className="art-filters">
        <div className="segmented">
          <button className={filter === 'todo' ? 'on' : ''} onClick={() => setFilter('todo')}>
            To do {data.counts.open + data.counts.drawn}
          </button>
          {STATUS_ORDER.map((s) =>
            data.counts[s] ? (
              <button key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>
                {STATUS_LABEL[s]} {data.counts[s]}
              </button>
            ) : null,
          )}
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            All {data.requests.length}
          </button>
        </div>
        <input className="filter-input" placeholder="Find a request…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {shown.length === 0 && <p className="muted">No requests match.</p>}
      {groups.map((g, gi) => (
        <section key={gi} className="art-group">
          {g.name && <h3 className="art-group-name">{g.name}</h3>}
          {g.items.map((r) => (
            <RequestCard key={r.id} r={r} inGame={inGame} projectPath={projectPath} fileLink={fileLink} focused={r.id === focus} onNotice={onNotice} onClaude={() => onClaude(r)} />
          ))}
        </section>
      ))}
    </>
  );
}

function NoRequests({ data, fileLink }: { data: ProjectArtRequests; fileLink: FileLink }) {
  return (
    <div className="art-empty">
      <p>No art requests yet.</p>
      <p className="muted small">
        The app reads requests from <code>.studio/art/REQUESTS.md</code> or <code>docs/art-requests/REQUESTS.md</code> (or any file named in
        project.json's <code>artRequests</code>). Ask Claude to write each request there as a <code>### AR-001: title</code> heading with{' '}
        <code>**Status:** open</code>, a <code>**Prompt:**</code>, the <code>**File:**</code> to hand over and its <code>**Target:**</code> path
        in the game. Point ChatGPT at that file; when the art is cut into the game, Claude sets the status to <code>done</code>.
      </p>
      {data.files.length > 0 && (
        <p className="muted small">
          Looked in:{' '}
          {data.files.map((f) => (
            <code key={f}>{fileLink(f) ? <a href={fileLink(f)!}>{f}</a> : f} </code>
          ))}
        </p>
      )}
      {data.problem && <p className="bad-text small">{data.problem}</p>}
    </div>
  );
}

function RequestCard({
  r,
  inGame,
  projectPath,
  fileLink,
  focused,
  onNotice,
  onClaude,
}: {
  r: ArtRequest;
  inGame: Set<string> | null;
  projectPath: string;
  fileLink: FileLink;
  focused: boolean;
  onNotice: (text: string, bad?: boolean) => void;
  onClaude: () => void;
}) {
  const [open, setOpen] = useState(focused);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focused) {
      setOpen(true);
      ref.current?.scrollIntoView({ block: 'center' });
    }
  }, [focused]);

  const { images, arrived } = useMemo(() => targetImages(r.targets, inGame), [r.targets, inGame]);
  const source = fileLink(r.source);
  const promptText = r.prompt ? (/^"([\s\S]*)"$/.exec(r.prompt.trim())?.[1] ?? r.prompt) : null;

  return (
    <article ref={ref} className={`art-req ${r.status}${focused ? ' flash' : ''}`}>
      <header onClick={() => setOpen((o) => !o)}>
        <span className="art-id">{r.id}</span>
        <ArtStatusPill status={r.status} text={r.statusText} />
        <span className="art-title">{r.title}</span>
        <span className="spacer" />
        {arrived.length > 0 && <span className="chip live">{arrived.length === images.length ? 'In the game' : `${arrived.length} of ${images.length} in the game`}</span>}
        <span className="muted small">{open ? '▾' : '▸'}</span>
      </header>
      {arrived.length > 0 && (
        <div className="art-thumbs">
          {arrived.slice(0, 8).map((t) => (
            <Thumb key={t} projectPath={projectPath} path={t} />
          ))}
        </div>
      )}
      {open && (
        <div className="art-req-body">
          {r.statusText.toLowerCase() !== r.status && <p className="small muted">Status: {r.statusText}</p>}
          <Md text={reflowMd(r.body)} />
          {r.shared && (
            <details className="art-shared">
              <summary className="small muted">What every request in this group shares</summary>
              <Md text={reflowMd(r.shared)} />
            </details>
          )}
          {promptText && (
            <div className="art-prompt">
              <span className="label-mini">Prompt</span>
              <p>{promptText}</p>
              <button className="small" onClick={() => void navigator.clipboard.writeText(promptText).then(() => onNotice(`Copied ${r.id}'s prompt.`))}>
                Copy prompt
              </button>
            </div>
          )}
          <div className="art-paths small">
            {r.files.length > 0 && (
              <div>
                <span className="label-mini">Files</span> {r.files.map((f) => <code key={f}>{f}</code>)}
              </div>
            )}
            {r.targets.length > 0 && (
              <div>
                <span className="label-mini">Target</span>{' '}
                {r.targets.map((t) => (
                  <code key={t} className={inGame?.has(t) ? 'here' : ''} title={inGame ? (inGame.has(t) ? 'In the game' : 'Not in the game yet') : undefined}>
                    {t}
                  </code>
                ))}
              </div>
            )}
            {r.refs.length > 0 && (
              <div>
                <span className="label-mini">References</span> {r.refs.map((f) => <code key={f}>{f}</code>)}
              </div>
            )}
          </div>
          {r.refs.some((f) => !f.endsWith('/')) && (
            <div className="art-thumbs refs">
              {r.refs
                .filter((f) => !f.endsWith('/'))
                .slice(0, 6)
                .map((f) => (
                  <Thumb key={f} projectPath={projectPath} path={f} />
                ))}
            </div>
          )}
          <div className="art-req-actions">
            <button className="small" onClick={onClaude} title="Start a Claude cloud session on this request; you can edit the prompt first">
              ✦ {r.status === 'drawn' ? 'Send to Claude to cut in' : r.status === 'done' ? 'Ask Claude to check it in the game' : 'Ask Claude to review it'}
            </button>
          </div>
          {source && (
            <a className="small" href={`${source}#L${r.line}`} target="_blank" rel="noreferrer">
              See it in {r.source} ↗
            </a>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * The images a request's targets name, and those of them already in the game. A target with a <placeholder>
 * (`bird_<kind>.png`) matches every game image that fits it.
 */
function targetImages(targets: string[], inGame: Set<string> | null): { images: string[]; arrived: string[] } {
  const images: string[] = [];
  const arrived: string[] = [];
  for (const t of targets) {
    if (!/\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(t)) continue;
    if (!t.includes('<')) {
      images.push(t);
      if (inGame?.has(t)) arrived.push(t);
      continue;
    }
    if (!inGame) continue;
    const re = new RegExp('^' + t.split(/<[^>]+>/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+') + '$');
    for (const p of inGame) if (re.test(p)) images.push(p), arrived.push(p);
  }
  return { images, arrived };
}

/** One image from the repo, drawn with hard pixels. Clicking opens it large. */
function Thumb({ projectPath, path, size = 72, onOpen }: { projectPath: string; path: string; size?: number; onOpen?: () => void }) {
  const [big, setBig] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    <>
      <button className="art-thumb" style={{ width: size, height: size }} title={path} onClick={() => (onOpen ? onOpen() : setBig(true))}>
        {failed ? <span className="muted small">?</span> : <img src={artUrl(projectPath, path)} alt={name} loading="lazy" onError={() => setFailed(true)} />}
      </button>
      {big && <Viewer projectPath={projectPath} list={[path]} start={0} onClose={() => setBig(false)} />}
    </>
  );
}

/** A large view of one image, with arrows through its folder. */
function Viewer({ projectPath, list, start, onClose, fileLink }: { projectPath: string; list: string[]; start: number; onClose: () => void; fileLink?: FileLink }) {
  const [i, setI] = useState(start);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(0);
  const p = list[i];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => Math.min(list.length - 1, x + 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list.length, onClose]);
  useEffect(() => setSize(null), [p]);
  const link = fileLink?.(p);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="art-viewer" onClick={(e) => e.stopPropagation()}>
        <header>
          <code className="ellipsis" title={p}>
            {p}
          </code>
          <span className="muted small">{size ? `${size.w} × ${size.h}` : ''}</span>
          <span className="spacer" />
          {list.length > 1 && (
            <span className="muted small">
              {i + 1} of {list.length}
            </span>
          )}
          <button onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0}>
            ←
          </button>
          <button onClick={() => setI((x) => Math.min(list.length - 1, x + 1))} disabled={i === list.length - 1}>
            →
          </button>
          <button onClick={() => setZoom((z) => (z + 1) % 3)} title="Fit, actual size, or twice the size">
            {zoom === 0 ? 'Fit' : zoom === 1 ? '1×' : '2×'}
          </button>
          {link && (
            <a className="button-link" href={link} target="_blank" rel="noreferrer">
              GitHub ↗
            </a>
          )}
          <button className="icon close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className={`art-viewer-body zoom-${zoom}`}>
          <img
            src={artUrl(projectPath, p)}
            alt={p}
            style={zoom && size ? { width: size.w * zoom, height: size.h * zoom } : undefined}
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
        </div>
      </div>
    </div>
  );
}

const PAGE = 60;

function GameArt({ images, error, projectPath, fileLink }: { images: ProjectArtImages | null | undefined; error: string | null; projectPath: string; fileLink: FileLink }) {
  const [query, setQuery] = useState('');
  const [openDir, setOpenDir] = useState<string | null>(null);
  const [shownDirs, setShownDirs] = useState(PAGE);
  const [viewing, setViewing] = useState<{ list: string[]; i: number } | null>(null);
  const folders = useMemo(() => byFolder(images?.images ?? []), [images]);
  if (images === undefined) return <p className="muted">Listing the game's art… A big repo on GitHub can take a little while the first time.</p>;
  if (images === null) return <p className="muted">{error ? <span className="bad-text">{error}</span> : 'Connect GitHub to see this project’s art.'}</p>;

  const q = query.trim().toLowerCase();
  const matching = q ? folders.map((f) => ({ ...f, images: f.dir.toLowerCase().includes(q) ? f.images : f.images.filter((p) => p.toLowerCase().includes(q)) })).filter((f) => f.images.length) : folders;
  const where = images.roots.map((r) => (r ? `${r}/` : 'the whole repo')).join(', ');
  const strip = (d: string) => {
    const root = images.roots.find((r) => r && (d === r || d.startsWith(r + '/')));
    return root ? d.slice(root.length + 1) || d : d;
  };

  return (
    <>
      <p className="art-sources muted small">
        {images.images.length.toLocaleString()} images in {folders.length.toLocaleString()} folders under <code>{where}</code>, the folders the game
        ships. Art kept in docs, notes, samples, art-source, refs, drafts or tools folders isn’t counted, so art made but not used doesn’t show.
        {images.partial && <span className="bad-text"> The repo is too big to list whole, so some folders may be missing.</span>}
      </p>
      <div className="art-filters">
        <input className="filter-input wide" placeholder="Find art by name or folder…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="muted small">{q ? `${matching.reduce((n, f) => n + f.images.length, 0).toLocaleString()} match` : ''}</span>
      </div>
      {images.images.length === 0 && <p className="muted">No images in the game’s folders yet.</p>}
      <div className="art-folders">
        {matching.slice(0, shownDirs).map((f) => {
          const isOpen = openDir === f.dir;
          const list = isOpen ? f.images : f.images.slice(0, 10);
          return (
            <section key={f.dir} className={`art-folder${isOpen ? ' open' : ''}`}>
              <header>
                <code className="ellipsis" title={f.dir}>
                  {strip(f.dir) || '(top)'}
                </code>
                <span className="muted small">{f.images.length}</span>
                <span className="spacer" />
                {f.images.length > 10 && (
                  <button className="link small" onClick={() => setOpenDir(isOpen ? null : f.dir)}>
                    {isOpen ? 'Show fewer' : `Show all ${f.images.length}`}
                  </button>
                )}
              </header>
              <div className="art-thumbs">
                {list.map((p, i) => (
                  <Thumb key={p} projectPath={projectPath} path={p} size={isOpen ? 96 : 72} onOpen={() => setViewing({ list: f.images, i })} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {matching.length > shownDirs && (
        <button className="link" onClick={() => setShownDirs((n) => n + PAGE)}>
          Show more folders ({(matching.length - shownDirs).toLocaleString()} left)
        </button>
      )}
      {viewing && <Viewer projectPath={projectPath} list={viewing.list} start={viewing.i} fileLink={fileLink} onClose={() => setViewing(null)} />}
    </>
  );
}
