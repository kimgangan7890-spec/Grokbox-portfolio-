// 틈 PRD_v3 8.5 규칙 테스트 T-01~T-82 (+ T-82 추가 2건) + P0-7 삭제 규칙 T-83~T-88([제안] 번호). 기준: PRD_v3.md 8.2 · test_1a43e4f.mjs(GPT 83건 검증본).
// 실행: firebase/README.md 참고. 에뮬레이터 127.0.0.1:8085, projectId demo-teum.
// 실패가 하나라도 있거나 T-01~T-82 중 빠진 번호가 있으면 종료 코드 1(상한은 아래 length 값).
// TODO(DQ-35): 실제 프로젝트 ID가 정해져도 이 테스트는 demo-teum 에뮬레이터만 쓴다.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp, collection, getDocs } from 'firebase/firestore';
import fs from 'node:fs';
import { projectShare, toFreeBusyDoc, toTitlesDoc } from '../../app/web/src/lib/share/projection.js';
import { addDays, day0, ymd } from '../../app/web/src/lib/time.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES = process.env.RULES || path.join(HERE, '..', 'firestore.rules');

// 접속 주소는 FIRESTORE_EMULATOR_HOST(host:port)에서, 없으면 127.0.0.1:8085 (dumpAllDocs와 같은 방식).
const EMU_ADDR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085';
const EMU_AT = EMU_ADDR.lastIndexOf(':');
const EMU_HOST = EMU_ADDR.slice(0, EMU_AT);
const EMU_PORT = Number(EMU_ADDR.slice(EMU_AT + 1));

const env = await initializeTestEnvironment({
  projectId: 'demo-teum',
  firestore: { rules: fs.readFileSync(RULES, 'utf8'), host: EMU_HOST, port: EMU_PORT },
});

const T = (ms) => Timestamp.fromMillis(ms);
const DAY = 864e5;
const start = Date.UTC(2026, 11, 6, 5, 0);
const end = start + 90 * 60000;
const INIT = (vis = 'busy') => ({ state: 'off', visibility: vis, generation: 0, publishedAt: null }); // createRoom·joinRoom 초기값(7.6)

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    // r1: 활성 방. maxMembers·upcomingMeetupCount는 createRoom이 쓰는 초기값(T-80)
    await setDoc(doc(d, 'rooms/r1'), { name: '독서모임', ownerUid: 'owner', status: 'active', defaultVisibility: 'busy', timezone: 'Asia/Seoul', memberCount: 5, sharingCount: 1, maxMembers: 30, upcomingMeetupCount: 1 });
    await setDoc(doc(d, 'rooms/r1/members/owner'), { uid: 'owner', role: 'owner', displayName: '준호', sharing: INIT() });
    await setDoc(doc(d, 'rooms/r1/members/m1'), { uid: 'm1', role: 'member', displayName: '수연', sharing: INIT() });
    await setDoc(doc(d, 'rooms/r1/members/m3'), { uid: 'm3', role: 'member', displayName: '신규', sharing: INIT() }); // joinRoom 직후
    await setDoc(doc(d, 'rooms/r1/members/m4'), { uid: 'm4', role: 'member', displayName: '옛문서' }); // sharing 없는 옛 문서(M1)
    await setDoc(doc(d, 'rooms/r1/members/m2'), { uid: 'm2', role: 'member', displayName: '민지', sharing: { state: 'on', visibility: 'busy', generation: 3, publishedAt: T(Date.now()) } });
    await setDoc(doc(d, 'rooms/r1/freeBusy/m2'), { uid: 'm2', generation: 3, coverageFrom: 29386080, coverageTo: 29426400, blocks: '29386620-29386740', publishedAt: T(Date.now()) });
    await setDoc(doc(d, 'rooms/r1/meetups/mt1'), { title: '12월 모임', startAt: T(start), endAt: T(end), status: 'confirmed', version: 1, createdBy: 'owner', createdAt: T(Date.now()), updatedAt: T(Date.now()), updatedBy: 'owner', cancelledAt: null, expiresAt: T(end + 90 * DAY), targetUids: [], basis: { sharedCount: 1, memberCount: 5 } });
    await setDoc(doc(d, 'rooms/r1/meetups/mt2'), { title: '취소된 모임', startAt: T(start), endAt: T(end), status: 'cancelled', version: 2, createdBy: 'owner', createdAt: T(Date.now()), updatedAt: T(Date.now()), updatedBy: 'owner', cancelledAt: T(Date.now()), expiresAt: T(end + 90 * DAY), targetUids: [], basis: { sharedCount: 1, memberCount: 5 } });
    // mt3: 일반 멤버 m1이 만든 약속(T-33~T-36용)
    await setDoc(doc(d, 'rooms/r1/meetups/mt3'), { title: '수연 모임', startAt: T(start), endAt: T(end), status: 'confirmed', version: 1, createdBy: 'm1', createdAt: T(Date.now()), updatedAt: T(Date.now()), updatedBy: 'm1', cancelledAt: null, expiresAt: T(end + 90 * DAY), targetUids: [], basis: { sharedCount: 1, memberCount: 5 } });
    // mt4: 작성자가 탈퇴해 createdBy가 "deleted"가 된 약속(T-86)
    await setDoc(doc(d, 'rooms/r1/meetups/mt4'), { title: '탈퇴자 모임', startAt: T(start), endAt: T(end), status: 'confirmed', version: 1, createdBy: 'deleted', createdAt: T(Date.now()), updatedAt: T(Date.now()), updatedBy: 'deleted', cancelledAt: null, expiresAt: T(end + 90 * DAY), targetUids: [], basis: { sharedCount: 1, memberCount: 5 } });
    // r2: 다른 방(T-07). m1은 멤버가 아니다.
    await setDoc(doc(d, 'rooms/r2'), { name: '다른방', ownerUid: 'o2', status: 'active', defaultVisibility: 'busy', timezone: 'Asia/Seoul', memberCount: 1, sharingCount: 0, maxMembers: 30, upcomingMeetupCount: 0 });
    await setDoc(doc(d, 'rooms/r2/members/o2'), { uid: 'o2', role: 'owner', displayName: '타인', sharing: INIT() });
    // rc: 닫힌 방(T-25·T-26). mc = 공유 중(세대 1, freeBusy 없음), mo = 공유 꺼짐 + 남은 freeBusy
    await setDoc(doc(d, 'rooms/rc'), { name: '닫힌방', ownerUid: 'oc', status: 'closed', defaultVisibility: 'busy', timezone: 'Asia/Seoul', memberCount: 3, sharingCount: 0, maxMembers: 30, upcomingMeetupCount: 0 });
    await setDoc(doc(d, 'rooms/rc/members/oc'), { uid: 'oc', role: 'owner', displayName: '방장', sharing: INIT() });
    await setDoc(doc(d, 'rooms/rc/members/mc'), { uid: 'mc', role: 'member', displayName: '닫힘멤버', sharing: { state: 'on', visibility: 'busy', generation: 1, publishedAt: T(Date.now()) } });
    await setDoc(doc(d, 'rooms/rc/members/mo'), { uid: 'mo', role: 'member', displayName: '꺼진멤버', sharing: INIT() });
    await setDoc(doc(d, 'rooms/rc/freeBusy/mo'), { uid: 'mo', generation: 0, coverageFrom: 29386080, coverageTo: 29426400, blocks: '', publishedAt: T(Date.now()) });
    // 사용자 문서·usage
    await setDoc(doc(d, 'users/m1'), { displayName: '수연', createdAt: T(0), schemaRev: 3 });
    await setDoc(doc(d, 'users/m1/usage/assistant_parse__2026-11-20'), { count: 1 });
    await setDoc(doc(d, 'users/m1/usageRequests/q1'), { x: 1 });
    await setDoc(doc(d, 'users/m1/roomIndex/r1'), { roomId: 'r1', name: '독서모임', role: 'member' });
    await setDoc(doc(d, 'accountDeletions/m1'), { status: 'running', step: 1 });
    // 메모(T-46·T-47)
    await setDoc(doc(d, 'rooms/r1/meetups/mt1/notes/m1'), { uid: 'm1', text: '18:10쯤', etaText: '18:10', updatedAt: T(Date.now()), expiresAt: T(end + 12 * 3600e3) });
    // 서버 전용 문서
    await setDoc(doc(d, 'invites/abc'), { roomId: 'r1' });
    await setDoc(doc(d, 'rooms/r1/bans/zz'), { at: 1 });
    await setDoc(doc(d, 'rateLimits/k1'), { n: 1 });
    await setDoc(doc(d, 'foo/bar'), { a: 1 });
  });
}

const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
const admin = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));

const results = [];
async function t(name, expect, fn) {
  await seed();
  let ok;
  let err = '';
  try { await fn(); ok = true; } catch (e) { ok = false; err = `${e.code || ''} ${(e.message || '').split('\n')[0].slice(0, 160)}`; }
  const got = ok ? 'ALLOW' : 'DENY';
  results.push({ name, expect, got, pass: got === expect, err });
}

const meetupBase = (uid, extra = {}) => ({ title: '점심', startAt: T(start), endAt: T(end), status: 'confirmed', version: 1, createdBy: uid, updatedBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), cancelledAt: null, expiresAt: T(end + 90 * DAY), targetUids: [], basis: { sharedCount: 1, memberCount: 5 }, ...extra });
const meetupEdit = (uid, version, extra = {}) => ({ version, updatedBy: uid, updatedAt: serverTimestamp(), ...extra });
const sharingOn = (gen, vis = 'busy') => ({ sharing: { state: 'on', visibility: vis, generation: gen, publishedAt: serverTimestamp() } });
const sharingOff = (gen, vis = 'busy') => ({ sharing: { state: 'off', visibility: vis, generation: gen, publishedAt: null } });
const fb = (uid, gen, extra = {}) => ({ uid, generation: gen, coverageFrom: 29386080, coverageTo: 29426400, blocks: '29386620-29386740,29388060-29388150', publishedAt: serverTimestamp(), ...extra });
const ttl = (uid, gen, items = [{ s: 29386620, e: 29386740, title: '재즈' }]) => ({ uid, generation: gen, items, publishedAt: serverTimestamp() });
const note = (uid, extra = {}) => ({ uid, text: '18:10쯤', etaText: '18:10', updatedAt: serverTimestamp(), expiresAt: T(end + 12 * 3600e3), ...extra });
const nBlocks = (n) => Array.from({ length: n }, () => '29386620-29386740').join(',');

// 공유 시작·갱신 배치: 멤버 sharing 세대 gen + freeBusy(같은 세대) [+ titles(같은 세대)]
async function shareBatch(uid, gen, fbExtra = {}, opts = {}) {
  const d = db(uid);
  const b = writeBatch(d);
  b.update(doc(d, `rooms/r1/members/${uid}`), sharingOn(gen, opts.vis));
  b.set(doc(d, `rooms/r1/freeBusy/${uid}`), fb(uid, gen, fbExtra));
  if (opts.titles) b.set(doc(d, `rooms/r1/titles/${uid}`), opts.titlesDoc || ttl(uid, gen));
  await b.commit();
}
// 공유 중지 배치
async function stopBatch(uid, gen, { delFb = true, delTitles = false } = {}) {
  const d = db(uid);
  const b = writeBatch(d);
  b.update(doc(d, `rooms/r1/members/${uid}`), sharingOff(gen));
  if (delFb) b.delete(doc(d, `rooms/r1/freeBusy/${uid}`));
  if (delTitles) b.delete(doc(d, `rooms/r1/titles/${uid}`));
  await b.commit();
}
const seedTitles = (gen) => admin((d) => setDoc(doc(d, 'rooms/r1/titles/m2'), { uid: 'm2', generation: gen, items: [{ s: 1, e: 2, title: 'x' }], publishedAt: T(Date.now()) }));

try {
  // ===== 읽기·멤버십 =====
  await t('T-01 비로그인 rooms/r1 읽기', 'DENY', () => getDoc(doc(db(null), 'rooms/r1')));
  await t('T-02 멤버 아님 rooms/r1 읽기', 'DENY', () => getDoc(doc(db('x'), 'rooms/r1')));
  await t('T-03 멤버 rooms/r1 읽기', 'ALLOW', () => getDoc(doc(db('m1'), 'rooms/r1')));
  await t('T-04 멤버 아님 freeBusy/m2 읽기', 'DENY', () => getDoc(doc(db('x'), 'rooms/r1/freeBusy/m2')));
  await t('T-05 멤버 freeBusy/m2 읽기', 'ALLOW', () => getDoc(doc(db('m1'), 'rooms/r1/freeBusy/m2')));
  await t('T-06 멤버 members 목록 쿼리', 'ALLOW', () => getDocs(collection(db('m1'), 'rooms/r1/members')));
  await t('T-07 다른 방 rooms/r2/members 목록', 'DENY', () => getDocs(collection(db('m1'), 'rooms/r2/members')));
  await t('T-08 로그인 rooms/new 생성', 'DENY', () => setDoc(doc(db('m1'), 'rooms/new'), { name: '새방', ownerUid: 'm1', status: 'active' }));
  await t('T-09 스스로 참여(members/{나} 생성)', 'DENY', () => setDoc(doc(db('x'), 'rooms/r1/members/x'), { uid: 'x', role: 'member', displayName: '엑스', sharing: INIT() }));
  await t('T-10 자기 role을 owner로', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/members/m1'), { role: 'owner' }));

  // ===== 공유 시작·세대 =====
  await t('T-11a 멤버 on + 세대 +1 + 같은 배치 freeBusy 같은 세대', 'ALLOW', () => shareBatch('m1', 1));
  await t('T-11b freeBusy 없이 멤버 문서만 on', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/members/m1'), sharingOn(1)));
  await t('T-12a 자기 sharing 세대 같게(m2 3→3)', 'DENY', () => shareBatch('m2', 3));
  await t('T-12b 자기 sharing 세대 감소(m2 3→2)', 'DENY', () => shareBatch('m2', 2));
  await t('T-13 남의 멤버 문서 sharing 변경', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/members/m2'), sharingOn(4)));
  await t('T-14 공유 시작 배치(멤버 on + freeBusy + titles, 세대 일치)', 'ALLOW', () => shareBatch('m1', 1, {}, { titles: true }));
  await t('T-15 sharing off 상태에서 freeBusy 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/freeBusy/m1'), fb('m1', 0)));
  await t('T-16 freeBusy 세대가 멤버 세대와 다름(배치)', 'DENY', () => shareBatch('m1', 1, { generation: 2 }));
  await t('T-17 남의 uid 경로 freeBusy 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/freeBusy/m2'), fb('m2', 3)));
  await t('T-18 freeBusy에 title 키 추가(세대 +1 배치)', 'DENY', () => shareBatch('m2', 4, { title: 'x' }));
  await t('T-19 (T-74로 대체) blocks 501구간', 'DENY', () => shareBatch('m2', 4, { blocks: nBlocks(501) }));
  await t('T-20 freeBusy coverageTo - coverageFrom 상한 초과', 'DENY', () => shareBatch('m2', 4, { coverageTo: 29386080 + 90721 }));
  await t('T-21 freeBusy publishedAt을 과거 시각으로', 'DENY', () => shareBatch('m2', 4, { publishedAt: T(0) }));
  await t('T-22a 자기 freeBusy 삭제(공유 꺼진 상태의 남은 문서)', 'ALLOW', async () => {
    await admin((d) => setDoc(doc(d, 'rooms/r1/freeBusy/m1'), { uid: 'm1', generation: 0, coverageFrom: 29386080, coverageTo: 29426400, blocks: '', publishedAt: T(Date.now()) }));
    await deleteDoc(doc(db('m1'), 'rooms/r1/freeBusy/m1'));
  });
  await t('T-22b 자기 freeBusy 삭제(공유 중지 배치)', 'ALLOW', () => stopBatch('m2', 4));
  await t('T-23 titles items 0개로 쓰기', 'DENY', () => shareBatch('m1', 1, {}, { titles: true, titlesDoc: ttl('m1', 1, []) }));
  await t('T-24 titles items 201개', 'DENY', () => shareBatch('m1', 1, {}, { titles: true, titlesDoc: ttl('m1', 1, Array.from({ length: 201 }, (_, i) => ({ s: i, e: i + 1, title: 'x' }))) }));
  await t('T-25 닫힌 방에 freeBusy 쓰기', 'DENY', () => setDoc(doc(db('mc'), 'rooms/rc/freeBusy/mc'), fb('mc', 1)));
  await t('T-26 닫힌 방에서 자기 freeBusy 삭제', 'ALLOW', () => deleteDoc(doc(db('mo'), 'rooms/rc/freeBusy/mo')));

  // ===== 약속 =====
  await t('T-27 약속 생성(정상)', 'ALLOW', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1')));
  await t('T-28 약속 생성, createdBy가 남', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { createdBy: 'owner' })));
  await t('T-29 약속 생성, endAt <= startAt', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { endAt: T(start), expiresAt: T(start + 90 * DAY) })));
  await t('T-30 약속 생성, 길이 25시간', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { endAt: T(start + 25 * 3600e3), expiresAt: T(start + 25 * 3600e3 + 90 * DAY) })));
  await t('T-31 약속 생성, lat 키 포함', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { lat: 37.5 })));
  await t('T-32 약속 생성, version 2', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { version: 2 })));
  await t('T-33 작성자 약속 변경 version +1', 'ALLOW', () => updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 2, { title: '수정' })));
  await t('T-34 작성자 약속 변경 version 그대로', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 1, { title: '수정' })));
  await t('T-35 방장(작성자 아님) 약속 변경', 'ALLOW', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt3'), meetupEdit('owner', 2, { title: '수정' })));
  await t('T-36 일반 멤버(작성자 아님) 약속 변경', 'DENY', () => updateDoc(doc(db('m3'), 'rooms/r1/meetups/mt3'), meetupEdit('m3', 2, { title: '수정' })));
  await t('T-37 작성자 취소된 약속 다시 confirmed', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt2'), meetupEdit('owner', 3, { status: 'confirmed', cancelledAt: null })));
  await t('T-38 작성자 약속 createdBy 변경', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt1'), meetupEdit('owner', 2, { createdBy: 'm1' })));
  await t('T-39 멤버 약속 삭제', 'DENY', () => deleteDoc(doc(db('owner'), 'rooms/r1/meetups/mt1')));

  // ===== 메모 =====
  await t('T-40 자기 메모 생성(정상)', 'ALLOW', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3')));
  await t('T-41 남의 uid 메모 생성', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m2'), note('m2')));
  await t('T-42 메모 61자', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3', { text: '가'.repeat(61) })));
  await t('T-43 메모 etaText "25:00"', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3', { etaText: '25:00' })));
  await t('T-44 메모 expiresAt이 약속 끝+12시간과 다름', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3', { expiresAt: T(end + 1000) })));
  await t('T-45 취소된 약속에 메모', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt2/notes/m3'), note('m3')));
  await t('T-46 방장 남의 메모 삭제', 'ALLOW', () => deleteDoc(doc(db('owner'), 'rooms/r1/meetups/mt1/notes/m1')));
  await t('T-47 멤버 남의 메모 삭제', 'DENY', () => deleteDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m1')));

  // ===== 서버 전용·사용자·방 =====
  await t('T-48 로그인 invites/* 읽기', 'DENY', () => getDoc(doc(db('m1'), 'invites/abc')));
  await t('T-49 멤버 rooms/r1/bans/* 읽기', 'DENY', () => getDoc(doc(db('m1'), 'rooms/r1/bans/zz')));
  await t('T-50 본인 users/{나}/usage/* 읽기', 'ALLOW', () => getDoc(doc(db('m1'), 'users/m1/usage/assistant_parse__2026-11-20')));
  await t('T-51 본인 users/{나}/usage/* 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'users/m1/usage/assistant_parse__2026-11-20'), { count: 0 }));
  await t('T-52 본인 users/{나}/usageRequests/* 읽기', 'DENY', () => getDoc(doc(db('m1'), 'users/m1/usageRequests/q1')));
  await t('T-53a 본인 users/{나} 생성에 plan 포함', 'DENY', () => setDoc(doc(db('x'), 'users/x'), { displayName: '엑스', createdAt: serverTimestamp(), schemaRev: 3, plan: 'pro' }));
  await t('T-53b (대조) plan 없는 users/{나} 생성', 'ALLOW', () => setDoc(doc(db('x'), 'users/x'), { displayName: '엑스', createdAt: serverTimestamp(), schemaRev: 3 }));
  await t('T-54 본인 users/{나}/events/* 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'users/m1/events/e1'), { title: 'x' }));
  await t('T-55 본인 users/{나}/roomIndex/* 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'users/m1/roomIndex/r1'), { name: 'x' }));
  await t('T-56 방장 방 이름 직접 변경(renameRoom 함수만)', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1'), { name: '새이름', updatedAt: serverTimestamp() }));
  await t('T-57 멤버 방 이름 변경', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1'), { name: '새이름', updatedAt: serverTimestamp() }));
  await t('T-58 방장 방 ownerUid 직접 변경', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1'), { ownerUid: 'm1', updatedAt: serverTimestamp() }));
  await t('T-59 내보내진 사람(멤버 문서 삭제 후) 방 읽기', 'DENY', async () => {
    await admin((d) => deleteDoc(doc(d, 'rooms/r1/members/m1')));
    await getDoc(doc(db('m1'), 'rooms/r1'));
  });
  await t('T-60 정의되지 않은 경로 foo/bar 읽기', 'DENY', () => getDoc(doc(db('m1'), 'foo/bar')));

  // ===== v3.1 추가분 =====
  await t('T-61 방금 참여한 멤버(초기값) 첫 공유 시작 배치', 'ALLOW', () => shareBatch('m3', 1));
  await t('T-62 공유 중 멤버(세대 3) freeBusy만 세대 3으로 다시 쓰기', 'DENY', () => setDoc(doc(db('m2'), 'rooms/r1/freeBusy/m2'), fb('m2', 3)));
  await t('T-63 users/{나}.displayName 직접 변경', 'DENY', () => updateDoc(doc(db('m1'), 'users/m1'), { displayName: '준호' }));
  await t('T-64 sharing에 coverageFrom 키 포함', 'DENY', async () => {
    const d = db('m2');
    const b = writeBatch(d);
    b.update(doc(d, 'rooms/r1/members/m2'), { sharing: { state: 'on', visibility: 'busy', generation: 4, publishedAt: serverTimestamp(), coverageFrom: 1 } });
    b.set(doc(d, 'rooms/r1/freeBusy/m2'), fb('m2', 4));
    await b.commit();
  });
  await t('T-65 약속 생성에 createdByName 포함', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { createdByName: '준호' })));
  await t('T-66 약속 생성 expiresAt = endAt + 1초', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { expiresAt: T(end + 1000) })));
  await t('T-67 약속 변경으로 expiresAt만 endAt + 1초', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt1'), meetupEdit('owner', 2, { expiresAt: T(end + 1000) })));
  await t('T-68 약속 basis에 다른 키·5만 자 문자열', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { basis: { junk: 'x'.repeat(50000) } })));
  await t('T-69 약속 targetUids 길이 maxMembers + 1', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { targetUids: Array.from({ length: 31 }, (_, i) => 'u' + i) })));
  await t('T-70 upcomingMeetupCount == 50인 방에 약속 생성', 'DENY', async () => {
    await admin((d) => updateDoc(doc(d, 'rooms/r1'), { upcomingMeetupCount: 50 }));
    await setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1'));
  });
  await t('T-71 메모에 displayName 키 포함', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3', { displayName: '준호' })));
  // ----- P0-5 1/5 보강: 수용 기준(MEETUP-1·3, NOTE-1·2)에 대응하는 테스트가 없던 항목. 번호는 기존 번호에 문자를 붙인다. -----
  await t('T-27b 같은 ID로 약속 두 번 생성(같은 내용 setDoc 두 번) → 두 번째 거절', 'DENY', async () => {
    await setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1')); // 첫 번째는 허용되어야 한다(아래에서 확인)
    const first = await admin((d) => getDoc(doc(d, 'rooms/r1/meetups/n1')));
    if (!first.exists()) throw new Error('first create missing');
    await setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1'));
  });
  await t('T-27c 닫힌 방에 약속 생성', 'DENY', () => setDoc(doc(db('mc'), 'rooms/rc/meetups/n1'), meetupBase('mc')));
  await t('T-27d 약속 생성에 address 키 포함', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/n1'), meetupBase('m1', { address: '서울시 어딘가' })));
  await t('T-33b 두 사람이 같은 version(1→2)으로 차례로 변경 → 둘째 거절', 'DENY', async () => {
    await updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 2, { title: '수연 수정' })); // 첫째는 허용
    const cur = await admin((d) => getDoc(doc(d, 'rooms/r1/meetups/mt3')));
    if (cur.data().version !== 2) throw new Error('first update not applied');
    await updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt3'), meetupEdit('owner', 2, { title: '방장 수정' })); // 같은 version 2 → 거절
  });
  await t('T-33c 작성자가 취소(status cancelled, cancelledAt = 서버 시각, version +1)', 'ALLOW', () => updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 2, { status: 'cancelled', cancelledAt: serverTimestamp() })));
  await t('T-33d 취소인데 cancelledAt이 과거 시각', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 2, { status: 'cancelled', cancelledAt: T(0) })));
  await t('T-40b 메모에 lat 키 포함', 'DENY', () => setDoc(doc(db('m3'), 'rooms/r1/meetups/mt1/notes/m3'), note('m3', { lat: 37.5 })));
  await t('T-40c 본인 메모 수정(text 변경)', 'ALLOW', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/mt1/notes/m1'), note('m1', { text: '5분 늦어요' })));
  await t('T-40d 본인 메모 삭제', 'ALLOW', () => deleteDoc(doc(db('m1'), 'rooms/r1/meetups/mt1/notes/m1')));
  await t('T-72a freeBusy blocks에 글자 포함', 'DENY', () => shareBatch('m2', 4, { blocks: '29386620-29386740,병원 진료' }));
  await t('T-72b freeBusy blocks를 배열로', 'DENY', () => shareBatch('m2', 4, { blocks: [{ s: 110, e: 120, t: '병원 진료' }, '비밀 제목'] }));
  await t('T-73 freeBusy blocks 500구간(8,999자) 정상', 'ALLOW', () => shareBatch('m2', 4, { blocks: nBlocks(500) }));
  await t('T-74 freeBusy blocks 501구간(9,017자)', 'DENY', () => shareBatch('m2', 4, { blocks: nBlocks(501) }));
  await t('T-75 freeBusy hash "병원"(16진수 아님)', 'DENY', () => shareBatch('m2', 4, { hash: '병원진료xyz' }));
  await t('T-76 약속 변경 status confirmed 유지 + cancelledAt 임의 값', 'DENY', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt1'), meetupEdit('owner', 2, { cancelledAt: T(0) })));
  await t('T-77 공유 중 멤버 off로 바꾸되 freeBusy를 지우지 않음', 'DENY', () => stopBatch('m2', 4, { delFb: false }));
  // DQ-34 결정 전 기본 (가): 멤버면 누구나 읽는다. (나)로 정해지면 기대값을 DENY로 바꾼다.
  await t('T-78a 미공유 멤버(off) 남의 freeBusy 읽기 [DQ-34 (가)]', 'ALLOW', () => getDoc(doc(db('m1'), 'rooms/r1/freeBusy/m2')));
  await t('T-78b 미공유 멤버(off) 남의 titles 읽기 [DQ-34 (가)]', 'ALLOW', async () => {
    await seedTitles(3);
    await getDoc(doc(db('m1'), 'rooms/r1/titles/m2'));
  });
  await t('T-79a 로그인 rateLimits/* 읽기', 'DENY', () => getDoc(doc(db('m1'), 'rateLimits/k1')));
  await t('T-79b 로그인 rateLimits/* 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'rateLimits/k2'), { n: 1 }));

  // ===== 1a43e4f 재검증 메모 =====
  const newRoom = (withInit) => admin(async (d) => {
    const base = { name: '새방', ownerUid: 'owner', status: 'active', defaultVisibility: 'busy', timezone: 'Asia/Seoul', memberCount: 1, sharingCount: 0 };
    await setDoc(doc(d, 'rooms/r9'), withInit ? { ...base, maxMembers: 30, upcomingMeetupCount: 0 } : base);
    await setDoc(doc(d, 'rooms/r9/members/owner'), { uid: 'owner', role: 'owner', displayName: '준호', sharing: INIT() });
  });
  await t('T-80a createRoom 초기값 있는 새 방에서 방장 약속 생성', 'ALLOW', async () => {
    await newRoom(true);
    await setDoc(doc(db('owner'), 'rooms/r9/meetups/n1'), meetupBase('owner', { basis: { sharedCount: 0, memberCount: 1 } }));
  });
  await t('T-80b maxMembers·upcomingMeetupCount 없는 방에서 약속 생성', 'DENY', async () => {
    await newRoom(false);
    await setDoc(doc(db('owner'), 'rooms/r9/meetups/n1'), meetupBase('owner', { basis: { sharedCount: 0, memberCount: 1 } }));
  });
  await t('T-81a 공유 중 freeBusy 단독 삭제', 'DENY', () => deleteDoc(doc(db('m2'), 'rooms/r1/freeBusy/m2')));
  await t('T-81b 같은 배치에서 sharing off + freeBusy·titles 삭제', 'ALLOW', async () => {
    await seedTitles(3);
    await stopBatch('m2', 4, { delFb: true, delTitles: true });
  });

  // T-82: m2는 공유 중(세대 3). titles는 일정 공개(SHARE-2)로 존재할 수 있다.
  await t('T-82a titles/{나}만 세대 3으로 단독 갱신(titles 세대 3 존재)', 'DENY', async () => {
    await seedTitles(3);
    await setDoc(doc(db('m2'), 'rooms/r1/titles/m2'), ttl('m2', 3, [{ s: 1, e: 3, title: 'y' }]));
  });
  await t('T-82b 멤버 세대 4 + freeBusy 4 + titles 4 배치', 'ALLOW', async () => {
    await seedTitles(3);
    await shareBatch('m2', 4, {}, { vis: 'title', titles: true, titlesDoc: ttl('m2', 4, [{ s: 1, e: 3, title: 'y' }]) });
  });
  // 추가 2건(GPT 제안 1): titles 단독 쓰기는 세대가 뒤처졌거나 문서가 없어도 거절돼야 한다.
  await t('T-82c titles 세대가 뒤처짐(2) → 멤버 세대(3)로 titles만 단독 갱신', 'DENY', async () => {
    await seedTitles(2);
    await setDoc(doc(db('m2'), 'rooms/r1/titles/m2'), ttl('m2', 3, [{ s: 1, e: 3, title: 'y' }]));
  });
  await t('T-82d titles 문서 없음 → 공유 중(세대 3) titles만 단독 create', 'DENY', () =>
    setDoc(doc(db('m2'), 'rooms/r1/titles/m2'), ttl('m2', 3, [{ s: 1, e: 3, title: 'y' }])));

  // ===== P0-7 삭제 규칙(T-83~T-88): 계정 삭제·탈퇴자 약속은 서버 함수만 다룬다 =====
  await t('T-83a 본인 accountDeletions/{나} 읽기', 'DENY', () => getDoc(doc(db('m1'), 'accountDeletions/m1')));
  await t('T-83b 본인 accountDeletions/{나} 쓰기', 'DENY', () => setDoc(doc(db('m1'), 'accountDeletions/m1'), { status: 'done' }));
  await t('T-84 본인 users/{나} 삭제', 'DENY', () => deleteDoc(doc(db('m1'), 'users/m1')));
  await t('T-85 본인 users/{나}/roomIndex/* 삭제', 'DENY', () => deleteDoc(doc(db('m1'), 'users/m1/roomIndex/r1')));
  await t('T-86a createdBy "deleted" 약속을 방장이 version+1로 변경', 'ALLOW', () => updateDoc(doc(db('owner'), 'rooms/r1/meetups/mt4'), meetupEdit('owner', 2, { title: '수정' })));
  await t('T-86b createdBy "deleted" 약속을 일반 멤버가 변경', 'DENY', () => updateDoc(doc(db('m3'), 'rooms/r1/meetups/mt4'), meetupEdit('m3', 2, { title: '수정' })));
  await t('T-87 작성자가 약속 update로 targetUids 변경', 'DENY', () => updateDoc(doc(db('m1'), 'rooms/r1/meetups/mt3'), meetupEdit('m1', 2, { targetUids: ['m2'] })));
  await t('T-88 멤버가 createdBy "deleted"로 약속 생성', 'DENY', () => setDoc(doc(db('m1'), 'rooms/r1/meetups/mt-new'), meetupBase('m1', { createdBy: 'deleted' })));

  // ===== SHARE-4 [P0-3 필수] 4.5 수용 기준 1: 에뮬레이터에 실제로 공유한 뒤 서버 문서 전체 문자열 검색 =====
  // 번호(T-xx)가 없는 추가 검사다. 투영·직렬화는 웹과 같은 순수 함수(projection.js)를 쓰고, 쓰기는 클라이언트 SDK 배치로 규칙을 통과시킨다.
  const SECRETS = ['고객사 A 미팅', '병원 진료 결과 상담', '이직 면접', '치과 정기검진', '비밀 데이트', '세무사 상담', '아이 학부모 면담', '재즈 공연', '가족 모임', '필라테스'];
  const PLACES = ['강남역 3번 출구 카페', '서울대병원 본관'];
  const MEMOS = ['연봉 협상 자료 지참', '보험 서류 챙기기'];
  const mkEvents = (shared = []) => SECRETS.map((title, i) => ({
    id: `e${i}`, title, source: 'manual', date: ymd(addDays(day0(new Date()), 1 + i)), start: '14:00', end: '15:00',
    place: PLACES[i % 2], memo: MEMOS[i % 2],
    ...(shared.includes(i) ? { share: { titleByRoom: { r1: true } } } : {}),
  }));
  /** 에뮬레이터 전체 문서 JSON(규칙 우회 REST, Bearer owner). 컬렉션·하위 컬렉션을 끝까지 따라간다. */
  async function dumpAllDocs() {
    const base = `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085'}/v1/projects/demo-teum/databases/(default)/documents`;
    const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
    const out = [];
    async function walk(parent) { // parent: '' 또는 'rooms/r1'
      const ids = (await (await fetch(`${base}${parent ? '/' + parent : ''}:listCollectionIds`, { method: 'POST', headers: H, body: '{}' })).json()).collectionIds || [];
      for (const id of ids) {
        let token = '';
        do {
          const r = await (await fetch(`${base}/${parent ? parent + '/' : ''}${id}?pageSize=300&showMissing=true${token ? '&pageToken=' + token : ''}`, { headers: H })).json();
          for (const d of r.documents || []) {
            const rel = d.name.split('/documents/')[1];
            if (d.fields) out.push({ path: rel, json: JSON.stringify(d.fields) });
            await walk(rel);
          }
          token = r.nextPageToken || '';
        } while (token);
      }
    }
    await walk('');
    return out;
  }
  const grep = (docs, needle) => docs.filter((d) => d.json.includes(needle) || d.path.includes(needle)).map((d) => d.path);
  async function shareReal(uid, events, vis, gen) {
    const proj = projectShare({ events, roomId: 'r1', visibility: vis, now: new Date() });
    const d = db(uid);
    const b = writeBatch(d);
    b.update(doc(d, `rooms/r1/members/${uid}`), sharingOn(gen, vis));
    b.set(doc(d, `rooms/r1/freeBusy/${uid}`), toFreeBusyDoc(proj, { uid, generation: gen, publishedAt: serverTimestamp() }));
    const tdoc = toTitlesDoc(proj, { uid, generation: gen, publishedAt: serverTimestamp() });
    if (tdoc) b.set(doc(d, `rooms/r1/titles/${uid}`), tdoc);
    else b.delete(doc(d, `rooms/r1/titles/${uid}`));
    await b.commit();
    return proj;
  }
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const readAdmin = async (p) => { let snap; await admin(async (d) => { snap = await getDoc(doc(d, p)); }); return snap; }; // withSecurityRulesDisabled는 콜백 반환값을 돌려주지 않는다

  await t('S4-1 방 기본 바쁨만 + 비공개 일정 10개(제목·장소·메모) 공유 → 서버 전체 문서에 비공개 문자열 0건', 'ALLOW', async () => {
    await shareReal('m1', mkEvents(), 'busy', 1);
    const docs = await dumpAllDocs();
    const fbDoc = docs.find((x) => x.path === 'rooms/r1/freeBusy/m1');
    must(fbDoc, 'freeBusy가 서버에 없다');
    must(!docs.some((x) => x.path === 'rooms/r1/titles/m1'), '제목 공개가 없는데 titles가 생겼다');
    const blocks = JSON.parse(fbDoc.json).blocks.stringValue;
    must(/^[0-9,-]+$/.test(blocks) && blocks.split(',').length === 10, `blocks 형식 이상: ${blocks}`);
    for (const needle of [...SECRETS, ...PLACES, ...MEMOS, '고객사 A']) {
      const hit = grep(docs, needle);
      must(hit.length === 0, `"${needle}" 발견: ${hit.join(', ')}`);
    }
  });
  await t('S4-2 일정 10개 중 2개만 제목 공개 → titles.items 2개, 나머지 8개 제목과 장소·메모는 서버 어디에도 없다', 'ALLOW', async () => {
    const proj = await shareReal('m1', mkEvents([0, 7]), 'busy', 1);
    const docs = await dumpAllDocs();
    const titles = docs.find((x) => x.path === 'rooms/r1/titles/m1');
    must(titles, 'titles가 없다');
    must(proj.titleItems.length === 2 && JSON.parse(titles.json).items.arrayValue.values.length === 2, 'titles.items 길이가 공개 회차 수(2)와 다르다');
    for (const i of [1, 2, 3, 4, 5, 6, 8, 9]) must(grep(docs, SECRETS[i]).length === 0, `비공개 제목 "${SECRETS[i]}" 발견`);
    for (const needle of [...PLACES, ...MEMOS]) must(grep(docs, needle).length === 0, `장소·메모 "${needle}" 발견`);
    must(grep(docs, SECRETS[0]).join() === 'rooms/r1/titles/m1' && grep(docs, SECRETS[7]).join() === 'rooms/r1/titles/m1', '공개한 제목은 titles에만 있어야 한다');
  });
  await t('S4-3 공유 시작 시 멤버 sharing·freeBusy·titles 세대가 같고, 중지 배치 뒤 freeBusy·titles가 없으며 비공개 문자열이 남지 않는다(SHARE-1·3)', 'ALLOW', async () => {
    await shareReal('m1', mkEvents([0]), 'busy', 1);
    const [m, f, ti] = await Promise.all([readAdmin('rooms/r1/members/m1'), readAdmin('rooms/r1/freeBusy/m1'), readAdmin('rooms/r1/titles/m1')]);
    must(m.data().sharing.generation === 1 && f.data().generation === 1 && ti.data().generation === 1, '세 문서 세대가 같지 않다');
    must(m.data().sharing.state === 'on' && m.data().sharing.publishedAt, 'sharing on·publishedAt');
    await stopBatch('m1', 2, { delFb: true, delTitles: true });
    const [f2, ti2, m2] = await Promise.all([readAdmin('rooms/r1/freeBusy/m1'), readAdmin('rooms/r1/titles/m1'), readAdmin('rooms/r1/members/m1')]);
    must(!f2.exists() && !ti2.exists(), '중지 뒤 freeBusy·titles가 남았다');
    must(m2.data().sharing.state === 'off' && m2.data().sharing.generation === 2 && m2.data().sharing.publishedAt === null, '중지 뒤 sharing 값');
    const docs = await dumpAllDocs();
    for (const needle of [...SECRETS, ...PLACES, ...MEMOS]) must(grep(docs, needle).length === 0, `중지 뒤에도 "${needle}" 발견`);
    await shareReal('m1', mkEvents(), 'busy', 3); // 재시작: 세대는 이어서 오른다
  });
} finally {
  await env.cleanup();
}

// ===== 결과 =====
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name} | expect ${r.expect} got ${r.got}${r.err ? ' ' + r.err : ''}`);
const seen = new Set(results.map((r) => (r.name.match(/^T-(\d\d)/) || [])[1]).filter(Boolean).map(Number));
const missing = Array.from({ length: 88 }, (_, i) => i + 1).filter((n) => !seen.has(n));
const fail = results.filter((r) => !r.pass).length;
console.log(`\nTOTAL ${results.length}  PASS ${results.length - fail}  FAIL ${fail}  MISSING ${missing.length ? missing.join(',') : '-'}`);
process.exit(fail > 0 || missing.length > 0 ? 1 : 0);
