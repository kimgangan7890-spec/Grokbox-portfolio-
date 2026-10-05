import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { findTerm, linksFor } from '../lib/glossary';
import { gotoChapter, gotoMath, gotoTab } from '../lib/nav';

/**
 * 클릭형 용어 설명 (PRD 3.7) + 개념 상호 연결 탐색.
 *
 * <GlossaryTerm t="커패시터">커패시터 C</GlossaryTerm> 로 감싸면 밑줄 표시 + 클릭 시
 * 정의·맥락·예시 팝업을 띄운다. 팝업 안 "연결된 개념"을 누르면 같은 팝업에서 그 개념으로
 * 전환되고(옵시디언 링크식), `←` 로 되돌아온다. "관련 화면에서 해보기" 는 acm:goto
 * 커스텀 이벤트로 App 이 탭을 전환한다.
 *
 * 팝업은 용어가 화면 오른쪽/아래 끝에 있으면 밖으로 나가므로, 열릴 때 실제 위치를 재서
 * 화면 안으로 끌어당긴다(가로 clamp + 필요하면 위로 flip). 개념 전환으로 높이가 바뀌면
 * 다시 계산한다.
 */
export function GlossaryTerm({
  t,
  children,
}: {
  t: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [stack, setStack] = useState<string[]>([]);
  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const ref = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLSpanElement>(null);

  const rootEntry = findTerm(t);
  const currentKey = stack.length ? stack[stack.length - 1] : t;

  // 바깥 클릭 / ESC 로 닫기
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 열릴 때 / 개념 전환 / 스크롤·리사이즈 시 용어 옆에 맞춰 화면 안으로 배치.
  // position:fixed 라 viewport 좌표를 직접 계산한다(부모 overflow 에 안 갇힘).
  useLayoutEffect(() => {
    if (!open) return;

    function place() {
      const wrap = ref.current;
      const el = popRef.current;
      if (!wrap || !el) return;
      const margin = 12;
      // (0,0)에 둔 상태로 실제 크기를 잰다
      el.style.top = '0px';
      el.style.left = '0px';
      const pr = el.getBoundingClientRect();
      const tr = wrap.getBoundingClientRect();

      let left = tr.left;
      if (left + pr.width > window.innerWidth - margin) {
        left = window.innerWidth - margin - pr.width;
      }
      if (left < margin) left = margin;

      let top = tr.bottom + 6; // 기본: 용어 아래
      if (top + pr.height > window.innerHeight - margin) {
        const above = tr.top - pr.height - 6; // 아래로 넘치면 위로 뒤집기
        top =
          above > margin
            ? above
            : Math.max(margin, window.innerHeight - margin - pr.height);
      }
      setPos({ top, left });
    }

    place();
    window.addEventListener('resize', place);
    // capture=true: .view-scroll 같은 내부 스크롤 컨테이너의 스크롤도 잡아 따라가게
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, currentKey]);

  const label = children ?? t;
  if (!rootEntry) return <>{label}</>;

  // rootEntry 가 있으면 entry 는 항상 존재. links 는 팝업이 열렸을 때만 계산.
  const entry = findTerm(currentKey) ?? rootEntry;
  const links = open ? linksFor(entry.term) : [];

  function toggle() {
    setStack([]);
    setOpen((v) => !v);
  }
  function goConcept(term: string) {
    setStack((s) => [...s, term]);
  }
  function goBack() {
    setStack((s) => s.slice(0, -1));
  }
  function goDemo(demo: { view: string; sub?: string }) {
    if (demo.view === 'math' && demo.sub) gotoMath(demo.sub);
    else if (demo.view === 'chapters' && demo.sub) gotoChapter(demo.sub);
    else gotoTab(demo.view);
    setOpen(false);
  }

  return (
    <span className="gterm-wrap" ref={ref}>
      <button
        type="button"
        className="gterm"
        onClick={toggle}
        title="용어 설명 보기"
      >
        {label}
      </button>
      {open && (
        <span
          className="gterm-pop"
          style={{ top: pos.top, left: pos.left }}
          role="dialog"
          aria-label={`${entry.term} 용어 설명`}
          ref={popRef}
        >
          <span className="gterm-head">
            {stack.length > 0 && (
              <button
                type="button"
                className="gterm-back"
                onClick={goBack}
                title="이전 개념으로"
              >
                ←
              </button>
            )}
            <span className="gterm-title">{entry.term}</span>
          </span>

          <span className="gterm-def">{entry.definition}</span>
          <span className="gterm-row">
            <b>AC 회로에서</b> {entry.usage}
          </span>
          {entry.example && (
            <span className="gterm-row mono">예: {entry.example}</span>
          )}

          {links.length > 0 && (
            <span className="gterm-links">
              <span className="gterm-links-title">연결된 개념 — 왜 그런가</span>
              {links.map(({ entry: le, why }) => (
                <span className="gterm-link-row" key={le.term}>
                  <button
                    type="button"
                    className="gterm-link-term"
                    onClick={() => goConcept(le.term)}
                  >
                    {le.term}
                  </button>
                  {why}
                </span>
              ))}
            </span>
          )}

          {entry.demo && (
            <button
              type="button"
              className="gterm-demo"
              onClick={() => goDemo(entry.demo!)}
            >
              {entry.demo.label} →
            </button>
          )}
        </span>
      )}
    </span>
  );
}
