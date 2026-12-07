import { describe, expect, it } from 'vitest';
import fixture from './fixtures/parity.json';
import { buildParityFixture, writeParityFixture } from './fixtures/generate.mjs';
import { createRenderPlan } from './renderPlan.js';

// `npx vitest run src/lib/design/parity.test.js --mode fixtures-write` (or DESIGN_FIXTURES=write) rewrites parity.json.
// 기대값이 바뀌면 사람이 검토한 뒤에만 받아들인다(P0 사례는 축1 P1에서 바뀌지 않아야 한다).
describe.runIf(process.env.DESIGN_FIXTURES === 'write' || import.meta.env.MODE === 'fixtures-write')('fixture writer', () => {
  it('writes parity.json', async () => { await writeParityFixture(); });
});

describe('shared web / Kotlin render plan fixtures', () => {
  for (const { name, input, expected } of fixture.cases) it(name, () => {
    expect(createRenderPlan({ ...input, now: new Date(input.now) })).toEqual(expected);
  });
  it('fixture inputs match the generator (cases are only appended)', () => {
    const built = buildParityFixture();
    expect(built.cases.map(c => c.name)).toEqual(fixture.cases.map(c => c.name));
    expect(JSON.parse(JSON.stringify(built.cases.map(c => c.input)))).toEqual(fixture.cases.map(c => c.input));
  });
});
