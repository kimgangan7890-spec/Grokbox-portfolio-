/*
 * 개발용 연결: 앱 안에서 쓰는 인메모리 모의 서버 하나와 가짜 사용자 전환.
 * 실제 계정·서버가 아니다. 앱을 다시 열면 모임이 모두 사라진다.
 * TODO(DQ-20·DQ-21): 실제 인증·서버가 준비되면 이 파일 대신 실제 backend({ call })를 넘긴다.
 *   그 전에는 출시 빌드에서 이 화면을 사용자에게 열지 않는 것을 검토해야 한다.
 */
import { createMockMeetingServer } from "./mockServer.js";
import { createMeetingClient } from "./meetingClient.js";

export const DEV_USERS = [["dev-a", "나(시험 사용자 A)"], ["dev-b", "친구(시험 사용자 B)"], ["dev-c", "친구(시험 사용자 C)"]];
const server = createMockMeetingServer();
let current = DEV_USERS[0][0];
export const devAuth = { uid: () => current, setUid: (uid) => { current = uid; } };
export const devMeetingClient = createMeetingClient({ backend: server.connect(() => devAuth.uid()) });
// Bind cleanup to its original account even when the development user selector changes.
export const devClientFor = (uid) => createMeetingClient({ backend: server.asUser(uid) });
export const runDevDeletion = (meetingId, options) => server.runDeletion(meetingId, options);
