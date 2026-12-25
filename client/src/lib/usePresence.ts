import { useEffect, useState } from 'react';
import { presenceResponseSchema } from '@nazrul-stranger/shared';
export function usePresence() {
  const [online, setOnline] = useState<number | null>(null);
  useEffect(() => {
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const abort = new AbortController();
    const poll = async () => {
      if (stopped || document.hidden) return;
      try {
        const r = await fetch('/api/presence', {
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!r.ok) throw new Error();
        const value = presenceResponseSchema.parse(await r.json());
        if (!stopped) setOnline(value.online);
      } catch {
        if (!stopped) setOnline(null);
      }
      if (!stopped) timer = setTimeout(() => connect(), 15000);
    };
    const connect = () => {
      source?.close();
      if (timer) clearTimeout(timer);
      if (document.hidden || !navigator.onLine) {
        setOnline(null);
        return;
      }
      if ('EventSource' in window) {
        const current = new EventSource('/api/presence/stream');
        source = current;
        current.onmessage = (e) => {
          if (stopped || source !== current) return;
          try {
            setOnline(presenceResponseSchema.parse(JSON.parse(e.data)).online);
          } catch {
            setOnline(null);
          }
        };
        current.onerror = () => {
          if (stopped || source !== current) return;
          current.close();
          setOnline(null);
          void poll();
        };
      } else void poll();
    };
    connect();
    document.addEventListener('visibilitychange', connect);
    window.addEventListener('online', connect);
    window.addEventListener('offline', connect);
    return () => {
      stopped = true;
      source?.close();
      if (timer) clearTimeout(timer);
      abort.abort();
      document.removeEventListener('visibilitychange', connect);
      window.removeEventListener('online', connect);
      window.removeEventListener('offline', connect);
    };
  }, []);
  return online;
}
