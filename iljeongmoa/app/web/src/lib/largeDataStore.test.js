import { describe, it, expect } from "vitest";
import { createMemoryFileAdapter, createAtomicFileStore, createDesignStore, createCapacitorFileAdapter } from "./largeDataStore.js";

describe("STO-2 큰 파일 저장", () => {
  it("디자인 JSON·이미지를 파일 경계에 저장하고 참조 id만 돌려준다", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter()), designs = createDesignStore(files);
    expect(await designs.putDesign("d1", { layers: [{ type: "image", assetId: "a1" }] })).toBe("d1");
    const bytes = new Uint8Array([1, 2, 3]);
    expect(await designs.putAsset("d1", "a1", bytes)).toBe("a1");
    bytes[0] = 9;
    expect(await designs.getAsset("d1", "a1")).toEqual(new Uint8Array([1, 2, 3]));
    expect((await designs.getDesign("d1")).body.layers[0].assetId).toBe("a1");
    expect(await files.read("designs/d1/design.json")).toContain('"assetId":"a1"');
  });
  it("파일 없는 색인과 깨진 JSON은 렌더링 가능한 실패 상태", async () => {
    const files = createAtomicFileStore(createMemoryFileAdapter()), designs = createDesignStore(files);
    expect(await designs.getDesign("missing")).toMatchObject({ status: "missing", message: "파일을 찾을 수 없음", body: null });
    await files.writeAtomic("designs/broken/design.json", "{");
    expect((await designs.getDesign("broken")).status).toBe("broken");
    expect(await designs.getAsset("missing", "a1")).toBeNull();
  });
  it.each(["../escape", "a/b", "", "x.json", null])("경로를 id로 받지 않는다: %s", async (id) => {
    const designs = createDesignStore(createAtomicFileStore(createMemoryFileAdapter()));
    await expect(designs.putDesign(id, {})).rejects.toThrow("INVALID_FILE_ID");
  });
  it("임시 파일 쓰기·rename 실패 중에도 이전 완성본을 읽는다", async () => {
    const adapter = createMemoryFileAdapter();
    await adapter.write("snapshot.json", "old");
    const files = createAtomicFileStore({ ...adapter, rename: async () => {
      expect(await adapter.read("snapshot.json")).toBe("old");
      expect(await adapter.read("snapshot.json.tmp")).toBe("new");
      throw new Error("process-stopped");
    } });
    await expect(files.writeAtomic("snapshot.json", "new")).rejects.toThrow("process-stopped");
    expect(await files.read("snapshot.json")).toBe("old");
  });
  it("연속 요청의 순서를 지키고 실패 다음 쓰기는 복구한다", async () => {
    const adapter = createMemoryFileAdapter();
    let fail = true;
    const files = createAtomicFileStore({ ...adapter, async write(path, value) {
      if (fail) { fail = false; throw new Error("quota"); }
      await adapter.write(path, value);
    } });
    const first = files.writeAtomic("a", "first"), second = files.writeAtomic("a", "second");
    await expect(first).rejects.toThrow("quota");
    await second;
    expect(await files.read("a")).toBe("second");
    await Promise.all([files.writeAtomic("a", "third"), files.writeAtomic("a", "fourth")]);
    expect(await files.read("a")).toBe("fourth");
  });
  it("Capacitor 미연결은 저장 성공으로 위장하지 않는다", async () => {
    await expect(createCapacitorFileAdapter().write("a", "b")).rejects.toThrow("CAPACITOR_FILES_NOT_CONNECTED");
  });
});
