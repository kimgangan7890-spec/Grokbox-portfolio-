/*
 * `npm run test:sdk`: auth·firestore 에뮬레이터를 띄우고 SDK 배선 테스트(src/lib/server/sdk.test.js)를 돌린다.
 * 포트는 환경 변수로 바꿀 수 있다(다른 작업 폴더와 에뮬레이터 포트가 겹칠 때). 기본값은 firebase/firebase.json·config.js와 같다.
 *   TEUM_AUTH_PORT (기본 9099) · TEUM_FIRESTORE_PORT (기본 8085) · TEUM_HUB_PORT (기본 4400) · TEUM_LOGGING_PORT (기본 4500)
 * 기본값이면 firebase/firebase.json을 그대로 쓴다. 바꾸면 같은 내용에 포트만 다른 임시 설정을 만들어 쓴다.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(here, "..");
const fbDir = resolve(webDir, "../../firebase");
const port = (name, dflt) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 65535) { console.error(`${name}는 1~65535 정수여야 한다: ${raw}`); process.exit(2); }
  return n;
};
const authPort = port("TEUM_AUTH_PORT", 9099);
const firestorePort = port("TEUM_FIRESTORE_PORT", 8085);
const hubPort = port("TEUM_HUB_PORT", 4400); // firebase.json에 없으면 firebase-tools 기본값(4400)
const loggingPort = port("TEUM_LOGGING_PORT", 4500); // 같은 방식(기본 4500)

let configPath = join(fbDir, "firebase.json");
let tmp = null;
if (authPort !== 9099 || firestorePort !== 8085 || hubPort !== 4400 || loggingPort !== 4500) {
  const base = JSON.parse(readFileSync(configPath, "utf8"));
  base.firestore = { rules: join(fbDir, base.firestore.rules) }; // 임시 폴더에서도 규칙 파일을 찾도록 절대 경로
  delete base.functions; // 이 테스트는 auth·firestore만 쓴다
  base.emulators = { ...base.emulators, auth: { host: "127.0.0.1", port: authPort }, firestore: { host: "127.0.0.1", port: firestorePort } };
  delete base.emulators.functions;
  if (hubPort !== 4400) base.emulators.hub = { host: "127.0.0.1", port: hubPort };
  if (loggingPort !== 4500) base.emulators.logging = { host: "127.0.0.1", port: loggingPort };
  tmp = mkdtempSync(join(tmpdir(), "teum-sdk-"));
  configPath = join(tmp, "firebase.json");
  writeFileSync(configPath, JSON.stringify(base, null, 2));
}

const r = spawnSync(
  process.execPath,
  [
    join(fbDir, "node_modules/firebase-tools/lib/bin/firebase.js"), "emulators:exec",
    "--config", configPath, "--only", "auth,firestore", "--project", "demo-teum",
    `node node_modules/vitest/vitest.mjs run src/lib/server/sdk.test.js`,
  ],
  { cwd: webDir, stdio: "inherit", env: { ...process.env, TEUM_AUTH_PORT: String(authPort) } },
);
if (tmp) rmSync(tmp, { recursive: true, force: true });
process.exit(r.status ?? 1);
