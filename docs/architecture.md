# Architecture

The application is a modular monolith deployed as one Heroku web process. Express and Socket.IO share an HTTP server and one explicit `Runtime` instance. React/Vite builds to static assets served by Express in production; Vite proxies APIs and sockets in development. Shared Zod schemas and public event types live in the `shared` workspace.

`server/src/core` owns lifecycle coordination, rate limiting, transport/origin checks, structured logging and centralized errors. Domain modules own guest credential/session state, presence, matchmaking, conversation membership, moderation, administration boundaries, operational counters and health checks. Runtime coordinates the services without exposing internal guest identifiers to public contracts.

Live credentials/pairing/presence are bounded and process-local. PostgreSQL/Drizzle persist expiring anonymous metadata, conversation metrics, moderation records, staff access/audits and daily aggregates. Ordinary message storage is disabled; optional disclosed moderation content is encrypted and bounded to 72 hours. Dyno restart invalidates sessions. One socket is permitted per guest, with a limited reconnect grace window for existing pairs and no buffered messages. Matchmaking and delivery authorize the server-selected peer on every event. Administrative routes always deny access until separate authentication is implemented.

Security-sensitive state is not placed in the frontend bundle or browser storage. Guest bearer credentials live in production Secure HttpOnly host-only cookies. Only hashes are used as lookup keys. Mutations use exact Origin validation and strict JSON schemas. All HTTP/socket inputs are bounded. Fixed-window address/session/global limits and capacity caps limit process memory. Short-lived HMAC address keys are used solely for abuse prevention and are never persisted or logged.

See [backend protocol](backend.md) for routes, events, privacy limits, retention, renewal behavior and Heroku configuration. The frontend now connects to the real guest/matchmaking protocol. See [matchmaking](matchmaking.md) for the authoritative state machine, indexed random pools, guarded skip/leave, concurrent request semantics, accurate presence and single-dyno limits. Cross-process scaling remains outside this implementation. The staff dashboard uses separately authenticated REST routes, CSRF, replay-resistant TOTP and role checks; see [administration](administration.md). Retained content access is enforced by the authenticated internal moderation service, report purpose, auditing and forced database row security. See [database design](database.md).

Text delivery uses per-conversation bounded receipt/idempotency metadata, keyed text digests without stored bodies, recipient acknowledgments and browser-only bounded retry state. See [messaging](messaging.md). No public conversation history, transcript database or service worker is implemented.

Guest usability adds a bounded read-only aggregate SSE presence route within Express, sanitized Socket.IO platform updates, local preferences and a production static-only service worker. Guest socket authentication, pair authority and PostgreSQL access boundaries are unchanged. See [usability/PWA boundaries](usability-and-pwa.md).

## Returning identities and history

The optional [Saved Strangers privacy model](saved-strangers.md) adds persistent pseudonymous identities, encrypted history/security records, mutual saves and accepted direct invitations. Its explicitly disclosed behavior supersedes the earlier transient-only descriptions when enabled. Live membership remains process-local and synchronous.
