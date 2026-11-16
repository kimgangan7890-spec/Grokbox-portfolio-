/* STO-2: 본문/바이너리 저장 경계. localStorage에는 이 경계의 id와 색인만 둔다.
 * 어댑터: read(path) -> string|Uint8Array|null, write(path, value), rename(from, to).
 * rename은 같은 저장소 안에서 원자 교체해야 한다. 읽는 쪽은 최종 경로만 읽는다.
 */
const safeId = (id) => {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new TypeError("INVALID_FILE_ID");
  return id;
};
const copy = (v) => typeof v === "string" ? v : v.slice();

/** 웹/테스트용 휘발성 구현. 브라우저 영속 저장을 제공하지 않는다. */
export function createMemoryFileAdapter() {
  const files = new Map();
  return {
    async read(path) { return files.has(path) ? copy(files.get(path)) : null; },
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

/** 호출 순서대로 임시 쓰기→원자 교체. 실패한 쓰기는 뒤 요청을 막지 않는다. */
export function createAtomicFileStore(adapter) {
  let tail = Promise.resolve();
  return {
    read: (path) => adapter.read(path),
    writeAtomic(path, value) {
      const work = tail.then(async () => {
        await adapter.write(`${path}.tmp`, value);
        await adapter.rename(`${path}.tmp`, path);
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
      await files.writeAtomic(`${root(id)}/assets/${safeId(assetId)}`, bytes);
      return assetId;
    },
    getAsset: (id, assetId) => files.read(`${root(id)}/assets/${safeId(assetId)}`),
  };
}

/** TODO: Capacitor 내부 파일 저장·같은 볼륨 rename·실기기 중단 복구 연결. */
export function createCapacitorFileAdapter() {
  const unavailable = async () => { throw new Error("CAPACITOR_FILES_NOT_CONNECTED"); };
  return { read: unavailable, write: unavailable, rename: unavailable };
}

// TODO: Capacitor 연결 전 앱의 파일 저장 대상은 휘발성 메모리. 웹 writer는 SNAP-2에 따라 쓰지 않는다.
export const largeDataFiles = createAtomicFileStore(createMemoryFileAdapter());
