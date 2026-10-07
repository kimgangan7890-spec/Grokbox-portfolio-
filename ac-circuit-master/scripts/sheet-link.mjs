#!/usr/bin/env node
/**
 * 문제지 JSON → 앱에서 바로 열리는 링크 (docs/문제지-링크.md).
 *   node scripts/sheet-link.mjs docs/examples/판서-Q1-Q4.json
 *   node scripts/sheet-link.mjs 문제지.json --base https://내사이트.netlify.app/
 * 기본 주소는 로컬 개발 서버(http://localhost:5173/).
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const bi = args.indexOf('--base');
const base = bi >= 0 ? args[bi + 1] : 'http://localhost:5173/';
if (!file) {
  console.error('사용법: node scripts/sheet-link.mjs <문제지.json> [--base <주소>]');
  process.exit(1);
}
const sheet = JSON.parse(readFileSync(file, 'utf8'));
if (sheet.v !== 1 || !Array.isArray(sheet.problems) || sheet.problems.some((p) => typeof p.text !== 'string')) {
  console.error('형식 오류: { "v": 1, "problems": [{ "text": "…" }, …] } 꼴이어야 해요.');
  process.exit(1);
}
const hash = Buffer.from(JSON.stringify(sheet), 'utf8').toString('base64url');
console.log(`${base.replace(/#.*$/, '')}#sheet=${hash}`);
