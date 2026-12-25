# Netrokona Strangers

Independent anonymous one-to-one district community chat platform inspired by Netrokona, Bangladesh. No visitor registration, login, email, phone verification or personal information is required. The backend now supports guest sessions, presence, matchmaking, messages, typing, reconnect grace and expiring PostgreSQL metadata/moderation persistence. Ordinary message storage is disabled by default. The frontend is integrated: accept the 18+/community rules, optionally choose interests, and start searching. Use two independent browser profiles/private contexts to test two real guests. Private staff sign-in and a role-based moderation dashboard are available at `/admin/login`; staff setup requires the operator CLI, PostgreSQL and encrypted TOTP enrollment. See [administration setup](docs/administration.md).

## Local development

Use Node.js 22 (22.12 or newer) and npm 10 or newer.

```sh
npm ci
cp .env.example .env
npm run dev
```

Vite runs at http://127.0.0.1:5173; http://localhost:5173 also works. Development explicitly accepts these two loopback aliases at the configured scheme and port. Express runs on port 3000. Vite proxies `/api` and `/socket.io`, including WebSocket upgrades. Update the proxy target if changing the Express port. Production `APP_ORIGIN` must match the browser origin exactly, without a trailing slash. Only local development with a loopback `APP_ORIGIN` allows the localhost/127.0.0.1 alias exception. Shared contracts build before development starts; restart development after changing them.

PostgreSQL is optional for in-memory local development. To enable persistence, set `DATABASE_URL`, build, review/apply the migrations and initialize settings:

```sh
npm run build
npm run db:migrate
npm run db:init
```

The 11 schemas store expiring anonymous session/conversation metadata, metrics, reports, blocks, bans, staff credentials/sessions, audit logs, aggregates and settings. Ordinary message rows remain absent by default. Optional encrypted moderation content requires explicit operator opt-in, a finite 1–72-hour window, a separate key and a generated privacy notice accepted before chatting. See [database schema, retention and operations](docs/database.md). Never automatically run production migrations at web startup.

## Verification and commands

| Command                                      | Purpose                                                           |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                                | Shared build and client/server watchers                           |
| `npm run lint`                               | ESLint                                                            |
| `npm run typecheck`                          | All workspaces, tests and migration config                        |
| `npm test`                                   | Compile shared contracts and run HTTP/Socket.IO integration tests |
| `npm run build`                              | Shared → client → server production build                         |
| `npm start`                                  | Run compiled Express/Socket.IO process                            |
| `npm run format:check`                       | Check formatting                                                  |
| `npm run format`                             | Apply formatting                                                  |
| `npm run db:generate` / `npm run db:migrate` | Explicit Drizzle schema operations                                |

## Guest protocol

After the visitor accepts the rules and confirms they are 18+, a same-origin browser client creates a session:

```ts
// First fetch /api/policy, display its notice and obtain the visitor's acceptance.
const policy = await (await fetch('/api/policy')).json();
const response = await fetch('/api/guest/session', {
  method: 'POST',
  credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    rulesAccepted: true,
    adult: true,
    policyVersion: policy.version,
  }),
});
```

No credential is exposed to JavaScript: the server sets an HttpOnly cookie. On success connect Socket.IO with cookies, then emit `matchmaking:join` with `{ interests: [] }`. Use `chat:message` with `{ text, conversationId, clientMessageId }` only after `matchmaking:matched`. The server derives every recipient; clients never choose session IDs, room IDs or peer sockets. Renew through `POST /api/guest/renew` before the returned expiry; renewal rotates the cookie, disconnects the old socket and ends its conversation. Absolute expiry requires fresh consent. After a 401 clears an expired cookie, create a new session.

See [text messaging, receipts and privacy](docs/messaging.md), [matchmaking states, races and single-dyno limits](docs/matchmaking.md) and [backend protocol and limits](docs/backend.md) for every route/event, cookie behavior, reconnect semantics, moderation limitations and configuration. `GET /api/health` is public process liveness; `GET /api/presence` reports real connected guests only. Neither endpoint returns private data. Guest cookies never authorize administrative APIs; `/admin` serves only the application shell.

## Heroku

Use the Node.js buildpack and one Basic web dyno. The root `Procfile` runs `npm start`; `heroku-postbuild` compiles all workspaces before development dependencies are pruned. Heroku supplies `PORT`, and the server listens on `0.0.0.0`.

Set `NODE_ENV=production`, an exact HTTPS `APP_ORIGIN`, `DATABASE_URL`, and `TRUST_PROXY_HOPS=1` behind Heroku's single trusted router hop. Keep proxy trust at zero locally. Provision PostgreSQL separately; a web dyno does not include it. Configure certificate-verified database TLS according to the provider. Never disable certificate verification. Development dependencies must be available during the build; no Docker or Redis is needed.

Live guest credentials, pairs, presence and retry state remain process-local, so dyno restarts invalidate live sessions. PostgreSQL metadata and moderation records survive only for their configured finite retention. Message text persists only in explicitly enabled encrypted moderation mode. Apply reviewed migrations before first production startup; the web process does not run DDL. Do not scale to multiple processes/dynos without redesigning shared session and pairing state. SIGTERM/SIGINT close guests, HTTP/Socket.IO and the database pool with a nine-second shutdown limit.

See [architecture](docs/architecture.md), [permanent project rules](AGENTS.md) and [verification results](docs/verification.md). This is an independent project, not an official government service.

## Safety

Server-side Bangla/Banglish/English keyword rules, repetition/spam detection and bounded rate/matchmaking controls can temporarily restrict repeated abuse. These basic rules can miss abuse or make mistakes. Guests can exit immediately, block and report with optional explicitly consented encrypted details/evidence. Staff use severity triage and encrypted, audited case notes; no secret live monitoring is available. Apply the new migration before starting. See [safety, limits and operations](docs/moderation.md). Anonymous sessions cannot support guaranteed permanent bans or cross-session blocking.

## Guest controls and installable app

Optional interests/starters, live guest counts, sound/browser-alert opt-ins, Next confirmation preferences, bilingual themes/statuses, maintenance feedback and connection recovery use the existing chat architecture. The production PWA caches only allowlisted public assets and has a standalone bilingual offline fallback; private conversations, APIs and staff responses are excluded. No registration, new runtime dependency or push service is introduced. See [usability, installation and cache boundaries](docs/usability-and-pwa.md).

## Netrokona edition

The district-localized frontend uses Bengali by default (English is available), real credited Bijoypur/Birishiri, Someshwari, Mogra and Durgapur memorial photos, local interests and conversation starters, ten upazilas, and a public-link share action. Matching is anonymous and is not restricted to verified Netrokona residents. See [local sources, photo licensing and a launch plan](docs/netrokona-local-guide.md).

The copy is intentionally distributed without the uploaded private `.env`, generated build directories or `node_modules`. Use the included `.env.example` and local deployment configuration.
# NetrokonaStrangers
