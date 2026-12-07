import { describe, it, expect } from "vitest";
import { createMemoryStorage, createOutbox, OUTBOX_KEY } from "./outbox.js";

const make = (storage = createMemoryStorage()) => {
  let t = 1000; let n = 0;
  const box = createOutbox({ storage, now: () => (t += 10), newId: () => `req${++n}` });
  box.load("u1");
  return { box, storage };
};

describe("대기열(11.4)", () => {
  it("같은 방의 sharePublish 3건은 1건으로 합쳐진다", () => {
    const { box } = make();
    for (let i = 0; i < 3; i++) box.enqueue({ kind: "sharePublish", roomId: "r1" });
    expect(box.all()).toHaveLength(1);
    box.enqueue({ kind: "sharePublish", roomId: "r2" });
    expect(box.all()).toHaveLength(2);
  });

  it("shareStop은 같은 방의 공유 갱신을 모두 지우고, 이후 갱신은 넣지 않는다(SYNC-4)", () => {
    const { box } = make();
    box.enqueue({ kind: "sharePublish", roomId: "r1" });
    box.enqueue({ kind: "titlePublish", roomId: "r1" });
    box.enqueue({ kind: "sharePublish", roomId: "r2" });
    box.enqueue({ kind: "shareStop", roomId: "r1" });
    expect(box.forRoom("r1").map((i) => i.kind)).toEqual(["shareStop"]);
    expect(box.enqueue({ kind: "sharePublish", roomId: "r1" })).toBeNull();
    expect(box.enqueue({ kind: "titleRevoke", roomId: "r1" })).toBeNull();
    expect(box.forRoom("r2")).toHaveLength(1); // 다른 방은 그대로
  });

  it("titleRevoke는 같은 방의 titlePublish를 지운다", () => {
    const { box } = make();
    box.enqueue({ kind: "titlePublish", roomId: "r1" });
    box.enqueue({ kind: "titleRevoke", roomId: "r1" });
    expect(box.all().map((i) => i.kind)).toEqual(["titleRevoke"]);
  });

  it("실행 순서: 우선순위 1(중지·제목 거두기) → 3(갱신), 같으면 먼저 넣은 순", () => {
    const { box } = make();
    box.enqueue({ kind: "sharePublish", roomId: "rA" });
    box.enqueue({ kind: "titlePublish", roomId: "rB" });
    box.enqueue({ kind: "shareStop", roomId: "rC" });
    box.enqueue({ kind: "titleRevoke", roomId: "rD" });
    expect(box.ordered().map((i) => `${i.kind}:${i.roomId}`)).toEqual(["shareStop:rC", "titleRevoke:rD", "sharePublish:rA", "titlePublish:rB"]);
  });

  it("항목에는 종류·방·대상·requestId·생성 시각·재시도 횟수만 있고 일정 제목 같은 내용은 없다", () => {
    const { box, storage } = make();
    box.enqueue({ kind: "sharePublish", roomId: "r1" });
    const saved = JSON.parse(storage.getItem(OUTBOX_KEY));
    expect(Object.keys(saved.items[0]).sort()).toEqual(["createdAt", "kind", "requestId", "retries", "roomId", "seq", "targetId"]);
  });

  it("앱을 다시 열면 같은 사용자의 대기열을 이어받고, 다른 사용자면 비운다", () => {
    const { box, storage } = make();
    box.enqueue({ kind: "shareStop", roomId: "r1" });
    const again = createOutbox({ storage });
    again.load("u1");
    expect(again.all().map((i) => i.kind)).toEqual(["shareStop"]);
    const other = createOutbox({ storage });
    other.load("u2");
    expect(other.size()).toBe(0);
    expect(JSON.parse(storage.getItem(OUTBOX_KEY)).items).toEqual([]);
  });

  it("재시도 횟수를 올리고, 합쳐진 뒤에도 같은 requestId를 유지한다(멱등)", () => {
    const { box } = make();
    const a = box.enqueue({ kind: "sharePublish", roomId: "r1" });
    expect(box.bump(a.requestId)).toBe(1);
    expect(box.enqueue({ kind: "sharePublish", roomId: "r1" }).requestId).toBe(a.requestId);
    expect(box.bump("nope")).toBeNull();
  });

  it("약속·메모 종류의 합치기: noteDelete가 noteWrite를 지우고, meetupUpdate는 마지막 것만 남는다", () => {
    const { box } = make();
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m1" });
    box.enqueue({ kind: "noteDelete", roomId: "r1", targetId: "m1" });
    expect(box.all().map((i) => i.kind)).toEqual(["noteDelete"]);
    box.enqueue({ kind: "meetupUpdate", roomId: "r1", targetId: "m1" });
    const last = box.enqueue({ kind: "meetupUpdate", roomId: "r1", targetId: "m1" });
    expect(box.all().filter((i) => i.kind === "meetupUpdate")).toHaveLength(1);
    expect(last.kind).toBe("meetupUpdate");
  });
});

describe("대기열 본문(payload, 11.4)", () => {
  it("meetup·note 계열에만 payload를 저장하고 공유 계열에는 두지 않는다", () => {
    const { box } = make();
    const c = box.enqueue({ kind: "meetupCreate", roomId: "r1", targetId: "m1", payload: { title: "모임", startMin: 1, endMin: 2 } });
    expect(c.payload).toEqual({ title: "모임", startMin: 1, endMin: 2 });
    const s = box.enqueue({ kind: "sharePublish", roomId: "r1", payload: { title: "비공개 제목" } });
    expect("payload" in s).toBe(false);
    expect(JSON.stringify(box.all().filter((i) => i.kind === "sharePublish"))).not.toContain("비공개 제목");
    expect(box.enqueue({ kind: "titlePublish", roomId: "r1", payload: { title: "x" } }).payload).toBeUndefined();
  });
  it("payload는 저장소에 남아 다시 읽어도 같다(재시작 뒤 전송)", () => {
    const { box, storage } = make();
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m1", payload: { text: "늦어요", etaText: "18:10" } });
    const again = createOutbox({ storage });
    again.load("u1");
    expect(again.all()[0].payload).toEqual({ text: "늦어요", etaText: "18:10" });
  });
  it("lastOnly 종류는 마지막 payload만 남는다", () => {
    const { box } = make();
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m1", payload: { text: "첫 번째" } });
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m1", payload: { text: "두 번째" } });
    const all = box.all().filter((i) => i.kind === "noteWrite");
    expect(all).toHaveLength(1);
    expect(all[0].payload.text).toBe("두 번째");
  });
  it("noteDelete는 같은 약속의 noteWrite(payload 포함)를 지운다", () => {
    const { box } = make();
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m1", payload: { text: "늦어요" } });
    box.enqueue({ kind: "noteWrite", roomId: "r1", targetId: "m2", payload: { text: "다른 약속" } });
    box.enqueue({ kind: "noteDelete", roomId: "r1", targetId: "m1" });
    const left = box.all();
    expect(left.map((i) => `${i.kind}:${i.targetId}`).sort()).toEqual(["noteDelete:m1", "noteWrite:m2"]);
    expect(JSON.stringify(left)).not.toContain("늦어요");
  });
});
