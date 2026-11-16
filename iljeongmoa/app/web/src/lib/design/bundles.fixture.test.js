import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildBundleCases } from './fixtures/generateBundles.mjs';
import { readZip } from './zip.js';
import { readSharePackage } from './bundle.js';
import { fakeVerify } from './testKit.js';

const path = new URL('./fixtures/bundles.json', import.meta.url);
// 웹과 Android가 같은 바이트로 같은 판정을 내는지(Kotlin DesignPackageRulesTest가 같은 파일을 읽는다).
describe('꾸러미 교차 고정본', async () => {
  const built = await buildBundleCases();
  if (process.env.WRITE_FIXTURES || !existsSync(path)) writeFileSync(path, JSON.stringify(built, null, 1) + '\n');
  const fixture = JSON.parse(readFileSync(path, 'utf8'));
  it('고정본은 현재 코드가 만드는 바이트와 같다(바뀌면 사람이 확인 후 다시 생성)', () => expect(fixture).toEqual(built));
  it.each(fixture.cases.map(c => [c.name, c]))('%s: 웹 판정', async (_, c) => {
    const bytes = new Uint8Array(Buffer.from(c.base64, 'base64'));
    if (c.expect === 'NOT_DESIGN') { expect((await readSharePackage(bytes)).reason).toBe('NOT_DESIGN'); return; }
    if (c.expect === null) {
      await expect(readZip(bytes)).resolves.toBeInstanceOf(Map);
      expect(await readSharePackage(bytes, { verify: fakeVerify })).toMatchObject({ status: 'ok', check: { ok: true }, missingAssets: 0 });
    } else await expect(readZip(bytes)).rejects.toThrow(c.expect);
  });
});
