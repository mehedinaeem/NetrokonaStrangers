import { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseGuestPreferences,
  genericNotification,
  type GuestPreferences,
} from './guest-preferences';
import { readPreference, savePreference } from './preferences';
import type { Language } from './i18n';
const PREFERENCES_KEY = 'nazrul.preferences.v2';
export function useChatPreferences(language: Language) {
  const [values, setValues] = useState(() =>
    parseGuestPreferences(readPreference(PREFERENCES_KEY)),
  );
  const [permission, setPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    'Notification' in window && window.isSecureContext
      ? Notification.permission
      : 'unsupported',
  );
  const [feedback, setFeedback] = useState<
    'sound-unavailable' | 'notification-unavailable' | null
  >(null);
  const audio = useRef<AudioContext | null>(null),
    desktop = useRef<Notification | null>(null),
    lastAlert = useRef(0),
    alive = useRef(true),
    prompted = useRef(false),
    alertGeneration = useRef(0);
  const change = useCallback(
    (patch: Partial<GuestPreferences>) =>
      setValues((current) => {
        const next = { ...current, ...patch };
        savePreference(PREFERENCES_KEY, JSON.stringify(next));
        return next;
      }),
    [],
  );
  const clearAlerts = useCallback(() => {
    alertGeneration.current++;
    desktop.current?.close();
    desktop.current = null;
    if ('serviceWorker' in navigator)
      void navigator.serviceWorker
        .getRegistration()
        .then(async (registration) => {
          for (const n of (await registration?.getNotifications({
            tag: 'nazrul-chat',
          })) ?? [])
            n.close();
        })
        .catch(() => {});
  }, []);
  useEffect(() => {
    alive.current = true;
    const check = () => {
      const next =
        'Notification' in window && window.isSecureContext
          ? Notification.permission
          : 'unsupported';
      setPermission(next);
    };
    const focus = () => {
      check();
      if (document.visibilityState === 'visible' && document.hasFocus())
        clearAlerts();
    };
    document.addEventListener('visibilitychange', focus);
    window.addEventListener('focus', focus);
    return () => {
      alive.current = false;
      document.removeEventListener('visibilitychange', focus);
      window.removeEventListener('focus', focus);
      clearAlerts();
      void audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, [clearAlerts]);
  const tone = useCallback(() => {
    const context = audio.current;
    if (!context || context.state !== 'running') return;
    const oscillator = context.createOscillator(),
      gain = context.createGain();
    oscillator.frequency.value = 540;
    gain.gain.setValueAtTime(0.035, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.17);
  }, []);
  const unlockAudio = useCallback(async () => {
    const Constructor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Constructor) throw new Error();
    audio.current ??= new Constructor();
    await audio.current.resume();
  }, []);
  useEffect(() => {
    const unlock = () => {
      if (values.sound) void unlockAudio().catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [values.sound, unlockAudio]);
  const activate = useCallback(() => {
    if (values.sound) void unlockAudio().catch(() => {});
    if (
      values.notifications &&
      !prompted.current &&
      'Notification' in window &&
      window.isSecureContext &&
      Notification.permission === 'default'
    ) {
      prompted.current = true;
      void Notification.requestPermission()
        .then((result) => {
          if (alive.current) setPermission(result);
        })
        .catch(() => {});
    }
  }, [values.sound, values.notifications, unlockAudio]);
  const setSound = useCallback(
    async (enabled: boolean) => {
      setFeedback(null);
      if (!enabled) {
        change({ sound: false });
        return;
      }
      try {
        await unlockAudio();
        if (alive.current) {
          change({ sound: true });
          tone();
        }
      } catch {
        change({ sound: false });
        setFeedback('sound-unavailable');
      }
    },
    [change, tone, unlockAudio],
  );
  const setNotifications = useCallback(
    async (enabled: boolean) => {
      setFeedback(null);
      if (!enabled) {
        change({ notifications: false });
        clearAlerts();
        return;
      }
      if (!('Notification' in window) || !window.isSecureContext) {
        setFeedback('notification-unavailable');
        return;
      }
      try {
        const result = await Notification.requestPermission();
        if (alive.current) {
          setPermission(result);
          change({ notifications: result === 'granted' });
        }
      } catch {
        setFeedback('notification-unavailable');
      }
    },
    [change, clearAlerts],
  );
  const notify = useCallback(
    (kind: 'message' | 'match') => {
      if (Date.now() - lastAlert.current < 2000) return;
      lastAlert.current = Date.now();
      if (values.sound) tone();
      if (
        !values.notifications ||
        !('Notification' in window) ||
        Notification.permission !== 'granted' ||
        (document.visibilityState === 'visible' && document.hasFocus())
      )
        return;
      const generation = alertGeneration.current;
      const payload = genericNotification(kind, language);
      if ('serviceWorker' in navigator)
        void navigator.serviceWorker
          .getRegistration()
          .then(async (registration) => {
            if (!alive.current || generation !== alertGeneration.current)
              return;
            if (registration?.active) {
              await registration.showNotification(payload.title, {
                ...payload,
                silent: true,
              });
              if (generation !== alertGeneration.current) clearAlerts();
              return;
            }
            desktop.current?.close();
            desktop.current = new Notification(payload.title, {
              ...payload,
              silent: true,
            });
          })
          .catch(() => {});
      else
        try {
          desktop.current?.close();
          desktop.current = new Notification(payload.title, {
            ...payload,
            silent: true,
          });
        } catch {
          /* Unsupported notification platforms remain usable. */
        }
    },
    [values, language, tone, clearAlerts],
  );
  return {
    values,
    permission,
    feedback,
    change,
    setSound,
    setNotifications,
    activate,
    notify,
    clearAlerts,
  };
}
export type ChatPreferences = ReturnType<typeof useChatPreferences>;
