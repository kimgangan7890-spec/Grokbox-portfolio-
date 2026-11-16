import { describe, it, expect, vi } from "vitest";
import { Directory, Encoding } from "@capacitor/filesystem";
import {
  createMemoryFileAdapter, createAtomicFileStore, createDesignStore, createCapacitorFileAdapter, createPlatformFileAdapter,
} from "./largeDataStore.js";
import { allowedBundlePath } from "./design/document.js";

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
  it("자산은 assets/<id>.webp로 저장되고 design 검증 함수를 통과한다", async () => {
    const adapter = createMemoryFileAdapter();
    const designs = createDesignStore(createAtomicFileStore(adapter));
    await designs.putAsset("d1", "Ab12", new Uint8Array([1]));
    expect(await adapter.exists("designs/d1/assets/Ab12.webp")).toBe(true);
    expect(await adapter.exists("designs/d1/assets/Ab12")).toBe(false);
    const rel = "designs/d1/assets/Ab12.webp".split("/").slice(2).join("/");
    expect(allowedBundlePath(rel)).toBe(true);
  });
  it.each(["a_b", "a-b", "a.b", "../x", "a/b", "", null])("렌더러 규칙 밖 assetId는 거절: %s", async (assetId) => {
    const designs = createDesignStore(createAtomicFileStore(createMemoryFileAdapter()));
    await expect(designs.putAsset("d1", assetId, new Uint8Array([1]))).rejects.toThrow("INVALID_FILE_ID");
    await expect(designs.getAsset("d1", assetId)).rejects.toThrow("INVALID_FILE_ID");
  });
  it("옛 확장자 없는 자산을 읽되 지우지 않고, .webp가 있으면 그쪽을 우선한다", async () => {
    const adapter = createMemoryFileAdapter();
    const designs = createDesignStore(createAtomicFileStore(adapter));
    await adapter.write("designs/d1/assets/old1", new Uint8Array([7]));
    expect(await designs.getAsset("d1", "old1")).toEqual(new Uint8Array([7]));
    await designs.putAsset("d1", "old1", new Uint8Array([8]));
    expect(await designs.getAsset("d1", "old1")).toEqual(new Uint8Array([8]));
    expect(await adapter.exists("designs/d1/assets/old1")).toBe(true);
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
  it("시간 초과한 쓰기는 실패로 돌려주고 다음 요청을 진행하며, 늦게 끝나도 승격하지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const adapter = createMemoryFileAdapter();
      await adapter.write("s.json", "old");
      let release;
      const writes = [];
      const files = createAtomicFileStore({ ...adapter, async write(path, value) {
        writes.push(path);
        if (value === "stuck") await new Promise((resolve) => { release = resolve; });
        await adapter.write(path, value);
      } }, { timeoutMs: 10000 });
      const stuck = files.writeAtomic("s.json", "stuck");
      const next = files.writeAtomic("s.json", "next");
      const stuckResult = expect(stuck).rejects.toThrow("FILE_WRITE_TIMEOUT");
      await vi.advanceTimersByTimeAsync(10000);
      await stuckResult;
      await next;
      expect(await files.read("s.json")).toBe("next");
      release();
      await vi.runAllTimersAsync();
      expect(await files.read("s.json")).toBe("next");
      expect(writes).toEqual(["s.json.tmp", "s.json.tmp1"]);
    } finally { vi.useRealTimers(); }
  });
});

/** @capacitor/filesystem 가짜. 없는 파일은 플러그인과 같은 코드로 거절한다. */
function fakeFilesystem() {
  const files = new Map();
  const notFound = () => Object.assign(new Error("File does not exist"), { code: "OS-PLUG-FILE-0008" });
  const key = ({ path, directory }) => `${directory}:${path}`;
  const fs = {
    files,
    readFile: vi.fn(async (o) => {
      if (!files.has(key(o))) throw notFound();
      const f = files.get(key(o));
      return { data: o.encoding ? f.data : (f.encoding ? btoa(f.data) : f.data) };
    }),
    writeFile: vi.fn(async (o) => { files.set(key(o), { data: o.data, encoding: o.encoding }); return { uri: o.path }; }),
    stat: vi.fn(async (o) => { if (!files.has(key(o))) throw notFound(); return { type: "file" }; }),
    rename: vi.fn(async ({ from, to, directory, toDirectory }) => {
      const src = key({ path: from, directory });
      if (!files.has(src)) throw notFound();
      files.set(key({ path: to, directory: toDirectory }), files.get(src));
      files.delete(src);
    }),
  };
  return fs;
}

describe("STO-2 Capacitor 파일 연결", () => {
  it("앱 전용 DATA 영역에 임시 파일로 쓰고 rename으로 교체한다", async () => {
    const fs = fakeFilesystem();
    const files = createAtomicFileStore(createCapacitorFileAdapter(fs));
    await files.writeAtomic("ilmoa.snapshot.json", '{"v":1}');
    expect(fs.writeFile).toHaveBeenCalledWith(expect.objectContaining({
      path: "ilmoa.snapshot.json.tmp", directory: Directory.Data, encoding: Encoding.UTF8, recursive: true }));
    expect(fs.rename).toHaveBeenCalledWith({ from: "ilmoa.snapshot.json.tmp", to: "ilmoa.snapshot.json",
      directory: Directory.Data, toDirectory: Directory.Data });
    expect(await files.read("ilmoa.snapshot.json")).toBe('{"v":1}');
    expect(await files.exists("ilmoa.snapshot.json")).toBe(true);
    expect(await files.exists("ilmoa.snapshot.json.tmp")).toBe(false);
    expect(await files.read("missing.json")).toBeNull();
  });
  it("디자인 이미지를 base64로 쓰고 바이트로 읽는다", async () => {
    const designs = createDesignStore(createAtomicFileStore(createCapacitorFileAdapter(fakeFilesystem())));
    const bytes = Uint8Array.from({ length: 20000 }, (_, i) => i % 256);
    await designs.putAsset("d1", "a1", bytes);
    expect(await designs.getAsset("d1", "a1")).toEqual(bytes);
    await designs.putDesign("d1", { layers: [] });
    expect((await designs.getDesign("d1")).status).toBe("ok");
  });
  it("임시 파일 쓰기 실패 시 이전 완성본을 유지하고 다음 쓰기는 성공한다", async () => {
    const fs = fakeFilesystem();
    const files = createAtomicFileStore(createCapacitorFileAdapter(fs));
    await files.writeAtomic("s.json", "old");
    fs.writeFile.mockRejectedValueOnce(new Error("ENOSPC"));
    await expect(files.writeAtomic("s.json", "new")).rejects.toThrow("ENOSPC");
    expect(await files.read("s.json")).toBe("old");
    await files.writeAtomic("s.json", "new");
    expect(await files.read("s.json")).toBe("new");
  });
  it("rename 실패 시 최종 파일을 지우지 않는다", async () => {
    const fs = fakeFilesystem();
    const files = createAtomicFileStore(createCapacitorFileAdapter(fs));
    await files.writeAtomic("s.json", "old");
    fs.rename.mockRejectedValueOnce(new Error("process-stopped"));
    await expect(files.writeAtomic("s.json", "new")).rejects.toThrow("process-stopped");
    expect(await files.read("s.json")).toBe("old");
  });
  it("읽기의 없는 파일 외 오류는 숨기지 않는다", async () => {
    const fs = fakeFilesystem();
    fs.readFile.mockRejectedValueOnce(new Error("EACCES"));
    await expect(createCapacitorFileAdapter(fs).read("s.json")).rejects.toThrow("EACCES");
  });
  it.each(["../x", "/abs", "a//b", "a/./b", ""])("허용하지 않는 경로: %s", async (path) => {
    const fs = fakeFilesystem();
    await expect(createCapacitorFileAdapter(fs).write(path, "x")).rejects.toThrow("INVALID_FILE_PATH");
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
  it("다른 폴더로의 rename은 거절한다", async () => {
    await expect(createCapacitorFileAdapter(fakeFilesystem()).rename("a/x.tmp", "b/x")).rejects.toThrow("RENAME_REQUIRES_SAME_DIRECTORY");
  });
  it("플랫폼 선택: 네이티브는 Capacitor 파일, 웹은 메모리", async () => {
    const fs = fakeFilesystem();
    await createPlatformFileAdapter({ capacitor: { isNativePlatform: () => true }, filesystem: fs }).write("a", "b");
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    const web = createPlatformFileAdapter({ capacitor: { isNativePlatform: () => false }, filesystem: fs });
    await web.write("a", "c");
    expect(await web.read("a")).toBe("c");
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
  });
});
