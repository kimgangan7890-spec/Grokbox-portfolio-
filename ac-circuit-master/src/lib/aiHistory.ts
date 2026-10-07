/**
 * 내 AI 풀이 기록. 오답노트처럼 이 브라우저(localStorage)에만 저장된다 — 다른 사람·다른 기기에는 보이지 않는다.
 */
import type { AiSolution } from './gemini';

export interface AiRecord {
  id: string;
  problem: string;
  solution: AiSolution;
  model: string;
  createdAt: number;
}

const KEY = 'acm_ai_history';
/** 오래된 것부터 지워서 저장공간이 넘치지 않게 */
const MAX = 50;

export function loadHistory(): AiRecord[] {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(arr) ? (arr as AiRecord[]).filter((r) => r && r.id && r.solution) : [];
  } catch {
    return [];
  }
}

function save(list: AiRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // 저장이 막힌 환경이면 이번 방문 동안만 유지
  }
}

export function addRecord(problem: string, solution: AiSolution, model: string): AiRecord[] {
  const rec: AiRecord = { id: Date.now().toString(36), problem, solution, model, createdAt: Date.now() };
  const list = [rec, ...loadHistory()];
  save(list);
  return list.slice(0, MAX);
}

export function removeRecord(id: string): AiRecord[] {
  const list = loadHistory().filter((r) => r.id !== id);
  save(list);
  return list;
}
