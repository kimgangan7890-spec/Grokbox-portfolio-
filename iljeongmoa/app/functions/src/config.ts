/**
 * 사용량 한도 설정값. 숫자·단위·학기 경계는 여기만 고치면 된다.
 * [사용자 확인 전] 아래 기본값은 기준문서 표와 총괄 잠정 결정 그대로이며, 확정이 아니다.
 */
export type Plan = "free" | "premium";
// PRD_v3 10.7: 새 종류 assistant_parse(비서), 새 창 day(KST 하루). 기존 종류·창은 그대로 둔다.
export type UsageKind = "ai_extract" | "ocr" | "sonnet_recheck" | "assistant_parse";
export type Window = "month" | "semester" | "day";

export interface LimitRule {
  /** 허용 횟수. null이면 한도 없이 집계만 한다. */
  limit: number | null;
  window: Window;
}

export type LimitTable = Record<Plan | "trial", Record<UsageKind, LimitRule>>;

export const DEFAULT_LIMITS: LimitTable = {
  free: {
    ai_extract: { limit: 15, window: "month" },
    ocr: { limit: 3, window: "semester" },
    // [사용자 확인 전] 기준문서 35줄: 무료 월 5건. 실제 적용(재검증 호출)은 1단계.
    sonnet_recheck: { limit: 5, window: "month" },
    // PRD_v3 AI-5 [확정]: 무료 하루 5회. 하루 경계는 Asia/Seoul 00:00 [제안].
    assistant_parse: { limit: 5, window: "day" },
  },
  premium: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    // [사용자 확인 전] 기준문서 35줄: 프리미엄 월 30건. 실제 적용은 1단계.
    sonnet_recheck: { limit: 30, window: "month" },
    // TODO(DQ-4): 유료 한도 미정. 비용이 늘지 않게 무료와 같은 5회로 둔 임시값(가정).
    assistant_parse: { limit: 5, window: "day" },
  },
  // 개강 첫 2주 체험 중 한도. [미확인] 기준문서에 숫자가 없어 프리미엄과 같게 둔 임시값.
  trial: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    sonnet_recheck: { limit: 30, window: "month" },
    // TODO(DQ-4): v3 체험 제공 여부·한도 미정. 무료와 같은 5회로 둔 임시값(가정).
    assistant_parse: { limit: 5, window: "day" },
  },
};

/** 입력 크기 제한. 이미지 상한은 [사용자 확인 전] Claude·총괄 합의값(3MB). */
export const INPUT_LIMITS = {
  maxTextChars: 4000,
  maxImageBytes: 3 * 1024 * 1024,
};

/** 학기 구간. 월/일은 1부터. [사용자 확인 전] 총괄 기본값. */
export interface SemesterDef {
  id: "1H" | "2H";
  startMonth: number;
  endMonth: number; // 시작 달보다 작으면 다음 해로 넘어가는 학기
}

export const DEFAULT_SEMESTERS: SemesterDef[] = [
  { id: "1H", startMonth: 3, endMonth: 8 },
  { id: "2H", startMonth: 9, endMonth: 2 },
];

export interface UsageConfig {
  limits: LimitTable;
  semesters: SemesterDef[];
}

export const DEFAULT_CONFIG: UsageConfig = {
  limits: DEFAULT_LIMITS,
  semesters: DEFAULT_SEMESTERS,
};
