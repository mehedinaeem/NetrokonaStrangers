# Text messaging protocol and privacy

Only the two authenticated members of a current logical conversation can send messages, typing events or receipt acknowledgments. The server derives peers from its room store and checks both guest sessions on every action. Public conversation IDs are version guards, not credentials or a way to join/browse a room. Text, IDs, cookies, IPs and internal guest identifiers are never written to application logs. There are no profiles, history endpoints, media uploads, file sharing, voice, video or service workers.

## Wire contract

| Event                  | Payload / meaning                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Client `chat:message`  | `{ conversationId, clientMessageId, text }`; both IDs are UUIDs; the retry ID is unique per logical message, reused for retries |
| Message acknowledgment | `{ ok: true, message: { conversationId, clientMessageId, id, sentAt, delivery, deliveredAt? } }` or `{ ok: false, code }`       |
| Server `chat:message`  | `{ conversationId, id, text, sentAt, side }`; self echoes additionally include the sender's own `clientMessageId`               |
| Client `chat:received` | `{ conversationId, id }`; only that message's recipient can acknowledge it                                                      |
| Server `chat:receipt`  | `{ conversationId, id, deliveredAt }`; emitted only to the original sender                                                      |
| Client `chat:typing`   | `{ conversationId, typing }`; membership validated and rate limited                                                             |
| Server `chat:typing`   | `{ conversationId, typing }`; routed only to the current peer; stale-room updates ignored by the UI                             |
| Server `chat:config`   | `{ maxMessageLength, typingTimeoutMs, serverTime }`; public policy and clock reference sent on connect                          |

All IDs and timestamps for accepted messages come from the server. `clientMessageId` is only a sender-generated random idempotency key; it cannot select the public message ID, timestamp or recipient. Neither this key nor internal session identifiers are sent to the stranger. All client payloads use strict shared Zod schemas. Text is trimmed and must be nonempty, well-formed Unicode without unsupported control characters. Tabs/newlines, Bangla joiners, English and emoji are supported. Length uses JavaScript UTF-16 code units consistently in server validation and the textarea counter; some emoji use multiple units.

“Sending” is a local request in progress. “Sent” means the server accepted the message; it does not prove the recipient received it. “Delivered” means the recipient's application acknowledged receiving the message, not that a person read it. Delivery acknowledgment is not durable storage or an end-to-end encryption guarantee. A dishonest recipient can acknowledge its own receipt without reading it.

## Retry semantics

For each live conversation, the server retains a bounded ledger keyed by internal sender + client retry UUID. A ledger entry contains a server message ID/timestamp, recipient reference, keyed HMAC of normalized text, attempt time and optional delivery time. It contains no message body. A retry with the same key and text returns the same server ID and timestamp; a changed body fails `DUPLICATE_CONFLICT`. Keys are scoped to the sender and the room. Ended-room packets fail membership checks before the ledger is considered.

Immediate repeated submissions are coalesced. Until recipient receipt is acknowledged, a sender retry at least one second after the last attempt may redeliver the supplied body with the same server ID. The browser acknowledges duplicates but renders each incoming ID once per current room, even if that line has scrolled out of the 200-message display buffer. Already delivered messages are not rebroadcast. This handles lost sender acknowledgments and lost recipient receipts without storing plaintext or displaying duplicate lines.

The frontend retries up to three attempts for an outgoing message, using its original key/body/version, and offers an explicit Retry control when unconfirmed or failed. Connected requests time out after four seconds; missing receipts may trigger another attempt after 4.5 seconds. All attempts still consume abuse budgets. Retry does not buffer arbitrary offline user input: the composer is disabled while disconnected, existing unsent draft text remains local, and only already submitted messages are retried within the same valid conversation. Pending messages, timers and deduplication sets are cleared when the pair ends/changes or the component lifecycle ends.

A short socket interruption preserves in-tab messages and retry keys while the server's bounded reconnect grace remains valid. Refresh loses the tab's message/deduplication/retry memory; it may resume a still-valid pair but does not fetch a transcript. A retry still outstanding in the other participant's tab can deliver an unconfirmed message after refresh. There is no durable exactly-once guarantee across tab refresh, server restart, expired sessions or ended rooms. A disconnect after acceptance may leave delivery unconfirmed; the UI does not falsely label it delivered.

## Limits

| Environment variable            | Default | Meaning                                                                                    |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `MAX_MESSAGE_LENGTH`            | 2000    | UTF-16 units after trim; configurable 1–4000 under the transport payload cap               |
| `CHAT_MESSAGES_PER_MINUTE`      | 60      | Per guest; includes message retry attempts and invalid submissions                         |
| `CHAT_MESSAGE_BURST`            | 8       | New messages per guest per second                                                          |
| `MAX_MESSAGES_PER_CONVERSATION` | 1000    | Total accepted unique messages per pair; receipt ledger cap                                |
| `TYPING_TIMEOUT_MS`             | 3500    | Automatic typing expiry, configurable 1000–10000 ms                                        |
| `SOCKET_EVENTS_PER_MINUTE`      | 300     | Aggregate packet cap, including receipts and typing; separate 20-packet/second cap remains |

The ledger does not evict old keys mid-conversation, which would permit old retries to create duplicates. At capacity, new messages fail `MESSAGE_LIMIT`; retries of existing keys remain recognized. Start a fresh conversation to continue. Other session, connection, transport and packet limits still apply. Invalid flood traffic cannot bypass limits by changing message IDs. Rate limits are process-local on the single dyno.

## UI behavior

Text is rendered through React text nodes with `white-space: pre-wrap` and safe line wrapping. HTML/script-like text stays text; no HTML injection, Markdown renderer, link previews or media elements are used. The sender's line reconciles pending state, self echo, acceptance and receipt into one item; late acknowledgments cannot downgrade a delivered status. Server clock offset and the server's conversation start time drive the duration display.

Incoming messages scroll to the bottom only if the user is already near it. New outgoing messages bring their own line into view. Reading earlier messages preserves scroll position and shows a new-message control. Messages received in a background/unfocused tab or while scrolled up increment unread count and the document title. Focusing at the bottom or clicking the unread control clears the count. No message text appears in the title or an external notification.

Typing is throttled in the browser, expires on the server and browser, and clears on sending/disconnect/end. Server typing state contains only a deadline, not draft text. Connection status and skip/end controls use the existing server-authoritative matchmaking state machine.

## Retention and deployment limits

The server reads message bodies to validate and route them; message text exists transiently in transport/serialization buffers. Its default mode does not persist a transcript or write message rows. The retry ledger never retains plaintext bodies, and message text is never logged. Explicitly enabled encrypted moderation retention is separately disclosed and governed by [database policy](database.md); it is not a public history or reconnect backlog. Delivery metadata and typing deadlines remain only in bounded process memory until the conversation ends (including guest expiry/revocation, grace expiry, skip, block or shutdown). Default guest validity is 30 minutes from issue/renewal; renewal ends the current conversation. No public or admin endpoint exposes this ledger.

The browser keeps at most 200 displayed lines and 200 pending outgoing bodies in memory, plus bounded current-room message-ID metadata. Delivered outgoing bodies leave the retry map; display text remains only until navigation/end/refresh or display eviction. Neither localStorage, sessionStorage nor service-worker caches store chat text. Only theme/language preferences use localStorage. Hosting providers may independently process network metadata; absolute anonymity is not promised.

All receipts, room membership and retry state disappear on dyno restart. This implementation assumes one Node.js web process and one in-memory Socket.IO adapter. Multi-dyno operation requires shared session/coordination and an explicit revised delivery/retention design; do not scale horizontally as-is.

Optional sound/notification preferences never include message content in alerts. Drafts can survive a temporary interruption in current-tab memory, but are not in the PWA cache or an offline outbox. See [usability and offline behavior](usability-and-pwa.md).
