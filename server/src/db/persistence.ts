import { SavedRepository } from '../modules/saved/repository.js';
import type { Logger } from '../core/logger.js';
import { AppError } from '../core/errors.js';
import { Repository } from './repository.js';
export class Persistence {
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private failed = false;
  private timer?: ReturnType<typeof setInterval>;
  afterMaintenance: () => Promise<void> = async () => {};
  readonly banned = new Set<string>();
  constructor(
    readonly repository: Repository,
    private log: Logger,
  ) {}
  status() {
    return { pendingWrites: this.pending, writesAvailable: !this.failed };
  }
  assertAvailable() {
    if (this.failed || this.pending >= 500) throw new AppError(503, 'CAPACITY');
  }
  run<T>(job: () => Promise<T>): Promise<T> {
    try {
      this.assertAvailable();
    } catch (error) {
      return Promise.reject(error);
    }
    this.pending++;
    const queuedAt = Date.now();
    const result = this.tail.then(() => {
      if (Date.now() - queuedAt > 10000) throw new AppError(503, 'CAPACITY');
      return job();
    });
    this.tail = result
      .catch((error) => {
        if (!(error instanceof AppError)) {
          this.failed = true;
          this.log('error', 'database_write_failed');
        }
      })
      .finally(() => {
        this.pending--;
      });
    return result;
  }
  event(job: () => Promise<unknown>) {
    void this.run(job).catch(() =>
      this.log('error', 'database_lifecycle_write_failed'),
    );
  }
  async start() {
    await this.repository.initialize();
    await this.savedCleanup();
    await this.refreshBans();
    this.timer = setInterval(() => {
      void this.maintenance().catch(() =>
        this.log('error', 'database_cleanup_failed'),
      );
    }, this.repository.env.DB_CLEANUP_INTERVAL_SECONDS * 1000);
    this.timer.unref();
  }
  private async savedCleanup() {
    const saved = new SavedRepository(this.repository.db, this.repository.env);
    await saved.cleanup();
    await this.repository.db.execute(
      'UPDATE saved_conversations SET ended_at=now() WHERE ended_at IS NULL',
    );
  }
  async refreshBans() {
    const rows = await this.repository.activeBans();
    this.banned.clear();
    for (const row of rows) this.banned.add(row.id);
  }
  async maintenance() {
    // Serialize maintenance with writes without letting an outage grow an in-memory backlog.
    await this.tail;
    await this.repository.db.execute('select 1');
    this.failed = false;
    await this.run(() => this.repository.cleanup());
    await this.run(() =>
      new SavedRepository(this.repository.db, this.repository.env).cleanup(),
    );
    await this.refreshBans();
    await this.afterMaintenance();
  }
  async decideReport(
    token: string,
    reportId: string,
    decision: 'dismissed' | 'warned' | 'restricted' | 'banned',
    minutes = 1440,
  ) {
    const id = await this.run(() =>
      this.repository.decideReport(token, reportId, decision, minutes),
    );
    if (id) this.banned.add(id);
  }
  async close() {
    if (this.timer) clearInterval(this.timer);
    await this.tail;
  }
}
