# Saved Strangers and returning access

This explicitly requested privacy model supersedes earlier documentation that describes all identities as transient and prohibits stored addresses or ordinary message text. That earlier model remains the feature-off behavior.

## Activation and deployment

Apply the reviewed `0009_saved_strangers.sql` migration with the compiled migration CLI before enabling this feature. Web startup never migrates. Configure `SAVED_STRANGERS_ENABLED=true` and a separate environment-only `SAVED_ENCRYPTION_KEY` containing 64 hexadecimal characters. Defaults: identity/cookie lifetime 30 days (maximum 90), history 7 days (maximum 30), security 3 days (maximum 7). History and security cannot outlive the identity. PostgreSQL production connections still verify certificates and use at most five connections. Do not enable this feature with an unreviewed host/backups policy.

The generated English/Bengali pre-chat notice includes this storage and its limits. The current version is required at guest creation even when legacy moderation retention is disabled. Starting chat explicitly accepts it without registration or contact information. History is available only for conversations started after activation, not reconstructed from older transient conversations.

The administrator settings page stages the three Saved retention limits for the next restart. Enabling the feature and provisioning the key remain operator environment operations. Existing encrypted records keep their original finite deadlines; a policy change never extends those deadlines. If an operator needs earlier erasure, use the audited deletion controls. Key replacement without a separately reviewed re-encryption procedure makes old ciphertext unreadable; it is not a key rotation workflow.

## Identity and authorization

A returning identity is a random UUID, separate from process-local guest credentials. Its random 256-bit cookie secret is stored only as a SHA-256 hash in PostgreSQL. Production uses a Secure, HttpOnly, SameSite=Strict, Path=/ `__Host-` cookie, with fixed absolute expiry. It is never accepted in a URL or JSON payload. Duplicate/malformed cookies are rejected. Explicit rotation invalidates the old secret without extending the deadline. Clearing or losing the cookie loses returning access; there is no recovery or cross-device merge. One live guest per returning identity prevents self-matches and duplicate presence.

Saved routes require the returning cookie, exact-origin JSON mutations and a cookie-bound CSRF header. The global HTTP limiter also applies. Guest cookies confer no staff privileges. Private responses use no-store and remain outside service-worker caching. Transcripts, aliases and CSRF values stay only in bounded component/tab memory; transcript state is cleared when hidden, blurred, closed or replaced.

## Contacts and live chat

Saving uses the server-verified current conversation, never a supplied peer ID. A private nickname is encrypted. At most 100 directed saved links exist per identity. A single save does not reveal the other person's presence and does not grant invitation rights. Mutual, unblocked saves reveal only online/offline status, not location, addresses, device data, activity timestamps or a public directory.

Invitations are limited to six per minute, expire within 60 seconds and require an explicit accept/decline. Both guests must be online and IDLE; queued or matched guests cannot be stolen. The invitation is consumed transactionally; the synchronous matchmaking engine revalidates eligibility before assigning membership and publishes only after assignment. A new direct call uses a new conversation ID. It never silently resumes an old transcript. Existing message UUID retries, classification, typing, recipient receipts, skip, end and reconnect grace remain in force.

Remove revokes mutual consent and ends a current pair. Block changes live eligibility/membership before any write await, persists across these cookie identities and filters random matching too. Blocks cannot identify a person who clears cookies and creates a fresh identity. Removing a blocked link removes that directed block. Session and report-based staff bans remain finite, with persistent identity restrictions propagated to live sessions. No automatic punishment follows an unverified report.

## History and security data

Separate saved conversation/message tables hold the two persistent IDs, server conversation/message IDs and timestamps, AES-256-GCM ciphertext and delivery/read timestamps. Unique message writes and metrics commit in the same database transaction before live delivery acknowledgment. Retrying does not duplicate archive rows. Database guards enforce participant membership, immutable content, finite conversation expiry, payload limits and global row limits (10,000 message rows, at most 100,000 rows in other new tables, reduced by existing capacity settings). Read queries recheck participant membership and expiry. The history view shows the latest 100 conversations and pages 50 messages at a time; no private offline queue is added.

Delivered means a recipient application acknowledged receipt. A read timestamp is separate and is set only for received messages by the recipient's explicit visible-history “mark read” action. It is never inferred from sending, delivery or typing. Live bubbles retain their existing delivered semantics; stored history displays explicit read acknowledgments.

Security records are separate and encrypted. Each live-session start records the server-detected address, coarse browser/OS family and random cookie device UUID with first/last activity. Address extraction honors only the configured proxy topology. No fingerprint or user-agent identity matching is used. Activity timestamps update at most once per minute during socket activity. Addresses/agents/content are never written to operational logs or sent to partners. These are pseudonymous identities, not a promise of anonymity from the operator. The service is not end-to-end encrypted.

## Administration and deletion

Existing staff routes provide active-user/conversation metadata, assigned-case moderation, finite bans, retention settings and audit review. Stored-message reads require an open, unexpired report and an administrator or its assigned moderator. Security-log reads require an administrator and an open report targeting that identity. Both paths commit an audit record before selecting/decrypting sensitive rows and revalidate the session/report inside the read transaction. Auditors cannot retrieve either. Forced PostgreSQL row security denies context-free reads. There is no live content monitoring or arbitrary identity/IP search.

Participants may delete a conversation for both participants or delete their entire returning identity. Identity deletion cascades credentials, saved links, invitations, guest bindings, history and security records; report identity/conversation references become null. Reports, voluntarily submitted evidence and audit records retain their separately disclosed finite deadlines. Deletion cannot revoke copies already received by another browser or erase provider backups. Staff can audit-delete reported history or an identity. Expired rows are inaccessible before bounded startup/interval cleanup physically removes them. Disabling the feature purges persistent identities in bounded batches and makes all Saved APIs unavailable except the availability notice.

Live rooms and guest credentials still reset on process restart. Only the separate returning cookie and unexpired PostgreSQL records survive. Deployment remains one process, one dyno and an in-memory Socket.IO adapter.

## Verification

`npm test` covers cookie/CSRF validation, disclosure versions, strict inputs, direct-call state boundaries, invitation replay and block/expiry races. `npm run test:db`, using an explicitly isolated `TEST_DATABASE_URL`, additionally exercises the migration, forced row security, real HTTP/socket storage, participant isolation, mutual consent, distinct receipt/read status, report-scoped staff reads, encryption, deletion cascades and restart survival. Never run these destructive integration tests against a deployed database.
