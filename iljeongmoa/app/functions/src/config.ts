/**
 * 사용량 한도 설정값. 숫자·단위·학기 경계는 여기만 고치면 된다.
 * [사용자 확인 전] 아래 기본값은 기준문서 표와 총괄 잠정 결정 그대로이며, 확정이 아니다.
 */
export type Plan = "free" | "premium";
export type UsageKind = "ai_extract" | "ocr" | "sonnet_recheck";
export type Window = "month" | "semester";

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
  },
  premium: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    // [사용자 확인 전] 기준문서 35줄: 프리미엄 월 30건. 실제 적용은 1단계.
    sonnet_recheck: { limit: 30, window: "month" },
  },
  // 개강 첫 2주 체험 중 한도. [미확인] 기준문서에 숫자가 없어 프리미엄과 같게 둔 임시값.
  trial: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    sonnet_recheck: { limit: 30, window: "month" },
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
