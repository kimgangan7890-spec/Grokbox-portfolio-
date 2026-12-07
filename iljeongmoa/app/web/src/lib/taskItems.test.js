import { describe, expect, it } from "vitest";
import { createLocalStore, KEY } from "./store.js";
import { addTodo, updateTodo, checkTodo, deleteTodo, addBring, updateBring, checkBring, deleteBring } from "./taskItems.js";

const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values };
};
const clock = (value) => () => value;

describe("할 일과 준비물", () => {
  it("추가·수정·체크·삭제하고 수정 시각을 갱신한다", () => {
    let state = { events: [{ id: "e1", title: "회의", bring: [], bringDone: [] }], todos: [] };
    state = addTodo(state, "발표 자료", "2026-11-14", clock(100));
    const id = state.todos[0].id;
    expect(state.todos[0]).toMatchObject({ text: "발표 자료", due: "2026-11-14", done: false, updatedAt: 100 });
    state = updateTodo(state, id, { text: "최종 발표 자료", due: "" }, clock(200));
    expect(state.todos[0]).toMatchObject({ text: "최종 발표 자료", due: null, updatedAt: 200 });
    state = checkTodo(state, id, true, clock(300));
    expect(state.todos[0]).toMatchObject({ done: true, updatedAt: 300 });
    state = checkTodo(state, id, false, clock(400));
    expect(state.todos[0]).toMatchObject({ done: false, updatedAt: 400 });
    state = deleteTodo(state, id);
    expect(state.todos).toEqual([]);

    state = addBring(state, "e1", "노트북", clock(500));
    expect(state.events[0]).toMatchObject({ bring: ["노트북"], bringDone: [], bringUpdatedAt: { 노트북: 500 } });
    state = checkBring(state, "e1", "노트북", true, clock(600));
    expect(state.events[0]).toMatchObject({ bringDone: ["노트북"], bringUpdatedAt: { 노트북: 600 } });
    state = updateBring(state, "e1", "노트북", "충전한 노트북", clock(700));
    expect(state.events[0]).toMatchObject({ bring: ["충전한 노트북"], bringDone: ["충전한 노트북"], bringUpdatedAt: { "충전한 노트북": 700 } });
    state = checkBring(state, "e1", "충전한 노트북", false, clock(800));
    expect(state.events[0]).toMatchObject({ bringDone: [], bringUpdatedAt: { "충전한 노트북": 800 } });
    state = deleteBring(state, "e1", "충전한 노트북");
    expect(state.events[0]).toMatchObject({ bring: [], bringDone: [], bringUpdatedAt: {} });
  });

  it("기존 필드를 보존하고 새로고침처럼 새 저장소 인스턴스에서 다시 읽는다", async () => {
    const memory = storage();
    const first = createLocalStore(memory);
    let state = await first.get();
    state.events.push({ id: "e1", title: "시험", date: "2026-11-15", bring: ["신분증"], bringDone: [], source: "manual" });
    state = addTodo(state, "공부하기", null, clock(1000));
    state = addBring(state, "e1", "필기구", clock(1100));
    state = checkTodo(state, state.todos[0].id, true, clock(1200));
    state = checkBring(state, "e1", "신분증", true, clock(1300));
    expect(await first.save(state)).toBe(true);
    expect(memory.values.has(KEY)).toBe(true);
    const reloaded = await createLocalStore(memory).get();
    expect(reloaded.todos[0]).toMatchObject({ text: "공부하기", done: true, updatedAt: 1200 });
    expect(reloaded.events[0]).toMatchObject({ title: "시험", bring: ["신분증", "필기구"], bringDone: ["신분증"], bringUpdatedAt: { 신분증: 1300, 필기구: 1100 } });
    // v3(7.13): 출발 설정(buffer)은 상태에 없다.
    expect(reloaded.settings.buffer).toBeUndefined();

    let edited = updateTodo(reloaded, reloaded.todos[0].id, { text: "복습하기" }, clock(1400));
    edited = updateBring(edited, "e1", "필기구", "연필", clock(1500));
    edited = deleteBring(edited, "e1", "신분증");
    await createLocalStore(memory).save(edited);
    const afterEdit = await createLocalStore(memory).get();
    expect(afterEdit.todos[0]).toMatchObject({ text: "복습하기", done: true, updatedAt: 1400 });
    expect(afterEdit.events[0]).toMatchObject({ bring: ["연필"], bringDone: [], bringUpdatedAt: { 연필: 1500 } });

    const afterDelete = deleteTodo(afterEdit, afterEdit.todos[0].id);
    await createLocalStore(memory).save(afterDelete);
    expect((await createLocalStore(memory).get()).todos).toEqual([]);
  });

  it("준비물은 중복을 막고 일정당 8개까지만 추가한다", () => {
    let state = { events: [{ id: "e1", bring: [], bringDone: [] }], todos: [] };
    for (let index = 0; index < 9; index++) state = addBring(state, "e1", `물건${index}`, clock(index));
    state = addBring(state, "e1", "물건0", clock(99));
    expect(state.events[0].bring).toHaveLength(8);
    expect(state.events[0].bringUpdatedAt.물건0).toBe(0);
  });
});
