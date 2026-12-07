#!/usr/bin/env node
/* PRD_v3 13.6·6.12(REMOVE-1~4) 정적 검사 — P0-0 L-1(진입점 분리) 확인용.
 *
 * 1) 매니페스트(앱 main·debug 변형 포함): 금지 권한 문자열 없음, 실행 중 요청 권한(위험 권한)은 RECORD_AUDIO·POST_NOTIFICATIONS뿐,
 *    text/plain SEND 필터 없음, 출발 리시버 없음, 알림 접근·접근성 서비스 선언 없음.
 *    앱 매니페스트와 capacitor.settings.gradle에 연결된 플러그인 매니페스트를 함께 본다.
 *    TODO(13.6 "릴리스 빌드 매니페스트"): 빌드 도구가 없는 환경이라 병합 매니페스트(build/intermediates)는 있으면만 본다.
 * 2) MainActivity: DeparturePlugin·ShareIntakePlugin 등록 없음.
 * 3) 앱 번들: src/main.jsx에서 닿는 모듈(esbuild 메타파일) 안에 출발·이동 시간·위치·공유 받기 모듈이 없음.
 *    주석을 뺀 번들 글자에 출발 문구가 없음(지원 종료 안내 문구만 허용), 에브리타임 버튼 없음.
 * 4) REMOVE-4: 새 입력 출처 목록(INPUT_SOURCES)에 eta 없음(기존 데이터 표시 라벨 SRC.eta는 유지).
 *
 * 사용: node scripts/staticCheck.mjs [app/web 경로]  → 실패 항목을 출력하고 실패가 있으면 종료 코드 1.
 */
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORBIDDEN_PERMISSION_STRINGS = Object.freeze([
  "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION",
  "SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM",
  "BIND_NOTIFICATION_LISTENER_SERVICE", "BIND_ACCESSIBILITY_SERVICE",
]);
/** 13.6: 실행 중 요청 권한으로 허용되는 것. POST_NOTIFICATIONS는 DQ-17 결정에 따른다. */
export const ALLOWED_RUNTIME_PERMISSIONS = Object.freeze(["RECORD_AUDIO", "POST_NOTIFICATIONS"]);
/** Android "dangerous"(실행 중 요청) 권한 목록(작성 시점 기준). */
export const DANGEROUS_PERMISSIONS = Object.freeze([
  "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "ACCESS_MEDIA_LOCATION",
  "ACTIVITY_RECOGNITION", "ANSWER_PHONE_CALLS", "BLUETOOTH_ADVERTISE", "BLUETOOTH_CONNECT", "BLUETOOTH_SCAN",
  "BODY_SENSORS", "BODY_SENSORS_BACKGROUND", "CALL_PHONE", "CAMERA", "GET_ACCOUNTS", "NEARBY_WIFI_DEVICES",
  "POST_NOTIFICATIONS", "PROCESS_OUTGOING_CALLS", "READ_CALENDAR", "READ_CALL_LOG", "READ_CONTACTS",
  "READ_EXTERNAL_STORAGE", "READ_MEDIA_AUDIO", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "READ_MEDIA_VISUAL_USER_SELECTED",
  "READ_PHONE_NUMBERS", "READ_PHONE_STATE", "READ_SMS", "RECEIVE_MMS", "RECEIVE_SMS", "RECEIVE_WAP_PUSH",
  "RECORD_AUDIO", "SEND_SMS", "USE_SIP", "UWB_RANGING", "WRITE_CALENDAR", "WRITE_CALL_LOG", "WRITE_CONTACTS",
  "WRITE_EXTERNAL_STORAGE", "ADD_VOICEMAIL",
]);
export const DEPARTURE_RECEIVERS = Object.freeze(["DepartureAlarmReceiver", "DepartureActionReceiver", "DepartureRescheduleReceiver"]);
export const FORBIDDEN_PLUGINS = Object.freeze(["DeparturePlugin", "ShareIntakePlugin"]);

/** 17장 "삭제" 대상 중 앱 번들에 들어가면 안 되는 모듈(src/ 기준). */
export const FORBIDDEN_MODULES = Object.freeze([
  "src/lib/depart.js", "src/lib/departureBridge.js", "src/lib/departurePlan.js", "src/lib/departureStages.js",
  "src/lib/departureWidget.js", "src/lib/travel.js", "src/lib/intake/shareBridge.js",
  "src/lib/meeting/planning.js", "src/lib/meeting/liveContract.js", "src/lib/meeting/liveServer.js",
  "src/lib/meeting/locationController.js", "src/components/DepartureBanner.jsx", "src/components/MeetingLivePanel.jsx",
  "src/components/ShareIntakePanel.jsx", "src/components/MeetingTab.jsx",
]);
/** 출발 문구 검사에서 허용하는 지원 종료·전환 안내(4.1·4.15·12.4). */
export const ALLOWED_DEPARTURE_PHRASES = Object.freeze([
  "출발 카운트다운은 더 이상 지원하지 않아요",
  "출발 알림·출발 위젯이 없어졌어요.",
  // DesignEditor 연결 이름표: 기존 디자인의 지원 중단 요소를 경고와 함께 보여 줄 때 쓴다(4.15).
  "\"leave.countdown\":\"출발 카운트다운\"",
]);
export const FORBIDDEN_BUNDLE_TEXT = Object.freeze(["에브리타임", "navigator.geolocation", "@capacitor/geolocation", "ShareIntake", "Departure\""]);

const attr = (tag, name) => tag.match(new RegExp(`android:${name}\\s*=\\s*"([^"]*)"`))?.[1] ?? null;
const stripXmlComments = (xml) => xml.replace(/<!--[\s\S]*?-->/g, "");

/** 매니페스트 글 하나 검사. label은 오류 메시지용. */
export function checkManifest(xml, label = "AndroidManifest.xml") {
  const out = [], body = stripXmlComments(xml);
  for (const s of FORBIDDEN_PERMISSION_STRINGS) if (body.includes(s)) out.push(`${label}: 금지 문자열 ${s}`);
  for (const tag of body.match(/<uses-permission(?:-sdk-23)?\b[^>]*>/g) ?? []) {
    const name = (attr(tag, "name") ?? "").replace(/^android\.permission\./, "");
    if (DANGEROUS_PERMISSIONS.includes(name) && !ALLOWED_RUNTIME_PERMISSIONS.includes(name)) out.push(`${label}: 허용되지 않은 실행 중 요청 권한 ${name}`);
  }
  for (const filter of body.match(/<intent-filter\b[\s\S]*?<\/intent-filter>/g) ?? []) {
    const send = /android\.intent\.action\.SEND(?:_MULTIPLE)?"/.test(filter);
    if (send && /android:mimeType\s*=\s*"text\/(?:plain|\*)"|android:mimeType\s*=\s*"\*\/\*"/.test(filter)) out.push(`${label}: text/plain SEND 필터(REMOVE-1)`);
  }
  for (const tag of body.match(/<receiver\b[^>]*>/g) ?? []) {
    const name = attr(tag, "name") ?? "";
    if (DEPARTURE_RECEIVERS.some((r) => name.endsWith(r))) out.push(`${label}: 출발 리시버 ${name}(REMOVE-3)`);
  }
  for (const tag of body.match(/<service\b[^>]*>/g) ?? []) {
    const perm = attr(tag, "permission") ?? "";
    if (/NOTIFICATION_LISTENER|ACCESSIBILITY/.test(perm)) out.push(`${label}: 알림 접근·접근성 서비스 ${attr(tag, "name")}(REMOVE-1)`);
  }
  return out;
}

export function checkMainActivity(source, label = "MainActivity.java") {
  const out = [];
  for (const p of FORBIDDEN_PLUGINS) if (new RegExp(`registerPlugin\\([^)]*\\b${p}\\b`).test(source)) out.push(`${label}: ${p} 등록(REMOVE-1·3)`);
  return out;
}

/** 번들 글자(주석 제거됨)에서 출발 문구·금지 글자를 찾는다. */
export function checkBundleText(code, label = "bundle") {
  const out = [];
  let rest = code;
  for (const p of ALLOWED_DEPARTURE_PHRASES) rest = rest.split(p).join("");
  const hits = [...rest.matchAll(/.{0,30}출발.{0,30}/g)].map((m) => m[0].trim());
  for (const h of hits) out.push(`${label}: 출발 문구 "${h}"(REMOVE-3)`);
  for (const t of FORBIDDEN_BUNDLE_TEXT) if (code.includes(t)) out.push(`${label}: 금지 글자 ${t}`);
  return out;
}

async function pluginManifests(webRoot) {
  const settings = path.join(webRoot, "android", "capacitor.settings.gradle");
  if (!existsSync(settings)) return [];
  const text = await readFile(settings, "utf8");
  const dirs = [...text.matchAll(/new File\('([^']+)'\)/g)].map((m) => path.resolve(webRoot, "android", m[1]));
  return dirs.map((d) => path.join(d, "src", "main", "AndroidManifest.xml")).filter(existsSync);
}

async function mergedManifests(webRoot) {
  const base = path.join(webRoot, "android", "app", "build", "intermediates", "merged_manifests");
  if (!existsSync(base)) return [];
  const found = [];
  const walk = async (dir) => { for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p); else if (e.name === "AndroidManifest.xml" && /release|debug/i.test(path.relative(base, p))) found.push(p);
  } };
  await walk(base);
  return found;
}

/** esbuild로 앱 진입점에서 닿는 모듈과 주석 없는 번들 글자를 얻는다(외부 패키지는 제외). */
export async function bundleGraph(webRoot) {
  const esbuild = await import("esbuild");
  const result = await esbuild.build({
    entryPoints: [path.join(webRoot, "src", "main.jsx")], absWorkingDir: webRoot, bundle: true, write: false,
    // charset utf8: 기본(ascii)은 한글 문자열을 \uXXXX로 바꿔 문구 검사가 빠진다. minifyWhitespace: 주석을 모두 뺀다.
    metafile: true, packages: "external", format: "esm", jsx: "automatic", legalComments: "none", logLevel: "silent",
    charset: "utf8", minifyWhitespace: true,
    loader: { ".js": "jsx", ".css": "empty", ".png": "empty", ".svg": "empty", ".webp": "empty", ".json": "json" },
  });
  const inputs = Object.keys(result.metafile.inputs).map((p) => p.split(path.sep).join("/"));
  const code = result.outputFiles.map((f) => f.text).join("\n");
  return { inputs, code };
}

/** P0-9 z1(13.1): 빌드 청크 상한. 청크 하나가 이 크기(바이트, 1kB=1000)를 넘으면 안 된다. */
export const MAX_CHUNK_BYTES = 500_000;

/** files: [{name, bytes, code}] (dist/assets의 .js), indexHtml: dist/index.html 글자.
 *  1) 청크 상한 2) 첫 화면 진입 청크가 정적 import로 firebase(fb-*·sdk) 청크를 끌어오지 않음(동적 import만 허용). */
export function chunkSizeProblems(files, indexHtml, max = MAX_CHUNK_BYTES) {
  const out = [];
  for (const f of files) if (f.bytes > max) out.push(`청크 ${f.name}: ${f.bytes}B > 상한 ${max}B(13.1)`);
  const entry = indexHtml.match(/<script[^>]*type="module"[^>]*src="[^"]*?([^"/]+\.js)"/)?.[1];
  const seen = new Set(), stack = entry ? [entry] : [];
  while (stack.length) {
    const name = stack.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    if (/^(fb-|sdk-)/.test(name)) { out.push(`첫 화면 진입 번들이 ${name}을 정적으로 불러옴(13.1)`); continue; }
    const code = files.find((f) => f.name === name)?.code ?? "";
    for (const m of code.matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[^"'();]*?from\s*)?"\.\/([^"]+\.js)"/g)) stack.push(m[1]);
  }
  return out;
}

/** dist가 있으면 읽어 chunkSizeProblems로 검사. 없으면 null(빌드 전에는 건너뜀). */
export async function checkBuiltChunks(webRoot) {
  const dir = path.join(webRoot, "dist");
  if (!existsSync(path.join(dir, "index.html"))) return null;
  const files = [];
  for (const name of await readdir(path.join(dir, "assets")))
    if (name.endsWith(".js")) { const code = await readFile(path.join(dir, "assets", name), "utf8"); files.push({ name, bytes: Buffer.byteLength(code), code }); }
  return chunkSizeProblems(files, await readFile(path.join(dir, "index.html"), "utf8"));
}

/** 앱 매니페스트(main)와 debug 변형 매니페스트(src/debug, 있으면). 디버그 빌드에만 권한을 얹는 우회를 막는다. */
export function appManifestPaths(webRoot) {
  const src = path.join(webRoot, "android", "app", "src");
  const found = [{ file: path.join(src, "main", "AndroidManifest.xml"), label: "app AndroidManifest.xml" }];
  const debug = path.join(src, "debug", "AndroidManifest.xml");
  if (existsSync(debug)) found.push({ file: debug, label: "app debug AndroidManifest.xml" });
  return found;
}

/** 매니페스트만 검사: 앱(main·debug), 연결된 플러그인, 병합 결과(release·debug, 있으면). */
export async function checkAllManifests(webRoot) {
  const failures = [];
  for (const { file, label } of appManifestPaths(webRoot)) failures.push(...checkManifest(await readFile(file, "utf8"), label));
  for (const p of [...await pluginManifests(webRoot), ...await mergedManifests(webRoot)])
    failures.push(...checkManifest(await readFile(p, "utf8"), path.relative(webRoot, p)));
  return failures;
}

export async function runStaticChecks(webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")) {
  const failures = [...await checkAllManifests(webRoot)];
  const main = path.join(webRoot, "android", "app", "src", "main", "java", "com", "ilmoa", "app", "MainActivity.java");
  failures.push(...checkMainActivity(await readFile(main, "utf8")));

  const { inputs, code } = await bundleGraph(webRoot);
  for (const m of FORBIDDEN_MODULES) if (inputs.includes(m)) failures.push(`번들: 금지 모듈 ${m}`);
  for (const m of inputs) if (/(^|\/)(departure|location|geolocation)[^/]*\.(js|jsx)$/i.test(m)) failures.push(`번들: 출발·위치 모듈 ${m}`);
  failures.push(...checkBundleText(code));

  const addTab = await readFile(path.join(webRoot, "src", "components", "AddTab.jsx"), "utf8");
  if (addTab.includes("에브리타임 시간표 읽기")) failures.push("AddTab.jsx: 에브리타임 시간표 읽기 버튼(REMOVE-4)");
  // 동적 import는 한글 경로에서 vite-node가 못 읽어 소스 글자로 본다.
  const timeSrc = await readFile(path.join(webRoot, "src", "lib", "time.js"), "utf8");
  const sources = timeSrc.match(/export const INPUT_SOURCES\s*=\s*Object\.freeze\(\[([^\]]*)\]\)/)?.[1];
  if (sources === undefined) failures.push("time.js: 새 입력 출처 목록(INPUT_SOURCES)을 찾지 못함(REMOVE-4)");
  else if (/["']eta["']/.test(sources)) failures.push("time.js: 새 입력 출처 목록에 eta(REMOVE-4)");
  const built = await checkBuiltChunks(webRoot);
  if (built) failures.push(...built);
  return { failures, inputs, chunksChecked: built !== null };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
  const { failures, inputs, chunksChecked } = await runStaticChecks(root);
  console.log(`13.6 정적 검사: 번들 모듈 ${inputs.length}개 확인, 빌드 청크 ${chunksChecked ? "확인" : "dist 없음 → 건너뜀"}`);
  for (const f of failures) console.log(`실패 ${f}`);
  console.log(failures.length ? `실패 ${failures.length}건` : "통과");
  process.exitCode = failures.length ? 1 : 0;
}
