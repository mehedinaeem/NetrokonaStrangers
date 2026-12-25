# Verification results

Verified locally on 2026-12-18 with Node.js v22.23.1 and npm 10.9.8.

| Check                           | Actual result                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| ESLint                          | Passed                                                                                                                              |
| TypeScript                      | Passed for all workspaces, tests and migration configuration                                                                        |
| Automated tests                 | 56 passed, 0 failed; 15 additional real PostgreSQL integration tests passed                                                         |
| Production build                | Shared contracts, Vite frontend and TypeScript backend passed                                                                       |
| Formatting                      | Prettier check passed                                                                                                               |
| Two independent Chrome sessions | Desktop 1440px and mobile 320px; real guest cookies and real Socket.IO delivery                                                     |
| Receipt/retry browser test      | Deliberately dropped recipient receipts triggered retries; one displayed line, stable identity, Delivered only after acknowledgment |
| Text security browser test      | Bangla/English/emoji and HTML-like text rendered as plain text; no injected image/script execution                                  |
| Typing/duration                 | Indicator expiry and server-based conversation timer rendered correctly                                                             |
| Scrolling/unread                | Scroll position preserved while reading earlier text; three new messages updated the button/title and cleared on reading            |
| Native socket interruption      | Peer reconnect state, same-room recovery, draft retention, no duplicate lines, receipts after reconnect passed                      |
| Browser storage                 | Theme/language and three boolean preferences only; no private text; public-only production worker                                   |
| Mobile layout                   | No horizontal overflow; unread/message/delivery screens visually inspected                                                          |
| Compiled production smoke       | Static/SPA/API isolation, secure cookie flags, two-guest text/receipt/retry protocol, unique presence passed                        |
| Logs/shutdown                   | No test message/cookie leakage in JSON application logs; clean SIGTERM exit code 0                                                  |

The automated suite covers session cookies, expiry/rotation/revocation, unauthorized connections, room/pair isolation, malformed/rich/oversized message payloads, configurable length and flood limits, server-generated IDs/timestamps, receipt authorization, retry deduplication including six concurrent submissions, conflicting retry bodies, sender-key isolation, bounded metadata capacity, reconnect retries and ended-room rejection. Tests also cover typing expiry, no public history endpoints and no plaintext in the server delivery ledger.

Frontend state tests verify pending/self-echo/ack/receipt reconciliation, delivered status that cannot regress after delayed failures, unique unread counts, current-room guards and bounded display memory. Existing matchmaking tests exercise all five states, simultaneous joins, cancellation/skip races, blocked/repeated peers, grace deadlines and 2,000 event interleavings.

Browser tests used the installed Chrome and a temporary Playwright Core driver outside the repository. Packet interception dropped only test receipt frames; a separate native browser WebSocket close tested real reconnect behavior. Screenshots were inspected from `/tmp`. No browser driver was added to application dependencies. HTTP/socket/browser verification required loopback permissions in the restricted environment. The existing development server was reused because port 5173 was already bound.

The latest production smoke test used trusted local proxy headers and a real isolated PostgreSQL 18.7 instance over certificate-verified TLS. An untrusted database certificate was rejected even with a URL attempting to disable verification. Compiled migration (including repeat application), initialization and cleanup commands passed. Real Heroku deployment, public HTTPS termination and sustained load testing were not tested. Private staff sign-in/dashboard, role authorization, TOTP replay protection, CSRF, session expiry/logout, case assignment, audited evidence/content access and decisions were exercised by real database tests and Chrome. No production staff account was created. Message receipts/retry metadata remain process-local; see [delivery and retention limits](messaging.md).

Vite reports harmless Rollup warnings for two misplaced pure annotations in Zod's distributed code. It removes the comments and completes the build. No application compilation errors remain.

Git ignore rules, attributes and editor conventions are configured. The environment mounts a read-only placeholder `.git`, so Git initialization/commit is unavailable here. Review and commit the source and lockfile from a normal writable checkout.

## Local-address connection regression

Reproduced guest creation succeeding at localhost:5173 but returning 403 at 127.0.0.1:5173 (Vite’s displayed URL), which disabled typing and showed the generic service-unavailable message. Development now explicitly permits only these loopback aliases at the configured scheme/port. Added tests for real alias-origin session creation, sockets, typing and delivery, plus unrelated-origin/port rejection and strict production behavior. Both live addresses return 201 for guest creation. Two independent browsers verified editable text inputs, two-way Bangla/English messages and delivery receipts across the two addresses without service errors.

## PostgreSQL persistence verification

The twelve integration tests use a non-superuser/non-BYPASSRLS owner against an isolated local PostgreSQL 18.7 database. They exercise all eleven tables, default-off content storage, encryption, forced row security, authorization and committed audits, fail-closed audit capacity, counters/idempotency, expiry cleanup, row caps, disabling retention, and live HTTP/Socket.IO persistence. A delayed committed message racing Skip never reaches the next stranger.

Independent Chrome contexts at 1440px and 320px verified the enabled 24-hour encrypted moderation disclosure before acceptance, disabled Start until acceptance, real pairing, Bangla/emoji delivery and receipt. Screenshots were visually inspected; the narrow layout has no horizontal overflow. Browser tooling and PostgreSQL binaries/data are temporary test resources outside the repository. No production database was provisioned, no project database credentials were changed, and no ordinary or default staff account was created. See [database setup and retention](database.md) before deployment.

## Administration verification

All 42 application tests and all 12 PostgreSQL integration tests passed. Staff cases cover separate cookies and guest isolation, production cookie flags, required TOTP and replay prevention, CSRF/origin checks, expiration/logout/deactivation, role restrictions, case assignment/resolution, encrypted evidence/content with committed access audits, audited deletion, finite restrictions/revocation, settings validation and restart-only retention, login throttling and a denied admin socket namespace. Filling audit capacity prevents evidence from being returned. TOTP unit tests use the RFC SHA-1 vector and check window/replay validation.

Chrome exercised CLI-created TOTP enrollment/login, actual live overview counts from two socket guests, report assignment and evidence/content reading as plain text, settings saving, analytics, outsider rejection and logout. Desktop 1440px and narrow 320px screenshots were inspected. No browser exceptions, page overflow or content/secrets in web logs were observed. A view-switch regression found visually was corrected so old report tables cannot appear under overview/analytics. Compiled production HTML/login/SPA serving and private API isolation were also checked. Test staff/data existed only in the isolated temporary database and were removed after verification. Production setup remains an operator action; follow [administration setup](administration.md).

## Safety verification

The safety implementation passed all 49 application tests and 15 real PostgreSQL integration tests (UTF-8 PostgreSQL 18.7, non-superuser/non-BYPASSRLS role). New coverage includes Bangla/Banglish/English normalization and filtering, spam/repetition, rejected retry idempotency, classifier injection, bounded matchmaking abuse/restrictions, untrusted category/severity/recipient payloads, authenticated emergency HTTP exit, post-exit reference expiry, and quota-limited blocking that still ends contact. Database tests cover encrypted case details, severity authorization/queue filtering, 10-note bounds and staff attribution, case-access auditing, finite automatic restrictions/revocation, and blocking before a delayed failing database write. Existing authentication, room isolation, reconnect and receipt tests still pass.

Independent desktop 1440px and mobile 320px Chrome guest sessions plus a TOTP staff session exercised a blocked message that never reached the recipient, category selection, separate affirmative details/evidence consent, explicitly selected received-message evidence, severity triage, encrypted/audited staff notes/context, immediate one-click exit, last-stranger reporting and blocking. Screenshots were visually inspected; the mobile dialog has no horizontal page overflow and keeps an immediate escape control visible. Ordinary `messages` rows remained absent with retention disabled, and web logs contained no tested message/details/password text.

The compiled production server passed static/SPA/staff-page isolation, HTTPS staff redirect, Secure guest cookie issuance, message rejection, guarded HTTP exit and post-exit report checks with a real certificate-verified PostgreSQL connection and trusted local proxy headers. Graceful shutdown passed. This is local verification, not a real Heroku deployment, sustained-load benchmark or proof that keyword filtering catches all abuse. Temporary test staff/data are removed and the test database is stopped after verification; real migrations remain an explicit operator operation. See [moderation operations](moderation.md).

## Guest usability and PWA verification

All 56 application tests and 15 real PostgreSQL integration tests pass. New behavioral coverage exercises optional canonical interests and rejected demographic fields, preference/notification privacy, bilingual starters/timers, public-only presence streaming and subscriber cleanup, maintenance-safe exits, and service-worker caching/navigation/notification boundaries. ESLint, all TypeScript checks, the production build and Prettier pass. No database migration or runtime dependency was added.

The compiled production app ran through a local HTTPS proxy with certificate-verified PostgreSQL and real anonymous cookies. Independent Chrome contexts at 1440px and 320px exercised optional interests, draft-only starters, emoji insertion, sound, explicit notification permission, generic alerts without private text, same-room recovery with an editable offline draft, configurable Next confirmation, Bengali/dark mode, live unique-guest counts, TOTP staff settings and immediate maintenance updates. Exit remained available during maintenance. No browser exceptions or narrow-screen horizontal overflow remained; mobile and bilingual offline screenshots were visually inspected.

The actual generated worker cached only allowlisted public assets. Inspected cache URLs/bodies contained no API/admin responses, conversation text or drafts. Public navigation fell back to the bilingual offline page; API requests and staff navigation failed normally offline. Static gzip headers and the lazily loaded staff page passed after moving compression after Vite's final file generation. The manifest had no parsing errors and includes original 192px/512px/maskable icons. Chrome reported only `in-incognito` for installability in the isolated browser context: native installation and OS-level notification presentation were not verified. Other browsers, real Heroku routing and sustained network/load conditions were not tested.

Temporary browser tooling, staff enrollment and test data were confined to the isolated local test environment. No production credentials or database were changed. See [usability and PWA operations](usability-and-pwa.md) for caching, permissions, recovery and installation limitations.
