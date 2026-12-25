# Backend protocol and operations

## Deployment boundary

Run one Node.js process on one Heroku Basic web dyno. HTTP, Socket.IO, guest sessions, matchmaking, reconnect state, blocks, reports and operational counters share one runtime. PostgreSQL stores finite metadata/moderation records and aggregates; live cookies/pairing remain process-local. Optional message content storage is disabled by default and governed by [database retention](database.md). No Redis, accounts, or paid APIs are used.

Set `NODE_ENV=production`, `APP_ORIGIN` to the exact public HTTPS origin without a trailing slash, `DATABASE_URL`, and `TRUST_PROXY_HOPS=1` on Heroku. Heroku supplies `PORT`. Trust exactly one proxy hop only when the process is reachable through that trusted router: arbitrary direct access would permit spoofed forwarded headers. Locally leave proxy trust at zero. HTTPS is required for production API access and socket handshakes, except public liveness. Cookie issuance checks the trusted transport indication. Configure database TLS with verified certificates; do not disable certificate verification.

Express serves `client/dist`. Vite proxies `/api` and `/socket.io` in development. Build order is shared contracts → client → server. The frontend now uses the live guest and matchmaking protocol; see [matchmaking](matchmaking.md) for state transitions and frontend behavior.

## Guest HTTP lifecycle

All API replies use `Cache-Control: no-store`. Mutations require the exact configured `Origin`; POSTs require `application/json`. Browser requests should use the same origin and `credentials: 'same-origin'` (or `'include'` for explicitly configured cross-origin local development). Allowed CORS responses are credentialed and name only an explicitly allowed origin. No wildcard origin is accepted. Development permits localhost and 127.0.0.1 interchangeably only when APP_ORIGIN is itself loopback and scheme/port match. Production remains exact-origin only.

| Request                     | Behavior                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/guest/session`   | Body `{ "rulesAccepted": true, "adult": true, "policyVersion": "..." }`; creates a guest (201) or returns a valid existing guest's expiry details (200) |
| `GET /api/guest/session`    | Requires the cookie; returns `{ accepted: true, expiresAt, absoluteExpiresAt }`                                                                         |
| `POST /api/guest/renew`     | Body `{}`; rotates the credential and extends the renewal window, bounded by absolute expiry                                                            |
| `DELETE /api/guest/session` | Revokes the session, disconnects sockets, clears the cookie; 204                                                                                        |
| `GET /api/presence`         | Real currently connected guest count `{ online: number }`; no identities                                                                                |
| `GET /api/health`           | Public process liveness, not database readiness                                                                                                         |
| `/admin`, `/api/admin/*`    | Public staff HTML shell; private APIs require separate cookie authentication (see administration.md)                                                    |

The guest credential is 32 random bytes encoded as 43 base64url characters. Only its SHA-256 hash is used as a lookup key. An unrelated internal UUID keys ephemeral server state. Neither credential nor internal UUID is returned in JSON or emitted to peers. Production uses `__Host-nazrul_guest` with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, and no Domain attribute. Local HTTP uses `nazrul_guest` without Secure so development works. Credentials are accepted only from cookies, never query parameters, bodies, authorization headers or Socket.IO auth payloads.

Malformed, duplicate, unknown, tampered, expired and revoked credentials receive generic 401 responses. Guest HTTP routes also clear rejected cookies, allowing a fresh consent request afterward; they never adopt a client-chosen ID. Idle expiry defaults to 30 minutes since issuance or explicit renewal; absolute expiry is 24 hours from creation. Reads, refreshes and socket traffic do not silently extend either clock. Renew before the returned expiry. Rotation immediately invalidates the old token and ends its socket/conversation; reconnect with the new cookie and join a new match. Absolute expiry requires accepting the rules again to create a new session. Expiry is checked for every socket event and swept each second.

A refresh or network interruption preserves the guest cookie. One active namespace connection is permitted per guest; a second tab is rejected with `ALREADY_CONNECTED` and must close/retry rather than taking over. After an unexpected disconnect the current pair is reserved for 20 seconds. Reconnecting with the same valid cookie resumes only that pair, with no transcript replay. Queued guests are removed immediately on disconnect. After grace expiry both participants lose the old pair. A dyno restart invalidates all guest sessions; the browser must obtain a new session after the 401 clears its old cookie.

## Socket.IO contract

Connect only after consent/session creation. The browser sends the HttpOnly cookie automatically. WebSocket handshakes require the configured Origin, with only the development loopback exception described above. Same-origin polling GETs without Origin must carry browser Fetch Metadata (`Sec-Fetch-Site: same-origin`) and the configured Host. Polling POSTs carry Origin. Every transport request validates its cookie; an existing Engine.IO transport is bound to the original guest and credential hash. Socket.IO namespace authentication revalidates the session. Engine.IO IDs, Socket.IO IDs and conversation IDs are not credentials.

All application events accept one strict Zod-validated object and an optional acknowledgement callback. Non-message acknowledgements are `{ ok: true }` or `{ ok: false, code }`; message acceptance additionally includes a server-generated receipt summary. `app:error` also carries a generic code. Sending recipient IDs or unknown fields fails validation. Conversation IDs are accepted only as expected-version guards, never as membership claims. Missing/unknown event names or invalid envelopes terminate that socket. Public contracts are in `shared/src/index.ts`.

| Client event         | Payload / effect                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `matchmaking:join`   | `{ interests?: [...] }`; up to three distinct public interest enums                         |
| `matchmaking:cancel` | `{}`; cancel searching                                                                      |
| `matchmaking:skip`   | `{ conversationId }`; guarded skip and search again                                         |
| `chat:leave`         | `{ conversationId }` while paired, `{}` to cancel searching                                 |
| `chat:message`       | `{ conversationId, clientMessageId, text }`; text-only, validated against configured limits |
| `chat:received`      | `{ conversationId, id }`; recipient receipt proof                                           |
| `chat:typing`        | `{ conversationId, typing }`; no draft text                                                 |
| `moderation:report`  | `{ reason }`; public reason enum only                                                       |
| `moderation:block`   | `{}`; end and block this pair for these sessions                                            |

A guest cannot match themself, be paired twice, send to an arbitrary peer, or send before pairing. Matchmaking randomly selects eligible guests, prefers shared interests for three seconds, then permits general fallback. It avoids immediate repeats when alternatives exist. A queue entry expires after 60 seconds. Blocked pairs are ineligible in both directions. `matchmaking:skip` with an expected conversation ID atomically implements “Next”; stale duplicate skips cannot affect a new conversation. Matched `chat:leave` requires the same version guard. See [matchmaking protocol](matchmaking.md) for all events and race semantics.

Server events include `presence:update`, `matchmaking:state`, `matchmaking:matched`, `chat:message`, `chat:receipt`, `chat:typing`, `chat:config`, `chat:partner-left`, `session:ended` and `app:error`. Public IDs are unrelated to internal guest identifiers. Message acceptance and recipient delivery are separate acknowledgments. Retry keys reuse server-generated message IDs; bounded in-memory receipt metadata contains no text body. See [text messaging](messaging.md) for all payloads, retry/redelivery behavior, flooding limits, unread indicators and retention.

## Privacy and moderation limits

Live credentials, queues and pairs remain in memory. When DATABASE_URL is configured, anonymous metadata, reports/decisions, blocks, bans and daily aggregates persist with finite expiry/capacity bounds. Reports exclude personal/device/network details and exclude chat text unless a guest voluntarily submits a bounded evidence excerpt with separate consent. Evidence is encrypted, report-expiring and limited to audited case review. Optional encrypted message retention is operator-enabled and disclosed before guest consent; otherwise no message rows are written. There is no public moderation inbox/history endpoint. Internal content access requires authenticated assigned staff, an open report, a legitimate purpose and a committed audit record. See [database policy](database.md).

Logs are JSON with timestamp, severity, fixed event labels and allowlisted numeric/status fields. Do not log request URLs, raw errors, bodies, cookies, credentials, session IDs, IP addresses or chat text. The hosting platform may independently log request metadata; this platform does not promise absolute anonymity or end-to-end encryption.

## Abuse limits and operations

Every limiter is process-local with bounded maps and fixed windows. HTTP traffic defaults to 120 requests/minute per network address, session creation to 10/minute, handshakes to 30/minute, and guest socket events to 300/minute with a 20-event/second burst cap. Connection, session and report capacities are bounded. Separate message, typing, matchmaking and moderation limits apply. All packets, including invalid packets, consume the guest event budget. Excess aggregate event traffic disconnects the sender. Polling requests are also limited. Address keys use an unpredictable per-process HMAC salt and expire after a short fixed window; raw addresses are neither stored nor logged. This is transient abuse control, not durable visitor tracking. Shared local networks may need adjusted creation/handshake limits based on real usage.

HTTP rate limits return 429 and `Retry-After: 60`. Transport-stage failures return generic 401 to avoid exposing credential/capacity details. Global HTTP/transport budgets and capped key maps bound memory; they do not replace upstream protection against network-level denial of service. Unknown HTTP APIs return JSON 404. Body limits return 413 and bad JSON returns 400 without echoing input.

SIGTERM/SIGINT stop new application work, notify/disconnect guests, clear ephemeral state, close Socket.IO/HTTP and the PostgreSQL pool, with a nine-second forced-exit bound. Health is liveness only; no database query is made. Do not run multiple processes or dynos without redesigning shared sessions and matchmaking. No migrations run at startup.
