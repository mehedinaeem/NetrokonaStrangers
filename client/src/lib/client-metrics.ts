import type { ClientMetrics } from '@nazrul-stranger/shared';

export function screenCategory(width: number): ClientMetrics['screen'] {
  if (width < 480) return 'small';
  if (width < 768) return 'medium';
  if (width < 1024) return 'large';
  if (width < 1440) return 'desktop';
  return 'wide';
}

export function detectDisplayMode(): ClientMetrics['displayMode'] {
  const standalone =
    (typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches)) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone ? 'pwa' : 'browser';
}

let reported = false;
export function reportClientDisplay() {
  if (reported || window.location.pathname.startsWith('/admin')) return;
  reported = true;
  const payload: ClientMetrics = {
    screen: screenCategory(window.innerWidth || screen.width || 0),
    displayMode: detectDisplayMode(),
  };
  void fetch('/api/metrics/client', {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}
