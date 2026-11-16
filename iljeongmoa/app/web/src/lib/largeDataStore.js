/* STO-2: 본문/바이너리 저장 경계. localStorage에는 이 경계의 id와 색인만 둔다.
 * 어댑터: read(path, {binary?}) -> string|Uint8Array|null, exists(path), write(path, value), rename(from, to).
 * rename은 같은 저장소 안에서 원자 교체해야 한다. 읽는 쪽은 최종 경로만 읽는다.
 */
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";

const safeId = (id) => {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new TypeError("INVALID_FILE_ID");
  return id;
};
// 디자인 형식·렌더러(assets/<영숫자>.webp)와 같은 규칙.
const safeAssetId = (id) => {
  if (typeof id !== "string" || !/^[A-Za-z0-9]+$/.test(id)) throw new TypeError("INVALID_FILE_ID");
  return id;
};
const copy =(v) => typeof v === "string" ? v : v.slice();

/** 웹/테스트용 휘발성 구현. 브라우저 영속 저장을 제공하지 않는다. */
export function createMemoryFileAdapter() {
  const files = new Map();
  return {
    async read(path) { return files.has(path) ? copy(files.get(path)) : null; },
    async exists(path) { return files.has(path); },
    async write(path, value) {
      if (typeof value !== "string" && !(value instanceof Uint8Array)) throw new TypeError("INVALID_FILE_VALUE");
      files.set(path, copy(value));
    },
    async rename(from, to) {
      if (!files.has(from)) throw new Error("FILE_NOT_FOUND");
      files.set(to, files.get(from));
      files.delete(from);
    },
  };
}

export const FILE_WRITE_TIMEOUT_MS = 10000;

/** ms 안에 끝나지 않으면 TIMEOUT으로 거절한다. 원래 작업은 취소할 수 없으므로 호출부가 결과를 버린다. */
export function withTimeout(promise, ms, code = "FILE_WRITE_TIMEOUT") {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(code)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** 호출 순서대로 임시 쓰기→원자 교체. 실패·시간 초과한 쓰기는 뒤 요청을 막지 않는다(R3). */
export function createAtomicFileStore(adapter, { timeoutMs = FILE_WRITE_TIMEOUT_MS } = {}) {
  let tail = Promise.resolve();
  const generation = new Map();
  return {
    read: (path, options) => adapter.read(path, options),
    exists: (path) => adapter.exists(path),
    writeAtomic(path, value) {
      const work = tail.then(() => {
        // 중단된 .tmp는 읽거나 승격하지 않는다. 다음 쓰기에서 전체를 덮어쓴 뒤 교체한다.
        // 파일 삭제 없이 경로당 임시 파일 하나를 재사용하되, 시간 초과 뒤에는 늦게 끝난 쓰기가
        // 다음 임시 파일을 덮지 못하게 새 임시 이름으로 바꾼다. 버려진 시도는 rename하지 않는다.
        const gen = generation.get(path) ?? 0;
        const tmp = gen ? `${path}.tmp${gen}` : `${path}.tmp`;
        let abandoned = false;
        const attempt = (async () => {
          await adapter.write(tmp, value);
          if (abandoned) return;
          await adapter.rename(tmp, path);
        })();
        return withTimeout(attempt, timeoutMs).catch((error) => {
          if (error?.message === "FILE_WRITE_TIMEOUT") {
            abandoned = true;
            generation.set(path, gen + 1);
          }
          throw error;
        });
      });
      tail = work.catch(() => {});
      return work;
    },
  };
}

export function createDesignStore(files) {
  const root = (id) => `designs/${safeId(id)}`;
  return {
    async putDesign(id, body) {
      await files.writeAtomic(`${root(id)}/design.json`, JSON.stringify(body));
      return id;
    },
    async getDesign(id) {
      const raw = await files.read(`${root(id)}/design.json`);
      if (raw === null) return { status: "missing", message: "파일을 찾을 수 없음", body: null };
      try { return { status: "ok", message: null, body: JSON.parse(raw) }; }
      catch { return { status: "broken", message: "디자인을 불러오지 못했어요", body: null }; }
    },
    async putAsset(id, assetId, bytes) {
      await files.writeAtomic(`${root(id)}/assets/${safeAssetId(assetId)}.webp`, bytes);
      return assetId;
    },
    async getAsset(id, assetId) {
      const base = `${root(id)}/assets/${safeAssetId(assetId)}`;
      const found = await files.read(`${base}.webp`, { binary: true });
      // 하위 호환: 확장자 없던 옛 파일. 읽기만 하고 지우거나 옮기지 않는다.
      return found !== null ? found : files.read(base, { binary: true });
    },
  };
}

const safePath = (path) => {
  if (typeof path !== "string" || !path.split("/").every((part) =>
    /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== "..")) throw new TypeError("INVALID_FILE_PATH");
  return path;
};
// TODO(실기기 확인): 플러그인 8.x의 "없는 파일" 코드. 코드가 다를 때를 위해 메시지도 본다.
const missing = (error) => error?.code === "OS-PLUG-FILE-0008" || /does not exist|not found/i.test(error?.message ?? "");

/** Android DATA = context.filesDir. 공개 저장소 권한 없이 앱 전용 영역만 사용한다.
 * filesystem 주입으로 플러그인의 실패/중단 경로를 검증한다.
 */
export function createCapacitorFileAdapter(filesystem = Filesystem) {
  const location = (path) => ({ path: safePath(path), directory: Directory.Data });
  return {
    async read(path, { binary = false } = {}) {
      try {
        const { data } = await filesystem.readFile({ ...location(path), ...(binary ? {} : { encoding: Encoding.UTF8 }) });
        return binary ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : data;
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
    async exists(path) {
      try { await filesystem.stat(location(path)); return true; }
      catch (error) { if (missing(error)) return false; throw error; }
    },
    async write(path, value) {
      if (typeof value !== "string" && !(value instanceof Uint8Array)) throw new TypeError("INVALID_FILE_VALUE");
      let data = value;
      if (value instanceof Uint8Array) {
        const chunks = [];
        for (let i = 0; i < value.length; i += 8192) chunks.push(String.fromCharCode(...value.subarray(i, i + 8192)));
        data = btoa(chunks.join(""));
      }
      await filesystem.writeFile({ ...location(path), data, recursive: true,
        ...(typeof value === "string" ? { encoding: Encoding.UTF8 } : {}) });
    },
    async rename(from, to) {
      safePath(from); safePath(to);
      if (from.split("/").slice(0, -1).join("/") !== to.split("/").slice(0, -1).join("/"))
        throw new TypeError("RENAME_REQUIRES_SAME_DIRECTORY");
      // 최종 파일을 먼저 지우거나 copy로 대체하지 않는다. 실패하면 이전 완성본을 유지한다.
      await filesystem.rename({ from, to, directory: Directory.Data, toDirectory: Directory.Data });
    },
  };
}

export function createPlatformFileAdapter({ capacitor = Capacitor, filesystem = Filesystem } = {}) {
  return capacitor.isNativePlatform() ? createCapacitorFileAdapter(filesystem) : createMemoryFileAdapter();
}

// 웹은 메모리를 유지하며 writer가 SNAP-2에 따라 쓰기를 생략한다.
export const largeDataFiles = createAtomicFileStore(createPlatformFileAdapter());
