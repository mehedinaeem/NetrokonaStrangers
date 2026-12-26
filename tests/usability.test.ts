import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  matchRequestSchema,
  INTEREST_CATEGORIES,
} from '../shared/src/index.js';
import {
  parseGuestPreferences,
  genericNotification,
} from '../client/src/lib/guest-preferences.js';
import {
  conversationStarters,
  emojiChoices,
  formatDuration,
} from '../client/src/lib/conversation-ui.js';
import { fixture, ack, event } from './helpers.js';
test('optional interests normalize Anything and legacy aliases without accepting personal fields', () => {
  assert.deepEqual(matchRequestSchema.parse({}).interests, []);
  assert.deepEqual(
    matchRequestSchema.parse({ interests: ['anything'] }).interests,
    [],
  );
  assert.deepEqual(
    matchRequestSchema.parse({ interests: ['books', 'literature', 'tea'] })
      .interests,
    ['literature', 'talking'],
  );
  assert.equal(INTEREST_CATEGORIES.length, 13);
  assert.deepEqual(
    matchRequestSchema.parse({ interests: ['travel', 'food', 'culture'] })
      .interests,
    ['travel', 'food', 'culture'],
  );
  assert.equal(
    matchRequestSchema.safeParse({ upazila: 'Durgapur' }).success,
    false,
  );
  assert.equal(
    matchRequestSchema.safeParse({ location: 'Bijoypur' }).success,
    false,
  );
  for (const input of [
    { interests: ['anything', 'study'] },
    { interests: ['study', 'study'] },
    { interests: ['study', 'career', 'music', 'campus'] },
    { gender: 'male' },
    { department: 'CSE' },
    { batch: '2025' },
  ])
    assert.equal(matchRequestSchema.safeParse(input).success, false);
});
test('only non-sensitive preferences are parsed; alerts contain no private conversation data', () => {
  assert.deepEqual(parseGuestPreferences(null), {
    sound: true,
    notifications: true,
    confirmNext: true,
  });
  assert.deepEqual(
    parseGuestPreferences('{broken'),
    parseGuestPreferences(null),
  );
  const prefs = parseGuestPreferences(
    JSON.stringify({
      sound: false,
      notifications: 'no',
      confirmNext: false,
      messages: ['private'],
      cookie: 'secret',
    }),
  );
  assert.deepEqual(prefs, {
    sound: false,
    notifications: true,
    confirmNext: false,
  });
  assert.deepEqual(
    parseGuestPreferences(
      JSON.stringify({
        sound: false,
        notifications: false,
        confirmNext: false,
      }),
    ),
    {
      sound: false,
      notifications: false,
      confirmNext: false,
    },
  );
  assert.ok(!JSON.stringify(prefs).includes('private'));
  for (const language of ['en', 'bn'] as const) {
    const notice = genericNotification('message', language);
    assert.deepEqual(Object.keys(notice).sort(), [
      'badge',
      'body',
      'data',
      'icon',
      'tag',
      'title',
    ]);
    assert.equal(notice.data.url, '/#/chat');
    assert.ok(!JSON.stringify(notice).includes('conversationId'));
  }
});
test('localized starters, emoji labels and server-time duration formatting stay lightweight', () => {
  for (const [en, bn] of conversationStarters) {
    assert.ok(en.length < 200);
    assert.match(bn, /\p{Script=Bengali}/u);
  }
  for (const [emoji, en, bn] of emojiChoices) {
    assert.ok(emoji && en && bn);
  }
  assert.equal(formatDuration(90, 'en'), '01:30');
  assert.equal(formatDuration(3601, 'en'), '01:00:01');
  assert.equal(formatDuration(-1, 'en'), '00:00');
  assert.equal(formatDuration(90, 'bn'), '০১:৩০');
});
function worker() {
  const origin = 'https://campus.example',
    handlers = new Map<string, (event: Record<string, unknown>) => void>(),
    stores = new Map<string, Map<string, Response>>(),
    fetches: { url: string; credentials: string }[] = [];
  let offline = false,
    privateResponse = false;
  const key = (input: string | Request) =>
    new URL(typeof input === 'string' ? input : input.url, origin).pathname;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      let values = stores.get(name);
      if (!values) {
        values = new Map();
        stores.set(name, values);
      }
      return {
        match: async (input: string | Request) =>
          values!.get(key(input))?.clone(),
        put: async (input: string | Request, response: Response) => {
          values!.set(key(input), response.clone());
        },
      };
    },
  };
  class WorkerRequest extends Request {
    constructor(input: string | Request, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, origin) : input, init);
    }
  }
  const clients = {
    claim: async () => {},
    matchAll: async () =>
      [] as {
        url: string;
        focus: () => Promise<void>;
        navigate: (url: string) => Promise<void>;
      }[],
    openWindow: async (_url: string) => {},
  };
  const fetch = async (input: Request) => {
    fetches.push({ url: input.url, credentials: input.credentials });
    if (offline) throw new Error('offline');
    const path = key(input);
    const response = new Response(
      path === '/offline.html'
        ? 'PUBLIC OFFLINE FALLBACK'
        : path === '/assets/public.js'
          ? 'PUBLIC CODE'
          : path === '/'
            ? 'PRIVATE NAVIGATION BODY'
            : 'PUBLIC RESOURCE',
      {
        status: 200,
        headers: {
          'Cache-Control': privateResponse
            ? 'private, no-store'
            : 'public,max-age=3600',
        },
      },
    );
    Object.defineProperty(response, 'type', { value: 'basic' });
    return response;
  };
  const source = readFileSync('client/pwa/sw-template.js', 'utf8')
    .replaceAll('__CACHE_VERSION__', JSON.stringify('test'))
    .replaceAll(
      '__STATIC_URLS__',
      JSON.stringify([
        '/offline.html',
        '/offline.js',
        '/manifest.webmanifest',
        '/icons/brand.svg',
        '/icons/icon-192.png',
        '/icons/icon-512.png',
        '/icons/maskable-512.png',
        '/icons/apple-touch-icon.png',
        '/assets/public.js',
      ]),
    );
  runInNewContext(source, {
    self: {
      location: { origin },
      clients,
      addEventListener: (
        name: string,
        handler: (event: Record<string, unknown>) => void,
      ) => handlers.set(name, handler),
    },
    caches,
    fetch,
    Request: WorkerRequest,
    Response,
    URL,
    Set,
    Error,
  });
  async function lifecycle(name: string) {
    let promise: Promise<unknown> | undefined;
    handlers.get(name)!({
      waitUntil: (next: Promise<unknown>) => (promise = next),
    });
    await promise;
  }
  async function request(
    path: string,
    options: RequestInit = {},
    navigate = false,
  ) {
    const request = new Request(origin + path, options);
    if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' });
    let result: Promise<Response> | undefined;
    handlers.get('fetch')!({
      request,
      respondWith: (value: Promise<Response>) => (result = value),
    });
    return result ? await result : undefined;
  }
  return {
    stores,
    fetches,
    clients,
    handlers,
    lifecycle,
    request,
    setOffline: (value: boolean) => {
      offline = value;
    },
    setPrivate: (value: boolean) => {
      privateResponse = value;
    },
  };
}
test('worker caches allowlisted public resources with credentials omitted, never APIs/admin/chat navigation', async () => {
  const w = worker();
  await w.lifecycle('install');
  for (const path of [
    '/api/guest/session',
    '/api/admin/overview',
    '/socket.io/?EIO=4',
    '/admin/login',
    '/ADMIN/login',
    '/api%2fadmin',
    '/assets/unlisted.js',
    '/assets/public.js?session=secret',
  ])
    assert.equal(
      await w.request(
        path,
        {},
        path.includes('admin') || path.includes('ADMIN'),
      ),
      undefined,
      path,
    );
  assert.equal(
    await w.request('/assets/public.js', {
      headers: { Authorization: 'Bearer private' },
    }),
    undefined,
  );
  assert.equal(
    await w.request('/assets/public.js', { method: 'POST' }),
    undefined,
  );
  assert.equal(
    await (await w.request('/assets/public.js'))!.text(),
    'PUBLIC CODE',
  );
  const count = w.fetches.length;
  await w.request('/assets/public.js');
  assert.equal(w.fetches.length, count);
  assert.ok(w.fetches.every((f) => f.credentials === 'omit'));
  const navigation = await w.request('/', {}, true);
  assert.equal(await navigation!.text(), 'PRIVATE NAVIGATION BODY');
  for (const values of w.stores.values()) {
    assert.ok(!values.has('/'));
    for (const response of values.values())
      assert.ok(
        !(await response.clone().text()).includes('PRIVATE NAVIGATION BODY'),
      );
  }
  w.setOffline(true);
  assert.equal(
    await (await w.request('/', {}, true))!.text(),
    'PUBLIC OFFLINE FALLBACK',
  );
  assert.equal(await w.request('/admin/login', {}, true), undefined);
});
test('worker refuses private static responses and preserves open chat memory on notification click', async () => {
  const w = worker();
  await w.lifecycle('install');
  w.setPrivate(true);
  await w.request('/assets/public.js');
  for (const values of w.stores.values())
    assert.ok(!values.has('/assets/public.js'));
  let navigated = false,
    focused = false,
    closed = false;
  w.clients.matchAll = async () => [
    {
      url: 'https://campus.example/admin',
      navigate: async () => {
        throw new Error('must not enter admin');
      },
      focus: async () => {},
    },
    {
      url: 'https://campus.example/#/chat',
      navigate: async () => {
        navigated = true;
      },
      focus: async () => {
        focused = true;
      },
    },
  ];
  let promise: Promise<unknown> | undefined;
  w.handlers.get('notificationclick')!({
    notification: {
      tag: 'nazrul-chat',
      close: () => {
        closed = true;
      },
      data: { url: 'https://evil.example' },
    },
    waitUntil: (next: Promise<unknown>) => (promise = next),
  });
  await promise;
  assert.equal(closed, true);
  assert.equal(focused, true);
  assert.equal(navigated, false);
  w.stores.set('nazrul-public-old', new Map());
  w.stores.set('other-site', new Map());
  await w.lifecycle('activate');
  assert.ok(!w.stores.has('nazrul-public-old'));
  assert.ok(w.stores.has('other-site'));
});
test('public presence stream sends only real unique active guest counts and releases its subscription', async () => {
  const app = await fixture();
  const abort = new AbortController();
  try {
    const response = await fetch(app.base + '/api/presence/stream', {
      signal: abort.signal,
      headers: { Origin: app.env.APP_ORIGIN },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const next = async () => {
      for (;;) {
        const chunk = await reader.read();
        buffer += decoder.decode(chunk.value);
        const match = /data: (.+)\n\n/.exec(buffer);
        if (match) {
          buffer = buffer.slice(match.index + match[0].length);
          return JSON.parse(match[1]!) as { online: number };
        }
      }
    };
    assert.deepEqual(await next(), { online: 0 });
    const cookie = await app.guest();
    const first = await app.connect(cookie);
    assert.deepEqual(await next(), { online: 1 });
    assert.equal(app.runtime.presence.count, 1);
    first.disconnect();
    assert.deepEqual(await next(), { online: 0 });
    abort.abort();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(app.runtime.presence.subscriberCount, 0);
  } finally {
    abort.abort();
    await app.close();
  }
});
test('maintenance cancels waiting, rejects new matching and creation, but permits active messages and emergency exit', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest(),
      first = await app.connect(cookie),
      second = await app.connect(await app.guest());
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    const third = await app.connect(await app.guest());
    await ack(third, 'matchmaking:join', {});
    assert.equal(app.runtime.matchmaking.queueSize, 1);
    app.runtime.administration.platform.maintenance = true;
    app.runtime.announcePlatform();
    assert.equal(app.runtime.matchmaking.queueSize, 0);
    assert.equal(
      (await ack(third, 'matchmaking:join', {})).code,
      'MAINTENANCE',
    );
    const created = await app.request('/api/guest/session', {
      method: 'POST',
      body: JSON.stringify({ adult: true, rulesAccepted: true }),
    });
    assert.equal(created.status, 503);
    assert.deepEqual(await created.json(), { error: 'MAINTENANCE' });
    assert.equal(
      (
        await ack(first, 'chat:message', {
          conversationId: room.conversationId,
          clientMessageId: randomUUID(),
          text: 'A maintenance hello',
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await app.request(
          '/api/guest/end',
          {
            method: 'POST',
            body: JSON.stringify({ conversationId: room.conversationId }),
          },
          cookie,
        )
      ).status,
      200,
    );
  } finally {
    await app.close();
  }
});
