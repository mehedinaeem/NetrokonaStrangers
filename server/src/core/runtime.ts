import { SavedService } from '../modules/saved/service.js';
import { AdminService } from '../modules/administration/service.js';
import type { Persistence } from '../db/persistence.js';
import { retentionPolicy } from '../db/policy.js';
import type { Server, Socket } from 'socket.io';
import type {
  ClientEvents,
  ServerEvents,
  ErrorCode,
  Interest,
  PartnerLeftReason,
  MessageRequest,
  ReportRequest,
} from '@nazrul-stranger/shared';
import type { Environment } from '../config/env.js';
import { GuestSessions, type RemovalReason } from '../modules/guests/store.js';
import { Presence } from '../modules/presence/service.js';
import { Matchmaking } from '../modules/matchmaking/service.js';
import { Chat } from '../modules/chat/service.js';
import { Moderation } from '../modules/moderation/service.js';
import { Analytics } from '../modules/analytics/service.js';
import {
  GeoResolver,
  geoEntries,
  unknownGeo,
  type GeoDimensionEntry,
  type GeoLookup,
} from '../modules/analytics/geo.js';
import type { GeoBatchItem } from '../modules/analytics/store.js';
import { dayAt } from '../modules/analytics/metrics.js';
import { RateLimiter } from './rate-limit.js';
import { AppError } from './errors.js';
import { logger, type Logger } from './logger.js';
export type SocketData = { guestId: string; tokenHash: string };
export type AppSocket = Socket<
  ClientEvents,
  ServerEvents,
  Record<string, never>,
  SocketData
>;
export type AppIO = Server<
  ClientEvents,
  ServerEvents,
  Record<string, never>,
  SocketData
>;
export class Runtime {
  readonly saved?: SavedService;
  readonly sessions: GuestSessions;
  readonly presence = new Presence();
  readonly matchmaking: Matchmaking;
  readonly chat: Chat;
  readonly moderation: Moderation;
  readonly analytics = new Analytics();
  readonly geo: GeoResolver;
  readonly limiter: RateLimiter;
  private countTimer?: ReturnType<typeof setTimeout>;
  private pendingCounts = new Map<
    string,
    { at: Date; delta: import('../modules/analytics/metrics.js').Delta }
  >();
  private pendingGeo = new Map<
    string,
    { at: Date; items: Map<string, GeoBatchItem> }
  >();
  // Ephemeral coarse location labels in process memory only; never persisted per guest or containing raw IPs.
  private guestGeo = new Map<string, GeoLookup>();
  droppedAnalyticsBatches = 0;
  private recentPairs = new Map<
    string,
    { conversationId: string; peer: string; expiresAt: number }
  >();
  private sockets = new Map<string, AppSocket>();
  private timer?: ReturnType<typeof setInterval>;
  private presenceTimer?: ReturnType<typeof setTimeout>;
  private io?: AppIO;
  readonly administration: AdminService;
  eventLoopDelayMs = 0;
  private lastSweep = 0;
  closing = false;
  constructor(
    readonly env: Environment,
    readonly log: Logger = logger,
    readonly now: () => number = Date.now,
    readonly persistence?: Persistence,
  ) {
    this.sessions = new GuestSessions(env, now);
    this.geo = new GeoResolver(env.GEOIP_DB_PATH);
    if (persistence && env.SAVED_STRANGERS_ENABLED === 'true') {
      this.saved = new SavedService(this);
      persistence.afterMaintenance = () => this.saved!.initialize();
    }
    this.chat = new Chat(now, env.MAX_MESSAGES_PER_CONVERSATION);
    this.chat.onStart = (room) => {
      const retain =
        env.MESSAGE_RETENTION_MODE === 'moderation' &&
        room.members.every(
          (id) =>
            this.sessions.byId(id)?.policyVersion ===
            retentionPolicy(env).version,
        );
      const first = this.saved?.bindings.get(room.members[0]),
        second = this.saved?.bindings.get(room.members[1]);
      this.countConversationGeo(room.members);
      if (persistence)
        persistence.event(async () => {
          await persistence.repository.startChat(room, retain);
          if (first && second)
            await this.saved!.repository.start(room, [first.id, second.id]);
        });
    };
    this.chat.onEnd = (room, reason) => {
      const endedAt = now();
      for (const id of room.members)
        this.recentPairs.set(id, {
          conversationId: room.id,
          peer: room.members.find((m) => m !== id)!,
          expiresAt: now() + 300000,
        });
      if (persistence)
        persistence.event(() =>
          (async () => {
            await persistence.repository.endChat(room, endedAt, reason);
            await this.saved?.repository.end(room.id);
          })(),
        );
    };
    this.matchmaking = new Matchmaking(
      this.chat,
      (id) => this.presence.has(id),
      (first, second) =>
        (this.saved?.eligible(first, second) ?? true) &&
        !this.administration?.platform.maintenance &&
        !this.persistence?.banned.has(first) &&
        !this.persistence?.banned.has(second) &&
        Boolean(this.sessions.byId(first)) &&
        Boolean(this.sessions.byId(second)) &&
        this.moderation.canMatch(first, second),
      (id, event, payload) => {
        if (
          event === 'matchmaking:matched' &&
          !(payload as { resumed: boolean }).resumed &&
          this.chat.get(id)?.members[0] === id
        )
          this.analytics.increment('matches');
        // All effects happen after the engine commits the membership transition.
        this.sockets
          .get(id)
          ?.emit(
            event,
            ...([payload] as Parameters<ServerEvents[typeof event]>),
          );
      },
      now,
      undefined,
      {
        interestWaitMs: 3000,
        queueTtlMs: 60000,
        reconnectGraceMs: env.RECONNECT_GRACE_SECONDS * 1000,
      },
    );
    this.moderation = new Moderation(now, {
      strikeLimit: env.SAFETY_STRIKE_LIMIT,
      restrictionMs: env.SAFETY_RESTRICTION_SECONDS * 1000,
      matchActions: env.MATCH_ACTIONS_PER_MINUTE,
    });
    this.moderation.onRestriction = (id, restriction) => {
      this.matchmaking.cancel(id);
      this.end(id, 'left');
      this.sockets
        .get(id)
        ?.emit('moderation:restriction', { until: restriction.until });
      if (persistence)
        persistence.event(() =>
          persistence.repository.automaticRestriction(
            id,
            restriction.until,
            restriction.reason,
          ),
        );
    };
    this.limiter = new RateLimiter(now);
    this.sessions.onRemove = (id, reason) => this.terminate(id, reason);
    this.administration = new AdminService(this);
    this.matchmaking.onWaitSample = (ms) => {
      this.analytics.observeWait(ms);
      this.count({
        wait_total_ms: Math.max(0, Math.floor(ms)),
        wait_samples: 1,
      });
    };
    this.matchmaking.onAttempt = () => this.count({ match_attempts: 1 });
    this.matchmaking.onUnsuccessful = () => this.count({ failed_matches: 1 });
  }
  observeGuestGeo(guestId: string, rawIp: string) {
    if (
      !this.guestGeo.has(guestId) &&
      this.guestGeo.size >= this.env.MAX_SESSIONS
    )
      return;
    this.guestGeo.set(guestId, this.geo.lookup(rawIp));
  }
  countGeo(geo: GeoLookup, kind: 'visits' | 'conversations') {
    if (!this.persistence || this.closing) return;
    this.count({
      [kind === 'visits'
        ? `geo_${geo.scope}_visits`
        : `geo_${geo.scope}_conversations`]: 1,
    });
    this.batchGeoEntries(geoEntries(geo), kind);
  }
  private countConversationGeo(members: readonly [string, string]) {
    if (!this.persistence || this.closing) return;
    const locations = members.map(
      (id) => this.guestGeo.get(id) ?? unknownGeo(),
    );
    const scopes = new Set(locations.map((loc) => loc.scope));
    const scopeDelta: import('../modules/analytics/metrics.js').Delta = {};
    for (const scope of scopes) {
      const key = `geo_${scope}_conversations` as const;
      scopeDelta[key] = (scopeDelta[key] ?? 0) + 1;
    }
    this.count(scopeDelta);
    const seen = new Map<string, GeoDimensionEntry>();
    for (const loc of locations)
      for (const entry of geoEntries(loc))
        seen.set(
          `${entry.dimension}:${entry.countryCode}:${entry.label}`,
          entry,
        );
    this.batchGeoEntries([...seen.values()], 'conversations');
  }
  private batchGeoEntries(
    entries: GeoDimensionEntry[],
    kind: 'visits' | 'conversations',
  ) {
    if (!this.persistence || this.closing || !entries.length) return;
    const at = new Date(this.now());
    const day = dayAt(at.getTime());
    let batch = this.pendingGeo.get(day);
    if (!batch) {
      if (this.pendingGeo.size >= 2) this.flushCounts();
      batch = { at, items: new Map() };
      this.pendingGeo.set(day, batch);
    }
    for (const entry of entries) {
      const key = `${entry.dimension}:${entry.countryCode}:${entry.label}`;
      const existing = batch.items.get(key);
      if (existing) {
        existing[kind] = Math.min(Number.MAX_SAFE_INTEGER, existing[kind] + 1);
      } else if (batch.items.size < 500) {
        batch.items.set(key, {
          ...entry,
          visits: kind === 'visits' ? 1 : 0,
          conversations: kind === 'conversations' ? 1 : 0,
        });
      }
    }
    if (batch.items.size >= 500) {
      this.flushCounts();
      return;
    }
    if (!this.countTimer) {
      this.countTimer = setTimeout(() => this.flushCounts(), 5000);
      this.countTimer.unref();
    }
  }
  count(delta: import('../modules/analytics/metrics.js').Delta) {
    if (!this.persistence || this.closing) return;
    const at = new Date(this.now());
    const hour = at.toISOString().slice(0, 13);
    let batch = this.pendingCounts.get(hour);
    if (!batch) {
      if (this.pendingCounts.size >= 2) this.flushCounts();
      batch = { at, delta: {} };
      this.pendingCounts.set(hour, batch);
    }
    for (const [key, value] of Object.entries(delta)) {
      const metric = key as keyof typeof delta;
      batch.delta[metric] = Math.min(
        Number.MAX_SAFE_INTEGER,
        (batch.delta[metric] ?? 0) + (value ?? 0),
      );
    }
    if (!this.countTimer) {
      this.countTimer = setTimeout(() => this.flushCounts(), 5000);
      this.countTimer.unref();
    }
  }
  private flushCounts() {
    if (this.countTimer) clearTimeout(this.countTimer);
    this.countTimer = undefined;
    for (const batch of this.pendingCounts.values())
      void this.persistence!.run(() =>
        this.persistence!.repository.count(batch.delta, batch.at),
      ).catch(() => {
        this.droppedAnalyticsBatches++;
        this.log('error', 'aggregate_batch_not_committed');
      });
    this.pendingCounts.clear();
    for (const batch of this.pendingGeo.values()) {
      const items = [...batch.items.values()];
      if (!items.length) continue;
      void this.persistence!.run(() =>
        this.persistence!.repository.countGeo(items, batch.at),
      ).catch(() => {
        this.droppedAnalyticsBatches++;
        this.log('error', 'aggregate_geo_batch_not_committed');
      });
    }
    this.pendingGeo.clear();
  }
  attach(io: AppIO) {
    this.io = io;
    this.timer = setInterval(() => this.sweep(), 1000);
    this.timer.unref();
    io.engine.once('close', () => {
      if (this.timer) clearInterval(this.timer);
      if (this.presenceTimer) clearTimeout(this.presenceTimer);
    });
  }
  sweep() {
    if (this.lastSweep)
      this.eventLoopDelayMs = Math.max(0, this.now() - this.lastSweep - 1000);
    this.lastSweep = this.now();
    for (const id of this.sockets.keys())
      if (
        this.persistence?.banned.has(id) ||
        (this.saved && !this.saved.valid(id))
      )
        this.sessions.remove(id, 'revoked');
    for (const [id, pair] of this.recentPairs)
      if (pair.expiresAt <= this.now()) this.recentPairs.delete(id);
    this.sessions.sweep();
    this.moderation.sweep();
    this.limiter.sweep();
    this.matchmaking.sweep();
    for (const update of this.chat.expireTyping())
      this.sockets.get(update.recipient)?.emit('chat:typing', {
        conversationId: update.conversationId,
        typing: false,
      });
  }
  private announcePresence() {
    if (this.presenceTimer || this.closing) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = undefined;
      this.io?.emit('presence:update', { online: this.presence.count });
    }, 250);
    this.presenceTimer.unref();
  }
  reserve(socket: AppSocket) {
    if (this.closing || this.sockets.size >= this.env.MAX_CONNECTIONS)
      throw new AppError(503, 'CAPACITY');
    const id = socket.data.guestId;
    if (this.sockets.has(id)) throw new AppError(409, 'ALREADY_CONNECTED');
    this.sockets.set(id, socket);
    socket.conn.once('close', () => this.disconnected(socket));
  }
  connected(socket: AppSocket) {
    const id = socket.data.guestId;
    this.authorize(socket);
    this.presence.add(id);
    this.analytics.observeConcurrency(this.presence.count);
    const concurrency = this.presence.count;
    if (this.persistence)
      this.persistence.event(() =>
        this.persistence!.repository.touchGuest(id, concurrency),
      );
    this.analytics.increment('connections');
    socket.emit('presence:update', { online: this.presence.count });
    this.announcePresence();
    socket.emit('platform:update', this.publicPlatform());
    socket.emit('chat:config', {
      maxMessageLength: this.env.MAX_MESSAGE_LENGTH,
      typingTimeoutMs: this.env.TYPING_TIMEOUT_MS,
      serverTime: this.now(),
    });
    this.matchmaking.connect(id);
    socket.on('disconnect', () => this.disconnected(socket));
  }
  authorize(socket: AppSocket) {
    if (
      this.persistence?.banned.has(socket.data.guestId) ||
      (this.saved &&
        (!this.saved.bindings.has(socket.data.guestId) ||
          !this.saved.valid(socket.data.guestId)))
    ) {
      this.sessions.remove(socket.data.guestId, 'revoked');
      throw new AppError(401, 'UNAUTHORIZED');
    }
    const session = this.sessions.byId(socket.data.guestId);
    if (!session || session.tokenHash !== socket.data.tokenHash || this.closing)
      throw new AppError(401, 'UNAUTHORIZED');
    session.lastActiveAt = this.now();
    this.saved?.touch(socket.data.guestId);
  }
  private disconnected(socket: AppSocket) {
    const id = socket.data.guestId;
    if (this.sockets.get(id) !== socket) return;
    this.sockets.delete(id);
    this.presence.remove(id);
    this.chat.clearTyping(id);
    this.announcePresence();
    this.matchmaking.disconnect(id);
  }
  join(socket: AppSocket, interests: Interest[]) {
    if (this.administration.platform.maintenance)
      throw new AppError(503, 'MAINTENANCE');
    this.persistence?.assertAvailable();
    if (
      this.env.MESSAGE_RETENTION_MODE === 'moderation' &&
      this.sessions.byId(socket.data.guestId)?.policyVersion !==
        retentionPolicy(this.env).version
    )
      throw new AppError(403, 'POLICY_CHANGED');
    this.moderation.assertAllowed(socket.data.guestId);
    if (
      !['WAITING', 'MATCHED', 'RECONNECTING'].includes(
        this.matchmaking.state(socket.data.guestId),
      )
    )
      this.moderation.matchAction(socket.data.guestId);
    this.matchmaking.join(socket.data.guestId, interests);
  }
  cancel(socket: AppSocket) {
    this.matchmaking.cancel(socket.data.guestId);
  }
  skip(socket: AppSocket, conversationId: string) {
    if (this.administration.platform.maintenance)
      throw new AppError(503, 'MAINTENANCE');
    this.persistence?.assertAvailable();
    this.moderation.assertAllowed(socket.data.guestId);
    if (this.chat.get(socket.data.guestId)?.id === conversationId)
      this.moderation.matchAction(socket.data.guestId);
    this.matchmaking.skip(socket.data.guestId, conversationId);
  }
  leave(socket: AppSocket, conversationId?: string) {
    if (this.chat.get(socket.data.guestId) && !conversationId)
      throw new AppError(400, 'INVALID_INPUT');
    this.matchmaking.leave(socket.data.guestId, conversationId);
  }
  peer(socket: AppSocket) {
    const peer = this.chat.peer(socket.data.guestId);
    if (!peer) throw new AppError(409, 'NOT_MATCHED');
    if (this.persistence?.banned.has(peer)) {
      this.sessions.remove(peer, 'revoked');
      throw new AppError(409, 'NOT_MATCHED');
    }
    // A sweep can end the conversation if a peer expired between events.
    if (!this.sessions.byId(peer) || !this.chat.get(socket.data.guestId))
      throw new AppError(409, 'NOT_MATCHED');
    return peer;
  }
  async send(socket: AppSocket, data: MessageRequest) {
    this.moderation.assertAllowed(socket.data.guestId);
    if (data.text.length > this.env.MAX_MESSAGE_LENGTH)
      throw new AppError(400, 'INVALID_INPUT');
    if (this.chat.get(socket.data.guestId)?.id !== data.conversationId)
      throw new AppError(409, 'NOT_MATCHED');
    const peer = this.peer(socket);
    const existing = this.chat.lookup(socket.data.guestId, data);
    let target = this.sockets.get(peer);
    this.persistence?.assertAvailable();
    if (!existing && !target?.connected)
      throw new AppError(409, 'PEER_OFFLINE');
    if (
      !existing &&
      !this.limiter.allow(
        `message-burst:${socket.data.guestId}`,
        this.env.CHAT_MESSAGE_BURST,
        1000,
      )
    ) {
      this.moderation.violation(socket.data.guestId, 'message-rate');
      throw new AppError(429, 'RATE_LIMITED');
    }
    if (!existing)
      this.moderation.inspect(
        socket.data.guestId,
        `${data.conversationId}:${data.clientMessageId}`,
        data.text,
      );
    const record = existing ?? this.chat.record(socket.data.guestId, data);
    if (this.persistence && !record.persisted) {
      const room = this.chat.get(socket.data.guestId)!;
      const persistence = this.persistence;
      record.persisting ??= persistence
        .run(() =>
          persistence.repository.message({
            id: record.id,
            room,
            sender: socket.data.guestId,
            sentAt: record.sentAt,
            text: data.text,
            sequence: record.ordinal,
            archive: this.saved
              ? (tx) =>
                  this.saved!.repository.message(
                    tx,
                    record,
                    data.text,
                    data.conversationId,
                  )
              : undefined,
          }),
        )
        .then(() => {
          record.persisted = true;
        })
        .finally(() => {
          record.persisting = undefined;
        });
      await record.persisting;
      this.authorize(socket);
      if (this.chat.get(socket.data.guestId)?.id !== data.conversationId)
        throw new AppError(409, 'NOT_MATCHED');
      target = this.sockets.get(this.peer(socket));
    }
    // Retry bodies supply the text again; the server retains only a keyed digest and receipt metadata.
    if (
      record.deliveredAt === undefined &&
      target?.connected &&
      this.now() - record.lastAttemptAt >= 1000
    ) {
      record.lastAttemptAt = this.now();
      const message = {
        conversationId: data.conversationId,
        id: record.id,
        text: data.text,
        sentAt: record.sentAt,
      };
      target.emit('chat:message', { ...message, side: 'stranger' });
      socket.emit('chat:message', {
        ...message,
        side: 'self',
        clientMessageId: data.clientMessageId,
      });
      if (!existing) this.analytics.increment('messages');
      this.chat.clearTyping(socket.data.guestId);
      target.emit('chat:typing', {
        conversationId: data.conversationId,
        typing: false,
      });
    }
    return this.chat.summary(data.conversationId, record);
  }
  async received(socket: AppSocket, conversationId: string, id: string) {
    this.peer(socket);
    const record = this.chat.received(socket.data.guestId, conversationId, id);
    if (this.saved)
      await this.persistence!.run(() =>
        this.saved!.repository.receipt(socket.data.guestId, conversationId, id),
      );
    if (this.persistence && !this.saved) {
      const delivered = this.chat.deliveryCount(
        socket.data.guestId,
        conversationId,
      );
      await this.persistence.run(() =>
        this.persistence!.repository.delivery(conversationId, delivered),
      );
    }
    this.authorize(socket);
    if (this.chat.get(socket.data.guestId)?.id !== conversationId)
      throw new AppError(409, 'NOT_MATCHED');
    this.sockets.get(record.sender)?.emit('chat:receipt', {
      conversationId,
      id: record.id,
      deliveredAt: record.deliveredAt!,
    });
  }
  typing(socket: AppSocket, typing: boolean, conversationId: string) {
    this.moderation.assertAllowed(socket.data.guestId);
    const peer = this.peer(socket);
    this.chat.setTyping(
      socket.data.guestId,
      conversationId,
      typing,
      this.env.TYPING_TIMEOUT_MS,
    );
    this.sockets.get(peer)?.emit('chat:typing', { conversationId, typing });
  }
  end(id: string, reason: PartnerLeftReason) {
    this.matchmaking.end(id, reason);
  }
  private safetyContext(id: string, conversationId?: string) {
    const room = this.chat.get(id);
    if (room && (!conversationId || room.id === conversationId))
      return {
        conversationId: room.id,
        peer: room.members.find((m) => m !== id)!,
      };
    const recent = this.recentPairs.get(id);
    if (
      conversationId &&
      recent?.conversationId === conversationId &&
      recent.expiresAt > this.now() &&
      this.sessions.byId(recent.peer)
    )
      return recent;
    throw new AppError(409, 'NOT_MATCHED');
  }
  leaveGuest(id: string, conversationId?: string) {
    if (this.chat.get(id) && !conversationId)
      throw new AppError(400, 'INVALID_INPUT');
    this.matchmaking.leave(id, conversationId);
  }
  async report(socket: AppSocket, data: ReportRequest) {
    if (!this.administration.platform.reportsEnabled)
      throw new AppError(403, 'FORBIDDEN');
    if (
      (data.evidence || data.details) &&
      (!this.persistence || !this.env.ADMIN_ENCRYPTION_KEY)
    )
      throw new AppError(400, 'INVALID_INPUT');
    const context = this.safetyContext(
      socket.data.guestId,
      data.conversationId,
    );
    const undo = this.moderation.beginReport(
      socket.data.guestId,
      context.peer,
      context.conversationId,
      data.reason,
    );
    try {
      if (this.persistence)
        await this.persistence.run(() =>
          this.persistence!.repository.report(
            context.conversationId,
            socket.data.guestId,
            context.peer,
            data.reason,
            data.evidence,
            data.details,
          ),
        );
    } catch (error) {
      undo();
      throw error;
    }
    this.analytics.increment('reports');
  }
  async block(socket: AppSocket, conversationId?: string) {
    const context = this.safetyContext(socket.data.guestId, conversationId);
    const first = this.sessions.byId(socket.data.guestId)!,
      second = this.sessions.byId(context.peer)!;
    if (this.chat.get(first.id)?.id === context.conversationId)
      this.end(first.id, 'blocked');
    this.moderation.block(first.id, second.id);
    const savedFirst = this.saved?.bindings.get(first.id),
      savedSecond = this.saved?.bindings.get(second.id);
    if (savedFirst && savedSecond)
      this.saved!.blockLive(savedFirst.id, savedSecond.id);
    if (this.persistence) {
      try {
        await this.persistence.run(() =>
          (async () => {
            await this.persistence!.repository.block(first, second);
            if (savedFirst && savedSecond)
              await this.saved!.repository.block(savedFirst.id, savedSecond.id);
          })(),
        );
      } catch {
        throw new AppError(503, 'BLOCK_NOT_PERSISTED');
      }
    }
  }
  terminate(id: string, reason: RemovalReason) {
    if (this.persistence && reason !== 'renewed')
      this.persistence.event(() => this.persistence!.repository.revoke(id));
    this.end(
      id,
      reason === 'shutdown'
        ? 'shutdown'
        : reason === 'expired'
          ? 'expired'
          : 'left',
    );
    const socket = this.sockets.get(id);
    if (socket) {
      socket.emit('session:ended', { reason });
      socket.disconnect(true);
      this.disconnected(socket);
    }
    if (reason !== 'renewed')
      this.matchmaking.forget(
        id,
        reason === 'shutdown'
          ? 'shutdown'
          : reason === 'expired'
            ? 'expired'
            : 'left',
      );
    if (reason !== 'renewed') {
      this.guestGeo.delete(id);
      this.saved?.forget(id);
      this.moderation.remove(id);
      this.recentPairs.delete(id);
      for (const [owner, pair] of this.recentPairs)
        if (pair.peer === id) this.recentPairs.delete(owner);
    }
  }
  socketError(socket: AppSocket, code: ErrorCode) {
    socket.emit('app:error', { code });
  }
  publicPlatform() {
    const p = this.administration.platform;
    return {
      maintenance: p.maintenance,
      announcement: p.announcement,
      communityRules: p.communityRules,
      reportsEnabled: p.reportsEnabled,
      evidenceEnabled: Boolean(
        this.persistence && this.env.ADMIN_ENCRYPTION_KEY,
      ),
      reportRetentionDays: this.env.REPORT_RETENTION_DAYS,
      restrictionSeconds: this.env.SAFETY_RESTRICTION_SECONDS,
    };
  }
  announcePlatform() {
    if (this.administration.platform.maintenance)
      for (const guest of this.sessions.metadata())
        if (this.matchmaking.state(guest.id) === 'WAITING') {
          this.matchmaking.cancel(guest.id);
          this.sockets
            .get(guest.id)
            ?.emit('app:error', { code: 'MAINTENANCE' });
        }
    this.io?.emit('platform:update', this.publicPlatform());
  }
  refreshChatConfig() {
    for (const socket of this.sockets.values())
      socket.emit('chat:config', {
        maxMessageLength: this.env.MAX_MESSAGE_LENGTH,
        typingTimeoutMs: this.env.TYPING_TIMEOUT_MS,
        serverTime: this.now(),
      });
  }
  adminSnapshot() {
    const guests = this.sessions.metadata();
    const rooms = new Set(
      guests.map((g) => this.chat.get(g.id)?.id).filter(Boolean),
    );
    return {
      online: this.presence.count,
      activeConversations: rooms.size,
      longestActiveSeconds: this.chat.longestActiveSeconds(),
      waiting: this.matchmaking.queueSize,
      peakConcurrency: this.analytics.details().peakConcurrency,
      processSince: this.analytics.since,
    };
  }
  guestSnapshot(id: string) {
    const g = this.sessions.byId(id);
    return {
      connection_status: this.presence.has(id)
        ? this.matchmaking.state(id)
        : 'DISCONNECTED',
      live_last_active_at: g?.lastActiveAt
        ? new Date(g.lastActiveAt).toISOString()
        : null,
    };
  }
  conversationStatus(id: string) {
    const g = this.sessions
      .metadata()
      .find((g) => this.chat.get(g.id)?.id === id);
    return g ? this.matchmaking.state(g.id) : 'inactive';
  }
  shutdown() {
    if (this.closing) return;
    this.closing = true;
    this.flushCounts();
    if (this.timer) clearInterval(this.timer);
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.sessions.clear();
    this.guestGeo.clear();
    this.recentPairs.clear();
    this.matchmaking.clear();
    this.moderation.clear();
    this.presence.clear();
    this.limiter.clear();
    this.sockets.clear();
  }
}
