/**
 * 사진을 Gemini 로 보내기 전에 줄인다. 휴대폰 사진(4000px, 수 MB)을 그대로 보내면 느리고 한도에 잘 걸려서
 * 긴 변 1600px JPEG 로 바꾼다. 글자를 읽기에는 충분한 크기.
 */
const MAX_SIDE = 1600;

export interface PreparedImage {
  base64: string;
  mimeType: string;
  /** 화면·내보내기에 쓰는 data URL */
  dataUrl: string;
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new Error('사진 파일(JPG·PNG)만 넣을 수 있어요.');
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('이 사진 형식은 열 수 없어요. JPG 나 PNG 로 바꿔 주세요(HEIC 는 일부 브라우저에서 안 열려요).');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const dataUrl = c.toDataURL('image/jpeg', 0.85);
  return { dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mimeType: 'image/jpeg' };
}
