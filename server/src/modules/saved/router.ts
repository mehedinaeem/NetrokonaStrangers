import { addCounts } from '../analytics/store.js';
import { databaseIso } from '../../db/timestamps.js';
import { Router } from 'express';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  savedActionSchema,
  savePartnerSchema,
  savedInviteSchema,
  savedReportSchema,
} from '@nazrul-stranger/shared';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import { encryptContent } from '../../db/crypto.js';
import {
  readSavedCookie,
  savedCsrf,
  savedCookieName,
  savedCookieOptions,
  validSavedCsrf,
} from './cookies.js';
import type { SavedActor, SavedTx } from './repository.js';
export function savedRouter(runtime: Runtime) {
  const router = Router();
  const env = runtime.env;
  const config = {
    enabled: Boolean(runtime.saved),
    identityDays: env.SAVED_IDENTITY_DAYS,
    historyDays: env.SAVED_HISTORY_DAYS,
    securityDays: env.SAVED_SECURITY_DAYS,
  };
  router.get('/session', async (req, res) => {
    if (!runtime.saved) return res.json(config);
    const token = readSavedCookie(req.headers.cookie, env);
    if (!token) return res.json(config);
    try {
      const actor = await runtime.saved.repository.authenticate(
        runtime.saved.repository.db,
        token,
        false,
      );
      res.json({
        ...config,
        id: actor.id,
        csrf: savedCsrf(token),
        expiresAt: actor.expires_at.toISOString(),
      });
    } catch (error) {
      if (error instanceof AppError && error.status === 401)
        res.clearCookie(savedCookieName(env), savedCookieOptions(env));
      throw error;
    }
  });
  router.use((req, res, next) => {
    if (!runtime.saved) return next(new AppError(503, 'CAPACITY'));
    const token = readSavedCookie(req.headers.cookie, env);
    if (!token) return next(new AppError(401, 'UNAUTHORIZED'));
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      !validSavedCsrf(token, req.headers['x-csrf-token'])
    )
      return next(new AppError(403, 'FORBIDDEN'));
    if (
      !runtime.limiter.allow(`saved:${runtime.limiter.addressKey(token)}`, 60)
    )
      return next(new AppError(429, 'RATE_LIMITED'));
    res.locals.savedToken = token;
    next();
  });
  const repository = () => runtime.saved!.repository;
  const run = <T>(
    token: string,
    job: (tx: SavedTx, actor: SavedActor) => Promise<T>,
  ) =>
    runtime.persistence!.run(() =>
      repository().db.transaction(async (tx) =>
        job(tx, await repository().authenticate(tx, token)),
      ),
    );
  router.get('/strangers', async (_req, res) => {
    res.json(
      await run(res.locals.savedToken, async (tx, actor) => {
        const strangers = await repository().list(tx, actor);
        const invites = await tx.execute<{
          id: string;
          sender: string;
          expires_at: Date | string;
        }>(
          sql`SELECT v.id,v.sender,v.expires_at FROM saved_invitations v WHERE v.recipient=${actor.id} AND v.expires_at>now() AND EXISTS(SELECT 1 FROM saved_links a JOIN saved_links b ON b.owner=a.peer AND b.peer=a.owner WHERE a.owner=${actor.id} AND a.peer=v.sender AND NOT a.blocked AND NOT b.blocked) ORDER BY v.created_at LIMIT 100`,
        );
        return {
          strangers: strangers.map((s) => ({
            ...s,
            online:
              s.mutual && !s.blocked
                ? Boolean(runtime.saved!.guest(s.id))
                : null,
          })),
          invitations: invites.rows.map((i) => ({
            id: i.id,
            strangerId: i.sender,
            expiresAt: databaseIso(i.expires_at),
          })),
        };
      }),
    );
  });
  router.post('/strangers', async (req, res) => {
    const p = savePartnerSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    const guest = runtime.sessions.fromCookie(req.headers.cookie);
    await run(res.locals.savedToken, async (tx, actor) => {
      const peer = runtime.chat.peer(guest.id);
      if (
        runtime.chat.get(guest.id)?.id !== p.data.conversationId ||
        !peer ||
        runtime.saved!.bindings.get(guest.id)?.id !== actor.id
      )
        throw new AppError(409, 'NOT_MATCHED');
      const other = runtime.saved!.bindings.get(peer);
      if (!other || !runtime.saved!.valid(peer))
        throw new AppError(409, 'PEER_OFFLINE');
      // The owner lock bounds parallel saves to 100 links.
      await tx.execute(
        sql`SELECT id FROM saved_identities WHERE id=${actor.id} FOR UPDATE`,
      );
      if (runtime.chat.get(guest.id)?.id !== p.data.conversationId)
        throw new AppError(409, 'NOT_MATCHED');
      await repository().save(tx, actor.id, other.id, p.data.nickname);
    });
    res.json({ ok: true });
  });
  router.post('/action', async (req, res) => {
    const p = savedActionSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    let removedOwner: string | undefined;
    await run(res.locals.savedToken, async (tx, actor) => {
      const link = await tx.execute(
        sql`SELECT 1 FROM saved_links WHERE owner=${actor.id} AND peer=${p.data.id} FOR UPDATE`,
      );
      if (!link.rows.length) throw new AppError(404, 'NOT_FOUND');
      if (p.data.action === 'block') {
        runtime.saved!.blockLive(actor.id, p.data.id);
        await tx.execute(
          sql`UPDATE saved_links SET blocked=true WHERE owner=${actor.id} AND peer=${p.data.id}`,
        );
      } else if (p.data.action === 'remove') {
        removedOwner = actor.id;
        // Removal revokes consent and ends a current conversation with this saved partner.
        runtime.saved!.blockLive(actor.id, p.data.id);
        await tx.execute(
          sql`DELETE FROM saved_links WHERE owner=${actor.id} AND peer=${p.data.id}`,
        );
      } else if (p.data.action === 'rename') {
        const e = encryptContent(
          p.data.nickname ?? '',
          env.SAVED_ENCRYPTION_KEY!,
        );
        await tx.execute(
          sql`UPDATE saved_links SET nickname=${e.ciphertext},key_id=${e.keyId} WHERE owner=${actor.id} AND peer=${p.data.id}`,
        );
      } else {
        if (!runtime.limiter.allow(`saved-invite:${actor.id}`, 6))
          throw new AppError(429, 'RATE_LIMITED');
        await repository().mutual(tx, actor.id, p.data.id);
        const first = runtime.saved!.guest(actor.id),
          second = runtime.saved!.guest(p.data.id);
        if (
          !first ||
          !second ||
          runtime.matchmaking.state(first) !== 'IDLE' ||
          runtime.matchmaking.state(second) !== 'IDLE'
        )
          throw new AppError(409, 'PEER_OFFLINE');
        await tx.execute(
          sql`INSERT INTO saved_invitations(id,sender,recipient,created_at,expires_at) VALUES(${randomUUID()},${actor.id},${p.data.id},now(),now()+interval '60 seconds') ON CONFLICT(sender,recipient) DO UPDATE SET created_at=now(),expires_at=now()+interval '60 seconds'`,
        );
      }
      if (['block', 'remove'].includes(p.data.action))
        await tx.execute(
          sql`DELETE FROM saved_invitations WHERE (sender=${actor.id} AND recipient=${p.data.id}) OR (sender=${p.data.id} AND recipient=${actor.id})`,
        );
    });
    // Reload committed block state. Never weaken a block before its write commits.
    if (removedOwner) runtime.saved!.clearRemovedBlock(removedOwner, p.data.id);
    res.json({ ok: true });
  });
  router.post('/invitations', async (req, res) => {
    const p = savedInviteSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    await runtime.saved!.accept(
      res.locals.savedToken,
      p.data.id,
      p.data.accept,
    );
    res.json({ ok: true });
  });
  router.get('/conversations', async (_req, res) => {
    res.json(
      await run(res.locals.savedToken, async (tx, actor) => {
        const r = await tx.execute<{
          id: string;
          started_at: Date | string;
          ended_at: Date | string | null;
          expires_at: Date | string;
          peer: string;
        }>(
          sql`SELECT id,started_at,ended_at,expires_at,CASE WHEN first=${actor.id} THEN second ELSE first END AS peer FROM saved_conversations WHERE (first=${actor.id} OR second=${actor.id}) AND expires_at>now() ORDER BY started_at DESC,id LIMIT 100`,
        );
        return {
          conversations: r.rows.map((r) => ({
            id: r.id,
            startedAt: databaseIso(r.started_at),
            endedAt: databaseIso(r.ended_at),
            expiresAt: databaseIso(r.expires_at),
            peer: r.peer,
          })),
        };
      }),
    );
  });
  router.get('/messages/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id),
      offset = z.coerce
        .number()
        .int()
        .min(0)
        .max(5000)
        .safeParse(req.query.offset ?? 0);
    if (
      !id.success ||
      !offset.success ||
      Object.keys(req.query).some((k) => k !== 'offset')
    )
      throw new AppError(400, 'INVALID_INPUT');
    res.json(
      await run(res.locals.savedToken, async (tx, actor) => {
        const room = await tx.execute(
          sql`SELECT 1 FROM saved_conversations WHERE id=${id.data} AND (first=${actor.id} OR second=${actor.id}) AND expires_at>now()`,
        );
        if (!room.rows.length) throw new AppError(404, 'NOT_FOUND');
        await tx.execute(
          sql`SELECT set_config('saved.actor',${actor.id},true)`,
        );
        const r = await tx.execute<{
          id: string;
          sender: string;
          recipient: string;
          ciphertext: string;
          key_id: string;
          sent_at: Date | string;
          delivered_at: Date | string | null;
          read_at: Date | string | null;
        }>(
          sql`SELECT * FROM saved_messages WHERE conversation_id=${id.data} ORDER BY sent_at,id LIMIT 51 OFFSET ${offset.data}`,
        );
        return {
          messages: r.rows.slice(0, 50).map((r) => ({
            id: r.id,
            sender: r.sender,
            recipient: r.recipient,
            text: repository().decrypt(r),
            sentAt: databaseIso(r.sent_at),
            deliveredAt: databaseIso(r.delivered_at),
            readAt: databaseIso(r.read_at),
          })),
          hasMore: r.rows.length > 50,
        };
      }),
    );
  });
  router.post('/read', async (req, res) => {
    const p = z
      .strictObject({
        conversationId: z.uuid(),
        messageIds: z.array(z.uuid()).min(1).max(50),
      })
      .safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    await run(res.locals.savedToken, async (tx, actor) => {
      await tx.execute(sql`SELECT set_config('saved.actor',${actor.id},true)`);
      const ids = sql.join(
        p.data.messageIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      const changed = await tx.execute<{ reads: string; delivered: string }>(
        sql`WITH eligible AS (SELECT m.id,(m.delivered_at IS NULL) AS newly_delivered FROM saved_messages m WHERE m.conversation_id=${p.data.conversationId} AND m.recipient=${actor.id} AND m.id IN(${ids}) AND m.read_at IS NULL AND EXISTS(SELECT 1 FROM saved_conversations c WHERE c.id=m.conversation_id AND c.expires_at>now() AND (c.first=${actor.id} OR c.second=${actor.id})) FOR UPDATE OF m), updated AS(UPDATE saved_messages m SET delivered_at=coalesce(m.delivered_at,now()),read_at=now() FROM eligible e WHERE m.id=e.id RETURNING e.newly_delivered) SELECT count(*) AS reads,count(*) FILTER(WHERE newly_delivered) AS delivered FROM updated`,
      );
      const counts = changed.rows[0]!;
      if (Number(counts.reads))
        await addCounts(tx, new Date(), {
          read_messages: Number(counts.reads),
          delivered_messages: Number(counts.delivered),
        });
    });
    res.json({ ok: true });
  });
  router.post('/delete-conversation', async (req, res) => {
    const p = z.strictObject({ id: z.uuid() }).safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    await run(res.locals.savedToken, async (tx, actor) => {
      const guest = runtime.saved!.guest(actor.id);
      if (guest && runtime.chat.get(guest)?.id === p.data.id)
        runtime.end(guest, 'left');
      await tx.execute(
        sql`DELETE FROM saved_conversations WHERE id=${p.data.id} AND (first=${actor.id} OR second=${actor.id})`,
      );
    });
    res.json({ ok: true });
  });
  router.post('/report', async (req, res) => {
    const p = savedReportSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    if (!runtime.administration.platform.reportsEnabled)
      throw new AppError(403, 'FORBIDDEN');
    await run(res.locals.savedToken, async (tx, actor) => {
      if (!runtime.limiter.allow(`saved-report:${actor.id}`, 5, 3600000))
        throw new AppError(429, 'RATE_LIMITED');
      await repository().report(
        tx,
        actor.id,
        p.data.id,
        p.data.reason,
        p.data.conversationId,
      );
    });
    res.json({ ok: true });
  });
  router.post('/renew', async (req, res) => {
    if (!z.strictObject({}).safeParse(req.body).success)
      throw new AppError(400, 'INVALID_INPUT');
    const { randomBytes } = await import('node:crypto');
    const { tokenHash } = await import('../../db/crypto.js');
    const token = randomBytes(32).toString('base64url');
    const actor = await run(res.locals.savedToken, async (tx, actor) => {
      await tx.execute(
        sql`UPDATE saved_credentials SET token_hash=${tokenHash(token)} WHERE token_hash=${tokenHash(res.locals.savedToken)}`,
      );
      return actor;
    });
    res.cookie(savedCookieName(env), token, {
      ...savedCookieOptions(env),
      maxAge: Math.max(0, actor.expires_at.getTime() - Date.now()),
    });
    res.json({ ok: true });
  });
  router.post('/delete-identity', async (req, res) => {
    if (
      !z.strictObject({ confirm: z.literal(true) }).safeParse(req.body).success
    )
      throw new AppError(400, 'INVALID_INPUT');
    await run(res.locals.savedToken, async (tx, actor) => {
      runtime.saved!.deleteLive(actor.id);
      await tx.execute(sql`DELETE FROM saved_identities WHERE id=${actor.id}`);
    });
    res.clearCookie(savedCookieName(env), savedCookieOptions(env));
    res.clearCookie(runtime.sessions.cookieName, savedCookieOptions(env));
    res.json({ ok: true });
  });
  return router;
}
