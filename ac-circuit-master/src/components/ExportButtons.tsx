import { useState, type RefObject } from 'react';
import { safeName, shareOrDownload, toPdfFile, toPngFile } from '../lib/exportNote';

/**
 * "노트로 보내기" 버튼 묶음. target 영역(문제·회로도·풀이)을 PDF 나 이미지로 만들어
 * 휴대폰·태블릿은 공유 시트(→ 삼성노트 선택), PC 는 파일 내려받기.
 */
export function ExportButtons({ target, title }: { target: RefObject<HTMLElement>; title: string }) {
  const [busy, setBusy] = useState<'' | 'pdf' | 'png'>('');
  const [msg, setMsg] = useState('');

  async function run(kind: 'pdf' | 'png') {
    const node = target.current;
    if (!node || busy) return;
    setBusy(kind);
    setMsg('');
    try {
      const name = safeName(title);
      const file = kind === 'pdf' ? await toPdfFile(node, name) : await toPngFile(node, name);
      const r = await shareOrDownload(file);
      setMsg(r === 'shared' ? '보냈어요 ✓' : r === 'downloaded' ? `${file.name} 저장됨 ✓` : '');
    } catch (e) {
      setMsg(`만들지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="export-btns no-export">
      <button type="button" onClick={() => run('pdf')} disabled={!!busy} title="삼성노트에서 PDF 로 가져오면 S펜으로 위에 필기할 수 있어요">
        {busy === 'pdf' ? '만드는 중…' : '📄 노트로 보내기 (PDF)'}
      </button>
      <button type="button" onClick={() => run('png')} disabled={!!busy}>
        {busy === 'png' ? '만드는 중…' : '🖼 이미지로'}
      </button>
      {msg && <span className="hint">{msg}</span>}
    </div>
  );
}
