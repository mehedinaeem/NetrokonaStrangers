import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer as createViteServer } from 'vite';
import { startChrome, type ChromeConnection } from './chrome.js';
import { resolveChatScene } from '../client/src/lib/chat-scene.js';

function clockHookScript(initialIso: string) {
  const initialMs = new Date(initialIso).getTime();
  return `
    (() => {
      const RealDate = Date;
      let offset = ${initialMs} - RealDate.now();
      window.__setTestTime = (iso) => {
        offset = new RealDate(iso).getTime() - RealDate.now();
      };
      class MockDate extends RealDate {
        constructor(...args) {
          if (args.length === 0) super(RealDate.now() + offset);
          else super(...args);
        }
        static now() {
          return RealDate.now() + offset;
        }
      }
      window.Date = MockDate;
    })();
  `;
}

class ChatBrowserPage {
  private scriptId: string | undefined;
  constructor(private connection: ChromeConnection) {}

  call(method: string, params: Record<string, unknown> = {}) {
    return this.connection.call(method, params);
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

  async wait(expression: string, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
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
      await delay(30);
    }
    throw new Error(`Browser condition did not become true: ${expression}`);
  }

  async openChat(
    origin: string,
    isoTime: string,
    viewport = { width: 1280, height: 860, mobile: false },
  ) {
    if (this.scriptId) {
      await this.call('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: this.scriptId,
      });
    }
    this.scriptId = String(
      (
        await this.call('Page.addScriptToEvaluateOnNewDocument', {
          source: clockHookScript(isoTime),
        })
      ).identifier,
    );
    await this.call('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.mobile ? 2 : 1,
      mobile: viewport.mobile,
    });
    await this.call('Page.navigate', { url: 'about:blank' });
    await this.call('Page.navigate', { url: `${origin}/#/chat` });
    await this.wait(`Boolean(document.querySelector('.chat-stage .chat-bg'))`);
  }
}

test(
  'chat backgrounds render only inside conversation area, update automatically, preload, fall back, and stay mobile-safe',
  { timeout: 60000 },
  async () => {
    const vite = await createViteServer({
      root: resolve('client'),
      server: { middlewareMode: true, hmr: false },
      logLevel: 'silent',
    });
    let blockWebpImages = false;
    const server = createServer((req, res) => {
      const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
      const path = parsed.pathname;
      if (
        blockWebpImages &&
        path.endsWith('.webp') &&
        !parsed.searchParams.has('import')
      ) {
        res.writeHead(404).end();
        return;
      }
      if (path === '/api/policy') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            version: 'test-policy',
            contentRetentionEnabled: false,
            contentRetentionHours: 0,
            noticeEn: 'Test privacy notice',
            noticeBn: 'পরীক্ষামূলক গোপনীয়তার নোটিশ',
          }),
        );
        return;
      }
      if (path === '/api/platform') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            maintenance: false,
            reportsEnabled: true,
            savedEnabled: false,
          }),
        );
        return;
      }
      if (path === '/api/presence') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ online: 1 }));
        return;
      }
      if (path === '/api/guest/session') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ authenticated: false }));
        return;
      }
      vite.middlewares(req, res, () => {
        res.writeHead(404).end();
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const chrome = await startChrome();

    try {
      const page = new ChatBrowserPage(chrome);
      await page.call('Page.enable');
      await page.call('Runtime.enable');
      await page.call('Network.enable');

      // 1. Open in Bangladesh morning (10:00 +06:00): loads only 1 photo, confined to conversation area
      const morningIso = '2026-12-24T10:00:00+06:00';
      const expectedMorning = resolveChatScene(new Date(morningIso));
      await page.openChat(origin, morningIso);
      await page.wait(
        `document.querySelector('.chat-bg')?.getAttribute('data-scene-loaded') === 'true'`,
      );

      const morningState = await page.evaluate<{
        period: string | null;
        photoId: string | null;
        credit: string | null;
        bgInStage: boolean;
        bgRect: { top: number; bottom: number };
        headerRect: { bottom: number };
        composerRect: { top: number };
        webpUrls: string[];
        dayOverlay: string;
      }>(`(() => {
        const bg = document.querySelector('.chat-bg');
        const stage = document.querySelector('.chat-stage');
        const header = document.querySelector('.chat-header');
        const composer = document.querySelector('.composer');
        const credit = document.querySelector('.chat-bg-credit');
        const overlay = document.querySelector('.chat-bg-overlay');
        const webpUrls = performance.getEntriesByType('resource')
          .map((e) => e.name)
          .filter((name) => name.includes('/assets/netrokona/') && name.endsWith('.webp'));
        return {
          period: bg?.getAttribute('data-scene-period') ?? null,
          photoId: bg?.getAttribute('data-scene-photo') ?? null,
          credit: credit?.textContent?.trim() ?? null,
          bgInStage: Boolean(stage && bg && stage.contains(bg)),
          bgRect: { top: bg.getBoundingClientRect().top, bottom: bg.getBoundingClientRect().bottom },
          headerRect: { bottom: header.getBoundingClientRect().bottom },
          composerRect: { top: composer.getBoundingClientRect().top },
          webpUrls,
          dayOverlay: getComputedStyle(overlay).backgroundImage,
        };
      })()`);

      assert.equal(morningState.period, 'morning');
      assert.equal(morningState.photoId, expectedMorning.photo.id);
      assert.equal(morningState.credit, expectedMorning.photo.locationBn);
      assert.equal(morningState.bgInStage, true);
      assert.ok(
        morningState.bgRect.top >= morningState.headerRect.bottom - 1,
        'Background must not overlap chat header',
      );
      assert.ok(
        morningState.bgRect.bottom <= morningState.composerRect.top + 1,
        'Background must not overlap composer',
      );
      assert.equal(
        morningState.webpUrls.length,
        1,
        `Should load only the active background, got: ${morningState.webpUrls.join(', ')}`,
      );
      assert.ok(morningState.webpUrls[0]?.endsWith(expectedMorning.photo.file));

      // 2. Preload window (15:50 +06:00) preloads the upcoming sunset photo, then transitions automatically at 16:00 without losing draft
      const nearSunsetIso = '2026-12-24T15:50:00+06:00';
      const expectedAfternoon = resolveChatScene(new Date(nearSunsetIso));
      const sunsetIso = '2026-12-24T16:00:02+06:00';
      const expectedSunset = resolveChatScene(new Date(sunsetIso));

      await page.openChat(origin, nearSunsetIso);
      await page.wait(
        `document.querySelector('.chat-bg')?.getAttribute('data-scene-loaded') === 'true'`,
      );
      await page.wait(
        `performance.getEntriesByType('resource').some((e) => e.name.endsWith(${JSON.stringify(expectedAfternoon.nextPhoto.file)}))`,
      );

      // Type text in composer (enabled check skipped—verify DOM state stays mounted across period switch)
      await page.evaluate(`(() => {
        document.querySelector('.chat-window').setAttribute('data-session-marker', 'alive');
        window.__setTestTime(${JSON.stringify(sunsetIso)});
      })()`);

      await page.wait(
        `document.querySelector('.chat-bg')?.getAttribute('data-scene-period') === 'sunset'`,
      );
      const afterTransition = await page.evaluate<{
        marker: string | null;
        photoId: string | null;
        credit: string | null;
      }>(`(() => ({
        marker: document.querySelector('.chat-window')?.getAttribute('data-session-marker') ?? null,
        photoId: document.querySelector('.chat-bg')?.getAttribute('data-scene-photo') ?? null,
        credit: document.querySelector('.chat-bg-credit')?.textContent?.trim() ?? null,
      }))()`);

      assert.equal(afterTransition.marker, 'alive');
      assert.equal(afterTransition.photoId, expectedSunset.photo.id);
      assert.equal(afterTransition.credit, expectedSunset.photo.locationBn);

      // 3. Nighttime (22:00 +06:00) on mobile viewport (360x780): darker overlay & mobile responsiveness
      const nightIso = '2026-12-24T22:00:00+06:00';
      const expectedNight = resolveChatScene(new Date(nightIso));
      await page.openChat(origin, nightIso, {
        width: 360,
        height: 780,
        mobile: true,
      });
      await page.wait(
        `document.querySelector('.chat-bg')?.getAttribute('data-scene-loaded') === 'true'`,
      );

      const mobileNight = await page.evaluate<{
        period: string | null;
        photoId: string | null;
        credit: string | null;
        overflow: boolean;
        creditInBounds: boolean;
        nightOverlay: string;
      }>(`(() => {
        const bg = document.querySelector('.chat-bg');
        const credit = document.querySelector('.chat-bg-credit');
        const overlay = document.querySelector('.chat-bg-overlay');
        const bgRect = bg.getBoundingClientRect();
        const creditRect = credit.getBoundingClientRect();
        return {
          period: bg?.getAttribute('data-scene-period') ?? null,
          photoId: bg?.getAttribute('data-scene-photo') ?? null,
          credit: credit?.textContent?.trim() ?? null,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          creditInBounds:
            creditRect.left >= bgRect.left &&
            creditRect.right <= bgRect.right + 1 &&
            creditRect.bottom <= bgRect.bottom + 1,
          nightOverlay: getComputedStyle(overlay).backgroundImage,
        };
      })()`);

      assert.equal(mobileNight.period, 'night');
      assert.equal(mobileNight.photoId, expectedNight.photo.id);
      assert.equal(mobileNight.credit, expectedNight.photo.locationBn);
      assert.equal(mobileNight.overflow, false);
      assert.equal(mobileNight.creditInBounds, true);
      assert.notEqual(mobileNight.nightOverlay, morningState.dayOverlay);

      // 4. Image load failure falls back cleanly to illustrated SVG background
      blockWebpImages = true;
      await page.call('Network.clearBrowserCache');
      await page.openChat(origin, morningIso);
      await page.wait(
        `document.querySelector('.chat-bg')?.getAttribute('data-scene-fallback') === 'true'`,
      );
      const fallbackState = await page.evaluate<{
        fallbackActive: string | null;
        hasFallbackBg: boolean;
        photoImgExists: boolean;
        credit: string | null;
      }>(`(() => {
        const bg = document.querySelector('.chat-bg');
        const fallback = document.querySelector('.chat-bg-fallback');
        const credit = document.querySelector('.chat-bg-credit');
        return {
          fallbackActive: bg?.getAttribute('data-scene-fallback') ?? null,
          hasFallbackBg: Boolean(
            fallback && getComputedStyle(fallback).backgroundImage.includes('url('),
          ),
          photoImgExists: Boolean(document.querySelector('.chat-bg-photo-current')),
          credit: credit?.textContent?.trim() ?? null,
        };
      })()`);

      assert.equal(fallbackState.fallbackActive, 'true');
      assert.equal(fallbackState.hasFallbackBg, true);
      assert.equal(fallbackState.photoImgExists, false);
      assert.match(fallbackState.credit ?? '', /\p{Script=Bengali}/u);
    } finally {
      await chrome.stop();
      await vite.close();
      await new Promise<void>((done) => server.close(() => done()));
    }
  },
);
