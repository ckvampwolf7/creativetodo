/** 충돌 사본 (명세 6.3): 같은 메모·문서를 두 기기에서 고쳐 밀려난 글. 비교하고, 이 글로 바꾸거나 지울 수 있다. */
import { useState } from 'react';
import { resolveConflict } from '../domain/rules';
import type { ConflictCopy } from '../domain/types';
import { t } from '../i18n';
import { useApp } from '../state/AppState';
import { shortDateTime } from './format';

/** 다른 쪽에 없는 줄을 강조한다 */
function Pane({ label, text, other }: { label: string; text: string; other: string }) {
  const theirs = new Set(other.split('\n'));
  return (
    <div>
      <span className="conflict__label">{label}</span>
      <pre className="conflict__pane">
        {text.split('\n').map((line, i) => (
          <span key={i}>
            {theirs.has(line) ? line : <mark>{line || ' '}</mark>}
            {'\n'}
          </span>
        ))}
      </pre>
    </div>
  );
}

export function ConflictCopies({
  entity,
  id,
  current,
  copies,
  beforeChange,
  onUse,
}: {
  entity: 'tasks' | 'projects' | 'events';
  id: string;
  current: string;
  copies: ConflictCopy[] | undefined;
  /** 편집 중인 글을 먼저 저장한다 */
  beforeChange?: () => void;
  /** 사본으로 바꾼 뒤 편집 중인 값도 바꾼다 (저장 전 양식) */
  onUse?: (text: string) => void;
}) {
  const { run } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  if (!copies?.length) return null;
  const act = (c: string, useCopy: boolean) => {
    beforeChange?.();
    const copy = copies.find((x) => x.c === c);
    run((d, now) => resolveConflict(d, entity, id, c, useCopy, now), { toast: useCopy ? t('conflict.use') : t('conflict.remove'), undoable: false });
    if (useCopy && copy) onUse?.(copy.text);
  };
  return (
    <section className="conflicts" aria-label={t('conflict.title', { n: copies.length })}>
      <p className="conflicts__title">{t('conflict.title', { n: copies.length })}</p>
      <p className="conflicts__hint">{t('conflict.hint')}</p>
      {copies.map((c) => (
        <div key={c.c} className="conflict">
          <div className="conflict__head">
            <span>{t('conflict.at', { time: shortDateTime(c.at) })}</span>
            <button type="button" className="btn btn--small btn--ghost" aria-expanded={open === c.c} onClick={() => setOpen(open === c.c ? null : c.c)}>
              {open === c.c ? t('conflict.hide') : t('conflict.compare')}
            </button>
            <button type="button" className="btn btn--small" onClick={() => act(c.c, true)}>
              {t('conflict.use')}
            </button>
            <button type="button" className="btn btn--small btn--danger" onClick={() => act(c.c, false)}>
              {t('conflict.remove')}
            </button>
          </div>
          {open === c.c && (
            <div className="conflict__compare">
              <Pane label={t('conflict.current')} text={current} other={c.text} />
              <Pane label={t('conflict.copy')} text={c.text} other={current} />
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
