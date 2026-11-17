import { normMin } from "./time.js";

export const MISSING_TRAVEL = "이동 시간을 넣으면 출발 시각을 알려 드려요";
export const TRAVEL_MODES = Object.freeze([["car", "자동차"], ["transit", "대중교통"], ["walk", "도보"]]);

export function travelQuality(event) {
  const quality = event?.travelQuality ?? "manual";
  return normMin(event?.travelMin) !== null && ["manual", "route", "approx"].includes(quality) ? quality : "none";
}

export function travelQualityLabel(event, now) {
  const quality = travelQuality(event);
  if (quality === "manual") return "직접 입력";
  if (quality === "approx") return "예상";
  if (quality === "route" && (!Number.isFinite(event.travelUpdatedAt) || +now - event.travelUpdatedAt >= 86400000)) return "예상";
  return "";
}

/** 직접 입력은 경로 계산과 독립적이다. 빈칸은 0분과 구별한다. */
export function travelInputError(value) {
  if (value == null || String(value).trim() === "") return null;
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 600
    ? null : "이동 시간은 0~600 사이의 정수로 입력하세요.";
}

export function manualTravelFields(value, mode, now) {
  const error = travelInputError(value);
  if (error) throw new Error(error);
  const blank = value == null || String(value).trim() === "";
  const travelMin = blank ? null : Number(value);
  // TODO(DQ-4): 기본 수단 미정은 그대로 두고 사용자가 선택한 수단만 저장한다.
  return { travelMin, travelQuality: blank ? "none" : "manual", travelUpdatedAt: +now,
    travelMode: TRAVEL_MODES.some(([key]) => key === mode) ? mode : undefined };
}
