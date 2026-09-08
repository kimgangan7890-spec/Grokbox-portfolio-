import { useEffect, useRef, useState, type ReactNode } from 'react';
import { findTerm } from '../lib/glossary';

/**
 * 클릭형 용어 설명 (PRD 3.7). 풀이/설명 안에서 <GlossaryTerm t="arctan" /> 로 감싸면
 * 밑줄 표시 + 클릭 시 정의·맥락·예시 팝업을 띄운다.
 */
export function GlossaryTerm({
  t,
  children,
}: {
  t: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const entry = findTerm(t);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const label = children ?? t;
  if (!entry) return <>{label}</>;

  return (
    <span className="gterm-wrap" ref={ref}>
      <button
        type="button"
        className="gterm"
        onClick={() => setOpen((v) => !v)}
        title="용어 설명 보기"
      >
        {label}
      </button>
      {open && (
        <span className="gterm-pop" role="dialog">
          <span className="gterm-title">{entry.term}</span>
          <span className="gterm-def">{entry.definition}</span>
          <span className="gterm-row">
            <b>AC 회로에서</b> {entry.usage}
          </span>
          {entry.example && (
            <span className="gterm-row mono">예: {entry.example}</span>
          )}
          {entry.related && entry.related.length > 0 && (
            <span className="gterm-rel">관련: {entry.related.join(' · ')}</span>
          )}
        </span>
      )}
    </span>
  );
}
