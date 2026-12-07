import { describe, it, beforeAll, afterAll } from "vitest";
import { initializeTestEnvironment, assertFails, assertSucceeds, RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setDoc, getDoc, doc, updateDoc } from "firebase/firestore";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-ilmoa-rules",
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(async () => { await env.cleanup(); });

describe("Firestore 보안 규칙", () => {
  it("비로그인은 읽기·쓰기 모두 거부", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "users/a")));
    await assertFails(setDoc(doc(db, "users/a/events/e1"), { title: "x" }));
  });
  it("본인 일정은 읽고 쓸 수 있다", async () => {
    const db = env.authenticatedContext("a").firestore();
    await assertSucceeds(setDoc(doc(db, "users/a/events/e1"), { title: "x" }));
    await assertSucceeds(getDoc(doc(db, "users/a/events/e1")));
  });
  it("타인의 문서는 읽기·쓰기 거부", async () => {
    const db = env.authenticatedContext("b").firestore();
    await assertFails(getDoc(doc(db, "users/a/events/e1")));
    await assertFails(setDoc(doc(db, "users/a/events/e2"), { title: "x" }));
  });
  it("usage는 본인이 읽기만 가능하고 쓰기는 거부", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "users/a/usage/ai_extract__2026-11"), { count: 3 }); });
    const db = env.authenticatedContext("a").firestore();
    await assertSucceeds(getDoc(doc(db, "users/a/usage/ai_extract__2026-11")));
    await assertFails(setDoc(doc(db, "users/a/usage/ai_extract__2026-11"), { count: 0 }));
    await assertFails(updateDoc(doc(db, "users/a/usage/ai_extract__2026-11"), { count: 0 }));
  });
  it("usageRequests는 클라이언트가 읽지도 쓰지도 못한다", async () => {
    const db = env.authenticatedContext("a").firestore();
    await assertFails(getDoc(doc(db, "users/a/usageRequests/req-12345678")));
    await assertFails(setDoc(doc(db, "users/a/usageRequests/req-12345678"), { refunded: true }));
  });
  it("plan·trialEndsAt은 클라이언트가 만들거나 바꾸지 못한다", async () => {
    const db = env.authenticatedContext("c").firestore();
    await assertFails(setDoc(doc(db, "users/c"), { plan: "premium" }));
    await assertSucceeds(setDoc(doc(db, "users/c"), { settings: { buffer: 10 } }));
    await assertFails(updateDoc(doc(db, "users/c"), { plan: "premium" }));
    await assertFails(updateDoc(doc(db, "users/c"), { trialEndsAt: new Date() }));
    await assertSucceeds(updateDoc(doc(db, "users/c"), { settings: { buffer: 15 } }));
  });
});
