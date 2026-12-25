// Allowlisted metadata only. Never pass requests, error objects, tokens, IDs, or message bodies.
export type LogFields = {
  status?: number;
  durationMs?: number;
  port?: number;
  signal?: 'SIGINT' | 'SIGTERM';
};
export type Logger = (
  level: 'info' | 'warn' | 'error',
  event: string,
  fields?: LogFields,
) => void;
export const logger: Logger = (level, event, fields = {}) => {
  const record = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...(fields.status === undefined ? {} : { status: fields.status }),
    ...(fields.durationMs === undefined
      ? {}
      : { durationMs: fields.durationMs }),
    ...(fields.port === undefined ? {} : { port: fields.port }),
    ...(fields.signal === undefined ? {} : { signal: fields.signal }),
  };
  process.stdout.write(`${JSON.stringify(record)}\n`);
};
