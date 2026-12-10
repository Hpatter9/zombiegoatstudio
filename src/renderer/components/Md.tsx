// A small, safe Markdown view for the Studio files: headings, bullet and numbered lists, task boxes,
// paragraphs, `code`, **bold** and links. Anything else shows as plain text. No HTML is ever injected.

import type { ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<code key={k++}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k++}>{m[2].slice(2, -2)}</strong>);
    else out.push(<a key={k++} href={m[4]} target="_blank" rel="noreferrer">{m[3]}</a>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Md({ text, empty }: { text: string; empty?: string }) {
  if (!text.trim()) return <p className="muted">{empty ?? 'Empty.'}</p>;
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let list: { depth: number; node: ReactNode }[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>);
    para = [];
  };
  const flushList = () => {
    if (list.length)
      blocks.push(
        <ul key={blocks.length} className="md-list">
          {list.map((li, i) => (
            <li key={i} style={{ marginLeft: li.depth * 18 }}>
              {li.node}
            </li>
          ))}
        </ul>,
      );
    list = [];
  };
  for (const line of lines) {
    if (/^\s*<!--.*-->\s*$/.test(line)) continue;
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      const box = item[2] === undefined ? null : <span className="md-box">{item[2] === ' ' ? '☐' : '☑'}</span>;
      list.push({ depth: Math.floor(item[1].replace(/\t/g, '  ').length / 2), node: <>{box}{inline(item[3])}</> });
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push(<div key={blocks.length} className="md-h">{inline(heading[2])}</div>);
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else if (list.length && /^\s+/.test(line)) {
      list.push({ depth: list[list.length - 1].depth + 1, node: inline(line.trim()) });
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className="md">{blocks}</div>;
}
