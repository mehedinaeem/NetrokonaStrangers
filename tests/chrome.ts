import { spawn, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { Readable, Writable } from 'node:stream';

export async function chromeBinary(override = process.env.CHROME_BIN) {
  const candidates = override
    ? [override]
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  for (const candidate of candidates) {
    const paths =
      isAbsolute(candidate) || candidate.includes('/')
        ? [resolve(candidate)]
        : (process.env.PATH ?? '')
            .split(delimiter)
            .filter(Boolean)
            .map((dir) => join(dir, candidate));
    for (const path of paths) {
      try {
        await access(path, constants.X_OK);
        if ((await stat(path)).isFile()) return path;
      } catch {
        /* Continue executable discovery; an explicit override never falls back. */
      }
    }
  }
  throw new Error(
    override
      ? 'CHROME_BIN must name an executable Chrome/Chromium binary.'
      : 'Admin UI tests require executable Chrome/Chromium on PATH or CHROME_BIN.',
  );
}

export interface ChromeConnection {
  call(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>>;
}

/** CDP over inherited pipes: no TCP listener, free-port race or DevToolsActivePort file. */
export async function startChrome(
  options: {
    executable?: string;
    timeoutMs?: number;
    profileRoot?: string;
    stopGraceMs?: number;
  } = {},
) {
  const executable = await chromeBinary(options.executable);
  const profile = await mkdtemp(
    join(options.profileRoot ?? tmpdir(), 'netrokona-chrome-'),
  );
  let child: ChildProcess | undefined;
  let sequence = 0;
  let stopped = false;
  let closed = false;
  let failure: Error | undefined;
  let stderr = '';
  const pending = new Map<
    number,
    {
      resolve: (value: Record<string, unknown>) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const fail = (error: Error) => {
    failure = error;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };
  const diagnostic = (reason: string) =>
    new Error(
      `${reason}\nChrome executable: ${executable}\nChrome stderr (last 8 KiB):\n${stderr || '(none)'}`,
    );
  let exit: Promise<void> = Promise.resolve();
  async function stop() {
    if (stopped) return;
    stopped = true;
    fail(new Error('Chrome connection closed'));
    if (child && !closed) {
      const signal = (name: NodeJS.Signals) => {
        try {
          if (process.platform !== 'win32' && child?.pid)
            process.kill(-child.pid, name);
          else child?.kill(name);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
        }
      };
      signal('SIGTERM');
      const kill = setTimeout(
        () => signal('SIGKILL'),
        options.stopGraceMs ?? 2000,
      );
      try {
        await exit;
      } finally {
        clearTimeout(kill);
      }
    }
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 100,
    });
  }
  try {
    child = spawn(
      executable,
      [
        '--headless=new',
        // Existing isolated fixture-only test configuration; no production browser security changes.
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--remote-debugging-pipe',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      {
        stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      },
    );
    exit = new Promise<void>((done) =>
      child!.once('close', () => {
        closed = true;
        done();
      }),
    );
    child.once('error', (error) =>
      fail(diagnostic(`Chrome spawn failed: ${error.message}`)),
    );
    child.once('exit', (code, signal) =>
      fail(
        diagnostic(
          `Chrome exited before connection closed (code=${code}, signal=${signal})`,
        ),
      ),
    );
    child.stderr?.on('data', (data: Buffer) => {
      stderr = (stderr + data.toString('utf8')).slice(-8192);
    });
    await new Promise<void>((resolve, reject) => {
      child!.once('spawn', resolve);
      child!.once('error', (error) =>
        reject(diagnostic(`Chrome spawn failed: ${error.message}`)),
      );
    });
    const input = child.stdio[3] as Writable;
    const output = child.stdio[4] as Readable;
    input.on('error', (error) =>
      fail(diagnostic(`Chrome pipe failed: ${error.message}`)),
    );
    output.on('error', (error) =>
      fail(diagnostic(`Chrome pipe failed: ${error.message}`)),
    );
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    output.on('data', (chunk: Buffer) => {
      buffer += decoder.write(chunk);
      let end: number;
      while ((end = buffer.indexOf('\0')) >= 0) {
        const message = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          const data = JSON.parse(message) as {
            id?: number;
            result?: Record<string, unknown>;
            error?: { message?: string };
          };
          if (data.id === undefined) continue;
          const entry = pending.get(data.id);
          if (!entry) continue;
          pending.delete(data.id);
          clearTimeout(entry.timer);
          if (data.error)
            entry.reject(
              new Error(data.error.message ?? 'Chrome protocol error'),
            );
          else entry.resolve(data.result ?? {});
        } catch {
          fail(diagnostic('Chrome returned invalid debugging-pipe data'));
        }
      }
    });
    const connection: ChromeConnection = {
      call(method, params = {}, sessionId, timeoutMs = 6000) {
        if (failure) return Promise.reject(failure);
        const id = ++sequence;
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            reject(
              diagnostic(
                `Chrome timed out waiting for ${method} after ${timeoutMs}ms`,
              ),
            );
          }, timeoutMs);
          pending.set(id, { resolve, reject, timer });
          input.write(
            JSON.stringify({
              id,
              method,
              params,
              ...(sessionId ? { sessionId } : {}),
            }) + '\0',
          );
        });
      },
    };
    const deadline = Date.now() + (options.timeoutMs ?? 30000);
    const startup = (method: string, params?: Record<string, unknown>) =>
      connection.call(
        method,
        params,
        undefined,
        Math.max(1, deadline - Date.now()),
      );
    const version = await startup('Browser.getVersion');
    const target = await startup('Target.createTarget', { url: 'about:blank' });
    const session = await startup('Target.attachToTarget', {
      targetId: target.targetId,
      flatten: true,
    });
    if (typeof session.sessionId !== 'string')
      throw diagnostic('Chrome did not create a page session');
    const sessionId = session.sessionId;
    return {
      profile,
      executable,
      version: String(version.product),
      stop,
      call: (method: string, params: Record<string, unknown> = {}) =>
        connection.call(method, params, sessionId),
    };
  } catch (error) {
    const reason =
      error instanceof Error
        ? error.message.split('\nChrome executable:')[0]
        : 'Chrome startup failed';
    await stop();
    throw diagnostic(
      `${reason}; process exit code=${child?.exitCode ?? 'unavailable'}, signal=${child?.signalCode ?? 'none'}`,
    );
  }
}
