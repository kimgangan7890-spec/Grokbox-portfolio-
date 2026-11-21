/*
 * Functions 호출 어댑터. functionsClient.js(createFunctionsClient)의 `call(이름, 데이터)`를 만들어 준다.
 *  - backend: { callable(name, data)→결과 데이터 } — 실제로는 httpsCallable. 오류는 Firebase 오류 모양({code:"functions/..", details}) 그대로 던진다.
 * 허용 목록에 없는 이름은 보내지 않는다. 설정이 없으면(자리표시자) 네트워크로 나가기 전에 UNAVAILABLE로 거절한다.
 */
import { CALLABLE_NAMES } from "./config.js";

export function createFunctionsAdapter({ backend, configured = true, names = CALLABLE_NAMES }) {
  if (!backend) throw new Error("backend가 필요하다");
  const allowed = new Set(names);

  async function call(name, data) {
    if (!allowed.has(name)) { const e = new Error(`허용되지 않은 함수: ${name}`); e.code = "functions/not-found"; throw e; }
    if (!configured) { const e = new Error("서버 설정이 아직 없어요."); e.code = "functions/unavailable"; throw e; }
    return backend.callable(name, data ?? {});
  }

  return {
    /** createFunctionsClient({ call })에 그대로 넣는다. */
    call,
    /** AUTH-1 규칙 6: 표시 이름 변경은 이 함수 한 경로뿐. 입력 검사는 서버가 다시 한다. */
    renameDisplayName: (displayName) => call("renameDisplayName", { displayName }),
  };
}
