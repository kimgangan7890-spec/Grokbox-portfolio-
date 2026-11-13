export default function SettingsTab({ data, commit }) {
  const st = data.settings;
  const set = (k, v) => commit((s) => ({ ...s, settings: { ...s.settings, [k]: v } }));
  const num = (v) => (v === "" ? "" : Number(v));
  return (
    <section>
      <h2>출발 시각 계산</h2>
      <div className="panel">
        <label>집 주소 (출발지)
          <input value={st.home || ""} onChange={(e) => set("home", e.target.value)} placeholder="예: 대전 서구 도안동로 88" />
        </label>
        <label>여유 시간 (분)
          <input type="number" min="0" max="120" step="5" value={st.buffer ?? ""} onChange={(e) => set("buffer", num(e.target.value))} />
        </label>
        <label>에타 이동 시간 (분)
          <input type="number" min="0" max="600" step="5" value={st.etaTravel ?? ""} onChange={(e) => set("etaTravel", num(e.target.value))} placeholder="예: 40 (비우면 출발 계산 안 함)" />
        </label>
        <p className="note">출발 시각 = 약속 시각 − 이동 시간 − 여유 시간. 에타 이동 시간은 시간표 수업에 붙일 이동 시간이에요(에타 가져오기는 다음 단계에서 연결).</p>
        <p className="note">설정은 바꾸는 즉시 이 기기에 저장돼요. 집 주소는 이 기기 밖으로 보내지 않아요.</p>
      </div>
    </section>
  );
}
