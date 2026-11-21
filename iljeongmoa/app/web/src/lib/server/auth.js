/*
 * 인증 어댑터(AUTH-1). Firebase SDK를 직접 import하지 않고 backend·native를 주입받는다(실제 연결은 sdk.js).
 *  - backend: Firebase JS SDK 쪽. { onAuthStateChanged(cb)→해제, signInWithGoogleIdToken(idToken), signInWithGooglePopup(), signOut(), getIdToken(forceRefresh) }
 *  - native:  @capacitor-firebase/authentication 플러그인(Android 앱에서만). { signInWithGoogle({skipNativeAuth}), signOut() }
 * Android는 플러그인이 구글 ID 토큰만 받아 오고(skipNativeAuth), 로그인 자체는 JS SDK가 한다. 그래서 JS SDK 하나가 세션을 가진다.
 * 밖으로 내보내는 사용자 값은 { uid, displayName }뿐이다. 구글 이메일은 공유 문서에 쓰지 않으므로(AUTH-1 규칙 7) 여기서 아예 뺀다.
 */

export class AuthError extends Error {
  /** code: CANCELLED | NO_ID_TOKEN | NOT_CONFIGURED | UNKNOWN */
  constructor(code, message) { super(message); this.name = "AuthError"; this.code = code; }
}

export const publicUser = (u) => (u ? { uid: u.uid, displayName: typeof u.displayName === "string" ? u.displayName : "" } : null);

// 플러그인·SDK가 사용자 취소를 알리는 흔한 형태.
const isCancel = (e) => /cancel|popup-closed|12501/i.test(`${e?.code ?? ""} ${e?.message ?? ""}`);

export function createAuthAdapter({ backend, native = null, configured = true }) {
  if (!backend) throw new Error("backend가 필요하다");
  const guard = () => { if (!configured) throw new AuthError("NOT_CONFIGURED", "서버 설정이 아직 없어요."); };

  return {
    /** 로그인 상태 변화를 받는다. 즉시 한 번(없으면 null), 이후 바뀔 때마다. 해제 함수를 돌려준다. */
    onChange(cb) { return backend.onAuthStateChanged((u) => cb(publicUser(u))); },

    async signInWithGoogle() {
      guard();
      try {
        if (native) {
          const r = await native.signInWithGoogle({ skipNativeAuth: true });
          const idToken = r?.credential?.idToken;
          if (!idToken) throw new AuthError("NO_ID_TOKEN", "구글에서 로그인 정보를 받지 못했어요.");
          return publicUser(await backend.signInWithGoogleIdToken(idToken));
        }
        return publicUser(await backend.signInWithGooglePopup());
      } catch (e) {
        if (e instanceof AuthError) throw e;
        throw new AuthError(isCancel(e) ? "CANCELLED" : "UNKNOWN", isCancel(e) ? "로그인을 취소했어요." : "로그인하지 못했어요.");
      }
    },

    async signOut() {
      await backend.signOut();
      // 플러그인 쪽 구글 세션도 닫는다. 실패해도 JS SDK 로그아웃은 이미 끝났다.
      if (native) { try { await native.signOut(); } catch { /* 무시 */ } }
    },

    /** 호출용 ID 토큰(없으면 null). */
    async getIdToken(forceRefresh = false) { return backend.getIdToken(forceRefresh); },
  };
}
