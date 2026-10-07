/**
 * 화면 일부(문제·회로도·풀이)를 이미지/PDF 로 만들어 삼성노트 같은 노트 앱으로 보내기.
 *
 * - 화면 → 그림: html-to-image (DOM 을 SVG foreignObject 로 그려 캔버스로 옮김. 직접 만들면 글자 줄바꿈·SVG 처리가 커서 사용)
 * - PDF: 라이브러리 없이 JPEG 페이지를 넣은 최소 PDF 를 직접 만든다 (A4, 길면 여러 장).
 * - 보내기: PDF·이미지 파일로 바로 저장하거나, 공유가 되는 기기(갤럭시 등)는 공유 시트(navigator.share)로 삼성노트 등에 보낸다.
 * 모두 브라우저 안에서만 처리하고 어디에도 업로드하지 않는다.
 */
import { toCanvas } from 'html-to-image';

/** 캡처할 때만 밝은 종이 색으로 바꾸는 클래스 (styles.css 의 .export-light) */
const LIGHT = 'export-light';

/** 캡처에서 뺄 요소 (버튼 등) */
const SKIP = 'no-export';

/** SVG 안 요소는 클래스 스타일(fill: none 등)이 캡처에서 빠져 까맣게 칠해지므로, 계산된 값을 잠깐 style 에 적어 둔다 */
const SVG_PROPS = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'font-size',
  'font-family',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'paint-order',
];

function inlineSvgStyles(node: HTMLElement): () => void {
  const saved: [Element, string | null][] = [];
  node.querySelectorAll('svg *').forEach((el) => {
    const cs = getComputedStyle(el);
    saved.push([el, el.getAttribute('style')]);
    const s = (el as SVGElement).style;
    for (const p of SVG_PROPS) s.setProperty(p, cs.getPropertyValue(p));
  });
  return () => {
    for (const [el, st] of saved) {
      if (st === null) el.removeAttribute('style');
      else el.setAttribute('style', st);
    }
  };
}

/** PDF 쪽을 나눌 때 가운데를 자르지 않을 덩어리 (문제 하나, 풀이 단계, 그림 묶음 등) */
const KEEP = '.clean-figs, .clean-formulas, .ai-figs, .step, .strategy, .ai-assume, .pitfall, .t2c-panel, .final-answer';
/** 되도록 이 경계(문제 하나가 끝나는 곳)에서 쪽을 나눈다 */
const KEEP_FIRST = '.clean-problem';

export async function captureCanvas(node: HTMLElement): Promise<HTMLCanvasElement> {
  return (await captureWithBreaks(node)).canvas;
}

/** 캡처 + 쪽을 나누기 좋은 위치(덩어리 끝, 캔버스 px) */
async function captureWithBreaks(
  node: HTMLElement,
): Promise<{ canvas: HTMLCanvasElement; breaks: number[]; firstBreaks: number[] }> {
  node.classList.add(LIGHT);
  const restore = inlineSvgStyles(node);
  try {
    const top = node.getBoundingClientRect().top;
    const ratio = 2;
    const edges = (sel: string) =>
      [...node.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => el.offsetParent !== null)
        .flatMap((el) => {
          const r = el.getBoundingClientRect();
          return [(r.top - top) * ratio, (r.bottom - top) * ratio];
        })
        .sort((a, b) => a - b);
    const breaks = edges(KEEP);
    const firstBreaks = edges(KEEP_FIRST);
    const canvas = await toCanvas(node, {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      // 외부 웹 글꼴을 다시 내려받지 않는다(오프라인에서도 동작). 기기 글꼴로 그려진다.
      skipFonts: true,
      filter: (el) => !(el instanceof HTMLElement && el.classList.contains(SKIP)),
    });
    return { canvas, breaks, firstBreaks };
  } finally {
    restore();
    node.classList.remove(LIGHT);
  }
}

function canvasBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('이미지를 만들지 못했어요'))), type, q));
}

export async function toPngFile(node: HTMLElement, name: string): Promise<File> {
  const c = await captureCanvas(node);
  return new File([await canvasBlob(c, 'image/png')], `${name}.png`, { type: 'image/png' });
}

// ── 최소 PDF (JPEG 페이지) ──
const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN = 28;

export async function toPdfFile(node: HTMLElement, name: string): Promise<File> {
  const { canvas: full, breaks, firstBreaks } = await captureWithBreaks(node);
  const boxW = A4_W - 2 * MARGIN;
  const boxH = A4_H - 2 * MARGIN;
  // 캔버스 픽셀 → 페이지 한 장에 들어가는 높이
  const sliceH = Math.floor((full.width * boxH) / boxW);
  const pages: { jpg: Uint8Array; w: number; h: number }[] = [];
  for (let y = 0; y < full.height; ) {
    // 쪽 끝을 문제 경계 → 덩어리 경계 순으로 맞춘다 (쪽이 너무 비게 되면 그냥 자른다)
    let h = Math.min(sliceH, full.height - y);
    if (y + h < full.height) {
      const fit = (list: number[], min: number) => list.filter((b) => b > y + sliceH * min && b <= y + sliceH).pop();
      const cut = fit(firstBreaks, 0.45) ?? fit(breaks, 0.6);
      if (cut !== undefined) h = Math.round(cut - y) + 4;
    }
    const y0 = y;
    y += h;
    const c = document.createElement('canvas');
    c.width = full.width;
    c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, h);
    g.drawImage(full, 0, y0, full.width, h, 0, 0, full.width, h);
    // 캡처에서 뺀 요소(no-export) 자리만큼 아래가 비어 생긴 빈 페이지는 넣지 않는다
    if (pages.length > 0 && isBlank(g, c.width, h)) continue;
    const jpg = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.92)).arrayBuffer());
    pages.push({ jpg, w: c.width, h });
  }
  return new File([buildPdf(pages, boxW)], `${name}.pdf`, { type: 'application/pdf' });
}

function isBlank(g: CanvasRenderingContext2D, w: number, h: number): boolean {
  const d = g.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4 * 7) if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) return false;
  return true;
}

function buildPdf(pages: { jpg: Uint8Array; w: number; h: number }[], boxW: number): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    len += b.length;
  };
  const str = (s: string) => push(enc.encode(s));
  const obj = (n: number, body: () => void) => {
    offsets[n] = len;
    str(`${n} 0 obj\n`);
    body();
    str('\nendobj\n');
  };

  // 객체 번호: 1 카탈로그, 2 페이지 목록, 페이지마다 (페이지, 내용, 그림) 3개
  const pageNo = (i: number) => 3 + i * 3;
  str('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => str('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () =>
    str(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageNo(i)} 0 R`).join(' ')}] >>`),
  );
  pages.forEach((p, i) => {
    const n = pageNo(i);
    const drawW = boxW;
    const drawH = (p.h * boxW) / p.w;
    const content = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${MARGIN} ${(A4_H - MARGIN - drawH).toFixed(2)} cm /Im0 Do Q`;
    obj(n, () =>
      str(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
      ),
    );
    obj(n + 1, () => str(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(n + 2, () => {
      str(
        `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`,
      );
      push(p.jpg);
      str('\nendstream');
    });
  });
  const count = pageNo(pages.length);
  const xref = len;
  str(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) str(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  str(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

/** 이 기기에서 파일을 공유 시트(삼성노트 등)로 보낼 수 있는지 */
export function canShareFiles(): boolean {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    const probe = new File([''], 'x.pdf', { type: 'application/pdf' });
    return !!nav.share && !!nav.canShare?.({ files: [probe] });
  } catch {
    return false;
  }
}

/** 파일로 저장(내려받기). 휴대폰은 "다운로드" 폴더, PC 는 브라우저 다운로드 폴더 */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 공유 시트로 보낸다(삼성노트·카톡·드라이브 등 고르기). 막혀 있으면 저장으로 대신한다 */
export async function shareFile(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (canShareFiles()) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  downloadFile(file);
  return 'downloaded';
}

/** 파일 이름에 쓸 수 있게 제목 정리 */
export function safeName(title: string): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const t = title.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 40) || 'AC문제';
  return `${t}_${stamp}`;
}
