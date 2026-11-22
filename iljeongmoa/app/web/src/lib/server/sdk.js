/*
 * 실제 Firebase SDK 연결. 어댑터가 받는 backend·native 모양으로 SDK를 감싼다.
 * 앱 진입점은 아직 이 파일을 부르지 않는다(P0-2 화면이 index.js의 createFirebaseServer를 부를 때만 로드된다).
 * 에뮬레이터 모드(config.mode === "emulator")면 auth 9099·firestore 8085·functions 5001에 붙는다.
 */
import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { FirebaseAppCheck } from "@capacitor-firebase/app-check";
import { getApp, getApps, initializeApp } from "firebase/app";
import { CustomProvider, ReCaptchaV3Provider, initializeAppCheck } from "firebase/app-check";
import { GoogleAuthProvider, connectAuthEmulator, getAuth, onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup, signInWithCredential, signInWithPopup, signOut } from "firebase/auth";
import { connectFirestoreEmulator, collection, doc, documentId, getDoc, getDocs, getFirestore, limit as qLimit, onSnapshot, orderBy as qOrderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const APP_NAME = "teum";

export function createFirebaseBackends(config) {
  const app = getApps().some((a) => a.name === APP_NAME) ? getApp(APP_NAME) : initializeApp({ ...config.firebaseOptions }, APP_NAME);
  const native = Capacitor.isNativePlatform();

  const auth = getAuth(app);
  const db = getFirestore(app);
  const fns = getFunctions(app, config.region);
  if (config.mode === "emulator") {
    const { host, auth: authPort, firestore, functions } = config.emulator;
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, firestore);
    connectFunctionsEmulator(fns, host, functions);
  }

  const authBackend = {
    onAuthStateChanged: (cb) => onAuthStateChanged(auth, cb),
    signInWithGoogleIdToken: async (idToken) => (await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))).user,
    signInWithGooglePopup: async () => (await signInWithPopup(auth, new GoogleAuthProvider())).user,
    // 계정 삭제 전 재인증(AUTH-3 규칙 2). 로그인한 사용자가 없으면 SDK가 던진다.
    reauthenticateWithGooglePopup: async () => { await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider()); },
    reauthenticateWithGoogleIdToken: async (idToken) => { await reauthenticateWithCredential(auth.currentUser, GoogleAuthProvider.credential(idToken)); },
    signOut: () => signOut(auth),
    getIdToken: async (force) => (auth.currentUser ? auth.currentUser.getIdToken(force) : null),
  };

  /** q: {where:[[field, op, value]], orderBy:[field, "asc"|"desc"], limit, idIn:[문서ID]}. idIn은 documentId() in(30개 이하). */
  const buildQuery = (path, q = {}) => {
    const cs = (q.where ?? []).map(([f, op, v]) => where(f, op, v));
    if (q.idIn) cs.push(where(documentId(), "in", q.idIn));
    if (q.orderBy) cs.push(qOrderBy(q.orderBy[0], q.orderBy[1] ?? "asc"));
    if (q.limit != null) cs.push(qLimit(q.limit));
    return query(collection(db, path), ...cs);
  };
  const rowsOf = (s) => s.docs.map((d) => ({ id: d.id, data: d.data() }));

  const snap = (s) => ({ exists: s.exists(), data: s.exists() ? s.data() : null });
  const firestoreBackend = {
    getDoc: async (path) => snap(await getDoc(doc(db, path))),
    setDoc: (path, data) => setDoc(doc(db, path), data),
    updateDoc: (path, data) => updateDoc(doc(db, path), data),
    /** 컬렉션 한 번 읽기(방 목록·멤버 목록). 리스너가 아니다(SYNC-2). */
    getDocs: async (path) => (await getDocs(collection(db, path))).docs.map((d) => ({ id: d.id, data: d.data() })),
    /** 한 배치로 쓴다(공유 시작·갱신·중지, 규칙 8.2). ops: [{op:"set"|"update"|"delete", path, data?}] */
    commitBatch: async (ops) => {
      const b = writeBatch(db);
      for (const o of ops) {
        const ref = doc(db, o.path);
        if (o.op === "set") b.set(ref, o.data); else if (o.op === "update") b.update(ref, o.data); else b.delete(ref);
      }
      await b.commit();
    },
    serverTimestamp,
    /** Firestore Timestamp를 ms에서 만든다(규칙의 expiresAt == endAt + 90d는 밀리초까지 같아야 한다). */
    timestamp: (ms) => Timestamp.fromMillis(ms),
    /** 쿼리 한 번 읽기(약속 목록 등). 리스너가 아니다. */
    queryDocs: async (path, q) => rowsOf(await getDocs(buildQuery(path, q))),
    /** 쿼리 구독. cb(rows, {fromCache}) — 캐시 스냅샷도 그대로 넘긴다(걸러 내지 않는다). onError(오류, 이후 이벤트 없음). */
    onSnapshotQuery: (path, q, cb, onError) =>
      onSnapshot(buildQuery(path, q), (s) => cb(rowsOf(s), { fromCache: s.metadata.fromCache }), (e) => onError?.(e)),
    onSnapshot: (path, cb, onError) => onSnapshot(doc(db, path), (s) => cb(snap(s)), (e) => onError?.(e)),
    /** 컬렉션 구독(방 상세 freeBusy·members, SYNC-2). cb([{id, data}]) · onError(오류, 이후 이벤트 없음). 해제 함수를 돌려준다. */
    onSnapshotCollection: (path, cb, onError) =>
      onSnapshot(collection(db, path), (s) => cb(s.docs.map((d) => ({ id: d.id, data: d.data() }))), (e) => onError?.(e)),
  };

  const functionsBackend = { callable: async (name, data) => (await httpsCallable(fns, name)(data)).data };

  const initWeb = async ({ provider, siteKey }) => {
    initializeAppCheck(app, {
      provider: provider ? new CustomProvider(provider) : new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  };

  return {
    authBackend, firestoreBackend, functionsBackend, initWeb,
    // 네이티브(안드로이드 앱)에서만 플러그인을 쓴다. 브라우저에서는 null.
    nativeAuth: native ? FirebaseAuthentication : null,
    nativeAppCheck: native ? FirebaseAppCheck : null,
  };
}
