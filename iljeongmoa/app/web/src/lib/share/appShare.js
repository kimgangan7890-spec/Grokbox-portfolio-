/*
 * 앱 전체가 함께 쓰는 공유 엔진 한 벌(PRD_v3 SYNC-1). App.jsx가 일정 저장 뒤 eventsChanged()를 부르고, 방 탭이 같은 엔진으로 화면을 그린다.
 * 서버 모듈은 대기열에 보낼 것이 있을 때만 불러온다(공유 중인 방이 없으면 이 파일은 서버를 건드리지 않는다).
 */
import { createShareEngine } from "./shareEngine.js";
import { getSharedServer } from "../server/shared.js";

let engine = null;
let eventsSource = () => [];

/** 엔진이 투영에 쓸 내 로컬 일정 목록을 돌려주는 함수를 정한다(App이 최신 일정을 가리키게). */
export const setAppEvents = (fn) => { eventsSource = typeof fn === "function" ? fn : () => []; };
export const getAppEvents = () => eventsSource();

export function getAppShare() {
  engine ??= createShareEngine({ getServer: getSharedServer, getEvents: () => eventsSource(), storage: globalThis.localStorage ?? undefined });
  return engine;
}
