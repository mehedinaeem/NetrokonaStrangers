import { useEffect, useRef, useState } from 'react';
import type { ChatScenePhoto, ResolvedChatScene } from '../lib/chat-scene';
import {
  chatSceneFallbackUrl,
  chatScenePhotoUrl,
} from '../lib/chat-scene-assets';

const preloadedUrls = new Set<string>();
const CROSSFADE_MS = 1400;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function saveDataEnabled(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  return Boolean(connection?.saveData);
}

export function ChatBackground({ scene }: { scene: ResolvedChatScene }) {
  const current = scene.photo;
  const currentUrl = chatScenePhotoUrl(current);
  const fallbackUrl = chatSceneFallbackUrl(current);
  const nextUrl = chatScenePhotoUrl(scene.nextPhoto);

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [previous, setPrevious] = useState<ChatScenePhoto | null>(null);
  const lastPhoto = useRef<ChatScenePhoto>(current);
  const lastLoadedId = useRef<string | null>(null);
  const currentImgRef = useRef<HTMLImageElement>(null);

  const isLoaded = loadedId === current.id;
  const isFailed = failedId === current.id;

  useEffect(() => {
    const img = currentImgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      lastLoadedId.current = current.id;
      setLoadedId(current.id);
    }
  }, [current.id]);

  useEffect(() => {
    if (lastPhoto.current.id === current.id) return;
    const outgoing = lastPhoto.current;
    lastPhoto.current = current;
    if (prefersReducedMotion() || lastLoadedId.current !== outgoing.id) {
      setPrevious(null);
      return;
    }
    setPrevious(outgoing);
    const timer = window.setTimeout(() => {
      setPrevious((existing) =>
        existing?.id === outgoing.id ? null : existing,
      );
    }, CROSSFADE_MS + 150);
    return () => window.clearTimeout(timer);
  }, [current]);

  useEffect(() => {
    if (!isLoaded || !scene.shouldPreloadNext) return;
    if (nextUrl === currentUrl || preloadedUrls.has(nextUrl)) return;
    if (saveDataEnabled()) return;
    preloadedUrls.add(nextUrl);
    const img = new Image();
    img.decoding = 'async';
    img.src = nextUrl;
  }, [isLoaded, scene.shouldPreloadNext, nextUrl, currentUrl]);

  const fallbackLabelBn =
    current.fallback === 'night'
      ? 'রাতের পাহাড় · নেত্রকোণা'
      : 'হাওরের দৃশ্য · নেত্রকোণা';

  return (
    <div
      className={`chat-bg chat-bg-${scene.period}`}
      data-scene-period={scene.period}
      data-scene-photo={current.id}
      data-scene-loaded={isLoaded ? 'true' : 'false'}
      data-scene-fallback={isFailed ? 'true' : 'false'}
      aria-hidden="true"
    >
      <div
        className={`chat-bg-fallback chat-bg-fallback-${current.fallback}`}
        style={{ backgroundImage: `url(${JSON.stringify(fallbackUrl)})` }}
      />
      {previous && (
        <img
          key={`prev-${previous.id}`}
          className="chat-bg-photo chat-bg-photo-previous"
          src={chatScenePhotoUrl(previous)}
          alt=""
          decoding="async"
          style={{ objectPosition: previous.objectPosition ?? 'center' }}
        />
      )}
      {!isFailed && (
        <img
          ref={currentImgRef}
          key={`curr-${current.id}`}
          className={`chat-bg-photo chat-bg-photo-current${isLoaded ? ' is-loaded' : ''}`}
          src={currentUrl}
          alt=""
          decoding="async"
          fetchPriority="high"
          style={{ objectPosition: current.objectPosition ?? 'center' }}
          onLoad={() => {
            lastLoadedId.current = current.id;
            setLoadedId(current.id);
            setFailedId((existing) =>
              existing === current.id ? null : existing,
            );
          }}
          onError={() => {
            setFailedId(current.id);
          }}
        />
      )}
      <div className="chat-bg-overlay" />
      <span className="chat-bg-credit" lang="bn">
        {isFailed ? fallbackLabelBn : current.locationBn}
      </span>
    </div>
  );
}
