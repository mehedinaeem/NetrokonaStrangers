import { createHmac, randomBytes } from 'node:crypto';
import type {
  ErrorCode,
  ReportReason,
  Severity,
} from '@nazrul-stranger/shared';
import { AppError } from '../../core/errors.js';
import {
  KeywordClassifier,
  normalizeSafetyText,
  type SafetyClassifier,
} from './classifier.js';
type AbuseReason =
  | 'language'
  | 'threat'
  | 'spam'
  | 'repetition'
  | 'message-rate'
  | 'connection-rate'
  | 'matchmaking-rate'
  | 'event-rate';
type GuestSafety = {
  strikes: number[];
  recent: { digest: string; at: number }[];
  attempts: Map<string, { digest: string; at: number; code?: ErrorCode }>;
  actions: number[];
  lastViolation: Map<string, number>;
  restriction?: { until: number; reason: AbuseReason };
};
export function reportSeverity(reason: ReportReason): Severity {
  return reason === 'threats'
    ? 'critical'
    : ['sexual-harassment', 'hate-speech', 'private-information'].includes(
          reason,
        )
      ? 'high'
      : reason === 'spam'
        ? 'low'
        : 'medium';
}
export class Moderation {
  private blocks = new Map<string, Set<string>>();
  private safety = new Map<string, GuestSafety>();
  private digestKey = randomBytes(32);
  private reports: {
    reporter: string;
    target: string;
    room: string;
    reason: string;
    expiresAt: number;
  }[] = [];
  onRestriction: (
    id: string,
    restriction: { until: number; reason: AbuseReason },
  ) => void = () => {};
  constructor(
    private now: () => number = Date.now,
    readonly options = {
      strikeLimit: 3,
      restrictionMs: 600000,
      matchActions: 12,
    },
    private classifiers: readonly SafetyClassifier[] = [
      new KeywordClassifier(),
    ],
  ) {}
  private state(id: string) {
    let state = this.safety.get(id);
    if (!state) {
      if (this.safety.size >= 10000) throw new AppError(503, 'CAPACITY');
      state = {
        strikes: [],
        recent: [],
        attempts: new Map(),
        actions: [],
        lastViolation: new Map(),
      };
      this.safety.set(id, state);
    }
    this.prune(state);
    return state;
  }
  private prune(s: GuestSafety) {
    const now = this.now();
    s.strikes = s.strikes.filter((t) => t > now - 300000);
    s.recent = s.recent.filter((r) => r.at > now - 60000);
    s.actions = s.actions.filter((t) => t > now - 60000);
    for (const [key, a] of s.attempts)
      if (a.at <= now - 60000) s.attempts.delete(key);
    if (s.restriction && s.restriction.until <= now) s.restriction = undefined;
  }
  restricted(id: string) {
    const state = this.safety.get(id);
    if (state) this.prune(state);
    return state?.restriction;
  }
  assertAllowed(id: string) {
    if (this.restricted(id)) throw new AppError(429, 'TEMPORARILY_RESTRICTED');
  }
  revokeRestriction(id: string) {
    const s = this.safety.get(id);
    if (s) {
      s.restriction = undefined;
      s.strikes = [];
    }
  }
  violation(id: string, reason: AbuseReason, distinct = false) {
    const s = this.state(id);
    if (s.restriction) return;
    const now = this.now();
    if (!distinct && now - (s.lastViolation.get(reason) ?? -Infinity) < 1000)
      return;
    s.lastViolation.set(reason, now);
    s.strikes.push(now);
    if (s.strikes.length >= this.options.strikeLimit) {
      s.strikes = [];
      s.restriction = { until: now + this.options.restrictionMs, reason };
      this.onRestriction(id, s.restriction);
    }
  }
  inspect(id: string, attempt: string, text: string) {
    this.assertAllowed(id);
    const s = this.state(id);
    const digest = createHmac('sha256', this.digestKey)
      .update(normalizeSafetyText(text))
      .digest('hex');
    const previous = s.attempts.get(attempt);
    if (previous) {
      if (previous.digest !== digest)
        throw new AppError(409, 'DUPLICATE_CONFLICT');
      if (previous.code) throw new AppError(422, previous.code);
      return;
    }
    if (s.attempts.size >= 128) throw new AppError(429, 'RATE_LIMITED');
    const verdict = this.classifiers
      .map((c) => c.classify(text))
      .find((c) => c.action === 'block');
    const repeated = s.recent.filter((r) => r.digest === digest).length >= 2;
    const code: ErrorCode | undefined = verdict
      ? verdict.label === 'spam'
        ? 'SPAM_DETECTED'
        : 'CONTENT_BLOCKED'
      : repeated
        ? 'MESSAGE_REPEATED'
        : undefined;
    s.attempts.set(attempt, { digest, at: this.now(), code });
    if (code) {
      this.violation(id, verdict?.label ?? 'repetition', true);
      throw new AppError(422, code);
    }
    s.recent.push({ digest, at: this.now() });
    if (s.recent.length > 64) s.recent.shift();
  }
  matchAction(id: string) {
    this.assertAllowed(id);
    const s = this.state(id);
    if (s.actions.length >= this.options.matchActions) {
      this.violation(id, 'matchmaking-rate');
      throw new AppError(429, 'RATE_LIMITED');
    }
    s.actions.push(this.now());
  }
  canMatch(first: string, second: string) {
    return (
      !this.restricted(first) &&
      !this.restricted(second) &&
      !this.blocks.get(first)?.has(second) &&
      !this.blocks.get(second)?.has(first)
    );
  }
  block(id: string, peer: string) {
    const targets = this.blocks.get(id) ?? new Set<string>();
    if (!targets.has(peer) && targets.size >= 100)
      throw new AppError(429, 'RATE_LIMITED');
    targets.add(peer);
    this.blocks.set(id, targets);
  }
  beginReport(reporter: string, target: string, room: string, reason: string) {
    this.sweep();
    if (this.reports.some((r) => r.reporter === reporter && r.room === room))
      throw new AppError(409, 'ALREADY_REPORTED');
    if (this.reports.length >= 1000) throw new AppError(503, 'CAPACITY');
    const entry = {
      reporter,
      target,
      room,
      reason,
      expiresAt: this.now() + 900000,
    };
    this.reports.push(entry);
    return () => {
      this.reports = this.reports.filter((r) => r !== entry);
    };
  }
  remove(id: string) {
    this.safety.delete(id);
    this.blocks.delete(id);
    for (const targets of this.blocks.values()) targets.delete(id);
    this.reports = this.reports.filter(
      (r) => r.reporter !== id && r.target !== id,
    );
  }
  sweep() {
    this.reports = this.reports.filter((r) => r.expiresAt > this.now());
    for (const state of this.safety.values()) this.prune(state);
  }
  clear() {
    this.blocks.clear();
    this.reports = [];
    this.safety.clear();
  }
}
