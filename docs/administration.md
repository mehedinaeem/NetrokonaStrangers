# Private administration

The staff application is at `/admin/login` and `/admin/*`. It is separate from anonymous community chat. There is no public staff registration and no account requirement for guests. The HTML/JavaScript shell is public; **every administrative data/action API** under `/api/admin` requires a current staff cookie except the throttled login POST. No administrative data is embedded in HTML. Administration uses REST; the `/admin` Socket.IO namespace always denies connections, and staff credentials cannot authenticate guest sockets.

## Operator setup

Provision PostgreSQL, set `DATABASE_URL` and certificate-verified production TLS, build and apply reviewed migrations first. The staff migration invalidates pre-existing staff sessions. Never run migrations automatically during web startup.

```sh
npm run build
npm run db:migrate
npm run db:init
```

Provision a separate `ADMIN_ENCRYPTION_KEY` containing 64 random hex characters in operator secrets. It encrypts TOTP secrets and voluntarily submitted report evidence; do not reuse the optional conversation-retention key. Generate it with Node's `crypto.randomBytes(32).toString('hex')` and store it securely. Losing/changing this key makes existing enrollments/evidence unreadable; plan short-lived evidence expiration and CLI re-enrollment before rotation.

Create staff through the compiled CLI only. Supply `ADMIN_USERNAME`, a 16–128-character `ADMIN_PASSWORD`, and optionally `ADMIN_ROLE=administrator|moderator|auditor` in the CLI process environment. The default CLI role is administrator. Read the password silently rather than placing it in shell history/arguments:

```sh
export ADMIN_USERNAME=campus_operator
read -r -s -p 'New staff password: ' ADMIN_PASSWORD
export ADMIN_PASSWORD
npm run db:admin:create
unset ADMIN_PASSWORD
```

The command prints a one-time `otpauth://` enrollment URI to the operator terminal, intentionally outside web application logs. Import it into a compatible authenticator (SHA-1, six digits, 30-second steps). Treat that URI as a secret; do not run enrollment in a shared CI/log stream. `ADMIN_TOTP_SECRET` may optionally supply an existing 32-character Base32 secret instead of generation. No default credentials or seeded administrator exist. Remove setup passwords from production web-process configuration after enrollment.

Lost authenticator recovery requires authorized operator CLI access:

```sh
# ADMIN_USERNAME and ADMIN_ENCRYPTION_KEY must already be set.
npm run db:admin:totp-reset
```

Reset atomically replaces the encrypted secret, resets replay state, revokes all of that staff member's sessions, and writes an audit record. It prints a new enrollment URI. There is no public recovery endpoint, email recovery, backup-code bypass or public TOTP-disable action. Staff enrollment/roles/deactivation are operator-controlled; no browser staff-management registration API exists.

## Authentication and authorization

Passwords use Node's scrypt with a unique random salt, N=131072/r=8/p=1 and a 160 MiB memory ceiling, following the [OWASP scrypt guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Successful legacy scrypt logins upgrade the hash. Only one password login calculation runs at a time in this single process. Login attempts are bounded per ephemeral HMAC address key and normalized account (five per 15 minutes), with a global 20/15-minute cap. No raw addresses are stored/logged. Failed and successful credential attempts are audited; invalid/missing credentials have the same response. Limits are process-local and reset on dyno restart.

TOTP follows [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238), accepting the current step and one adjacent step. A locked, persisted last-used step prevents concurrent/repeated acceptance. Keep the server clock synchronized. `ADMIN_REQUIRE_TOTP=true` is the default. Production always requires TOTP, even if that development-only switch is false.

Sessions use 256-bit random cookie-only credentials; only SHA-256 token hashes persist. Production cookies are `__Host-nazrul_admin; Secure; HttpOnly; SameSite=Strict; Path=/`, without Domain. Staff and guest cookies never substitute for one another. Duplicate/malformed cookies are rejected. Session expiry defaults to eight hours (`ADMIN_SESSION_SECONDS`, 300–43200 seconds), without automatic extension. Login rotates to a fresh credential. Logout deletes it and clears the cookie; expiry, deactivation and TOTP recovery revoke access on subsequent requests.

Mutations require exact trusted Origin, JSON and a CSRF value derived from the current cookie, delivered only by the authenticated session response and held only in tab memory. Login requires trusted Origin/JSON to prevent login CSRF. Production admin APIs enforce trusted HTTPS transport; insecure staff-page requests redirect to the configured HTTPS sign-in origin before the credential form is served. Staff identities, roles and expiration are checked server-side on every request; mutations and retained-content services recheck within their transactions. Query pagination/search, payload sizes, UUIDs, decisions, enums and finite limits are validated with strict Zod schemas. No passwords, TOTP secrets, credentials, database URLs, raw network metadata or message contents enter operational logs.

| Capability                                                                | Administrator               | Moderator                            | Auditor |
| ------------------------------------------------------------------------- | --------------------------- | ------------------------------------ | ------- |
| Overview, metadata lists, aggregate analytics, audit history              | Yes                         | Yes                                  | Yes     |
| Claim open reports, decide assigned reports, restrict/revoke session bans | Yes                         | Yes                                  | No      |
| Report-scoped retained content / voluntary evidence                       | Open case + audited purpose | Assigned open case + audited purpose | No      |
| Platform settings and case-content deletion                               | Yes                         | No                                   | No      |

Auditors see metadata, not report evidence or conversations. A moderator cannot read/resolve another moderator's case. Administrators may investigate an unassigned open case, but still require the explicit purpose and a committed audit. No endpoint accepts an arbitrary conversation ID for content browsing. There is no live transcript feed, socket subscription or unrestricted conversation-history endpoint.

## Dashboard and statistics

Overview uses unique live guest sessions, active pairs and queue state, plus real retained PostgreSQL counts. Today's counts use UTC. Total sessions covers the available aggregate-retention period, not lifetime people. Guest management shows anonymous internal references, observed activity, connection state, counts and bans; conversation management shows timing, duration/counts and pending-report metadata only. Lists have bounded search/filtering and 25-row pagination.

Analytics exposes daily active guest sessions (distinct sessions connecting each UTC day), sessions created, daily/weekly conversations/messages, daily peak concurrency and completed duration. Bounded hourly event counters, process peak concurrency and matchmaking wait samples cover the current process only and reset on restart. Daily active sessions are browser sessions, not identified students; hourly connections can include reconnects. Charts use only actual recorded rows and have accessible text alternatives. Empty history remains empty. Server performance reports current process uptime, memory and observed timer delay; it is not a sustained-load benchmark.

Bans/restrictions are attributed, finite (1 minute–30 days), reason-enum based and audited. Affected connected sessions are disconnected, blocked from matching/delivery, and the cache is refreshed after revocation/maintenance. New anonymous sessions can bypass session-scoped restrictions; this project does not add IP tracking or fingerprinting to claim otherwise. A `warned` report decision records a rule violation; it does not claim a notification was sent to a disconnected guest.

## Evidence and retained content

Ordinary message storage remains **disabled by default**. Optional conversation retention still needs operator acknowledgment, a separate key, finite 1–72-hour expiry and the current pre-chat disclosure accepted by both guests. The dashboard cannot enable retention without those operator prerequisites. Forced message row security remains in place.

If a database and staff encryption key exist, a guest may voluntarily submit one text excerpt (up to 2000 characters) in the report dialog. This requires a separate explicit evidence consent checkbox. The dialog discloses encrypted storage for the report retention period and audited staff case access; no excerpts are collected automatically. Evidence uses AES-256-GCM, expires with its report, and is excluded from all list APIs and logs. This is a separate voluntary submission, not an exception silently enabling ordinary transcripts.

The case panel requires an explicit `investigate_report` purpose for evidence or retained-text reads, assignment/role checks and an audit committed before returning plaintext. Audit/database/decryption failures return no content. Retained messages paginate at 50 per read; expired/resolved cases cannot be read. Staff content disappears from UI state on hide, close, navigation, logout/expiry and at most 60 seconds after loading; no browser storage/service-worker cache is used. Administrators can delete a case's ciphertext/evidence with an audit in the same transaction. Case-scoped database deletion permission does not permit unrestricted plaintext access.

## Settings and audit

Maintenance pauses new sessions/matching; existing conversations may finish. Connection/message/rate limits apply immediately (existing sockets receive updated message configuration), as do report availability, public announcements and community rules. The public site displays those rules before consent. These are operator settings, not secrets.

Retention choices are validated and saved for the **next process restart**. This avoids changing storage under existing consent/pairs. Restart loads the stored platform policy before creating the repository; startup invalidates live guest sessions as documented. Disabling conversation retention purges old ciphertext at startup. Environment-only secrets and acknowledgment cannot be supplied in the dashboard. Metadata, report, audit and aggregate expiry continue to bound storage. CLI initialization/cleanup also load stored policy before working.

Audit history records login outcomes, logout, staff creation/TOTP resets, case assignments/decisions, bans/revocations, content/evidence access and case deletion. Settings events include allowlisted before/after field changes, without secrets. Long public text changes record a bounded preview, length and SHA-256 digest instead of duplicating whole rules/announcements in audits. Content is never included in audit logs. Audit records have finite retention and existing capacity limits; security operations fail closed if their audit cannot be committed. Regular automatic expiry cleanup is maintenance, not a staff-authored deletion action.

All administration depends on PostgreSQL. Local development without `DATABASE_URL` shows a real sign-in form but cannot authenticate staff. Use the isolated PostgreSQL integration tests (`npm run test:db`) and normal `npm test`; no fake dashboards, sample counts or production accounts are installed.

Safety adds category-based severity, priority filtering, bounded encrypted report details/moderator notes, triage/note audits and automated temporary-restriction markers. Context/note reads use the same assigned-open-case purpose gate as evidence. See [moderation design](moderation.md).
