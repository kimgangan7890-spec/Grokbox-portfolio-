import { INPUT_LIMITS } from "./config";
import { UsageError } from "./usage";

/**
 * 호출형 함수 입력 검증. AI 호출·차감 전에 먼저 실행한다.
 * 알려지지 않은 필드는 거절한다. 특히 학기 구간(semesterFrom/semesterUntil)은 서버가 config로 계산하므로
 * 클라이언트가 보내면 조작 시도로 보고 INVALID_ARGUMENT로 거절한다.
 */
const REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const SOURCES = ["mail", "kakao", "text"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const bad = (msg: string): never => {
  throw new UsageError("INVALID_ARGUMENT", msg);
};

function onlyKeys(data: Record<string, unknown>, allowed: string[]) {
  for (const k of Object.keys(data)) if (!allowed.includes(k)) bad(`허용되지 않은 필드: ${k}`);
}

function asObject(data: unknown): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) bad("요청 본문이 객체가 아니다");
  return data as Record<string, unknown>;
}

function requestIdOf(d: Record<string, unknown>): string {
  if (typeof d.requestId !== "string" || !REQUEST_ID.test(d.requestId)) bad("requestId 형식이 올바르지 않다");
  return d.requestId as string;
}

export interface TextInput { requestId: string; source: (typeof SOURCES)[number]; text: string; received?: string; truncated: boolean }

export function parseTextInput(data: unknown, limits = INPUT_LIMITS): TextInput {
  const d = asObject(data);
  onlyKeys(d, ["requestId", "source", "text", "received"]);
  const requestId = requestIdOf(d);
  if (!SOURCES.includes(d.source as never)) bad("source가 올바르지 않다");
  if (typeof d.text !== "string" || d.text.trim() === "") bad("text가 필요하다");
  if (d.received !== undefined && (typeof d.received !== "string" || !DATE.test(d.received))) bad("received는 YYYY-MM-DD 형식이어야 한다");
  const chars = [...(d.text as string)];
  const truncated = chars.length > limits.maxTextChars;
  return {
    requestId,
    source: d.source as TextInput["source"],
    text: truncated ? chars.slice(0, limits.maxTextChars).join("") : (d.text as string),
    received: d.received as string | undefined,
    truncated,
  };
}

export interface ImageInput { requestId: string; imageBase64: string; bytes: number }

export function parseImageInput(data: unknown, limits = INPUT_LIMITS): ImageInput {
  const d = asObject(data);
  onlyKeys(d, ["requestId", "imageBase64"]); // semesterFrom/semesterUntil 포함 나머지는 모두 거절
  const requestId = requestIdOf(d);
  const b64 = d.imageBase64;
  if (typeof b64 !== "string" || b64.length === 0) bad("imageBase64가 필요하다");
  const s = b64 as string;
  // 디코딩 전에 길이로 먼저 막아 큰 입력을 메모리에 올리지 않는다.
  if (Math.ceil(s.length / 4) * 3 > limits.maxImageBytes + 3) bad(`이미지가 ${limits.maxImageBytes}바이트를 넘는다`);
  if (s.length % 4 !== 0 || !BASE64.test(s)) bad("imageBase64는 순수 base64여야 한다(data: 접두사 없이)");
  const bytes = (s.length / 4) * 3 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0);
  if (bytes > limits.maxImageBytes) bad(`이미지가 ${limits.maxImageBytes}바이트를 넘는다`);
  const head = Buffer.from(s.slice(0, 8), "base64");
  if (!(head[0] === 0xff && head[1] === 0xd8)) bad("JPEG 이미지만 받는다");
  return { requestId, imageBase64: s, bytes };
}
