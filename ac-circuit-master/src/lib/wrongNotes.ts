/**
 * 오답노트. 틀렸거나 정답을 먼저 본 문제를 숫자·그림까지 그대로 저장한다.
 * 서버가 없는 앱이라 이 브라우저(localStorage)에만 저장되고, 백업 파일로 옮길 수 있다.
 */
import { CHAPTERS, findMc, type CalcQuestion, type McQuestion } from './chapters';

export interface WrongNote {
  id: string;
  chapterId: string;
  kind: 'mc' | 'calc';
  /** 객관식이면 문제 은행의 id (문제는 은행에서 다시 찾는다) */
  mcId?: string;
  /** 계산 문제면 그때 나온 숫자 그대로 */
  calc?: CalcQuestion;
  yourAnswer: string;
  memo: string;
  resolved: boolean;
  misses: number;
  createdAt: number;
  updatedAt: number;
}

const KEY = 'acm_wrong_notes';

export function loadNotes(): WrongNote[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? arr.filter(isNote) : [];
  } catch {
    return [];
  }
}

export function saveNotes(notes: WrongNote[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    // 저장이 막힌 환경이면 이번 방문 동안만 유지
  }
}

function isNote(x: unknown): x is WrongNote {
  const n = x as WrongNote;
  return (
    !!n &&
    typeof n.id === 'string' &&
    typeof n.chapterId === 'string' &&
    (n.kind === 'mc' || n.kind === 'calc') &&
    (n.kind === 'mc' ? typeof n.mcId === 'string' : !!n.calc && typeof n.calc.prompt === 'string')
  );
}

/** 같은 문제(객관식은 id, 계산은 문제 문장)가 이미 있으면 그 노트를 갱신, 없으면 새로 추가 */
export function upsertWrong(
  notes: WrongNote[],
  chapterId: string,
  q: { kind: 'mc'; mc: McQuestion } | { kind: 'calc'; calc: CalcQuestion },
  yourAnswer: string,
): { notes: WrongNote[]; id: string } {
  const now = Date.now();
  const same = notes.find((n) =>
    q.kind === 'mc' ? n.kind === 'mc' && n.mcId === q.mc.id : n.kind === 'calc' && n.calc?.prompt === q.calc.prompt,
  );
  if (same) {
    const updated = { ...same, yourAnswer, resolved: false, misses: same.misses + 1, updatedAt: now };
    return { notes: notes.map((n) => (n.id === same.id ? updated : n)), id: same.id };
  }
  const note: WrongNote = {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    chapterId,
    kind: q.kind,
    mcId: q.kind === 'mc' ? q.mc.id : undefined,
    calc: q.kind === 'calc' ? q.calc : undefined,
    yourAnswer,
    memo: '',
    resolved: false,
    misses: 1,
    createdAt: now,
    updatedAt: now,
  };
  return { notes: [note, ...notes], id: note.id };
}

export function chapterLabel(id: string): string {
  const c = CHAPTERS.find((x) => x.id === id);
  return c ? `${c.label ?? c.no}장 ${c.title.split(' — ')[0]}` : id;
}

export function noteQuestionText(n: WrongNote): string {
  if (n.kind === 'calc') return n.calc?.prompt ?? '';
  return findMc(n.mcId ?? '')?.given ?? '(삭제된 문제)';
}

export function noteAnswerText(n: WrongNote): string {
  if (n.kind === 'mc') return findMc(n.mcId ?? '')?.options.find((o) => o.correct)?.text ?? '';
  const c = n.calc;
  if (!c) return '';
  return c.check === 'angle' ? `${parseFloat(c.answer.toFixed(1))}°` : `${parseFloat(c.answer.toPrecision(4))} ${c.unit}`.trim();
}

function fmtDate(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Obsidian 에 붙여 넣기 좋은 마크다운 */
export function notesToMarkdown(notes: WrongNote[]): string {
  const L: string[] = [`# AC Circuit Master 오답노트`, '', `내보낸 날: ${fmtDate(Date.now())} · ${notes.length}문제`, ''];
  for (const c of CHAPTERS) {
    const list = notes.filter((n) => n.chapterId === c.id);
    if (list.length === 0) continue;
    L.push(`## ${c.label ?? c.no}. ${c.title}`, '');
    for (const n of list) {
      L.push(`### ${n.resolved ? '✅' : '❌'} ${noteQuestionText(n)}`);
      if (n.kind === 'calc' && n.calc?.figure) L.push(`- (그림 있는 문제 — 앱에서 다시 보기)`);
      L.push(`- 내 답: ${n.yourAnswer || '(정답 먼저 봄)'}`);
      L.push(`- 정답: ${noteAnswerText(n)}`);
      if (n.kind === 'calc' && n.calc) {
        L.push('- 풀이:');
        n.calc.steps.forEach((s, i) => L.push(`  ${i + 1}. ${s}`));
      } else {
        const mc = findMc(n.mcId ?? '');
        if (mc) L.push(`- 해설: ${mc.explain}`);
      }
      if (n.memo.trim()) L.push(`- 메모: ${n.memo.trim().replace(/\n/g, ' / ')}`);
      L.push(`- 틀린 횟수 ${n.misses} · 처음 ${fmtDate(n.createdAt)} · 최근 ${fmtDate(n.updatedAt)}`, '');
    }
  }
  L.push('#AC회로 #오답노트');
  return L.join('\n');
}

/** 백업 파일 가져오기: 같은 id 는 더 최근 것으로, 새 id 는 추가 */
export function mergeNotes(current: WrongNote[], incoming: unknown): { notes: WrongNote[]; added: number } {
  if (!Array.isArray(incoming)) throw new Error('오답노트 백업 파일이 아니에요');
  const valid = incoming.filter(isNote);
  if (valid.length === 0 && incoming.length > 0) throw new Error('오답노트 백업 파일이 아니에요');
  const byId = new Map(current.map((n) => [n.id, n]));
  let added = 0;
  for (const n of valid) {
    const cur = byId.get(n.id);
    if (!cur) added++;
    if (!cur || n.updatedAt > cur.updatedAt) byId.set(n.id, n);
  }
  return { notes: [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt), added };
}
