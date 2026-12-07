# Grokbox Portfolio · 김강한 (Kim Ganghan)

**Two apps I specified, built, tested and packaged on my own** — one turns circuit theory into something you can drag and watch; the other turns a group chat into a confirmed meetup.

I'm an electrical engineering student at Mokwon University in Daejeon, Korea. I like taking a subject I'm studying and building the tool I wish existed for it — end to end: product spec → UI → solver/backend → test suite → Android/PWA packaging.

| | Project | In one line | Stack |
|---|---|---|---|
| ⚡ | **[AC Circuit Master](ac-circuit-master/)** | Browser-native AC circuit lab: draw an RLC circuit and get live phasors, current-flow animation, waveforms and Bode plots from an in-browser solver | React 18 · TypeScript · Vite · Zustand · PWA |
| 📅 | **[틈 · Teum (iljeongmoa)](iljeongmoa/)** | Calendar + room-based shared timetable: members pool their busy time, the app finds when everyone is actually free, and confirmed meetups land on the calendar, wallpaper and widget | React 18 · Firebase (Auth · Firestore · Cloud Functions) · Capacitor Android |

---

## ⚡ AC Circuit Master — an AC circuit lab in the browser

A tablet-friendly learning simulator for AC circuits. Everything is computed on the device: there is no backend, no SPICE call, no API key required to use the simulator.

- **Draw.** Resistors, inductors, capacitors, AC and DC sources, ground and junction nodes. Click to place, drag to move, click two terminals to wire, rotate 90°, and type values in engineering notation (`4.7k`, `100n`). Pan/zoom/pinch, magnetic terminal snapping, and full undo/redo.
- **Solve.** A complex-number **modified nodal analysis (MNA)** solver written from scratch in TypeScript: single-frequency steady-state plus a frequency sweep for Bode plots. Floating nodes and singular matrices are detected and explained instead of crashing.
- **See.** A phasor diagram with rotor animation and projections onto the real axis; charge carriers flowing through components *and* along wires, reversing direction each half cycle; multi-channel `v(t)` waveforms; Bode magnitude/phase. Built-in examples: RC low-pass, series RLC resonance, RL high-pass.
- **Practice.** Deterministic problem generation (series RLC / resonance / RC / RL, chosen difficulty, 1–10 problems), step-by-step strategy hints, instant grading of typed answers in engineering notation (±2%), and a side-by-side error analysis that explains why a wrong solution differs from the right one.
- **Learn.** A concept map drawn as a circuit schematic — chapters as component blocks, prerequisites as right-angle wires with junction dots, a field guide that pairs each symbol with how the real part looks; then a formula calculator (reactance, impedance, resonance, Q, bandwidth, power), a math-review tab that links a rotating phasor to its time-domain waveform, and clickable glossary terms.
- **Optional AI.** Only free-form problems that don't fit the standard RLC template use an LLM: Gemini with the user's own key, stored in `localStorage` and sent directly from the browser — never through a server of mine.
- **Status.** Phase-1 MVP complete. Installable PWA, static build ≈75 KB gzipped.

Docs: [`USAGE.md`](ac-circuit-master/USAGE.md) (Korean walkthrough) · [`DEPLOY.md`](ac-circuit-master/DEPLOY.md) · [`docs/`](ac-circuit-master/docs/)

---

## 📅 틈 (Teum) — a room-based shared timetable

*Folder name: `iljeongmoa` (일정모아, the app's earlier name).*

Students don't know when the other person is busy, so they ask for possible dates again and again — and then the agreed time never reaches anyone's calendar. Teum replaces that loop: a **room** is a standing group whose members pool their busy time; the app finds the slots when everyone is genuinely free, and a confirmed meetup shows up wherever they already look.

- **The day, at a glance.** Month view with per-day arcs showing how full each day is; day view as a vertical timetable that splits overlapping events, or as a custom SVG 24-hour ring — schedule arcs, free gaps and a live "now" hand — drawn by hand, no chart library.
- **Rooms: a shared timetable.** Create a room, invite with a code or link (App Check-protected callables), join, rename, manage members, transfer ownership, close. Members opt in to share busy blocks — *not* event titles — and the app puts everyone's time on one axis and shows common free slots only when enough members have shared. Slots are marked by color, pattern **and** glyph, so the information survives color-blindness.
- **Meetups.** Propose who / when / where; once confirmed, the meetup appears in members' calendars, wallpaper and Android widget without anyone pressing "add to my calendar".
- **Capture without auto-saving.** Paste a KakaoTalk or mail message, or dictate with the phone's own speech recognizer: the result lands in a review card and is saved only after the user confirms it — untrusted text never writes to the calendar directly. The extraction model call is the last unwired piece; the server contract around it (authenticated callables, strict input validation, per-user quotas such as 5 AI parses a day, idempotent retries, TTL-expired results) is implemented and tested.
- **Tasks and wallpaper.** To-dos with overdue marking, plus a wallpaper and home-screen widget that draw today's schedule and the room's confirmed meetups.
- **Privacy by design.** Event titles are shared separately from busy blocks, original message text is not stored, the product collects no location, and metrics record event types only — no names, IPs or device data.
- **Stack.** React 18 + Vite on the client; Firebase Auth (Google), Firestore with emulator-tested security rules and App Check, and Cloud Functions v2 (Node 22) with TTL cleanup and daily purge jobs; a Capacitor 8 Android shell with Kotlin plugins for the widget and wallpaper. Guarded by 1,100+ Vitest unit tests, Firestore rule tests, performance-budget tests and a static bundle-graph check.
- **Status.** Android debug APK builds; signed release build and Play Console submission are the next step.

Docs: [`iljeongmoa/README.md`](iljeongmoa/README.md) · [`PRD.md`](iljeongmoa/PRD.md) · [`DESIGN.md`](iljeongmoa/DESIGN.md) · [`app/API.md`](iljeongmoa/app/API.md)

---

## 🛠 How these were built

Spec first, then AI-assisted implementation under adversarial review, then a test gate.

1. **Write the spec before the code.** PRDs, design documents and API contracts live next to the source (`iljeongmoa/PRD.md`, `DESIGN.md`, `app/API.md`, `ac-circuit-master/docs/MVP-*.md`).
2. **Direct AI coding agents against that spec** — Claude, Codex and GPT/Gemini models each playing a role (implementation, review, re-scoring) — and keep the disagreements: the `iljeongmoa/docs/` folder holds the cross-review notes from other models, and commit messages record which agent worked on what.
3. **Gate on execution.** Unit tests, Firestore emulator rule tests, performance budgets and a bundle-graph check must pass before a change lands.

Solo project, no team. Each folder keeps the original repository's commit history.

## 📂 Repository layout

| Path | Contents |
|---|---|
| [`ac-circuit-master/`](ac-circuit-master/) | Full source of AC Circuit Master (React + TypeScript + Vite, PWA) |
| [`iljeongmoa/`](iljeongmoa/) | Full source of 틈 (Teum): web app, Firebase backend, Android shell, PRD/design/API docs |

---

## 🇰🇷 한국어 소개

전기전자공학과 학생의 개인 프로젝트 모음입니다. 각 폴더는 원래 저장소의 커밋 기록을 그대로 담고 있습니다.

| 폴더 | 프로젝트 | 한 줄 소개 |
|---|---|---|
| [`ac-circuit-master/`](ac-circuit-master/) | AC Circuit Master | 태블릿용 AC 회로 학습 웹 앱. 회로 에디터, MNA 기반 시뮬레이션, 페이저·파형 시각화, 개념 지도, AI 문제 풀이 (React + TypeScript + Vite, PWA) |
| [`iljeongmoa/`](iljeongmoa/) | 일정모아 → 틈 | 모임원끼리 빈 시간과 만남(누가·언제·어디서)을 공유하는 일정 앱. Firebase(Cloud Functions·Firestore) 백엔드, Capacitor 안드로이드 앱 |

자세한 설명은 각 폴더의 README와 문서를 참고하세요.
