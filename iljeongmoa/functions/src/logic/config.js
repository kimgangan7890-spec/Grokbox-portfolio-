/**
 * 사용량 한도 설정값. 숫자·단위·학기 경계는 여기만 고치면 된다.
 * PRD_v3 10.7: 새 종류 assistant_parse, 새 창 day(KST 하루). 기존 종류·창은 그대로 둔다.
 * [사용자 확인 전] 기존 값은 기준문서 표와 총괄 잠정 결정 그대로이며 확정이 아니다.
 */
export const DEFAULT_LIMITS = {
  free: {
    ai_extract: { limit: 15, window: "month" },
    ocr: { limit: 3, window: "semester" },
    sonnet_recheck: { limit: 5, window: "month" },
    // PRD_v3 AI-5 [확정]: 무료 하루 5회. 하루 경계는 Asia/Seoul 00:00 [제안].
    assistant_parse: { limit: 5, window: "day" },
  },
  premium: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    sonnet_recheck: { limit: 30, window: "month" },
    // TODO(DQ-4): 유료 한도 미정. 비용이 늘지 않게 무료와 같은 5회로 둔 임시값(가정).
    assistant_parse: { limit: 5, window: "day" },
  },
  // 개강 첫 2주 체험 중 한도. 기준문서에 숫자가 없어 프리미엄과 같게 둔 임시값.
  trial: {
    ai_extract: { limit: 300, window: "month" },
    ocr: { limit: 10, window: "month" },
    sonnet_recheck: { limit: 30, window: "month" },
    // TODO(DQ-4): v3 체험 제공 여부·한도 미정. 무료와 같은 5회로 둔 임시값(가정).
    assistant_parse: { limit: 5, window: "day" },
  },
};

/** 입력 크기 제한. 이미지 상한은 [사용자 확인 전] 3MB. */
export const INPUT_LIMITS = {
  maxTextChars: 4000,
  maxImageBytes: 3 * 1024 * 1024,
};

/** 학기 구간. 월은 1부터. endMonth가 startMonth보다 작으면 다음 해로 넘어간다. [사용자 확인 전] 총괄 기본값. */
export const DEFAULT_SEMESTERS = [
  { id: "1H", startMonth: 3, endMonth: 8 },
  { id: "2H", startMonth: 9, endMonth: 2 },
];

export const DEFAULT_CONFIG = { limits: DEFAULT_LIMITS, semesters: DEFAULT_SEMESTERS };
