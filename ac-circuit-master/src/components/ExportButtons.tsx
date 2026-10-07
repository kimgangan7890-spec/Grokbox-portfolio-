import { useState, type RefObject } from 'react';
import { canShareFiles, downloadFile, safeName, shareFile, toPdfFile, toPngFile } from '../lib/exportNote';

type Action = 'pdf' | 'png' | 'share';

/**
 * 내보내기 버튼 묶음. target 영역(문제·회로도·풀이)을 흰 종이로 만들어
 * 📄 PDF 저장 / 🖼 이미지 저장 은 파일로 바로 저장하고,
 * 📤 노트 앱으로 보내기 는 공유 시트(삼성노트 등)를 띄운다 — 공유가 되는 기기에서만 보인다.
 */
export function ExportButtons({ target, title }: { target: RefObject<HTMLElement>; title: string }) {
  const [busy, setBusy] = useState<Action | ''>('');
  const [msg, setMsg] = useState('');
  const [shareable] = useState(canShareFiles);

  async function run(kind: Action) {
    const node = target.current;
    if (!node || busy) return;
    setBusy(kind);
    setMsg('');
    try {
      const name = safeName(title);
      const file = kind === 'png' ? await toPngFile(node, name) : await toPdfFile(node, name);
      if (kind === 'share') {
        const r = await shareFile(file);
        setMsg(r === 'shared' ? '보냈어요 ✓' : r === 'downloaded' ? `공유가 막혀 ${file.name} 로 저장했어요` : '');
      } else {
        downloadFile(file);
        setMsg(`${file.name} 저장됨 ✓`);
      }
    } catch (e) {
      setMsg(`만들지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy('');
    }
  }

  const label = (k: Action, text: string) => (busy === k ? '만드는 중…' : text);
  return (
    <div className="export-btns no-export">
      <button type="button" onClick={() => run('pdf')} disabled={!!busy} title="A4 PDF 파일로 저장 (길면 여러 장)">
        {label('pdf', '📄 PDF 저장')}
      </button>
      <button type="button" onClick={() => run('png')} disabled={!!busy}>
        {label('png', '🖼 이미지 저장')}
      </button>
      {shareable && (
        <button
          type="button"
          onClick={() => run('share')}
          disabled={!!busy}
          title="PDF 를 만들어 공유 창을 띄워요. 삼성노트로 보내면 S펜으로 위에 필기할 수 있어요"
        >
          {label('share', '📤 노트 앱으로 보내기')}
        </button>
      )}
      {msg && <span className="hint">{msg}</span>}
    </div>
  );
}
