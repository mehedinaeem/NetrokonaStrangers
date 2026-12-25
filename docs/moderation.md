# Safety and moderation

Netrokona Strangers uses server-enforced controls, human report review, and an immediate exit. These are limited safeguards, not a guarantee of safety, complete abuse detection, verified evidence, absolute anonymity or permanent bans.

## Guest controls

- **End chat** immediately clears tab display/retry bodies and sends a cookie-authenticated, Origin-checked HTTP exit with the current conversation version. Socket exit is a fallback. It does not wait for database writes or ask for confirmation. A network outage can delay the server receiving any exit; existing reconnect grace bounds abandoned membership. Guests can close the tab at any time.
- **Block** records the current pair exclusion and ends contact synchronously, before attempting persistence. Both directions are excluded from future matching for those live sessions. If the database write fails, the client is told that the live block worked but its database copy was not saved. In-flight messages recheck membership after database awaits and cannot cross the ended-room boundary.
- **Report** supports harassment, sexual harassment, threats, hate speech, spam, sharing private information, impersonation, and other inappropriate behavior. The legacy `sexual-content` input maps to sexual harassment; new records use canonical categories.
- A server-held reference to the last partner permits reporting/blocking for up to five minutes after leaving, while both guest sessions remain valid. It contains only participant/conversation references and expiry, not messages. The caller must supply the known conversation version; arbitrary room/recipient IDs do not grant access. Starting/ending later conversations replaces the last reference. Expiry/session removal/restart clears it. Displayed messages are still cleared at exit; leaving does not silently preserve an evidence transcript.

Report category and internal participant references are sufficient. Optional details (1000 characters) and evidence (2000 characters combined) require an operator-provisioned database/staff encryption key, separate affirmative consent, and the disclosed report retention period. Without that setup only category reporting is offered in local development; production requires PostgreSQL.

Evidence is attached only by explicitly selecting relevant received lines from the current tab, and/or typing a relevant excerpt. Nothing is automatically attached, fetched from other rooms, or copied from all chat history. Submitted excerpts can be edited or fabricated; reviewers must not treat them as cryptographically verified transcripts. Avoid names, contact details and unrelated private information. A rejected message does not become evidence automatically.

Details and evidence use AES-256-GCM, expire with the report (default seven days, maximum 30), and are excluded from logs, lists, ordinary guest responses and auditor access. These voluntary submissions do not enable ordinary conversation storage. Ordinary message retention remains disabled by default; separately enabled moderation retention still requires operator acknowledgment, finite 1–72-hour expiry and fresh pre-chat disclosure.

Duplicate reports from the same session/conversation are suppressed in the bounded process ledger for 15 minutes, including concurrent submissions. A failed database write releases the reservation for retry. Reporting is rate-limited and does not automatically punish the reported guest: accusations are not proof.

## Automated safeguards

The local `KeywordClassifier` checks bounded text before message persistence/delivery. It normalizes NFKC, case, spacing and zero-width formatting for inspection, preserving the original text for delivery if allowed. It matches a small curated set of clear Bangla, Banglish and English abusive terms and threat phrases, plus some simple Latin substitutions. It avoids broad substring matching. Spam rules reject more than three HTTP(S) links, a character repeated 40 times, or a single token repeated at least 12 times.

**Keyword rules cannot identify all abusive messages.** They miss context, dialects, new spellings and evasions, and can flag harmless quotations or discussion. They are not an ML classifier, a claim of semantic understanding, an emergency-response service, or a permanent punishment decision. Clear feedback explains blocked text, repetition, spam and restrictions. Users can end/block/report independently of sending privileges.

The third equivalent message within 60 seconds under distinct retry IDs is rejected. Repetition uses process-keyed HMAC fingerprints, not stored plaintext. A rejected retry with the same identity/body returns the same rejection without another strike; changed retry bodies conflict. Accepted transport retries retain their existing delivery identity and do not create repetition strikes.

Defaults and finite bounds:

| Control               | Behavior                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Message rate/burst    | Existing server `CHAT_MESSAGES_PER_MINUTE` / `CHAT_MESSAGE_BURST` and global event budgets                                                                                                 |
| Connections           | Existing address/global handshake limits plus 10 handshakes per valid guest per minute; one active namespace socket per guest                                                              |
| Matchmaking           | `MATCH_ACTIONS_PER_MINUTE=12` (4–60), counting actual joins/skips; idempotent duplicate joins do not count as new matching actions                                                         |
| Strikes               | `SAFETY_STRIKE_LIMIT=3` (2–10) within five minutes; repeated rate-limit hits count at most once per reason per second                                                                      |
| Automatic restriction | `SAFETY_RESTRICTION_SECONDS=600` (60–3600); sending, typing and matching are paused, active pairing ends                                                                                   |
| Safety access         | Exit/block packets have a separate bounded event budget; HTTP exit remains independent of socket message budgets; reporting/receipts remain authenticated and rate-limited                 |
| Memory                | At most 10,000 guest safety records, 64 recent digests and 128 short-lived attempt outcomes per guest, eight fixed violation labels, 100 blocked peers per guest, 1000 report reservations |

Recent digests/attempt outcomes expire after 60 seconds; strike/action windows are bounded. Counts survive skip/leave and credential rotation for the same anonymous session so toggling the frontend or renewing a cookie cannot reset them. Guest expiry/removal/restart clears process state. No fingerprint, raw address, device information, chat body or model input is persisted by automatic detection. Existing bounded HMAC address keys support rate limits only and never enter database records/logs.

Automatic restrictions apply immediately in memory and persist only a finite ban-row marker (`automatic=true`), safe reason label, anonymous subject reference and audit event. They do not revoke an otherwise valid guest credential, so expiry or authorized staff revocation can restore matching. Persistence failure does not disable the current live restriction. Manual staff bans/restrictions remain finite, reason-based, attributed and audited; revocation does not resurrect an already revoked credential.

## Staff review

The private report queue includes server-derived severity, prioritizing critical/high cases and then older reports. Threats start critical; sexual harassment, hate speech and private-information reports high; spam low; others medium. Guests cannot supply severity. Authorized staff can triage severity, claim cases, record decisions, apply finite restrictions/bans and revoke them.

Only administrators or the assigned moderator on an open, unexpired case may read its optional details/evidence, retained text or private notes for the explicit `investigate_report` purpose. Each read commits an audit before returning plaintext. Auditors see metadata only. Resolving/expiring a case closes content access. Audit, decryption or database failure returns no content. There is no live-monitoring feed, arbitrary conversation browser or access to unreported private chats.

Private moderator notes are capped at 10 notes of 500 characters per case. Their author/time come from the server. Notes are encrypted under the staff key, expire with the case, are absent from queue/list/audit plaintext, and are shown only through the same purpose/assignment gate. Do not paste conversation transcripts or personal information into notes. Note creation and severity/decision changes commit corresponding audit events atomically. An administrator's audited case-content deletion clears details, evidence, notes and retained ciphertext together.

## Extending classification

`server/src/modules/moderation/classifier.ts` defines the local `SafetyClassifier` interface and its versioned structured verdict. `Moderation` accepts a classifier pipeline through its constructor. A future reviewed, local multilingual classifier can implement that contract without changing guest authentication, pairing, evidence consent or storage policy. No paid/external AI call or model dependency is included.

Current classification is synchronous and text-bounded. An asynchronous ML adapter must add strict input/concurrency/memory/deadline limits, cancellation, generic error handling, and room/session revalidation after every await; it must never log, retain, train on or send chat text to an external provider without a separate reviewed/disclosed policy. Adding a classifier must not silently enable transcripts or replace human case review.

## Anonymous-session limitations

Blocks and bans identify only expiring anonymous sessions. Deleting cookies, using a different browser/context, session expiration or a dyno restart can create a new identity and bypass a session-scoped block/ban. Retained rows are not a permanent person identifier. The platform deliberately does not add invasive IP tracking, device fingerprinting, accounts or mandatory personal information to pretend permanent enforcement is possible. Address limits can affect shared local networks and do not establish who a person is. One process/dyno remains required; a shared database alone does not coordinate live safety/matching state across dynos.

## Verification and deployment

Apply reviewed migration `0008_safety_moderation.sql` explicitly after building (`npm run db:migrate`), before starting the new server. It adds finite encrypted case fields, severity/index/constraints, the automatic-restriction flag and new audit actions, and maps legacy sexual-content categories. There is no runtime DDL or production filesystem storage.

`npm test` includes direct-socket bypass, multilingual/normalization, retry deduplication, repetition, extension, bounded-state, matchmaking and HTTP exit tests. `npm run test:db` uses only a guarded isolated UTF-8 PostgreSQL database and checks encryption, staff purpose/assignment/severity/note bounds, audits, restriction revocation, and immediate contact termination despite delayed/failing persistence. See [staff operations](administration.md) and [database retention](database.md).
