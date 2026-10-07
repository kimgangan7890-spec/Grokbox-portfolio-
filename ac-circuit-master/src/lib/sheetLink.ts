/**
 * 문제지 링크 (docs/문제지-링크.md).
 * 로컬 Claude Code 세션이 사진을 읽어 만든 문제지를 앱으로 넘기는 형식. 서버 없이 주소 뒤 #sheet=… 에 담는다.
 * 앱은 열릴 때 이 값을 읽어 "📄 문제지" 탭에 깔끔한 문제지로 보여 주고, PDF·이미지·노트 앱으로 내보낸다.
 */
import type { ExtractedProblem } from './gemini';

/** 회로 소자 (값은 SI 단위: Ω, H, F) */
export interface SheetPart {
  kind: 'R' | 'L' | 'C';
  value: number;
  /** 회로도에 쓸 글자. 없으면 값으로 만든다 (예: "L₁ = 1 H") */
  label?: string;
}

/**
 * 사다리 회로: 전원(왼쪽) ─ series(위쪽 선에 직렬) ─ shunt(오른쪽에 서로 병렬로 세로).
 * 예) L1 다음에 L2∥L3 → series [L1], shunt [L2, L3]. 소자 하나뿐인 회로는 shunt 에 하나.
 */
export interface SheetCircuit {
  source: { kind: 'ac' | 'dc'; label?: string; /** 각주파수 rad/s (있으면 앱이 리액턴스를 검산) */ omega?: number };
  series: SheetPart[];
  shunt: SheetPart[];
}

export interface SheetProblem extends Partial<Omit<ExtractedProblem, 'text'>> {
  text: string;
  /** 있으면 이 구조로 회로도를 그린다(직·병렬 혼합 가능). 없으면 문장에서 읽어 그린다 */
  circuit?: SheetCircuit;
  /** 답 (LaTeX, 한 줄에 하나). "풀이·답 가리기" 때 숨김 */
  answers?: string[];
}

export interface Sheet {
  v: 1;
  /** 문제지 제목 (예: "회로이론 판서 Q3–Q4") */
  title?: string;
  problems: SheetProblem[];
}

const KEY = 'acm_sheet';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function sheetToHash(sheet: Sheet): string {
  return `#sheet=${toBase64Url(JSON.stringify(sheet))}`;
}

/** 들어온 데이터를 앱이 쓰는 꼴로 다듬는다. 잘못된 값은 버린다 */
export function normalizeSheet(raw: unknown): Sheet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Sheet>;
  if (!Array.isArray(r.problems)) return null;
  const problems = r.problems
    .filter((p): p is SheetProblem => !!p && typeof p.text === 'string')
    .map((p) => ({
      ...p,
      number: p.number ?? '',
      title: p.title ?? '',
      topology: p.topology ?? (p.circuit ? 'mixed' : 'none'),
      formulas: Array.isArray(p.formulas) ? p.formulas.filter((f) => typeof f === 'string') : [],
      figures: Array.isArray(p.figures) ? p.figures : [],
      unsure: Array.isArray(p.unsure) ? p.unsure : [],
      answers: Array.isArray(p.answers) ? p.answers : [],
    }));
  return problems.length ? { v: 1, title: r.title ?? '', problems } : null;
}

/** 주소의 #sheet=… 를 읽는다. 있으면 저장하고 주소에서 지운다 */
export function takeSheetFromHash(): Sheet | null {
  const m = location.hash.match(/^#sheet=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  let sheet: Sheet | null = null;
  try {
    sheet = normalizeSheet(JSON.parse(fromBase64Url(m[1])));
  } catch {
    sheet = null;
  }
  history.replaceState(null, '', location.pathname + location.search);
  if (sheet) saveSheet(sheet);
  return sheet;
}

export function saveSheet(sheet: Sheet): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sheet));
  } catch {
    // 저장이 막힌 환경이면 이번 방문 동안만
  }
}

export function loadSheet(): Sheet | null {
  try {
    return normalizeSheet(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return null;
  }
}
