/**
 * 프로젝트 문서용 작은 마크다운 표시기: 제목(#~###), 목록(-, *, 1.), 링크, 굵게, 코드, 주소 자동 링크.
 * HTML 을 직접 넣지 않고 React 요소만 만들므로 문서 내용이 스크립트로 실행되지 않는다.
 */
import type { ReactNode } from 'react';

const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

function link(href: string, label: ReactNode, key: string): ReactNode {
  if (!SAFE_URL.test(href)) return label;
  return (
    <a key={key} href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function inline(text: string, kp: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const key = `${kp}-${i++}`;
    if (m[1] !== undefined) out.push(link(m[2], m[1], key));
    else if (m[3] !== undefined) out.push(<strong key={key}>{m[3]}</strong>);
    else if (m[4] !== undefined) out.push(<code key={key}>{m[4]}</code>);
    else if (m[5] !== undefined) out.push(link(m[5], m[5], key));
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block = { kind: 'h'; level: 1 | 2 | 3; text: string } | { kind: 'ul' | 'ol'; items: string[] } | { kind: 'p'; lines: string[] };

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const prev = blocks[blocks.length - 1];
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) blocks.push({ kind: 'p', lines: [] });
    else if (h) blocks.push({ kind: 'h', level: h[1].length as 1 | 2 | 3, text: h[2] });
    else if (ul) {
      if (prev?.kind === 'ul') prev.items.push(ul[1]);
      else blocks.push({ kind: 'ul', items: [ul[1]] });
    } else if (ol) {
      if (prev?.kind === 'ol') prev.items.push(ol[1]);
      else blocks.push({ kind: 'ol', items: [ol[1]] });
    } else if (prev?.kind === 'p' && prev.lines.length > 0) prev.lines.push(line);
    else blocks.push({ kind: 'p', lines: [line] });
  }
  return blocks.filter((b) => b.kind !== 'p' || b.lines.length > 0);
}

export function Markdown({ source }: { source: string }) {
  return (
    <>
      {parseBlocks(source).map((b, i) => {
        const k = `b${i}`;
        if (b.kind === 'h') {
          const H = (['h3', 'h4', 'h5'] as const)[b.level - 1];
          return <H key={k}>{inline(b.text, k)}</H>;
        }
        if (b.kind !== 'p') {
          const L = b.kind;
          return (
            <L key={k}>
              {b.items.map((it, j) => (
                <li key={j}>{inline(it, `${k}-${j}`)}</li>
              ))}
            </L>
          );
        }
        return (
          <p key={k}>
            {b.lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(l, `${k}-${j}`)}
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}
