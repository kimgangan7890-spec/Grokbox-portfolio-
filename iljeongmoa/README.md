# 틈 (Teum) — room-based shared timetable

*Folder name `iljeongmoa`; earlier product name 일정모아 (Iljeongmoa, "gather the schedule"). Current display name 틈 (Teum, "a gap"), a working title.*

A group should not have to ask "when is everyone free?" twice.

**Teum** is a calendar app built around that one question. A **room** is a standing group — a study team, a club, a project crew. Members share *busy blocks*, not event titles; the app puts everyone's time on one axis and shows the slots that are genuinely free for all of them. Once a meetup is confirmed (who / when / where), it appears in members' calendars, on the Android wallpaper and on the home-screen widget without anyone pressing "add to my calendar".

## Features

- **Calendar.** Month view with per-day arcs that show how full each day is; day view either as a vertical timetable that splits overlapping events, or as a hand-drawn SVG 24-hour ring (schedule arcs, free gaps, a live "now" hand). No chart library.
- **Rooms.** Create a room, invite by code or link, preview an invite before joining, leave, rename, remove a member, transfer ownership, close the room. Invite preview and join run through App Check-protected callables (a per-user / per-IP attempt limiter with HMAC-hashed counters is built and waiting to be wired in).
- **Shared timetable.** Each member opts in to share busy blocks (`freeBusy`) — separate from event titles, which are shared on their own terms. The app only shows common free time when enough members' data is present, and marks slots by color, pattern **and** glyph so the reading does not depend on color vision.
- **Meetups.** Propose who / when / where, confirm, cancel; a confirmed meetup becomes a linked event and is surfaced on the wallpaper and widget.
- **Capture without auto-saving.** Pasted KakaoTalk or mail text goes through an intake pipeline with a mandatory review card — untrusted text is never written to the calendar directly (prompt-injection defense). The AI model call is the remaining piece to wire: the server contract around it is finished — authenticated callables, strict input validation, per-user quota counters (5 AI parses/day on the free plan), idempotent retries with `requestId` de-duplication, and TTL-expired stored results.
- **Tasks.** To-dos with overdue marking.
- **Android integration.** Capacitor shell with Kotlin plugins: a schedule widget and a wallpaper service that renders today's schedule and confirmed meetups, and stops drawing when the screen is off.
- **Offline-first.** The client keeps a local snapshot (Capacitor Filesystem) and syncs to Firestore; the UI never waits on the network to render the day.

## Privacy decisions baked into the design

- Busy time and event titles are shared separately — a room can know you're busy without knowing why.
- Original message text is not stored after extraction.
- No location collection at all: maps, routing and departure-time calculation were deliberately cut from the product scope.
- Usage metrics record event types only (view / submit / result view); no names, IPs or device identifiers.

## Tech stack

| Layer | Choice |
|---|---|
| Client | React 18, Vite 5, hand-built SVG time visuals, `ilmoa.*` local storage keys, Firebase Web SDK loaded lazily (chunk-capped) |
| Backend | Firebase Authentication (Google), Firestore with tested security rules, Cloud Functions v2 on Node 22 (callables + `onDocumentWritten` sync + daily purge schedules) |
| Mobile | Capacitor 8, Android native plugins in Kotlin (schedule widget, wallpaper, file snapshot) |
| Tests | Vitest — 1,100+ passing client tests (calendar math, room sync, sharing engine, accessibility, performance budgets), Firestore emulator security-rule tests, functions input/quota tests, plus a static bundle-graph check |

## Repository layout

```
app/web/            current React client (+ android/ Capacitor project, screens/)
app/functions/      Cloud Functions v2 (TypeScript): extraction API, rooms, invites, usage, purge
app/API.md          callable API contract the client and functions share
app/apk/            debug APK built from app/web/android
firebase/           Firestore rules, indexes, emulator rule tests
backend/ frontend/  first MVP: Express + SQLite "when are we free" event poll (kept for history)
docs/               PRD reviews from other models, user decisions, competitor research, release checks
PRD.md PRD_v2.md PRD_v3.md MVP.md DESIGN.md 기준문서.md
                    product documents — read in this order; PRD_v3 is the current direction
```

## Running it

```bash
cd app/web
npm install
npm run dev            # Vite dev server
npm test               # Vitest
npm run check:static   # bundle-graph / entry-import check

cd ../functions
npm install
npm run build          # TypeScript build for Cloud Functions
```

Android build (JDK 21 + Android SDK): see [`app/web/ANDROID.md`](app/web/ANDROID.md). Firebase wiring (`google-services.json`, App Check) is documented in `firebase/README.md`.

## Status

Working debug build on Android; the product flow (calendar → room → shared timetable → meetup) is implemented and unit-tested. Remaining before a store release: connect the extraction model behind the existing callables, wire the invite-attempt limiter into the join path, signed release build, Play Console submission, and on-device verification of the widget and wallpaper.
