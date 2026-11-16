import { describe, expect, it } from 'vitest';
import fixture from './fixtures/parity.json';
import { createRenderPlan } from './renderPlan.js';
describe('shared web / Kotlin render plan fixtures', () => {
  for (const { name, input, expected } of fixture.cases) it(name, () => {
    expect(createRenderPlan({ ...input, now: new Date(input.now) })).toEqual(expected);
  });
});
