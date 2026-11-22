import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chunkSizeProblems, runStaticChecks, checkManifest, checkMainActivity, checkBundleText, bundleGraph, appManifestPaths, checkAllManifests } from "./staticCheck.mjs";

const fixture = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "debugManifest", name);

// 제안 4: 디버그 빌드 변형 매니페스트(src/debug)도 검사한다.
describe("debug 매니페스트 검사", () => {
  it("src/debug가 있으면 검사 대상에 들어가고 없으면 main만 본다", () => {
    expect(appManifestPaths(fixture("ok")).map((m) => m.label)).toEqual(["app AndroidManifest.xml", "app debug AndroidManifest.xml"]);
    expect(appManifestPaths(fixture("nodebug")).map((m) => m.label)).toEqual(["app AndroidManifest.xml"]);
  });

  it("debug 매니페스트에만 있는 금지 권한·출발 리시버를 잡는다", async () => {
    const f = (await checkAllManifests(fixture("bad"))).join("\n");
    expect(f).toContain("app debug AndroidManifest.xml: 금지 문자열 ACCESS_FINE_LOCATION");
    expect(f).toContain("app debug AndroidManifest.xml: 허용되지 않은 실행 중 요청 권한 READ_CONTACTS");
    expect(f).toContain("출발 리시버");
    expect(f).not.toContain("app AndroidManifest.xml: ");
  });

  it("허용 권한(RECORD_AUDIO)만 있는 debug 매니페스트와 debug가 없는 경우는 통과", async () => {
    expect(await checkAllManifests(fixture("ok"))).toEqual([]);
    expect(await checkAllManifests(fixture("nodebug"))).toEqual([]);
  });

  it("작업 폴더 경로에 debug가 들어 있어도 병합 매니페스트를 오탐하지 않는다(base 기준 상대 경로만 본다)", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "my-debug-work-"));
    try {
      const bad = '<manifest><uses-permission android:name="android.permission.READ_CONTACTS" /></manifest>';
      const dir = (...p) => { const d = path.join(root, "android", "app", ...p); mkdirSync(d, { recursive: true }); return d; };
      writeFileSync(path.join(dir("src", "main"), "AndroidManifest.xml"), "<manifest></manifest>");
      // 상대 경로에 release/debug가 없는 폴더: 전체 경로에는 debug가 있어도 검사 대상이 아니다.
      writeFileSync(path.join(dir("build", "intermediates", "merged_manifests", "other"), "AndroidManifest.xml"), bad);
      expect(await checkAllManifests(root)).toEqual([]);
      // 상대 경로에 debug가 있으면 여전히 검사한다.
      writeFileSync(path.join(dir("build", "intermediates", "merged_manifests", "debug"), "AndroidManifest.xml"), bad);
      expect((await checkAllManifests(root)).join("\n")).toContain("READ_CONTACTS");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("현재 저장소의 앱 매니페스트 검사 경로에 main이 항상 들어간다", () => {
    expect(appManifestPaths(webRoot)[0].label).toBe("app AndroidManifest.xml");
  });
});

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// PRD_v3 13.6·6.12 REMOVE-1~4 정적 검사(P0-0 완료 조건).
describe("13.6 정적 검사", () => {
  it("현재 저장소는 모든 검사를 통과한다", async () => {
    const { failures, inputs } = await runStaticChecks(webRoot);
    expect(failures).toEqual([]);
    expect(inputs).toContain("src/App.jsx");
  }, 30000);

  it("번들 글자는 한글이 그대로 남아 문구 검사가 동작한다(주석은 없다)", async () => {
    const { code } = await bundleGraph(webRoot);
    expect(code).toContain("직접 입력");
    expect(code).not.toMatch(/\/\/ TODO/);
  }, 30000);

  it("v2 매니페스트의 금지 항목을 모두 잡는다", () => {
    const xml = `<manifest><uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
      <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
      <uses-permission android:name="android.permission.READ_CONTACTS" />
      <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
      <uses-permission android:name="android.permission.RECORD_AUDIO" />
      <activity><intent-filter><action android:name="android.intent.action.SEND" /><data android:mimeType="text/plain" /></intent-filter></activity>
      <receiver android:name=".departure.DepartureAlarmReceiver" android:exported="false" />
      <service android:name=".X" android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"></service></manifest>`;
    const f = checkManifest(xml, "m").join("\n");
    for (const s of ["SCHEDULE_EXACT_ALARM", "ACCESS_FINE_LOCATION", "READ_CONTACTS", "text/plain", "DepartureAlarmReceiver", "BIND_ACCESSIBILITY_SERVICE"])
      expect(f).toContain(s);
    expect(f).not.toContain("POST_NOTIFICATIONS");
    expect(f).not.toContain("RECORD_AUDIO");
    // 주석 안의 글자와 디자인 파일 SEND 필터는 문제 삼지 않는다.
    expect(checkManifest(`<manifest><!-- SCHEDULE_EXACT_ALARM --><intent-filter><action android:name="android.intent.action.SEND" />
      <data android:mimeType="application/vnd.ilmoa.design" /></intent-filter></manifest>`)).toEqual([]);
  });

  it("플러그인 등록·출발 문구를 잡고 지원 종료 안내는 허용한다", () => {
    expect(checkMainActivity("registerPlugin(com.ilmoa.app.departure.DeparturePlugin.class);")).toHaveLength(1);
    expect(checkMainActivity("registerPlugin(com.ilmoa.app.design.DesignFilesPlugin.class);")).toEqual([]);
    expect(checkBundleText('const a="지금 나가요 · 12:00 출발";')).toHaveLength(1);
    expect(checkBundleText('const a="출발 카운트다운은 더 이상 지원하지 않아요";')).toEqual([]);
    expect(checkBundleText('const a="에브리타임 시간표 읽기";')).toHaveLength(1);
  });
});

describe("빌드 청크 상한(13.1, P0-9 z1)", () => {
  const html = '<script type="module" crossorigin src="./assets/index-A.js"></script>';
  const entry = (code) => ({ name: "index-A.js", bytes: code.length, code });
  it("상한 이하이고 진입 번들이 firebase를 정적으로 안 부르면 통과(동적 import는 허용)", () => {
    const files = [
      entry('import{r}from"./web-B.js";const f=()=>import("./sdk-C.js");'),
      { name: "web-B.js", bytes: 10, code: "" },
      { name: "sdk-C.js", bytes: 10, code: 'import"./fb-firestore-D.js";' },
      { name: "fb-firestore-D.js", bytes: 480000, code: "" },
    ];
    expect(chunkSizeProblems(files, html)).toEqual([]);
  });
  it("500kB 초과 청크를 잡는다", () => {
    expect(chunkSizeProblems([entry(""), { name: "sdk-X.js", bytes: 772000, code: "" }], html).join()).toMatch(/sdk-X\.js/);
  });
  it("진입 청크가 fb-* 를 정적으로 부르면 잡는다", () => {
    const files = [
      entry('import{a}from"./web-B.js";'),
      { name: "web-B.js", bytes: 10, code: 'export*from"./fb-core-D.js";' },
      { name: "fb-core-D.js", bytes: 10, code: "" },
    ];
    expect(chunkSizeProblems(files, html).join()).toMatch(/fb-core-D\.js/);
  });
});
