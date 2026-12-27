import { normalizeInterests } from '@nazrul-stranger/shared';
import { randomInt } from 'node:crypto';
import type {
  Interest,
  MatchmakingState,
  PartnerLeftReason,
  ServerEvents,
  MatchmakingStatus,
} from '@nazrul-stranger/shared';
import { Chat } from '../chat/service.js';
import { RandomPool } from './pool.js';
type GuestState = {
  state: MatchmakingState;
  interests: Interest[];
  since: number;
  reconnectUntil?: number;
  previousPeer?: string;
};
type Notify = <K extends keyof ServerEvents>(
  id: string,
  event: K,
  payload: Parameters<ServerEvents[K]>[0],
) => void;
export class Matchmaking {
  private guests = new Map<string, GuestState>();
  private waiting = new RandomPool();
  private byInterest = new Map<Interest, RandomPool>();
  private cursor = 0;
  onAttempt: () => void = () => {};
  onUnsuccessful: () => void = () => {};
  onWaitSample: (ms: number) => void = () => {};
  constructor(
    readonly rooms: Chat,
    private connected: (id: string) => boolean,
    private eligible: (first: string, second: string) => boolean,
    private notify: Notify,
    private now: () => number = Date.now,
    private random: (max: number) => number = randomInt,
    readonly options = {
      interestWaitMs: 3000,
      queueTtlMs: 60000,
      reconnectGraceMs: 20000,
    },
  ) {}
  get queueSize() {
    return this.waiting.size;
  }
  state(id: string): MatchmakingState {
    return this.guests.get(id)?.state ?? 'DISCONNECTED';
  }
  private entry(id: string) {
    let entry = this.guests.get(id);
    if (!entry) {
      entry = { state: 'DISCONNECTED', interests: [], since: this.now() };
      this.guests.set(id, entry);
    }
    return entry;
  }
  private transition(
    id: string,
    state: MatchmakingState,
    reason?: MatchmakingStatus['reason'],
  ) {
    this.entry(id).state = state;
    this.notify(id, 'matchmaking:state', {
      state,
      ...(reason ? { reason } : {}),
    });
  }
  private removeWaiting(id: string) {
    this.waiting.delete(id);
    for (const pool of this.byInterest.values()) pool.delete(id);
  }
  private announceRoom(id: string, resumed: boolean) {
    const room = this.rooms.get(id);
    if (!room) return;
    this.notify(id, 'matchmaking:matched', {
      conversationId: room.id,
      startedAt: room.startedAt,
      resumed,
    });
  }
  connect(id: string) {
    const entry = this.entry(id);
    const room = this.rooms.get(id);
    this.removeWaiting(id);
    // Check the deadline here as well as in the sweep: reconnects cannot extend grace by racing a timer.
    if (
      room &&
      room.members.some(
        (member) =>
          (this.guests.get(member)?.reconnectUntil ?? Infinity) <= this.now(),
      )
    )
      this.end(id, 'disconnected');
    entry.reconnectUntil = undefined;
    if (this.rooms.get(id)) {
      const peer = this.rooms.peer(id)!;
      const state = this.connected(peer) ? 'MATCHED' : 'RECONNECTING';
      this.transition(id, state);
      this.announceRoom(id, true);
      this.transition(peer, state);
    } else this.transition(id, 'IDLE');
  }
  disconnect(id: string) {
    const entry = this.guests.get(id);
    if (!entry || entry.reconnectUntil !== undefined) return;
    const wasWaiting = entry.state === 'WAITING';
    this.removeWaiting(id);
    if (this.rooms.get(id)) {
      entry.reconnectUntil = this.now() + this.options.reconnectGraceMs;
      this.transition(id, 'RECONNECTING');
      const peer = this.rooms.peer(id)!;
      this.transition(peer, 'RECONNECTING');
      this.notify(peer, 'chat:typing', {
        conversationId: this.rooms.get(id)!.id,
        typing: false,
      });
      this.notify(peer, 'chat:partner-left', {
        reason: 'disconnected',
        temporary: true,
      });
    } else {
      this.transition(id, 'DISCONNECTED');
      if (wasWaiting) this.onUnsuccessful();
    }
  }
  join(id: string, interests: Interest[]) {
    interests = normalizeInterests(interests);
    const entry = this.entry(id);
    if (!this.connected(id)) return;
    if (this.rooms.get(id)) {
      this.announceRoom(id, true);
      this.transition(id, entry.state);
      return;
    }
    if (entry.state === 'WAITING') {
      this.notify(id, 'matchmaking:waiting', { since: entry.since });
      return;
    }
    entry.interests = [...interests];
    entry.since = this.now();
    entry.reconnectUntil = undefined;
    this.waiting.add(id);
    for (const interest of interests) {
      let pool = this.byInterest.get(interest);
      if (!pool) {
        pool = new RandomPool();
        this.byInterest.set(interest, pool);
      }
      pool.add(id);
    }
    this.transition(id, 'WAITING');
    this.onAttempt();
    this.notify(id, 'matchmaking:waiting', { since: entry.since });
    this.tryMatch(id);
  }
  private canPair(first: string, second: string) {
    return (
      first !== second &&
      this.state(first) === 'WAITING' &&
      this.state(second) === 'WAITING' &&
      this.connected(first) &&
      this.connected(second) &&
      !this.rooms.get(first) &&
      !this.rooms.get(second) &&
      this.now() - this.entry(second).since < this.options.queueTtlMs &&
      this.eligible(first, second)
    );
  }
  private tryMatch(id: string) {
    if (this.state(id) !== 'WAITING' || !this.connected(id)) return;
    const entry = this.entry(id);
    const nonRepeat = (peer: string) =>
      this.canPair(id, peer) &&
      entry.previousPeer !== peer &&
      this.entry(peer).previousPeer !== id;
    // Randomize which interest pool is examined first. Typical selection is O(1); exclusions may scan a pool.
    let peer: string | undefined;
    const offset = entry.interests.length
      ? this.random(entry.interests.length)
      : 0;
    for (let index = 0; index < entry.interests.length && !peer; index++)
      peer = this.byInterest
        .get(entry.interests[(index + offset) % entry.interests.length]!)
        ?.find(nonRepeat, this.random);
    // Prefer any alternative to an immediate repeat, including guests with different interests.
    peer ??= this.waiting.find(nonRepeat, this.random);
    peer ??= this.waiting.find(
      (candidate) =>
        candidate !== entry.previousPeer && this.canPair(id, candidate),
      this.random,
    );
    peer ??= this.waiting.find(
      (candidate) => this.canPair(id, candidate),
      this.random,
    );
    if (!peer) return;
    const candidate = this.entry(peer);
    const shared = entry.interests.some((interest) =>
      candidate.interests.includes(interest),
    );
    if (
      !shared &&
      entry.interests.length &&
      candidate.interests.length &&
      this.now() - Math.min(entry.since, candidate.since) <
        this.options.interestWaitMs
    )
      return;
    if (!this.canPair(id, peer)) return;
    // No await occurs between eligibility, queue removal and room assignment: one event-loop transaction.
    this.removeWaiting(id);
    this.removeWaiting(peer);
    this.rooms.start(id, peer);
    this.onWaitSample(this.now() - entry.since);
    this.onWaitSample(this.now() - candidate.since);
    entry.state = 'MATCHED';
    candidate.state = 'MATCHED';
    this.transition(id, 'MATCHED');
    this.transition(peer, 'MATCHED');
    this.announceRoom(id, false);
    this.announceRoom(peer, false);
  }
  direct(first: string, second: string) {
    if (
      first === second ||
      this.state(first) !== 'IDLE' ||
      this.state(second) !== 'IDLE' ||
      !this.connected(first) ||
      !this.connected(second) ||
      this.rooms.get(first) ||
      this.rooms.get(second) ||
      !this.eligible(first, second)
    )
      return false;
    this.rooms.start(first, second);
    this.entry(first).state = 'MATCHED';
    this.entry(second).state = 'MATCHED';
    this.transition(first, 'MATCHED');
    this.transition(second, 'MATCHED');
    this.announceRoom(first, false);
    this.announceRoom(second, false);
    return true;
  }
  cancel(id: string) {
    if (this.state(id) !== 'WAITING') return;
    this.removeWaiting(id);
    this.transition(
      id,
      this.connected(id) ? 'IDLE' : 'DISCONNECTED',
      'cancelled',
    );
    this.onUnsuccessful();
  }
  skip(id: string, expectedConversationId: string) {
    if (this.rooms.get(id)?.id !== expectedConversationId) return;
    const interests = [...this.entry(id).interests];
    this.end(id, 'skipped');
    this.join(id, interests);
  }
  leave(id: string, expectedConversationId?: string) {
    if (
      expectedConversationId &&
      this.rooms.get(id)?.id !== expectedConversationId
    )
      return;
    if (this.state(id) === 'WAITING') this.cancel(id);
    else this.end(id, 'left');
  }
  end(id: string, reason: PartnerLeftReason) {
    this.removeWaiting(id);
    const room = this.rooms.end(id, reason);
    if (!room) return;
    for (const member of room.members)
      this.entry(member).state = this.connected(member)
        ? 'IDLE'
        : 'DISCONNECTED';
    for (const member of room.members) {
      const entry = this.entry(member);
      entry.previousPeer = room.members.find((other) => other !== member);
      entry.reconnectUntil = undefined;
      this.transition(
        member,
        this.connected(member) ? 'IDLE' : 'DISCONNECTED',
        reason,
      );
      if (member !== id)
        this.notify(member, 'chat:partner-left', { reason, temporary: false });
    }
  }
  sweep() {
    const now = this.now();
    for (const [id, entry] of this.guests) {
      if (entry.reconnectUntil !== undefined && entry.reconnectUntil <= now)
        this.end(id, 'disconnected');
      if (
        entry.state === 'WAITING' &&
        (!this.connected(id) || now - entry.since >= this.options.queueTtlMs)
      ) {
        this.removeWaiting(id);
        this.transition(
          id,
          this.connected(id) ? 'IDLE' : 'DISCONNECTED',
          'timeout',
        );
        this.onUnsuccessful();
      }
    }
    // Bounded per-tick matching work; rotate the starting point so a blocked group cannot starve later guests.
    const batch: string[] = [];
    const ids = this.waiting.values();
    let index = 0;
    const size = this.waiting.size;
    if (!size) {
      this.cursor = 0;
      return;
    }
    this.cursor %= size;
    for (const id of ids) {
      if (index++ >= this.cursor && batch.length < 32) batch.push(id);
    }
    this.cursor = (this.cursor + Math.max(1, batch.length)) % size;
    for (const id of batch) this.tryMatch(id);
  }
  forget(id: string, reason: PartnerLeftReason = 'expired') {
    this.cancel(id);
    this.end(id, reason);
    this.guests.delete(id);
    for (const entry of this.guests.values())
      if (entry.previousPeer === id) entry.previousPeer = undefined;
  }
  clear() {
    this.guests.clear();
    this.waiting.clear();
    this.byInterest.clear();
  }
}
