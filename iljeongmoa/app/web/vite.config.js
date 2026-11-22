import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// P0-0(L-1): 출발 배너·출발 게시·출발 위젯·모임 실시간 연결을 앱 진입점에서 뗐다. 아래 테스트는 그 연결
// (v2 스냅샷 생성·DepartureBanner 탭 표시·departurePublisher·MeetingTab 연결)을 전제로 한 레거시 테스트로,
// PRD_v3 17장·18.4에서 짝 파일과 함께 "삭제(L-4, 사용자 확인 후 별도 커밋)"로 정해져 있다.
// 파일은 지우지 않고 실행 대상에서만 뺀다. TODO(DQ-31): L-4 삭제 커밋 때 이 목록과 파일을 함께 지운다.
export const LEGACY_EXCLUDED_TESTS = [
  "src/components/departureBanner.test.js",
  "src/components/departureStatusBanner.test.js",
  "src/lib/departureStatus.test.js",
  "src/lib/departureBridge.test.js",
  "src/lib/departureWidget.test.js",
  "src/lib/departureFixtures/parity.test.js",
  "src/lib/meeting/liveLinking.test.js",
];

export default defineConfig({
  base: "./",
  plugins: [react()],
  // P0-9 z1: firebase SDK(sdk.js, createFirebaseServer가 동적 import)를 패키지별로 나눠 500kB 경고를 없앤다.
  // 첫 화면(달력) 진입 번들에는 firebase가 정적으로 닿지 않는다(index.js의 await import("./sdk.js")).
  // 상한(청크당 500kB)은 scripts/staticCheck.mjs의 chunkSizeProblems가 dist를 보고 지킨다.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const m = id.match(/node_modules\/(?:@firebase\/|firebase\/)([\w-]+)/);
          if (!m) return undefined;
          if (m[1] === "firestore") return "fb-firestore";
          if (m[1] === "auth") return "fb-auth";
          return "fb-core";
        },
      },
    },
  },
  test: { environment: "node", include: ["src/**/*.test.js", "scripts/**/*.test.js"], exclude: ["**/node_modules/**", ...LEGACY_EXCLUDED_TESTS] },
});
