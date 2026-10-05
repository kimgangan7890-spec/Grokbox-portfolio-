import { useMemo, useRef, useState } from 'react';
import { CHAPTERS, findMc, gradeCalc } from '../lib/chapters';
import { downloadText } from '../lib/download';
import {
  chapterLabel,
  mergeNotes,
  noteAnswerText,
  notesToMarkdown,
  type WrongNote,
} from '../lib/wrongNotes';
import { MiniAnalysis } from './MiniAnalysis';
import { ProblemFigure } from './ProblemFigure';

/** 오답노트 목록 — 다시 풀기, 메모, 해결 표시, 내보내기/가져오기 */
export function WrongNotes({ notes, onChange }: { notes: WrongNote[]; onChange: (next: WrongNote[]) => void }) {
  const [chapter, setChapter] = useState<string>('all');
  const [hideResolved, setHideResolved] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const list = useMemo(
    () =>
      notes
        .filter((n) => (chapter === 'all' || n.chapterId === chapter) && (!hideResolved || !n.resolved))
        // 메모를 쓰는 중에 카드가 움직이지 않게 처음 저장된 순서로 정렬
        .sort((a, b) => b.createdAt - a.createdAt),
    [notes, chapter, hideResolved],
  );

  const update = (id: string, patch: Partial<WrongNote>) =>
    onChange(notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
  const remove = (id: string) => {
    if (window.confirm('이 오답노트를 지울까요? 되돌릴 수 없어요.')) onChange(notes.filter((n) => n.id !== id));
  };

  const today = new Date().toISOString().slice(0, 10);

  async function importFile(file: File) {
    try {
      const { notes: merged, added } = mergeNotes(notes, JSON.parse(await file.text()));
      onChange(merged);
      setMsg(`가져오기 완료: 새 문제 ${added}개`);
    } catch (err) {
      setMsg(`가져오기 실패: ${err instanceof Error ? err.message : '파일을 읽을 수 없어요'}`);
    }
  }

  const unresolved = notes.filter((n) => !n.resolved).length;

  return (
    <div className="notes">
      <h2 className="chap-title">📒 오답노트</h2>
      <p className="math-intro">
        틀렸거나 정답을 먼저 본 문제가 <b>그때 숫자 그대로</b> 저장돼요. 다시 풀어 보고, 왜 틀렸는지 메모를 남기고, 이해했으면
        "해결함"으로 표시하세요. 지금 {notes.length}문제 · 미해결 {unresolved}문제.
      </p>

      <div className="row notes-tools">
        <select value={chapter} onChange={(e) => setChapter(e.target.value)}>
          <option value="all">전체 장</option>
          {CHAPTERS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label ?? c.no}. {c.title.split(' — ')[0]} ({notes.filter((n) => n.chapterId === c.id).length})
            </option>
          ))}
        </select>
        <label className="notes-check">
          <input type="checkbox" checked={hideResolved} onChange={(e) => setHideResolved(e.target.checked)} /> 해결한 것 숨기기
        </label>
        <span className="notes-spacer" />
        <button
          type="button"
          onClick={() => downloadText(`AC오답노트_${today}.md`, notesToMarkdown(list), 'text/markdown')}
          disabled={list.length === 0}
          title="지금 보이는 목록을 Obsidian용 마크다운으로 저장"
        >
          📝 Obsidian(.md)
        </button>
        <button
          type="button"
          onClick={() => downloadText(`AC오답노트_백업_${today}.json`, JSON.stringify(notes, null, 2), 'application/json')}
          disabled={notes.length === 0}
          title="다른 기기·브라우저로 옮길 백업 파일"
        >
          💾 백업 저장
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          📂 백업 불러오기
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {msg && <p className="hint">{msg}</p>}
      <p className="hint notes-warn">
        ⚠️ 오답노트는 <b>이 브라우저에만</b> 저장돼요. 다른 기기에서 보려면 "백업 저장" 파일을 옮겨 "백업 불러오기" 하세요.
      </p>

      {list.length === 0 ? (
        <div className="solver-empty">
          <p>{notes.length === 0 ? '아직 오답이 없어요. 목차별 문제를 풀다 틀리면 여기에 모여요.' : '조건에 맞는 오답이 없어요.'}</p>
        </div>
      ) : (
        list.map((n) => <NoteCard key={n.id} note={n} onUpdate={(p) => update(n.id, p)} onRemove={() => remove(n.id)} />)
      )}
    </div>
  );
}

function NoteCard({
  note,
  onUpdate,
  onRemove,
}: {
  note: WrongNote;
  onUpdate: (patch: Partial<WrongNote>) => void;
  onRemove: () => void;
}) {
  const [input, setInput] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [retry, setRetry] = useState<'ok' | 'no' | null>(null);
  const [open, setOpen] = useState(false);

  const mc = note.kind === 'mc' ? findMc(note.mcId ?? '') : undefined;
  const calc = note.calc;
  const figure = calc?.figure ?? mc?.figure;
  const question = calc?.prompt ?? mc?.given ?? '(문제 은행에서 사라진 문제예요)';

  return (
    <article className={`note-card${note.resolved ? ' resolved' : ''}`}>
      <div className="note-meta">
        <span className="note-chip">{chapterLabel(note.chapterId)}</span>
        <span className="note-chip">{note.kind === 'mc' ? '개념' : '계산'}</span>
        <span className="hint">틀린 횟수 {note.misses}</span>
        {note.resolved && <span className="note-chip ok">✅ 해결</span>}
      </div>
      <div className="rev-given">{question}</div>
      {figure && <ProblemFigure figure={figure} />}

      <div className="note-mine">
        내가 쓴 답: <b className="mono">{note.yourAnswer || '(정답을 먼저 봄)'}</b>
      </div>

      {/* 다시 풀기 */}
      {calc && (
        <div className="row chap-answer">
          <input value={input} placeholder="다시 풀어 보기" onChange={(e) => setInput(e.target.value)} />
          {calc.unit && <span className="hint">{calc.unit}</span>}
          <button type="button" onClick={() => input.trim() && setRetry(gradeCalc(calc, input) ? 'ok' : 'no')}>
            채점
          </button>
        </div>
      )}
      {mc && (
        <div className="rev-options">
          {mc.options.map((o, i) => {
            let cls = 'rev-opt';
            if (picked !== null && o.correct) cls += ' correct';
            else if (picked === i) cls += ' wrong';
            return (
              <button
                key={i}
                type="button"
                className={cls}
                disabled={picked !== null}
                onClick={() => {
                  setPicked(i);
                  setRetry(o.correct ? 'ok' : 'no');
                }}
              >
                {o.text}
              </button>
            );
          })}
        </div>
      )}
      {retry === 'ok' && (
        <p className="fb ok">
          ⭕ 이번엔 맞혔어요!{' '}
          {!note.resolved && (
            <button type="button" className="ghost" onClick={() => onUpdate({ resolved: true })}>
              해결함으로 표시
            </button>
          )}
        </p>
      )}
      {retry === 'no' && <p className="fb no">❌ 아직 아니에요.</p>}

      <button type="button" className="ghost note-toggle" onClick={() => setOpen((v) => !v)}>
        {open ? '▲ 정답·풀이 접기' : '▼ 정답·풀이 보기'}
      </button>
      {open && (
        <div className="rev-explain">
          <div>
            정답: <b className="mono">{noteAnswerText(note)}</b>
          </div>
          {calc ? (
            <ol className="ops-steps chap-steps">
              {calc.steps.map((s, i) => (
                <li key={i} className="mono">
                  {s}
                </li>
              ))}
            </ol>
          ) : (
            mc && <div style={{ marginTop: 6 }}>{mc.explain}</div>
          )}
          {figure?.type === 'circuit' && <MiniAnalysis fig={figure} />}
        </div>
      )}

      <label className="note-memo">
        <span>✏️ 메모 (왜 틀렸는지, 헷갈린 점)</span>
        <textarea value={note.memo} rows={2} onChange={(e) => onUpdate({ memo: e.target.value })} />
      </label>

      <div className="row note-actions">
        <button type="button" className={note.resolved ? '' : 'primary'} onClick={() => onUpdate({ resolved: !note.resolved })}>
          {note.resolved ? '미해결로 되돌리기' : '✅ 해결함'}
        </button>
        <button type="button" className="ghost" onClick={onRemove}>
          🗑 삭제
        </button>
      </div>
    </article>
  );
}
