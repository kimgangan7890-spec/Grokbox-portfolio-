import { SemesterDef, Window } from "./config";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 해당 시각의 한국 시간 연·월(1~12). */
export function kstYearMonth(now: Date): { year: number; month: number } {
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  return { year: k.getUTCFullYear(), month: k.getUTCMonth() + 1 };
}

/** 한국 시간 기준 y년 m월 1일 00:00의 실제 시각(UTC Date). m은 13이면 다음 해 1월. */
function kstMonthStart(y: number, m: number): Date {
  return new Date(Date.UTC(y, m - 1, 1) - KST_OFFSET_MS);
}

export interface Period {
  key: string;
  /** 이 기간이 끝나는(다음 기간이 시작하는) 시각 */
  resetsAt: Date;
}

export function monthPeriod(now: Date): Period {
  const { year, month } = kstYearMonth(now);
  return {
    key: `${year}-${String(month).padStart(2, "0")}`,
    resetsAt: kstMonthStart(year, month + 1),
  };
}

export function semesterPeriod(now: Date, semesters: SemesterDef[]): Period {
  const { year, month } = kstYearMonth(now);
  for (const s of semesters) {
    const wraps = s.endMonth < s.startMonth;
    const inside = wraps ? month >= s.startMonth || month <= s.endMonth : month >= s.startMonth && month <= s.endMonth;
    if (!inside) continue;
    // 키의 연도는 학기가 시작한 해. 1~2월은 전년도 2학기.
    const startYear = wraps && month <= s.endMonth ? year - 1 : year;
    const endYear = wraps ? startYear + 1 : startYear;
    return { key: `${startYear}-${s.id}`, resetsAt: kstMonthStart(endYear, s.endMonth + 1) };
  }
  // 어느 학기에도 속하지 않는 달(방학 설정 등)은 월 단위로 대체한다.
  return monthPeriod(now);
}

/**
 * PRD_v3 10.7: KST 하루 기간. 키 "YYYY-MM-DD", resetsAt = 다음 날 00:00 KST.
 * 기기 시간과 무관하게 서버 시각(now)으로만 계산한다(AI-5). 한국은 일광 절약 시간이 없어 +9시간 고정.
 */
export function dayPeriod(now: Date): Period {
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  const y = k.getUTCFullYear(), m = k.getUTCMonth(), d = k.getUTCDate();
  const key = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { key, resetsAt: new Date(Date.UTC(y, m, d + 1) - KST_OFFSET_MS) };
}

export function periodFor(window: Window, now: Date, semesters: SemesterDef[]): Period {
  if (window === "day") return dayPeriod(now);
  return window === "month" ? monthPeriod(now) : semesterPeriod(now, semesters);
}
