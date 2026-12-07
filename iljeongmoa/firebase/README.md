# firebase/ — 틈 Firestore 규칙과 규칙 테스트

- `firestore.rules`: PRD_v3.md 8.2 규칙.
- `tests/rules.test.mjs`: PRD 8.5 규칙 테스트 T-01~T-82(+ T-82c·T-82d). 번호는 PRD와 같다.
- 같은 파일 끝의 `S4-1`~`S4-3`은 PRD SHARE-4 [P0-3 필수] 에뮬레이터 검사다(번호 T-xx 아님, 결과 집계에는 포함). 웹의 투영 함수(`app/web/src/lib/share/projection.js`)로 실제 공유 배치를 규칙 통과시켜 쓰고, 에뮬레이터 REST로 전체 문서를 읽어 비공개 제목·장소·메모 문자열이 0건인지 본다.
- 프로젝트 ID는 `demo-teum`, 연결은 에뮬레이터(127.0.0.1:8085)뿐이다. TODO(DQ-35): 실제 프로젝트는 아직 없다.

## 실행

에뮬레이터에 Java(JDK 11 이상)가 필요하다. 이 폴더(`firebase/`)에서:

```
npm run test:rules
```

`package.json`의 스크립트는 `firebase emulators:exec --only firestore --project demo-teum "node tests/rules.test.mjs"`다.
`npx`를 쓰지 않고 로컬 바이너리를 직접 실행하려면:

```
node node_modules/firebase-tools/lib/bin/firebase.js emulators:exec --only firestore --project demo-teum "node tests/rules.test.mjs"
```

(경로는 설치된 firebase-tools 버전에 따라 다를 수 있다. 확인 필요.)

에뮬레이터를 따로 띄워 둔 경우에는 `node tests/rules.test.mjs`만 실행해도 된다(포트 8085).

## 결과 읽기

- 케이스마다 `PASS|FAIL | 이름 | expect ... got ...`를 한 줄씩 출력하고, 마지막에 `TOTAL / PASS / FAIL / MISSING`을 출력한다.
- 실패가 1건이라도 있거나 T-01~T-82 중 빠진 번호가 있으면 종료 코드 1, 모두 통과하면 0.
- 다른 규칙 파일을 시험하려면 환경 변수 `RULES=경로`.

## 메모

- T-78(미공유 멤버가 남의 바쁨·제목 읽기)은 DQ-34 결정 전 기본 (가)=허용으로 쓰여 있다. (나)로 정해지면 `canReadShared`와 이 테스트 기대값을 함께 바꾼다.
- 규칙 테스트는 에뮬레이터에서 94/94 통과했다(ce390b1 기준).

## 서버 함수 (`app/functions`, TypeScript)

- 서버 코드는 `app/functions` 한 곳뿐이다. `firebase.json`의 functions source가 `../app/functions`이고, 배포 전에 `npm run build`(tsc → `lib/`)가 돈다.
- 타입 검사: `cd app/functions && node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`
- 테스트(에뮬레이터 필요, 기존 v2 규칙 테스트 `test/rules.test.ts`가 8080 포트를 쓴다): 이 폴더에서
  `node node_modules/firebase-tools/lib/bin/firebase.js emulators:exec --only firestore --project demo-ilmoa --config ../app/firebase.json "cd ../app/functions && node node_modules/vitest/vitest.mjs run"`

## Android 빌드 주의

- `@capacitor-firebase/authentication`이 `com.google.android.libraries.identity.googleid:googleid:1.1.0`을 끌어온다. 처음 한 번은 `--offline` 없이 `./gradlew testDebugUnitTest assembleDebug`로 받아 두어야 하고, 캐시가 생긴 뒤에는 `--offline`으로 돌려도 된다.
- 새 워크트리에서는 gitignore된 `app/web/android/capacitor-cordova-android-plugins`를 main 워크트리에서 복사해 와야 gradle이 `cordova.variables.gradle`을 찾는다.
