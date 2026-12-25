import { useEffect, useState } from 'react';
import {
  platformResponseSchema,
  type PublicPlatform,
} from '@nazrul-stranger/shared';
export type { PublicPlatform } from '@nazrul-stranger/shared';
export function usePlatform() {
  const [platform, setPlatform] = useState<PublicPlatform | null>(null);
  const [error, setError] = useState(false);
  const refresh = () =>
    window.dispatchEvent(new Event('nazrul:platform-refresh'));
  useEffect(() => {
    let stopped = false;
    let abort: AbortController | undefined;
    const load = async () => {
      if (document.hidden) return;
      abort?.abort();
      const current = new AbortController();
      abort = current;
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        current.abort();
      }, 12000);
      try {
        const r = await fetch('/api/platform', {
          cache: 'no-store',
          signal: current.signal,
        });
        if (!r.ok) throw new Error();
        const value = platformResponseSchema.parse(await r.json());
        if (!stopped && !current.signal.aborted) {
          setPlatform(value);
          setError(false);
        }
      } catch {
        if (!stopped && (timedOut || !current.signal.aborted)) setError(true);
      } finally {
        clearTimeout(timeout);
      }
    };
    const update = (event: Event) => {
      const value = platformResponseSchema.safeParse(
        (event as CustomEvent).detail,
      );
      if (value.success) {
        setPlatform(value.data);
        setError(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 30000);
    window.addEventListener('online', load);
    window.addEventListener('nazrul:platform-refresh', load);
    window.addEventListener('nazrul:platform', update);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      abort?.abort();
      clearInterval(timer);
      window.removeEventListener('online', load);
      window.removeEventListener('nazrul:platform-refresh', load);
      window.removeEventListener('nazrul:platform', update);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return { platform, error, refresh };
}
