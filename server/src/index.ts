import { loadPlatformSettings } from './modules/administration/settings.js';
import { createServer } from 'node:http';
import { createSocketServer } from './socket.js';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createDatabase } from './db/client.js';
import { Repository } from './db/repository.js';
import { Persistence } from './db/persistence.js';
import { Runtime } from './core/runtime.js';
import { logger } from './core/logger.js';
async function main() {
  const env = parseEnv(process.env);
  const database = env.DATABASE_URL
    ? createDatabase(
        env.DATABASE_URL,
        env.DB_POOL_MAX,
        env.NODE_ENV === 'production' ? { ca: env.DATABASE_SSL_CA } : undefined,
      )
    : undefined;
  if (database) await loadPlatformSettings(database.db, env);
  const persistence = database
    ? new Persistence(new Repository(database.db, env), logger)
    : undefined;
  try {
    await persistence?.start();
  } catch {
    logger('error', 'database_initialization_failed');
    await database?.pool.end();
    throw new Error(
      'Database initialization failed; apply reviewed migrations first',
    );
  }
  const runtime = new Runtime(env, logger, Date.now, persistence);
  await runtime.geo.load();
  if (persistence) await runtime.administration.load();
  await runtime.saved?.initialize();
  const server = createServer(createApp(env, runtime));
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  const io = createSocketServer(server, env, runtime);
  server.listen(env.PORT, '0.0.0.0', () =>
    logger('info', 'server_listening', { port: env.PORT }),
  );
  let closing = false;
  function shutdown(signal: 'SIGINT' | 'SIGTERM') {
    if (closing) return;
    closing = true;
    logger('info', 'shutdown_started', { signal });
    const timeout = setTimeout(() => {
      logger('error', 'shutdown_timeout');
      process.exit(1);
    }, 9000);
    timeout.unref();
    runtime.shutdown();
    io.close(() => {
      void (async () => {
        await persistence?.close();
        await database?.pool.end();
        clearTimeout(timeout);
        logger('info', 'shutdown_complete');
      })().catch(() => process.exit(1));
    });
    server.closeIdleConnections();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  server.on('error', () => {
    logger('error', 'server_error');
    process.exitCode = 1;
    shutdown('SIGTERM');
  });
}
void main().catch(() => {
  logger('error', 'server_start_failed');
  process.exitCode = 1;
});
