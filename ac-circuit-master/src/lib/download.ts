/**
 * 브라우저 파일 저장 / 클립보드 복사 헬퍼.
 * 배포된 실제 브라우저에서 동작한다(iPad/갤탭은 "파일" 앱으로 저장됨).
 */

/** 텍스트를 파일로 내려받기 */
export function downloadText(
  filename: string,
  content: string,
  mime = 'text/plain',
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** 클립보드에 복사. 성공하면 true. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
