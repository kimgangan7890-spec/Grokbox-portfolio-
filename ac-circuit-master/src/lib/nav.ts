/**
 * 탭 전환 이벤트. 컴포넌트 트리가 멀리 떨어진 곳(예: GlossaryTerm 팝업, 공식
 * 계산기)에서 App의 탭 상태를 직접 몰라도 전환할 수 있게 커스텀 이벤트로 뺐다.
 * App.tsx 가 'acm:goto' 를 리스닝해 setView 한다.
 */
export function gotoTab(view: string): void {
  window.dispatchEvent(new CustomEvent('acm:goto', { detail: view }));
}

// 탭은 전환 시 새로 마운트되므로, 열 때 쓸 값(하위 탭·주제)을 여기 맡겨 두면 마운트 때 읽어 간다.
const pending = new Map<string, string>();

export function peekPending(view: string): string | null {
  return pending.get(view) ?? null;
}

export function clearPending(view: string): void {
  pending.delete(view);
}

/** "수학 기초" 탭의 특정 하위 탭으로 이동 */
export function gotoMath(sub: string): void {
  pending.set('math', sub);
  gotoTab('math');
  window.dispatchEvent(new CustomEvent('acm:math-sub', { detail: sub }));
}

/** "문제 연습" 탭을 특정 주제의 새 문제와 함께 열기 */
export function gotoProblems(topic: string): void {
  pending.set('problems', topic);
  gotoTab('problems');
}

/** "기초 개념" 탭을 특정 절(목차 번호, 예: '6-2')을 펼친 채로 열기 */
export function gotoBasics(section: string): void {
  pending.set('basics', section);
  gotoTab('basics');
}

/** "목차별 문제" 탭을 특정 장(chapter id)으로 열기 */
export function gotoChapter(chapterId: string): void {
  pending.set('chapters', chapterId);
  gotoTab('chapters');
}

/** "문제 → 회로도" 탭을 이 문제 문장을 넣은 채로 열기 */
export function gotoText2Circuit(text: string): void {
  pending.set('text2circuit', text);
  gotoTab('text2circuit');
}
