import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer as createViteServer } from 'vite';

import { emptyCounts } from '../server/src/modules/analytics/metrics.js';
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const analyticsFixture = {
  timezone: 'Asia/Dhaka',
  generatedAt: '2026-12-27T06:00:00Z',
  range: {
    name: 'today',
    start: '2026-12-27',
    end: '2026-12-27',
    grain: 'hour',
  },
  coverage: {
    recordingFrom: '2026-12-27T05:00:00Z',
    detailFrom: '2026-09-28T18:00:00Z',
    hourlyDays: 31,
    dailyDays: 90,
    complete: false,
    note: 'Observed aggregate counters. Earlier history unavailable.',
    legacy: { since: null, through: null, messages: 0, sessions: 0 },
  },
  capabilities: {
    read: false,
    returning: false,
    geo: true,
    geoSource: 'local-geolite2-city-mmdb',
  },
  live: {
    online: 12,
    waiting: 2,
    activeConversations: 5,
    longestActiveSeconds: 425,
    peakConcurrency: 20,
    open_reports: 1,
    active_restrictions: 2,
    processSince: '2026-12-27T05:00:00Z',
  },
  totals: {
    counts: {
      ...emptyCounts(),
      visits: 20,
      mobile_visits: 12,
      desktop_visits: 6,
      tablet_visits: 2,
      os_android: 10,
      os_ios: 4,
      os_windows: 4,
      os_linux: 1,
      os_macos: 1,
      browser_chrome: 11,
      browser_facebook: 4,
      browser_messenger: 2,
      browser_safari: 3,
      screen_small: 10,
      screen_desktop: 6,
      screen_wide: 4,
      mode_pwa: 5,
      mode_browser: 15,
      geo_domestic_visits: 16,
      geo_international_visits: 3,
      geo_unknown_visits: 1,
      geo_domestic_conversations: 8,
      geo_international_conversations: 2,
      accepted_messages: 31,
      delivered_messages: 21,
      guest_sessions: 15,
      duration_seconds: 1840,
      duration_samples: 8,
      dur_1_5m: 4,
      dur_5_15m: 3,
      dur_15_30m: 1,
    },
    peak: 20,
    longestDurationSeconds: 980,
    maxConversationMessages: 42,
    complete: false,
  },
  periods: Object.fromEntries(
    ['today', 'week', 'month', 'lifetime'].map((k) => [
      k,
      {
        counts: { ...emptyCounts(), accepted_messages: 31 },
        peak: 20,
        longestDurationSeconds: 980,
        maxConversationMessages: 42,
        complete: false,
      },
    ]),
  ),
  series: [
    {
      ...emptyCounts(),
      bucket: '2026-12-27T05:00:00Z',
      guest_sessions: 15,
      accepted_messages: 31,
      delivered_messages: 21,
    },
  ],
  conversations: {
    longestActiveSeconds: 425,
    longestDurationSeconds: 980,
    maxMessages: 42,
    totalDurationSeconds: 1840,
    averageSeconds: 230,
    medianSeconds: 180,
    medianMethod: 'exact',
    longestByPeriod: { today: 980, week: 1420, month: 2400, lifetime: 3600 },
    maxMessagesByPeriod: { today: 42, week: 65, month: 88, lifetime: 120 },
    durationDistribution: [
      { key: 'dur_under_30s', label: '< 30s', count: 0 },
      { key: 'dur_30_60s', label: '30s – 1m', count: 0 },
      { key: 'dur_1_5m', label: '1 – 5m', count: 4 },
      { key: 'dur_5_15m', label: '5 – 15m', count: 3 },
      { key: 'dur_15_30m', label: '15 – 30m', count: 1 },
      { key: 'dur_30_60m', label: '30 – 60m', count: 0 },
      { key: 'dur_over_60m', label: '60m+', count: 0 },
    ],
    peakHours: {
      hours: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        conversations: hour === 22 ? 6 : 0,
        messages: hour === 22 ? 31 : 0,
        visits: hour === 22 ? 12 : 0,
      })),
      top: [{ hour: 22, conversations: 6, messages: 31, visits: 12 }],
      window: 'selected',
    },
    busiestDays: {
      byWeekday: [
        { day: 'Mon', index: 0, conversations: 2, messages: 10, visits: 6 },
        { day: 'Tue', index: 1, conversations: 0, messages: 0, visits: 0 },
        { day: 'Wed', index: 2, conversations: 0, messages: 0, visits: 0 },
        { day: 'Thu', index: 3, conversations: 0, messages: 0, visits: 0 },
        { day: 'Fri', index: 4, conversations: 4, messages: 21, visits: 9 },
        { day: 'Sat', index: 5, conversations: 0, messages: 0, visits: 0 },
        { day: 'Sun', index: 6, conversations: 6, messages: 31, visits: 20 },
      ],
      topDates: [
        {
          date: '2026-12-27',
          conversations: 6,
          messages: 31,
          longestDurationSeconds: 980,
          maxMessages: 42,
        },
      ],
      weekdayWindow: 'selected',
    },
  },
  geography: {
    available: true,
    source: 'local-geolite2-city-mmdb',
    split: {
      domesticVisits: 16,
      internationalVisits: 3,
      unknownVisits: 1,
      domesticConversations: 8,
      internationalConversations: 2,
      unknownConversations: 0,
    },
    countries: [
      {
        countryCode: 'BD',
        label: 'Bangladesh',
        visits: 16,
        conversations: 8,
        uncertain: false,
      },
      {
        countryCode: 'US',
        label: 'United States',
        visits: 3,
        conversations: 2,
        uncertain: false,
      },
    ],
    regions: [
      {
        countryCode: 'BD',
        label: 'Mymensingh Division',
        visits: 9,
        conversations: 5,
        uncertain: false,
      },
    ],
    cities: [
      {
        countryCode: 'BD',
        label: 'Netrokona',
        visits: 8,
        conversations: 4,
        uncertain: false,
      },
    ],
    bdDistricts: [
      {
        countryCode: 'BD',
        label: 'Netrokona',
        visits: 8,
        conversations: 4,
        uncertain: false,
      },
      {
        countryCode: 'BD',
        label: 'Uncertain / Unresolved',
        visits: 2,
        conversations: 1,
        uncertain: true,
      },
    ],
  },
  devices: {
    categories: [
      { key: 'mobile', label: 'Mobile', count: 12 },
      { key: 'desktop', label: 'Desktop', count: 6 },
      { key: 'tablet', label: 'Tablet', count: 2 },
      { key: 'unknown', label: 'Unknown', count: 0 },
    ],
    os: [
      { key: 'android', label: 'Android', count: 10 },
      { key: 'ios', label: 'iOS', count: 4 },
      { key: 'windows', label: 'Windows', count: 4 },
      { key: 'linux', label: 'Linux', count: 1 },
      { key: 'macos', label: 'macOS', count: 1 },
      { key: 'other', label: 'Other / Unknown', count: 0 },
    ],
    browsers: [
      { key: 'chrome', label: 'Chrome', count: 11 },
      { key: 'facebook', label: 'Facebook In-App', count: 4 },
      { key: 'messenger', label: 'Messenger In-App', count: 2 },
      { key: 'safari', label: 'Safari', count: 3 },
    ],
    screens: [
      { key: 'small', label: 'Small (< 480px)', count: 10 },
      { key: 'desktop', label: 'Desktop (1024–1439px)', count: 6 },
      { key: 'wide', label: 'Wide (≥ 1440px)', count: 4 },
    ],
    modes: [
      { key: 'pwa', label: 'Installed PWA', count: 5 },
      { key: 'browser', label: 'Browser tab', count: 15 },
    ],
  },
  moderation: [],
  averages: {
    conversationSeconds: 230,
    medianConversationSeconds: 180,
    medianMethod: 'exact',
    waitSeconds: 2,
  },
  server: {
    uptimeSeconds: 3600,
    rssBytes: 104857600,
    heapBytes: 52428800,
    eventLoopDelayMs: 1,
    queryLatencyMs: 2,
    database: { available: true, bytes: 5242880, connections: 3 },
    pendingWrites: 0,
    writesAvailable: true,
    droppedAnalyticsBatches: 0,
  },
};
const mockApi = (role: string, expiry = 3600000) => `
window.fixture = { role: ${JSON.stringify(role)}, requests: [], pending: [], rows: [
 {id:'${first}',created_at:'2026-01-01T00:00:00Z',expires_at:'2099-01-01T00:00:00Z',banned:false,state:'IDLE'},
 {id:'${second}',created_at:'2026-01-02T00:00:00Z',expires_at:'2099-01-01T00:00:00Z',banned:false,state:'WAITING'}
]};
window.fixture.analytics=${JSON.stringify(analyticsFixture)};
const interval=window.setInterval.bind(window);
window.setInterval=(fn,ms,...args)=>interval(fn,ms===20000 && window.fixture.fastRefresh?100:ms,...args);
const schedule=window.setTimeout.bind(window);
window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===12000 && window.fixture.fastTimeout?30:ms,...args);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
window.fixture.reply = (status=200, rows) => {const entry=window.fixture.pending.shift(); if(!entry)throw Error('No pending review'); entry.resolve(json({rows:rows??window.fixture.rows.filter(row=>row.id===entry.id),page:1,hasNext:false},status));};
window.fetch = async (url, options={}) => {
 const path=new URL(url,location.origin); const f=window.fixture;
 f.requests.push({path:path.pathname,search:path.search,method:options.method??'GET',csrf:options.headers?.['X-CSRF-Token'],credentials:options.credentials,cache:options.cache,body:options.body?JSON.parse(options.body):null});
 if(path.pathname==='/api/admin/session') return json({id:'staff-fixture',username:'reviewer-fixture',role:f.role,csrf:'csrf-fixture',totpEnabled:true,expiresAt:new Date(Date.now()+${expiry}).toISOString()});
 if(path.pathname==='/api/admin/guests') {
  const id=path.searchParams.get('search');
  if(id)return new Promise(resolve=>f.pending.push({id,resolve,signal:options.signal}));
  return json({rows:f.rows,page:1,hasNext:false});
 }
 if(path.pathname==='/api/admin/bans' && options.method==='POST') {
  if(f.mutationStatus)return json({},f.mutationStatus);
  f.rows=f.rows.map(row=>row.id===JSON.parse(options.body).guestId?{...row,banned:true}:row);
  return json({ok:true});
 }
 if(path.pathname==='/api/admin/analytics') {
  if(f.analyticsStatus)return json({},f.analyticsStatus);
  if(path.searchParams.get('format')==='csv')return new Response('record_type,accepted_messages\\r\\nsummary,31');
  return json({...f.analytics,range:{...f.analytics.range,name:path.searchParams.get('range')}});
 }
 if(path.pathname==='/api/admin/reports')return json({rows:[{id:'report-fixture',status:'open',severity:'low',reason:'spam',has_evidence:true}],page:1,hasNext:false});
 if(path.pathname==='/api/admin/bans')return json({rows:[{id:'ban-fixture',reason:'spam',revoked_at:null}],page:1,hasNext:false});
 if(path.pathname==='/api/admin/overview')return json({});
 return json({rows:[],page:1,hasNext:false});
};`;

class BrowserPage {
  private sequence = 0;
  private navigation = 0;
  private pending = new Map<
    number,
    {
      resolve: (value: Record<string, unknown>) => void;
      reject: (error: Error) => void;
    }
  >();
  private source: string | undefined;
  constructor(private socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: unknown;
      };
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error)
        entry?.reject(new Error(JSON.stringify(message.error)));
      else entry?.resolve(message.result ?? {});
    });
  }
  call(method: string, params: Record<string, unknown> = {}) {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      this.pending.set(++this.sequence, { resolve, reject });
      this.socket.send(JSON.stringify({ id: this.sequence, method, params }));
    });
  }
  async evaluate<T>(expression: string): Promise<T> {
    const data = await this.call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (data.exceptionDetails)
      throw new Error(JSON.stringify(data.exceptionDetails));
    return (data.result as { value: T }).value;
  }
  async wait(expression: string) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      try {
        if (await this.evaluate<boolean>(expression)) return;
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (
          !message.includes('Execution context was destroyed') &&
          !message.includes('Cannot find context')
        )
          throw error;
      }
      await delay(25);
    }
    throw new Error(`Browser condition did not become true: ${expression}`);
  }
  async load(origin: string, role = 'administrator', expiry = 3600000) {
    if (this.source)
      await this.call('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: this.source,
      });
    const navigation = String(++this.navigation);
    this.source = String(
      (
        await this.call('Page.addScriptToEvaluateOnNewDocument', {
          source:
            mockApi(role, expiry) +
            `\nwindow.reviewTestLoad=${JSON.stringify(navigation)};`,
        })
      ).identifier,
    );
    await this.call('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await this.call('Page.navigate', { url: origin + '/admin/guests' });
    await this.wait(
      `window.reviewTestLoad===${JSON.stringify(navigation)} && document.querySelectorAll('.staff-review-trigger').length===2`,
    );
  }
  async review(id = first) {
    await this.evaluate(
      `document.querySelector('[data-review-id="${id}"]').focus();document.querySelector('[data-review-id="${id}"]').click()`,
    );
    await this.wait(
      `!!document.querySelector('.staff-review-dialog[open]') && window.fixture.pending.some((entry)=>entry.id===${JSON.stringify(id)} && !entry.signal?.aborted)`,
    );
  }
  async reply(status = 200, rows?: unknown[]) {
    await this.evaluate(
      `window.fixture.reply(${status},${rows ? JSON.stringify(rows) : 'undefined'})`,
    );
  }
  async close() {
    await this.evaluate(
      `document.querySelector('.staff-review-close').click()`,
    );
    await this.wait(`!document.querySelector('.staff-review-dialog')`);
  }
  dispose() {
    this.socket.close();
  }
}
async function chromeBinary() {
  for (const path of [
    process.env.CHROME_BIN,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]) {
    if (!path) continue;
    try {
      await access(path);
      return path;
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw new Error(
    'Admin UI tests require Chrome/Chromium. Install it or set CHROME_BIN.',
  );
}
async function stop(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

test(
  'admin guest Review interactions preserve privacy and work across layouts',
  { timeout: 90000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'netrokona-admin-ui-'));
    const vite = await createViteServer({
      configFile: resolve('client/vite.config.ts'),
      root: resolve('client'),
      server: { middlewareMode: true, watch: null },
      plugins: [
        {
          name: 'admin-test-entry',
          configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
              if (!req.url?.startsWith('/admin/')) return next();
              const html = await server.transformIndexHtml(
                req.url,
                `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body><div id="root"></div><script type="module" src="/@fs/${resolve('tests/fixtures/admin-review.tsx')}"></script></body></html>`,
              );
              res.setHeader('Content-Type', 'text/html');
              res.end(html);
            });
          },
        },
      ],
    });
    const server = createServer(vite.middlewares);
    const resources: { chrome?: ChildProcess; page?: BrowserPage } = {};
    t.after(async () => {
      resources.page?.dispose();
      await stop(resources.chrome);
      await vite.environments.client.depsOptimizer?.scanProcessing;
      await vite.environments.client.waitForRequestsIdle();
      await vite.close();
      await new Promise<void>((done) => server.close(() => done()));
      // Chrome helpers may finish cache writes just after the main process exits.
      await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 8,
        retryDelay: 100,
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    resources.chrome = spawn(
      await chromeBinary(),
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--no-first-run',
        '--remote-debugging-port=0',
        '--remote-debugging-address=127.0.0.1',
        `--user-data-dir=${directory}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    let port = '';
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      try {
        port = (
          await readFile(join(directory, 'DevToolsActivePort'), 'utf8')
        ).split('\n')[0]!;
        break;
      } catch {
        await delay(30);
      }
    }
    assert.ok(port, 'Chrome must start its local debugging endpoint');
    const targets = (await (
      await fetch(`http://127.0.0.1:${port}/json`)
    ).json()) as { type: string; webSocketDebuggerUrl: string }[];
    const socket = new WebSocket(
      targets.find((target) => target.type === 'page')!.webSocketDebuggerUrl,
    );
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener(
        'error',
        () => reject(new Error('Could not connect to local browser')),
        { once: true },
      );
    });
    const browser = new BrowserPage(socket);
    resources.page = browser;
    await browser.call('Page.enable');
    await t.test(
      'desktop Review opens immediately, loads metadata only, traps focus and restores the trigger',
      async () => {
        await browser.load(origin);
        await browser.review();
        assert.equal(
          await browser.evaluate(
            `document.querySelector('.staff-review-dialog').textContent.includes('Loading guest details')`,
          ),
          true,
        );
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog dl')`,
        );
        assert.equal(
          await browser.evaluate(
            `document.querySelector('.staff-review-dialog').textContent.includes('${first}')`,
          ),
          true,
        );
        assert.equal(
          await browser.evaluate(
            `window.fixture.requests.some(r=>r.path.includes('/reports/'))`,
          ),
          false,
        );
        await browser.call('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Tab',
          code: 'Tab',
          windowsVirtualKeyCode: 9,
        });
        assert.equal(
          await browser.evaluate(
            `document.querySelector('.staff-review-dialog').contains(document.activeElement)`,
          ),
          true,
        );
        await browser.close();
        assert.equal(
          await browser.evaluate(
            `document.activeElement.dataset.reviewId==='${first}'`,
          ),
          true,
        );
      },
    );
    await t.test(
      'loading failures can be retried and a missing exact guest never displays another row',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.reply(503);
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog [role="alert"]')`,
        );
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog dl')`,
          ),
          false,
        );
        await browser.evaluate(
          `Array.from(document.querySelectorAll('.staff-review-dialog button')).find(b=>b.textContent==='Try again').click()`,
        );
        await browser.wait(`window.fixture.pending.length===1`);
        await browser.reply(200, [{ id: second, state: 'wrong guest' }]);
        await browser.wait(
          `document.querySelector('.staff-review-dialog [role="alert"]')?.textContent.includes('no longer available')`,
        );
        await browser.evaluate(
          `Array.from(document.querySelectorAll('.staff-review-dialog button')).find(b=>b.textContent==='Try again').click()`,
        );
        await browser.wait(`window.fixture.pending.length===1`);
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog dl')`,
        );
        await browser.close();
      },
    );
    await t.test(
      'a stalled metadata request times out with retry and ignores a late result',
      async () => {
        await browser.load(origin);
        await browser.evaluate(`window.fixture.fastTimeout=true`);
        await browser.review();
        await browser.wait(
          `document.querySelector('.staff-review-dialog [role="alert"]')?.textContent.includes('timed out')`,
        );
        assert.equal(
          await browser.evaluate(`window.fixture.pending[0].signal.aborted`),
          true,
        );
        await browser.reply();
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog dl')`,
          ),
          false,
        );
        await browser.close();
      },
    );
    await t.test(
      'close and Escape cancel loading; late results cannot reopen or replace a newer review',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.close();
        assert.equal(
          await browser.evaluate(`window.fixture.pending[0].signal.aborted`),
          true,
        );
        await browser.review(second);
        await browser.reply();
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog dl')`,
          ),
          false,
        );
        await browser.reply();
        await browser.wait(
          `document.querySelector('.staff-review-dialog dl')?.textContent.includes('${second}')`,
        );
        await browser.call('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        });
        await browser.wait(`!document.querySelector('.staff-review-dialog')`);
      },
    );
    await t.test(
      'moderators submit only the existing CSRF-protected restriction action and refresh metadata',
      async () => {
        await browser.load(origin, 'moderator');
        await browser.review();
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-moderation')`,
        );
        await browser.evaluate(
          `document.querySelector('.staff-review-moderation').requestSubmit()`,
        );
        await browser.wait(`window.fixture.pending.length===1`);
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog dl')`,
        );
        const writes = await browser.evaluate<
          {
            path: string;
            csrf: string;
            credentials: string;
            cache: string;
            body: { guestId: string; minutes: number; reason: string };
          }[]
        >(`window.fixture.requests.filter(r=>r.method==='POST')`);
        assert.equal(writes.length, 1);
        assert.equal(writes[0]!.path, '/api/admin/bans');
        assert.equal(writes[0]!.csrf, 'csrf-fixture');
        assert.equal(writes[0]!.credentials, 'same-origin');
        assert.equal(writes[0]!.cache, 'no-store');
        assert.equal(writes[0]!.body.guestId, first);
        assert.equal(writes[0]!.body.minutes, 60);
        assert.equal(
          await browser.evaluate(
            `document.querySelector('.staff-review-dialog').textContent.includes('restriction saved')`,
          ),
          true,
        );
        await browser.close();
      },
    );
    await t.test(
      'a denied restriction is announced without closing the review or hiding metadata',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-moderation')`,
        );
        await browser.evaluate(
          `window.fixture.mutationStatus=403;document.querySelector('.staff-review-moderation').requestSubmit()`,
        );
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog [role="alert"]')`,
        );
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog dl') && !document.querySelector('.staff-review-moderation button').disabled`,
          ),
          true,
        );
        await browser.close();
      },
    );
    await t.test(
      'history navigation closes a pending guest review and ignores its late metadata response',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.evaluate(
          `history.pushState({},'', '/admin/reports');dispatchEvent(new PopStateEvent('popstate'))`,
        );
        await browser.wait(`!document.querySelector('.staff-review-dialog')`);
        await browser.reply();
        assert.equal(
          await browser.evaluate(
            `!document.querySelector('.staff-review-dialog') && document.querySelector('.staff-heading h1').textContent==='Reports'`,
          ),
          true,
        );
      },
    );
    await t.test(
      'auditors see metadata without moderation actions',
      async () => {
        await browser.load(origin, 'auditor');
        await browser.review();
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog dl')`,
        );
        assert.equal(
          await browser.evaluate(
            `document.querySelector('.staff-review-dialog').textContent.includes('Read-only access')&&!document.querySelector('.staff-review-moderation')&&window.fixture.requests.every(r=>r.method==='GET')`,
          ),
          true,
        );
        await browser.close();
      },
    );
    await t.test(
      'authentication failure and session expiry clear review data and retain TOTP sign-in',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.reply(401);
        await browser.wait(
          `!!document.querySelector('.staff-login input[name="code"]')`,
        );
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog')`,
          ),
          false,
        );
        await browser.load(origin, 'administrator', 2000);
        await browser.review();
        await browser.wait(`!!document.querySelector('.staff-login')`);
        await browser.reply();
        assert.equal(
          await browser.evaluate(
            `!!document.querySelector('.staff-review-dialog')`,
          ),
          false,
        );
      },
    );
    await t.test(
      'hidden pages discard the review and mobile Review stays reachable without page overflow',
      async () => {
        await browser.load(origin);
        await browser.review();
        await browser.reply();
        await browser.wait(
          `!!document.querySelector('.staff-review-dialog dl')`,
        );
        await browser.evaluate(
          `Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))`,
        );
        await browser.wait(`!document.querySelector('.staff-review-dialog')`);
        for (const width of [320, 360, 375, 390, 430]) {
          await browser.load(origin);
          await browser.call('Emulation.setDeviceMetricsOverride', {
            width,
            height: 780,
            deviceScaleFactor: 1,
            mobile: true,
          });
          await browser.call('Emulation.setTouchEmulationEnabled', {
            enabled: true,
          });
          await browser.evaluate(
            `document.querySelector('.staff-review-trigger').scrollIntoView({block:'center'})`,
          );
          await delay(60);
          const box = await browser.evaluate<{
            x: number;
            y: number;
            visible: boolean;
          }>(
            `(()=>{const r=document.querySelector('.staff-review-trigger').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,visible:r.left>=0&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth}})()`,
          );
          assert.equal(
            box.visible,
            true,
            `Review must be visible at ${width}px`,
          );
          await browser.call('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: box.x, y: box.y }],
          });
          await browser.call('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
          });
          await browser.wait(
            `!!document.querySelector('.staff-review-dialog[open]')&&window.fixture.pending.length===1`,
          );
          await browser.reply();
          await browser.wait(
            `!!document.querySelector('.staff-review-dialog dl')`,
          );
          assert.equal(
            await browser.evaluate(
              `(()=>{const r=document.querySelector('.staff-review-dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight+1})()`,
            ),
            true,
            `Dialog fits ${width}px`,
          );
          await browser.close();
        }
      },
    );

    await t.test(
      'analytics filters, CSV, refresh, errors and mobile cards use aggregate data',
      async () => {
        await browser.load(origin);
        await browser.evaluate(
          `window.fixture.fastRefresh=true;Array.from(document.querySelectorAll('.staff-sidebar button')).find(b=>b.textContent==='Analytics').click()`,
        );
        await browser.wait(
          `document.querySelectorAll('.analytics-kpi').length>10`,
        );
        await browser.wait(
          `window.fixture.requests.filter(r=>r.path==='/api/admin/analytics').length>=2`,
        );
        assert.equal(
          await browser.evaluate(
            `(()=>{const text=document.querySelector('.analytics-dashboard').textContent;return text.includes('31')&&text.includes('Netrokona')&&text.includes('Facebook In-App')&&text.includes('Messenger In-App')&&text.includes('Installed PWA')&&text.includes('Uncertain')&&text.includes('42')})()`,
          ),
          true,
        );
        for (const range of ['yesterday', '7days', '30days', 'all']) {
          await browser.evaluate(
            `(()=>{const s=document.querySelector('[aria-label="Analytics date range"]');s.value='${range}';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
          );
          await browser.wait(
            `window.fixture.requests.some(r=>r.search==='?range=${range}') && !!document.querySelector('.analytics-kpi')`,
          );
        }
        await browser.evaluate(
          `(()=>{const s=document.querySelector('[aria-label="Analytics date range"]');s.value='custom';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
        );
        await browser.wait(`!!document.querySelector('.analytics-dates')`);
        await browser.evaluate(
          `document.querySelector('.analytics-dates').requestSubmit()`,
        );
        await browser.wait(
          `window.fixture.requests.some(r=>r.search.includes('range=custom&start=')) && !!document.querySelector('.analytics-kpi')`,
        );
        await browser.evaluate(
          `window.URL.createObjectURL=()=>{window.fixture.exported=true;return 'blob:fixture'};window.HTMLAnchorElement.prototype.click=function(){};Array.from(document.querySelectorAll('.analytics-controls button')).find(b=>b.textContent==='Export aggregate CSV').click()`,
        );
        await browser.wait(`window.fixture.exported===true`);
        assert.equal(
          await browser.evaluate(
            `window.fixture.requests.some(r=>r.search.includes('format=csv')&&r.cache==='no-store'&&r.credentials==='same-origin')`,
          ),
          true,
        );
        for (const width of [320, 360, 375, 390, 430]) {
          await browser.call('Emulation.setDeviceMetricsOverride', {
            width,
            height: 780,
            deviceScaleFactor: 1,
            mobile: true,
          });
          assert.equal(
            await browser.evaluate(
              `document.documentElement.scrollWidth<=innerWidth`,
            ),
            true,
            `Analytics fits ${width}px`,
          );
        }
        await browser.evaluate(`window.fixture.analyticsStatus=503`);
        await browser.wait(
          `!!document.querySelector('.analytics-dashboard [role="alert"]')`,
        );
        await browser.evaluate(
          `window.fixture.analyticsStatus=0;Array.from(document.querySelectorAll('.analytics-dashboard button')).find(b=>b.textContent==='Retry analytics').click()`,
        );
        await browser.wait(
          `!document.querySelector('.analytics-dashboard [role="alert"]')`,
        );
        await browser.evaluate(
          `Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))`,
        );
        await browser.wait(`!document.querySelector('.analytics-kpi')`);
      },
    );
    await t.test(
      'report and ban Review dialogs trap details and preserve explicit content access',
      async () => {
        await browser.load(origin);
        for (const tab of ['Reports', 'Bans']) {
          await browser.evaluate(
            `Array.from(document.querySelectorAll('.staff-sidebar button')).find(b=>b.textContent==='${tab}').click()`,
          );
          await browser.wait(
            `document.querySelector('.staff-table tbody')?.textContent.includes('${tab === 'Reports' ? 'report' : 'ban'}-fixture')`,
          );
          await browser.evaluate(
            `document.querySelector('.staff-review-trigger').click()`,
          );
          await browser.wait(
            `!!document.querySelector('.staff-review-dialog[open] dl')`,
          );
          assert.equal(
            await browser.evaluate(
              `window.fixture.requests.some(r=>r.path.startsWith('/api/admin/reports/'))`,
            ),
            false,
          );
          await browser.call('Input.dispatchKeyEvent', {
            type: 'keyDown',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
          });
          await browser.wait(`!document.querySelector('.staff-review-dialog')`);
        }
      },
    );
  },
);
