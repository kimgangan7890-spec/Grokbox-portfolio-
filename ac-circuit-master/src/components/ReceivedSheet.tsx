import { useState } from 'react';
import { loadSheet, normalizeSheet, saveSheet, type Sheet } from '../lib/sheetLink';
import { CleanSheet } from './CleanSheet';

/**
 * 📄 문제지 탭. 로컬 Claude Code 세션이 사진을 읽어 만든 문제지 링크(#sheet=…)를 열면 여기로 온다.
 * 마지막으로 받은 문제지는 이 브라우저에 남아서 새로고침해도 보인다. API 키가 필요 없다.
 */
export function ReceivedSheet({ initial }: { initial: Sheet | null }) {
  const [sheet, setSheet] = useState<Sheet | null>(() => initial ?? loadSheet());
  const [paste, setPaste] = useState('');
  const [err, setErr] = useState('');

  function update(next: Sheet) {
    setSheet(next);
    saveSheet(next);
  }

  function openPasted() {
    setErr('');
    const t = paste.trim();
    const m = t.match(/#sheet=([A-Za-z0-9_-]+)/);
    if (m) {
      // 링크를 붙여 넣은 경우: 주소를 바꿔 다시 읽게 한다
      location.hash = `sheet=${m[1]}`;
      location.reload();
      return;
    }
    try {
      const s = normalizeSheet(JSON.parse(t));
      if (!s) throw new Error();
      update(s);
      setPaste('');
    } catch {
      setErr('문제지 링크(#sheet=…)나 문제지 JSON 이 아니에요.');
    }
  }

  return (
    <div className="received-sheet">
      <h2 className="t2c-title">📄 문제지</h2>
      <p className="math-intro">
        로컬 Claude Code 세션에 문제 사진을 주면, 읽은 내용으로 <b>문제지 링크</b>를 만들어 줘요. 링크를 열면 여기에 회로도·수식이
        정리된 문제지가 나오고, <b>PDF 저장</b>이나 <b>노트 앱으로 보내기</b>를 할 수 있어요. 문장·수식은 여기서 바로 고칠 수 있어요.
      </p>

      {sheet ? (
        <CleanSheet
          title={sheet.title}
          problems={sheet.problems}
          onChange={(problems) => update({ ...sheet, problems })}
        />
      ) : (
        <p className="hint">아직 받은 문제지가 없어요.</p>
      )}

      <details className="received-paste">
        <summary>링크·JSON 붙여 넣어 열기</summary>
        <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="http://localhost:5173/#sheet=… 또는 { &quot;v&quot;: 1, &quot;problems&quot;: [...] }" />
        <div className="photo-btns">
          <button type="button" onClick={openPasted} disabled={!paste.trim()}>
            열기
          </button>
          {err && <span className="hint">{err}</span>}
        </div>
      </details>
    </div>
  );
}
