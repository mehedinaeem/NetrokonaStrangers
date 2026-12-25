# Server-authoritative matchmaking

The engine in `server/src/modules/matchmaking/service.ts` owns guest state transitions and logical conversation membership through the chat room store. Runtime supplies authenticated unique guest identities, active-presence checks, block/expiry checks and typed event delivery. Guests never supply a peer identity or room membership.

## States

| State        | Meaning                                            | Allowed exits                                                                  |
| ------------ | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| IDLE         | Connected guest, no queue entry or room            | Join → WAITING; disconnect → DISCONNECTED                                      |
| WAITING      | Connected guest in the queue exactly once          | Pair → MATCHED; cancel/60-second timeout → IDLE; disconnect → DISCONNECTED     |
| MATCHED      | Both members connected in exactly one logical room | Skip/end → IDLE; either transport lost → RECONNECTING                          |
| RECONNECTING | Pair reserved while one/both members reconnect     | Reconnect within grace → MATCHED; grace expiry/skip/end → IDLE or DISCONNECTED |
| DISCONNECTED | No active connection, queue entry or room          | Valid guest reconnect → IDLE                                                   |

When both members are offline the room remains only for the bounded reconnect window. Each offline member has a fixed deadline, and the earliest deadline ends the pair. Repeated close callbacks cannot extend the deadline. Reconnect checks deadlines directly, so racing the one-second sweeper cannot revive an abandoned room. No transcript is stored or fetched for reconnection. An unconfirmed in-tab message may be retried with its original server ID; see [messaging](messaging.md) for acknowledgment and deduplication semantics.

## Selection and complexity

A dense indexed pool and one pool per interest provide O(1) insertion/deletion and randomized traversal without copying the whole queue. `crypto.randomInt` chooses traversal offsets. Shared interests are preferred; mismatched nonempty interests get a three-second preference window, then general matching is eligible. No-interest guests are eligible for immediate general matching. Neither shared-interest matching nor Netrokona residency is guaranteed.

Exclusions can require a linear scan: disconnected/expired guests, blocked pairs, self, active room members and the most recent peer are excluded. Prefer pairs that are new for both guests, then a new peer for the initiating guest, then a repeat only when no eligible alternative exists. This allows two guests alone to reconnect while avoiding immediate repeats when alternatives are waiting. Prior peers and blocks exist only for the current anonymous sessions; no persistent identity is created.

Queue TTL is 60 seconds from the first join. Duplicate joins do not renew TTL, alter interests or create another queue entry; matched joins only resend that guest's current match. The one-second sweep prunes expired/offline entries and runs at most 32 matching attempts per tick, rotating the starting index so excluded groups do not monopolize fallback work. Join/skip also attempt matching synchronously. Worst-case exclusion scans are O(n) per attempt, bounded by the configured active-guest capacity (500 by default), with bounded per-tick work. There is no unbounded polling worker per guest and no queue cloning on each join.

## Events and ordering

Public event types and strict Zod schemas are in `shared/src/index.ts`.

| Direction       | Event                 | Payload                                                                         |
| --------------- | --------------------- | ------------------------------------------------------------------------------- |
| Client → server | `matchmaking:join`    | `{ interests?: Interest[] }`, at most 3 distinct allowed interests              |
| Client → server | `matchmaking:cancel`  | `{}`; affects WAITING only; cannot tear down an already committed match         |
| Client → server | `matchmaking:skip`    | `{ conversationId }`; atomic end + requeue of requester only                    |
| Client → server | `chat:leave`          | `{ conversationId }` while matched; `{}` may cancel a queue                     |
| Server → client | `matchmaking:state`   | `{ state, reason? }`; authoritative state snapshot                              |
| Server → client | `matchmaking:waiting` | `{ since }`; timestamp of original join                                         |
| Server → client | `matchmaking:matched` | `{ conversationId, startedAt, resumed }`                                        |
| Server → client | `chat:partner-left`   | `{ reason, temporary }`; temporary disconnects retain the room until grace ends |
| Server → client | `presence:update`     | `{ online }`; unique authenticated active guest count                           |

`matchmaking:skip` and matched `chat:leave` carry an expected conversation version, not an authorization claim. The server first derives membership from the authenticated guest, compares this expected ID with that guest's actual room, and does nothing if they differ. Stale duplicate skips/leaves therefore cannot end a newly assigned room. Messages and typing events also require the expected conversation ID; delayed packets from an old room cannot leak to a new stranger. A room ID alone never permits reading, sending, joining or affecting another pair. Unknown room/recipient fields fail validation; no generic Socket.IO room-join handler exists. Unpredictable UUID room IDs are separate from guest credentials.

Selection, validation, queue removal, exclusive assignment and skip/end cleanup execute synchronously with no `await` between reads and writes. JavaScript's single event loop serializes competing handlers. Both queue removals and room assignments commit before matched notifications. A delayed cancel after matching is a no-op. When two partners race to skip the same room, the first committed operation wins; stale requests cannot affect later matches. The other guest returns to IDLE and explicitly chooses whether to search again. Existing rate limits still apply to repeated requests.

## Frontend and presence

Start Chat is enabled only after the 18+/rules checkbox and initial session check. Clicking it creates/resumes a cookie-only guest and joins when the authenticated socket connects. Search cancellation, Next stranger, Find another stranger, End chat, reporting and blocking invoke server events. The UI derives connectivity and pair membership from server states. It never predicts a successful match. Leaving the chat route ends/cancels the current conversation and clears local text. Recent messages stay in tab memory only (up to 200), with no browser-storage transcript.

An existing valid guest session is restored after refresh. One active application connection is allowed per guest; another tab using the same cookie is rejected rather than increasing presence or taking over. The presence service uses a Set keyed by internal guest identity, not socket IDs, and removes guests on disconnect/expiry/revocation. Updates to authenticated clients coalesce within 250 ms; anonymous homepage views poll the real endpoint every ten seconds. Counts can therefore briefly lag transport changes, but never include fabricated users, bots, disconnected grace reservations or duplicate sockets. A homepage view without an accepted guest session does not count as an active chat guest.

## Single-dyno limitations

Live authentication/pairing state belongs to one Node.js process with one in-memory Socket.IO adapter. PostgreSQL metadata/moderation records can survive restarts only within their configured retention; see [database design](database.md). A dyno restart loses live credentials, queue entries, rooms, recent-peer hints and volatile moderation caches; stored reports/blocks retain their finite database expiry. Clients with stale cookies receive 401 and must accept the rules again. No conversation recovery across restarts or transcript replay is provided. Do not run clustering, multiple web processes or more than one web dyno: each would create isolated queues and inconsistent presence/session state. Horizontal scaling requires a reviewed shared session store, distributed pairing coordination, socket adapter and reconnect policy before deployment. Capacity limits and tests are safeguards, not a measured guarantee of Basic-dyno throughput.

Tests cover 12 concurrent real socket joins, repeated join/cancel/skip requests, stale room guards, cancel-versus-match races, cross-guest injection, stale message/typing isolation after skips, random candidate selection, shared-interest fallback, previous-peer preference, block enforcement, all five states, strict reconnect deadlines, cleanup and 2,000 deterministic event interleavings with queue/room invariants checked after each operation.
