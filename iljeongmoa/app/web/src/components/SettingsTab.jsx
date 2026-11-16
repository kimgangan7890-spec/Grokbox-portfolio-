import { TRAVEL_MODES } from "../lib/travel.js";
import { useState } from "react";
import DesignPreview from "./DesignPreview.jsx";
import DesignLibrary from "./DesignLibrary.jsx";

export default function SettingsTab({ data, commit, getState, notificationPermission, android = false, exactAlarm = true, openMeetings }) {
  const [preview, setPreview] = useState(false);
  const [library, setLibrary] = useState(false);
  const st = data.settings;
  const set = (k, v) => commit((s) => ({ ...s, settings: { ...s.settings, [k]: v } }));
  const num = (v) => (v === "" ? "" : Number(v));
  if (preview) return <DesignPreview onClose={() => setPreview(false)} />;
  if (library) return <DesignLibrary data={data} commit={commit} getState={getState} onClose={() => setLibrary(false)} />;
  return (
    <section>
      <button onClick={() => setLibrary(true)}>배경화면 디자인</button>
      <button onClick={() => setPreview(true)}>배경화면 미리보기</button>
      {/* TODO(DQ-20·DQ-21): 실제 서버·계정 전이라 개발용 모의 서버로 연다. */}
      {openMeetings && <button onClick={openMeetings}>모임방 (개발용)</button>}
      <h2>출발 시각 계산</h2>
      <div className="panel">
        {/* TODO(DQ-55): 출발지는 PRD 제안의 집 설정을 유지한다. 좌표 조회/현재 위치는 연결하지 않는다. */}
        <label>집 주소 (출발지)
          <input value={st.home || ""} onChange={(e) => set("home", e.target.value)} placeholder="예: 대전 서구 도안동로 88" />
        </label>
        <label>여유 시간 (분)
          <input type="number" min="0" max="120" step="5" value={st.buffer ?? ""} onChange={(e) => set("buffer", num(e.target.value))} />
        </label>
        <label>에타 이동 시간 (분)
          <input type="number" min="0" max="600" step="5" value={st.etaTravel ?? ""} onChange={(e) => set("etaTravel", num(e.target.value))} placeholder="예: 40 (비우면 출발 계산 안 함)" />
        </label>
        {/* TODO(DQ-4): 기본 수단은 미설정 유지. 선택은 직접 입력값의 수단 표시만 저장한다. */}
        <label>기본 이동 수단<select value={st.departure?.mode || ""} onChange={(e) => set("departure", { ...st.departure, mode: e.target.value || null })}>
          <option value="">미설정</option>
          {TRAVEL_MODES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {notificationPermission === "denied" && <p className="note">{android
          ? "알림이 꺼져 있어요. 폰 설정에서 일정모아 알림을 켤 수 있어요."
          : "알림이 꺼져 있어요. 브라우저의 사이트 설정에서 알림 권한을 바꿀 수 있어요."}</p>}
        {android && exactAlarm === false && <p className="note">알림이 몇 분 늦을 수 있어요. 폰 설정의 알람 및 리마인더에서 정확한 알람을 허용할 수 있어요.</p>}
        {/* TODO: 기기 알림 권한 조회·폰 설정 열기는 네이티브 연결 단계에서 구현한다. */}
        <p className="note">출발 시각 = 약속 시각 − 이동 시간 − 여유 시간. 에타 이동 시간은 시간표 수업에 붙일 이동 시간이에요(에타 가져오기는 다음 단계에서 연결).</p>
        <p className="note">설정은 바꾸는 즉시 이 기기에 저장돼요. 집 주소는 이 기기 밖으로 보내지 않아요.</p>
      </div>
    </section>
  );
}
