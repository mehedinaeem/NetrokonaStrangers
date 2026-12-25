# PostgreSQL persistence and retention

## Setup and migration

Use a PostgreSQL database dedicated to this project. The application stores data only in PostgreSQL, never on the Heroku filesystem. Drizzle schemas live in `server/src/db/schema.ts`; committed SQL and snapshots live in `server/drizzle/`. SQL values use bound parameters through Drizzle. Static identifiers in maintenance/statistics queries come from server allowlists.

```sh
npm ci
cp .env.example .env
# Set DATABASE_URL to your database.
npm run build
npm run db:migrate
npm run db:init
npm run dev
```

`db:migrate`, `db:init`, `db:cleanup` and `db:admin:create` execute compiled JavaScript and work after Heroku prunes development dependencies. Build before running them locally. Migration generation (`npm run db:generate`) is a development operation and does not require a live database. Review generated SQL before `db:migrate`. The server never applies schema migrations at startup. Do not replace the reviewed custom security migration with an unreviewed schema push.

`db:init` seeds only bounded retention/capacity settings. It does not create ordinary accounts, default administrators or passwords. To create an administrator, supply `ADMIN_USERNAME` and `ADMIN_PASSWORD` securely in the process environment, then run `npm run db:admin:create`. Passwords must be 16–128 characters and are stored using salted Node.js scrypt hashes. Do not put passwords in shell command arguments, source files, logs or committed files. Also provision ADMIN_ENCRYPTION_KEY for CLI TOTP enrollment. The private staff sign-in/dashboard and recovery procedure are documented in [administration](administration.md).

Use `DATABASE_URL` in production. `DB_POOL_MAX` defaults to 5 and cannot exceed 5. Queries have statement/connection timeouts. Production always uses certificate-verified TLS, removing weaker URL TLS options before constructing the pool. For a private/provider CA, supply its PEM in `DATABASE_SSL_CA`. Do not disable certificate verification. Provision the PostgreSQL service separately from the Basic web dyno.

Without `DATABASE_URL`, local development keeps the previous in-memory mode and explicitly says persistence is not configured in the public notice. Production requires a database and HTTPS origin. No deployment or existing production database was modified by this implementation.

## Schema

| Table              | Purpose / safeguards                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `guest_sessions`   | Random guest UUID, issue/expiry/absolute-expiry/revocation times, consent policy version and metadata deletion deadline. No names, passwords, emails, phone numbers, student IDs, IPs, user agents or guest credentials.                   |
| `chat_sessions`    | Two anonymous guest references, start/end/last-activity times, duration, unique message count, end reason, content policy version and deletion deadline. Checks reject self-pairs, negative counts and invalid times.                      |
| `messages`         | Only opt-in moderation content: server ID, conversation/sender references, timestamp, finite expiry, AES-256-GCM ciphertext and key identifier. Ordinary message storage is disabled by default; no message rows are written in that mode. |
| `reports`          | Current-conversation reporter/target, reason enum, open/review/resolved state, assignment and structured moderation decision. Optional explicitly consented, encrypted evidence excerpt; no automatic transcript collection.               |
| `blocked_sessions` | Unique directed guest pair and finite expiry; self-blocks rejected. Blocks are enforceable only for those anonymous sessions.                                                                                                              |
| `bans`             | Guest-scoped, expiring ban, report/reason and administrator references. No IP/device bans or fingerprinting. Fresh guest identities cannot be linked into a permanent ban.                                                                 |
| `admins`           | Staff username, salted password hash, active flag and administrator/moderator/auditor role. No ordinary user account table exists.                                                                                                         |
| `admin_sessions`   | SHA-256 lookup hash of a random bearer token, staff reference and finite expiry. Tokens are not stored in plaintext.                                                                                                                       |
| `audit_logs`       | Actor/report references, allowlisted action/purpose/outcome and expiry. Contains no message text, tokens, IPs or arbitrary request payloads.                                                                                               |
| `daily_analytics`  | UTC-day aggregate guest/session, conversation, accepted-message, report and duration counters. No visitor-level analytics.                                                                                                                 |
| `settings`         | Three allowlisted bounded JSON records: operator retention policy and capacity. Cannot be changed by guests.                                                                                                                               |

Foreign keys clean dependent records or null historical references as appropriate. Indexes cover expiry cleanup, conversations, message order, moderation review, ban subjects, actor audit history and credential-hash lookup. Composite/unique indexes reject duplicate block pairs and administrator credentials. Retained message content is immutable; sender deletion cascades to its retained content. Session and conversation metadata retention is limited to 30 days by database checks; message content to 72 hours.

## Defaults and hard bounds

| Setting                              | Default         | Accepted range / behavior                                                                           |
| ------------------------------------ | --------------- | --------------------------------------------------------------------------------------------------- |
| `MESSAGE_RETENTION_MODE`             | `disabled`      | `disabled` or `moderation`; no indefinite mode                                                      |
| `MODERATION_CONTENT_RETENTION_HOURS` | 24 when enabled | 1–72 hours from each server-generated message timestamp                                             |
| `RETENTION_OPERATOR_ACK`             | `false`         | Must explicitly be `true` for moderation content storage                                            |
| `RETENTION_ENCRYPTION_KEY`           | unset           | Required 64-hex-character random AES key when content storage is enabled; keep outside Git/database |
| `GUEST_METADATA_RETENTION_DAYS`      | 7               | 1–30, must cover the configured absolute guest lifetime                                             |
| `CHAT_METADATA_RETENTION_DAYS`       | 7               | 1–30                                                                                                |
| `REPORT_RETENTION_DAYS`              | 7               | 1–30                                                                                                |
| `AUDIT_RETENTION_DAYS`               | 90              | 7–365                                                                                               |
| `ANALYTICS_RETENTION_DAYS`           | 90              | 1–365, aggregates only                                                                              |
| `DB_CLEANUP_INTERVAL_SECONDS`        | 60              | 10–3600                                                                                             |
| `DB_MAX_ROWS_PER_TABLE`              | 100000          | 1–100000; inserts fail closed at capacity                                                           |
| `DB_MAX_MESSAGE_ROWS`                | 10000           | 1–10000; retained-content cap                                                                       |
| `DB_POOL_MAX`                        | 5               | 1–5 connections                                                                                     |

Database triggers enforce row caps, serialized through transaction-scoped advisory locks. Administrator rows have an additional hard maximum of 1000; settings have only two allowed keys and a 4096-byte JSON bound. Daily rows have a finite date domain and are removed by retention. Message payload sizes, row counts, queue sizes and retention all have bounds. Capacity exhaustion rejects writes/content access instead of silently evicting audit records or retaining data indefinitely. Tune lower limits for the chosen database plan; these defaults are limits, not throughput/storage guarantees. PostgreSQL autovacuum/reuse and provider disk monitoring are still operational responsibilities.

## Disclosure and opt-in storage

`GET /api/policy` returns only the public effective policy, a content-derived version and English/Bengali notice. It contains no URL, key or private settings. Home displays the notice before the rules checkbox and disables Start until it loads. Guest creation records the disclosed version. If moderation content retention is enabled, creating a guest without the matching version fails `POLICY_CHANGED`; both members must have accepted the active notice for the conversation to be retainable.

Enabling content storage requires all of: database configuration, `MESSAGE_RETENTION_MODE=moderation`, explicit operator acknowledgment and an encryption key. Configure these for a new process/redeploy. Do not dynamically enable storage by changing a database row: runtime validation and the database trigger both check the current policy. The generated notice explicitly states text storage, expiry and audited moderation access. Disabled mode stores only metadata/counters and cannot insert content through the persistence service or guarded table.

Each retained message is encrypted with a fresh nonce and authentication tag using AES-256-GCM. Ciphertext and a non-secret key identifier live in PostgreSQL; the key lives in process configuration. Changing a key without retaining the old key makes old content unreadable; this implementation fails closed and audits the error instead of returning corrupt plaintext. Plan rotations by purging old retained content or allowing its short retention window to expire first. Disabling content storage purges all existing ciphertext at initialization/cleanup, including rows whose previous deadline is still in the future. Shortening retention never extends an existing row's expiry.

## Moderation access and auditing

No guest/history endpoint exposes retained data. The private staff dashboard is documented in [administration](administration.md). The server-side repository requires an unexpired hashed administrator session, an active authorized staff role, an unexpired open report, the exact `investigate_report` purpose, and either assignment to that moderator or administrator role. An auditor role cannot read message bodies. Conversation IDs are derived from the report; callers cannot choose another conversation to browse. Pages contain at most 50 messages and never return expired content.

Access is audited in the same transaction before selecting/decrypting content, and content is returned only after that transaction commits. Invalid/unauthorized attempts create denial records. If audit insertion/commit fails or the audit table is full, no content is returned. Decryption failures are audited with an error outcome. Resolving/expiring a report removes its content-access purpose. Decisions are enum-based, attributed to staff and audited; bans immediately affect the shared runtime cache when issued through the persistence moderation service, and persisted ban refresh runs with maintenance.

The `messages` table uses forced row-level security. An ordinary application database owner cannot accidentally select content without a matching transaction-local allowed audit record tied to an active assigned moderator/open report. Cleanup/counting use narrowly scoped transaction-local maintenance flags; normal queries see no content. The integration tests deliberately use a non-superuser/non-BYPASSRLS role. PostgreSQL superusers/privileged operators are outside this application boundary; separate runtime DB credentials from migrations/administrative credentials where the provider supports it, and never expose database credentials or the encryption key to guests.

## Runtime durability and cleanup

Guest metadata is written before issuing its cookie. A bounded, ordered writer serializes lifecycle persistence without awaiting inside the matchmaking engine's atomic membership transitions. Unique message persistence completes before socket delivery/acceptance; monotonic per-room ordinals make count updates idempotent without storing ordinary message bodies/IDs. After any database await, membership is rechecked so a Skip cannot redirect an old message to a new stranger. Reports/blocks wait for database commit before acknowledgment. Operator bans are checked before matching and delivery and disconnected during the runtime sweep.

The writer caps pending work at 500 and rejects jobs queued longer than ten seconds; database failures log only fixed labels, mark persistence unhealthy and reject new writes until a maintenance probe succeeds. There is no durable filesystem outbox. Abrupt termination/database failure can lose a non-acknowledged lifecycle update; startup closes interrupted open-conversation metadata at its last observed activity, with `restart` reason, instead of inventing an exact disconnect time. Ordered message writes refuse a sequence gap; retry the failed message or end that conversation rather than silently losing content/count consistency. Graceful shutdown drains queued writes within the existing bounded shutdown window.

Automatic cleanup runs at database-backed process startup and every configured interval. It deletes content first, then expired credentials/blocks/bans/reports/audits/conversations/guest metadata and old aggregates, in bounded batches. An unavailable database or stopped dyno delays physical deletion; expiry checks and row security deny content access at its deadline regardless. Provider backups require matching operator retention controls. Run `npm run db:cleanup` manually for maintenance or through an operator-managed scheduler if the web process can remain stopped. No cleanup data is stored on Heroku disk.

Guest authentication credentials, pairing, presence and retry ledgers remain process-local. Restart invalidates live cookies/pairs; persisted metadata is not a cross-session identity or a history-recovery mechanism. One process/dyno is required. A shared PostgreSQL database alone does not make the in-memory matchmaking engine safe to scale horizontally.

## Integration tests

Use an isolated database named `nazrul_integration` or `nazrul_test_*` and a non-superuser/non-BYPASSRLS owner. The database test command intentionally refuses a missing URL or an unrelated database name; it truncates application tables between cases.

```sh
TEST_DATABASE_URL=postgresql://test_owner@localhost:5432/nazrul_integration npm run test:db
```

Tests run committed migrations twice, then verify schema/constraints, row security, default-off storage, aggregate metrics, encryption and authorized audited reads, denials, expiry/cleanup, capacity guards, purge-on-disable, and live HTTP/Socket.IO persistence. A delayed real database write racing Skip verifies that private old-room text never reaches the next guest. `npm test` additionally covers retention configuration/disclosure and the existing anonymous chat security/lifecycle tests.

Staff migrations add encrypted TOTP/replay state, bounded audit change details, guest activity/count metadata, daily active/peak aggregates and optional encrypted report evidence. Evidence is separately consented, report-expiring and never selected by list APIs. New staff access is private, role-checked and audited; see [staff operations](administration.md).

Migration 0008 adds report severity/index, encrypted optional details and a bounded encrypted note list, plus automatic restriction markers and safe audit actions. All case content expires with its report; lists exclude plaintext. Legacy categories are mapped before enforcing the new category constraint. See [moderation](moderation.md).
