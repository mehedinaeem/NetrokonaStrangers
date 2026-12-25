import { createHmac, randomBytes } from 'node:crypto';
export class RateLimiter {
  private entries = new Map<string, { count: number; resetAt: number }>();
  private salt = randomBytes(32);
  constructor(
    private now: () => number = Date.now,
    private maxKeys = 10000,
  ) {}
  addressKey(address: string) {
    return createHmac('sha256', this.salt).update(address).digest('hex');
  }
  allow(key: string, limit: number, windowMs = 60000) {
    const time = this.now();
    let entry = this.entries.get(key);
    if (!entry || entry.resetAt <= time) {
      if (!entry && this.entries.size >= this.maxKeys) this.sweep();
      if (!entry && this.entries.size >= this.maxKeys) return false;
      entry = { count: 0, resetAt: time + windowMs };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return entry.count <= limit;
  }
  sweep() {
    for (const [key, entry] of this.entries)
      if (entry.resetAt <= this.now()) this.entries.delete(key);
  }
  clear() {
    this.entries.clear();
  }
}
