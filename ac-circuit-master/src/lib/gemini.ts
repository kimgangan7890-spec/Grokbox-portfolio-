/**
 * 자유서술형 AC 회로 문제 풀이 (PRD 3.4.5) — Google Gemini API 연동.
 *
 * ⚡ 개인용 구성: 백엔드 없음. 형님의 Gemini API 키를 이 브라우저 localStorage 에만
 *    저장하고, 브라우저에서 직접 Gemini 를 호출한다. 키는 이 PC 밖으로 나가지 않는다.
 *    (나중에 남에게 공개할 거면 그때 작은 서버리스 함수로 키를 옮기면 된다.)
 *
 * Gemini 무료 티어로 충분하다. 표준 RLC 는 problems.ts 가 정확히 계산하므로,
 * 여기서는 "코드로 못 만드는" 자유서술형 문제만 LLM 에 맡긴다.
 * AI 는 산술 실수를 할 수 있으니 결과는 「공식 계산기」 탭에서 교차 검증할 것.
 */

const KEY_LS = 'acm_gemini_key';
const MODEL_LS = 'acm_gemini_model';

// 모델 ID 는 구글이 주기적으로 갱신한다. 무료 티어에서 특정 모델이 막히면
// API 가 404/429 를 주고, 아래 에러 처리에서 "다른 모델로 바꿔보라"고 안내한다.
export const GEMINI_MODELS: { id: string; label: string }[] = [
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (추천 · 균형)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (빠름 · 가벼움)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (추론 최강 · 느릴 수 있음)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (구버전)' },
];
export const DEFAULT_MODEL = 'gemini-3.5-flash';

/** 무료 키 발급 페이지 */
export const API_KEY_URL = 'https://aistudio.google.com/apikey';

// ---------- 키 / 모델 저장 (localStorage) ----------

export function getApiKey(): string {
  try {
    return localStorage.getItem(KEY_LS) ?? '';
  } catch {
    return '';
  }
}
export function setApiKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(KEY_LS, key.trim());
    else localStorage.removeItem(KEY_LS);
  } catch {
    /* 사생활 모드 등 — 저장 실패해도 이번 세션 메모리로는 동작 */
  }
}
export function getModel(): string {
  try {
    return localStorage.getItem(MODEL_LS) || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}
export function setModel(id: string): void {
  try {
    localStorage.setItem(MODEL_LS, id);
  } catch {
    /* noop */
  }
}

// ---------- 풀이 결과 타입 (problems.ts 의 Problem 구조를 닮게) ----------

export interface AiStep {
  /** 이 단계에서 구하는 것 */
  title: string;
  /** 일반식 (기호). 예: "X_L = 2πfL" */
  formula: string;
  /** 숫자 대입 과정. 예: "= 2π · 60 · 0.02" */
  substitution: string;
  /** 계산 결과 (단위 포함). 예: "7.54 Ω" */
  result: string;
  /** [사용된 수학] 태그 — 용어 팝업으로 연결됨 */
  mathTags: string[];
  /** ⚠️ 흔한 오류 / 단위 주의 */
  warn?: string;
  /** 💡 왜 이 식을 쓰는지 (초보자 설명) */
  concept?: string;
}

export interface AiPitfall {
  wrong: string;
  right: string;
  why: string;
}

export interface AiSolution {
  /** false 면 AC 회로 문제로 풀 수 없었던 경우 (이유는 note) */
  ok: boolean;
  note?: string;
  title: string;
  /** AI 가 문제를 자기 말로 정리한 문장 */
  restated: string;
  given: { label: string; value: string }[];
  /** 문제에 없어서 AI 가 가정한 것들 */
  assumptions: string[];
  strategy: string[];
  steps: AiStep[];
  finalAnswer: string;
  pitfalls: AiPitfall[];
}

// ---------- Gemini 호출 ----------

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** 용어 팝업(glossary)에 이미 있는 개념들 — AI 에게 태그를 이 안에서 고르라고 유도 */
const KNOWN_TAGS = [
  '리액턴스',
  '임피던스',
  '위상각',
  'arctan',
  '각속도',
  '공진',
  '품질계수',
  '대역폭',
  '복소수',
  '차단주파수',
  '전압분배',
  '옴의법칙',
  '삼각함수',
];

const SYSTEM_INSTRUCTION = `당신은 교류(AC) 회로를 처음 배우는 학생을 가르치는 한국어 튜터다.
학생은 교류 지식이 거의 없다. 자유서술형으로 주어진 AC 회로 문제를 초보자도 따라올 수 있게 단계별로 푼다.

규칙:
- 모든 문장은 한국어.
- 전문 용어(리액턴스, 임피던스, 위상각, 페이저, 각속도 등)는 처음 등장할 때 한 문장으로 쉽게 풀어 설명한다(concept 필드 활용).
- 각 step 은 반드시 세 부분: formula=기호로 된 일반식, substitution=숫자를 대입한 과정, result=계산 결과(단위 포함).
- 계산은 항상 SI 단위로 통일한다(mH→H, nF→F, kΩ→Ω, °→rad 필요 시). 단위 때문에 틀리기 쉬운 곳은 warn 에 적는다.
- mathTags 에는 그 단계에서 쓴 개념을 넣는다. 가능하면 다음 중에서 고른다: ${KNOWN_TAGS.join(', ')}.
- assumptions: 문제에 명시되지 않아 네가 가정한 것(직렬/병렬 여부, 정상상태, peak vs rms, 이상적 소자 등).
- strategy: 큰 풀이 흐름 3~5단계.
- pitfalls: 학생이 자주 하는 실수 2~3개를 wrong/right/why 로.
- finalAnswer: 최종 답을 단위와 함께 한 줄로.
- 산술을 특히 신중히 하라. 2πfL, 1/(2πfC), √(R²+X²), arctan(X/R) 같은 값을 정확히 계산한다.
- 입력이 AC 회로 문제가 아니거나 정보가 부족해 풀 수 없으면 ok=false, note 에 한국어로 이유와 필요한 정보를 적고, 나머지 배열/문자열 필드는 비워 둔다.
- 확신이 없는 수치는 warn 또는 concept 에 "추정" 이라고 밝힌다.`;

/** Gemini responseSchema (대문자 타입 방언) */
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    ok: { type: 'BOOLEAN' },
    note: { type: 'STRING' },
    title: { type: 'STRING' },
    restated: { type: 'STRING' },
    given: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { label: { type: 'STRING' }, value: { type: 'STRING' } },
        required: ['label', 'value'],
        propertyOrdering: ['label', 'value'],
      },
    },
    assumptions: { type: 'ARRAY', items: { type: 'STRING' } },
    strategy: { type: 'ARRAY', items: { type: 'STRING' } },
    steps: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          formula: { type: 'STRING' },
          substitution: { type: 'STRING' },
          result: { type: 'STRING' },
          mathTags: { type: 'ARRAY', items: { type: 'STRING' } },
          warn: { type: 'STRING' },
          concept: { type: 'STRING' },
        },
        required: ['title', 'formula', 'substitution', 'result', 'mathTags'],
        propertyOrdering: [
          'title',
          'formula',
          'substitution',
          'result',
          'mathTags',
          'warn',
          'concept',
        ],
      },
    },
    finalAnswer: { type: 'STRING' },
    pitfalls: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          wrong: { type: 'STRING' },
          right: { type: 'STRING' },
          why: { type: 'STRING' },
        },
        required: ['wrong', 'right', 'why'],
        propertyOrdering: ['wrong', 'right', 'why'],
      },
    },
  },
  required: [
    'ok',
    'title',
    'restated',
    'given',
    'assumptions',
    'strategy',
    'steps',
    'finalAnswer',
    'pitfalls',
  ],
  propertyOrdering: [
    'ok',
    'note',
    'title',
    'restated',
    'given',
    'assumptions',
    'strategy',
    'steps',
    'finalAnswer',
    'pitfalls',
  ],
};

interface GeminiRaw {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

/** 사용자에게 그대로 보여줄 메시지를 담은 에러 */
export class GeminiError extends Error {}

function friendlyHttpError(status: number, raw: GeminiRaw): string {
  const detail = raw.error?.message ? ` (${raw.error.message})` : '';
  if (status === 400)
    return `요청이 거부됐습니다. API 키가 올바른지 확인하세요.${detail}`;
  if (status === 403)
    return `이 API 키에 권한이 없습니다. Google AI Studio에서 키를 새로 발급해 보세요.${detail}`;
  if (status === 404)
    return `선택한 모델을 찾을 수 없습니다. 다른 모델로 바꿔보세요.${detail}`;
  if (status === 429)
    return `무료 사용량 한도에 걸렸습니다. 1분쯤 뒤에 다시 시도하거나 모델을 Flash-Lite로 바꿔보세요.${detail}`;
  if (status >= 500)
    return `Gemini 서버가 일시적으로 불안정합니다. 잠시 후 다시 시도하세요.${detail}`;
  return `Gemini 오류 (HTTP ${status})${detail}`;
}

const EMPTY: Omit<AiSolution, 'ok' | 'note'> = {
  title: '',
  restated: '',
  given: [],
  assumptions: [],
  strategy: [],
  steps: [],
  finalAnswer: '',
  pitfalls: [],
};

/** Gemini 에 요청을 보내고 JSON 응답 문자열을 꺼낸다. 실패하면 사용자에게 보여 줄 GeminiError. */
async function requestJson(
  parts: Record<string, unknown>[],
  systemText: string,
  schema: object,
): Promise<{ text: string; finishReason?: string }> {
  const key = getApiKey();
  if (!key) {
    throw new GeminiError(
      'Gemini API 키가 없습니다. 아래 설정에서 키를 먼저 등록하세요.',
    );
  }
  const model = getModel();
  const url = `${ENDPOINT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  const body = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: schema,
    },
  };

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new GeminiError(
      '네트워크 오류입니다. 인터넷 연결을 확인하고 다시 시도하세요.',
    );
  }

  let raw: GeminiRaw = {};
  try {
    raw = (await res.json()) as GeminiRaw;
  } catch {
    /* 응답 본문이 JSON 이 아님 */
  }

  if (!res.ok) {
    throw new GeminiError(friendlyHttpError(res.status, raw));
  }
  if (raw.promptFeedback?.blockReason) {
    throw new GeminiError(
      `요청이 안전 필터에 걸렸습니다 (${raw.promptFeedback.blockReason}). 문장을 바꿔 다시 시도하세요.`,
    );
  }

  const cand = raw.candidates?.[0];
  const text = (cand?.content?.parts ?? [])
    .map((p) => p?.text ?? '')
    .join('')
    .trim();

  if (!text) {
    if (cand?.finishReason === 'MAX_TOKENS') {
      throw new GeminiError(
        '답이 너무 길어 잘렸습니다. 문제를 더 짧게 나누거나 모델을 바꿔보세요.',
      );
    }
    throw new GeminiError('Gemini가 빈 응답을 반환했습니다. 다시 시도하세요.');
  }
  return { text, finishReason: cand?.finishReason };
}

/** 자유서술형 문제 하나를 Gemini 로 푼다. */
export async function solveFreeform(problemText: string): Promise<AiSolution> {
  const { text, finishReason } = await requestJson(
    [{ text: `다음 AC 회로 문제를 규칙에 따라 풀어줘.\n\n"""${problemText.trim()}"""` }],
    SYSTEM_INSTRUCTION,
    RESPONSE_SCHEMA,
  );
  const cand = { finishReason };

  let parsed: Partial<AiSolution>;
  try {
    parsed = JSON.parse(text) as Partial<AiSolution>;
  } catch {
    throw new GeminiError(
      cand?.finishReason === 'MAX_TOKENS'
        ? '답이 잘려 형식이 깨졌습니다. 문제를 더 짧게 나눠 시도하세요.'
        : '응답을 해석하지 못했습니다. 다시 시도해 보세요.',
    );
  }

  return {
    ...EMPTY,
    ...parsed,
    ok: parsed.ok !== false,
    given: parsed.given ?? [],
    assumptions: parsed.assumptions ?? [],
    strategy: parsed.strategy ?? [],
    steps: (parsed.steps ?? []).map((s) => ({
      title: s?.title ?? '',
      formula: s?.formula ?? '',
      substitution: s?.substitution ?? '',
      result: s?.result ?? '',
      mathTags: s?.mathTags ?? [],
      warn: s?.warn || undefined,
      concept: s?.concept || undefined,
    })),
    pitfalls: parsed.pitfalls ?? [],
  };
}

// ---------- 사진 → 문제 뽑기 (PRD 3.4.5 이미지 문제) ----------

/** 사진에서 읽어 낸 문제 하나 */
export interface ExtractedProblem {
  /** 문제 번호(사진에 있으면) */
  number: string;
  /** 사진의 제목·소제목 (예: "X_L 과 R 의 병렬연결 — 병렬 RL 회로에서의 전류") */
  title: string;
  /** 회로도의 값까지 문장으로 옮긴 문제. "기호 = 숫자 단위" 꼴, 직렬/병렬 명시 */
  text: string;
  /** 회로 연결: series / parallel / mixed(직병렬 혼합) / none(회로 없음) / unknown */
  topology: string;
  /** 사진에 적힌 수식·풀이 줄을 순서대로 옮긴 LaTeX (없으면 빈 배열) */
  formulas: string[];
  /** 사진에 있던 그림 종류: circuit(회로도) / phasor(벡터도) / wave(파형) / graph / table */
  figures: string[];
  /** 사진에서 잘 안 보였거나 추정한 부분 */
  unsure: string[];
}

export interface ExtractResult {
  ok: boolean;
  note?: string;
  problems: ExtractedProblem[];
}

const EXTRACT_INSTRUCTION = `당신은 교류(AC) 회로 시험지·교재·강의 슬라이드 사진을 읽어, 깔끔한 문제지로 다시 만들 재료를 뽑는 도우미다.
사진 속 문제 문장과 회로도를 함께 읽고, 회로도에만 있는 값(소자 값·전원 전압·주파수·연결 방식)도 문장에 넣어
사진을 보지 않아도 풀 수 있는 완전한 문제 문장(text)으로 만든다. 회로도·벡터도는 앱이 다시 그리므로 그림을 설명할 필요는 없다.

규칙:
- 모든 문장은 한국어. 사진에 없는 답·풀이를 새로 만들지 않는다. 사진에 적힌 것만 옮긴다.
- title: 사진의 제목·소제목을 한 줄로 (없으면 빈 문자열).
- 값은 "기호 = 숫자 단위" 꼴로 쓴다. 예: R = 30 Ω, X_L = 40 Ω, X_C = 20 Ω, L = 50 mH, C = 100 µF, V = 120 V, f = 60 Hz.
- 리액턴스는 X_L, X_C, 인덕턴스·커패시턴스는 L, C 로 구분한다. 단위 접두어(k, m, µ, n)는 사진 그대로.
- 연결 방식을 꼭 문장에 넣는다: "직렬로 연결", "병렬로 연결", 섞여 있으면 어느 소자끼리 직렬/병렬인지 적는다.
- 전압이 최대값(Vm, peak)이면 "최대값"이라고, 실효값이면 그대로 V 로 쓴다. 순시값 식(v = 141.4 sin 377t 등)은 식 그대로 옮긴다.
- 구하는 것(전류, 임피던스, 역률, 위상각, 소자 전압 등)을 문장 끝에 그대로 둔다. 객관식이면 보기도 옮긴다.
- 문제가 여러 개면 problems 에 하나씩 넣는다. 사진에 번호가 있으면 number 에.
- topology: 모든 소자가 직렬이면 series, 모두 병렬이면 parallel, 섞였으면 mixed, 회로가 없으면 none, 모르겠으면 unknown.
- formulas: 사진에 적힌 수식·풀이 줄을 위에서 아래 순서로, 한 줄에 하나씩 LaTeX 로 옮긴다(달러 기호 없이).
  분수는 \\frac, 근호는 \\sqrt, 아래첨자는 _{}, 단위는 \\,\\mathrm{A} 처럼. 예: I_R = \\frac{V_A}{R} = \\frac{120}{30} = 4\\,\\mathrm{A}
  사진에 수식이 없으면 빈 배열. 사진에 없는 식을 지어내지 않는다.
- figures: 사진에 있던 그림 종류를 고른다: circuit(회로도), phasor(벡터도·페이저도), wave(파형), graph(그 밖의 그래프), table(표).
- 흐리거나 잘려서 추정한 값·글자는 unsure 에 적는다(예: "C 값 1µF 인지 10µF 인지 불확실").
- AC 회로 문제가 없는 사진이면 ok=false, note 에 이유를 적고 problems 는 비운다.`;

const EXTRACT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    ok: { type: 'BOOLEAN' },
    note: { type: 'STRING' },
    problems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          number: { type: 'STRING' },
          title: { type: 'STRING' },
          text: { type: 'STRING' },
          topology: { type: 'STRING', enum: ['series', 'parallel', 'mixed', 'none', 'unknown'] },
          formulas: { type: 'ARRAY', items: { type: 'STRING' } },
          figures: {
            type: 'ARRAY',
            items: { type: 'STRING', enum: ['circuit', 'phasor', 'wave', 'graph', 'table'] },
          },
          unsure: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['number', 'title', 'text', 'topology', 'formulas', 'figures', 'unsure'],
        propertyOrdering: ['number', 'title', 'text', 'topology', 'formulas', 'figures', 'unsure'],
      },
    },
  },
  required: ['ok', 'problems'],
  propertyOrdering: ['ok', 'note', 'problems'],
};

/** 사진(JPEG/PNG base64)에서 문제를 뽑는다. 사진은 Gemini(구글)로만 보내고 저장하지 않는다. */
export async function extractProblemsFromImage(base64: string, mimeType: string): Promise<ExtractResult> {
  const { text, finishReason } = await requestJson(
    [
      { inlineData: { mimeType, data: base64 } },
      { text: '이 사진 속 AC 회로 문제를 규칙에 따라 문제 문장·수식으로 옮겨줘.' },
    ],
    EXTRACT_INSTRUCTION,
    EXTRACT_SCHEMA,
  );
  let parsed: Partial<ExtractResult>;
  try {
    parsed = JSON.parse(text) as Partial<ExtractResult>;
  } catch {
    throw new GeminiError(
      finishReason === 'MAX_TOKENS'
        ? '사진 속 문제가 많아 답이 잘렸습니다. 문제 한두 개만 보이게 잘라서 다시 찍어 보세요.'
        : '응답을 해석하지 못했습니다. 다시 시도해 보세요.',
    );
  }
  const problems = (parsed.problems ?? [])
    .filter((p) => p && p.text?.trim())
    .map((p) => ({
      number: p.number ?? '',
      title: p.title ?? '',
      text: p.text.trim(),
      topology: p.topology ?? 'unknown',
      formulas: (p.formulas ?? []).map((f) => f.trim()).filter(Boolean),
      figures: p.figures ?? [],
      unsure: p.unsure ?? [],
    }));
  return { ok: parsed.ok !== false && problems.length > 0, note: parsed.note, problems };
}

// ---------- Obsidian 내보내기 ----------

/** AI 풀이를 Obsidian용 Markdown 노트로. 개념은 [[위키링크]] 로. */
export function aiSolutionToMarkdown(
  problemText: string,
  s: AiSolution,
): string {
  const date = new Date().toISOString().slice(0, 10);
  const L: string[] = [];
  L.push(`# AI 풀이 — ${s.title || '자유서술형 AC 문제'}`);
  L.push('');
  L.push(`> 생성: ${date} · AC Circuit Master + Gemini`);
  L.push('태그: #AC회로 #자유서술형 #AI풀이');
  L.push('');
  L.push('## 📌 문제 (원문)');
  L.push(problemText.trim());
  L.push('');
  if (s.restated) {
    L.push('## 📝 문제 정리');
    L.push(s.restated);
    L.push('');
  }
  if (s.given.length) {
    L.push('**주어진 값**');
    for (const g of s.given) L.push(`- ${g.label} = ${g.value}`);
    L.push('');
  }
  if (s.assumptions.length) {
    L.push('## 🔧 가정');
    s.assumptions.forEach((a) => L.push(`- ${a}`));
    L.push('');
  }
  if (s.strategy.length) {
    L.push('## 📐 풀이 전략');
    s.strategy.forEach((x, i) => L.push(`${i + 1}. ${x}`));
    L.push('');
  }
  L.push('## 🧮 단계별 풀이');
  s.steps.forEach((st, i) => {
    const tags = st.mathTags.map((t) => `\`${t}\``).join(' ');
    L.push(`### ${i + 1}. ${st.title} ${tags}`.trim());
    L.push('');
    L.push('```');
    L.push(st.formula);
    L.push(`${st.substitution} = ${st.result}`);
    L.push('```');
    if (st.warn) L.push(`> ⚠️ ${st.warn}`);
    if (st.concept) L.push(`> 💡 ${st.concept}`);
    L.push('');
  });
  L.push('## ✅ 최종 답');
  L.push(s.finalAnswer);
  L.push('');
  if (s.pitfalls.length) {
    L.push('## ⚠️ 흔한 오류');
    s.pitfalls.forEach((p) => {
      L.push(`- ❌ ${p.wrong}`);
      L.push(`  - ✅ ${p.right}`);
      L.push(`  - → ${p.why}`);
    });
    L.push('');
  }
  const concepts = [...new Set(s.steps.flatMap((st) => st.mathTags))];
  if (concepts.length) {
    L.push('## 🔄 관련 개념');
    L.push(concepts.map((t) => `[[${t}]]`).join(' '));
    L.push('');
  }
  L.push('---');
  L.push(
    '> ⚠️ 이 풀이는 AI(Gemini)가 생성했습니다. 수치는 「공식 계산기」 탭에서 교차 검증하세요.',
  );
  L.push('');
  return L.join('\n');
}
