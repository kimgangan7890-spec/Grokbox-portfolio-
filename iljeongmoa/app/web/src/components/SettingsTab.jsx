import { useState } from "react";
import DesignPreview from "./DesignPreview.jsx";
import DesignLibrary from "./DesignLibrary.jsx";

// v3(5.17): 이동 수단(TRAVEL_MODES)·집 주소·여유 시간·에타 이동 시간 설정과 개발용 모임방 입구를 뺐다(REMOVE-2·3·4, L-1).
// TODO(P0-1·P0-7): 계정·공유 요약·비서 사용량·데이터 삭제(S-22~S-25)는 해당 단계에서 더한다.
export default function SettingsTab({ data, commit, getState }) {
  const [preview, setPreview] = useState(false);
  const [library, setLibrary] = useState(false);
  if (preview) return <DesignPreview onClose={() => setPreview(false)} />;
  if (library) return <DesignLibrary data={data} commit={commit} getState={getState} onClose={() => setLibrary(false)} />;
  return (
    <section>
      <button onClick={() => setLibrary(true)}>배경화면 디자인</button>
      <button onClick={() => setPreview(true)}>배경화면 미리보기</button>
      <p className="note">설정은 바꾸는 즉시 이 기기에 저장돼요.</p>
    </section>
  );
}
