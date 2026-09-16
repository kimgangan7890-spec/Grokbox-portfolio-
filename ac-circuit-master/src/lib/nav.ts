/**
 * 탭 전환 이벤트. 컴포넌트 트리가 멀리 떨어진 곳(예: GlossaryTerm 팝업, 공식
 * 계산기)에서 App의 탭 상태를 직접 몰라도 전환할 수 있게 커스텀 이벤트로 뺐다.
 * App.tsx 가 'acm:goto' 를 리스닝해 setView 한다.
 */
export function gotoTab(view: string): void {
  window.dispatchEvent(new CustomEvent('acm:goto', { detail: view }));
}
