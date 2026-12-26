import { usePlatform } from '../lib/usePlatform';
import { PlatformNotice } from '../components/PlatformNotice';
import { usePolicy } from '../lib/usePolicy';
import { RetentionNotice } from '../components/RetentionNotice';
import {
  INTEREST_CATEGORIES,
  UPAZILA_PREFERENCES,
} from '@nazrul-stranger/shared';
import { useNetwork } from '../lib/useNetwork';
import type { Interest } from '@nazrul-stranger/shared';
import { useState } from 'react';
import { LocalHighlights, LocalShare } from '../components/LocalHighlights';
import { Icon } from '../components/Icon';
import { useCopy } from '../lib/i18n';
import { usePresence } from '../lib/usePresence';
export function Home({
  onStart,
  busy,
  liveOnline,
}: {
  onStart: (interests: Interest[], policyVersion: string) => void;
  busy: boolean;
  liveOnline: number | null;
}) {
  const t = useCopy();
  const { policy, error, refresh } = usePolicy();
  const network = useNetwork();
  const {
    platform,
    error: platformError,
    refresh: refreshPlatform,
  } = usePlatform();
  const polledOnline = usePresence();
  const online = liveOnline ?? polledOnline;
  const [selected, setSelected] = useState<Interest[]>([]);
  const [upazila, setUpazila] = useState<Interest | null>(null);
  const topicLimit = upazila ? 2 : 3;
  const canStart =
    !busy &&
    Boolean(policy) &&
    Boolean(platform) &&
    !platform?.maintenance &&
    network;
  function start() {
    if (canStart && policy)
      onStart(
        upazila ? [upazila, ...selected.slice(0, 2)] : selected,
        policy.version,
      );
  }
  return (
    <main id="main" tabIndex={-1} className="home page-width">
      <div className="home-topline">
        <span className="eyebrow">
          {t('NETROKONA · BANGLADESH', 'নেত্রকোণা · বাংলাদেশ')}
        </span>
        <span className="presence">
          <span
            className={online === null ? 'status-dot muted' : 'status-dot'}
          />
          {online === null
            ? t('Online count unavailable', 'অনলাইন সংখ্যা পাওয়া যাচ্ছে না')
            : t(
                `${online.toLocaleString()} online now`,
                `এখন অনলাইনে ${online.toLocaleString('bn-BD')} জন`,
              )}
        </span>
      </div>
      <section className="chat-first-hero" aria-labelledby="hero-title">
        <span className="eyebrow">
          {t('YOUR DISTRICT. YOUR ADDA.', 'নিজের জেলা। নিজের আড্ডা।')}
        </span>
        <h1 id="hero-title">
          Netrokona <span>Strangers</span>
        </h1>
        <p className="chat-first-tagline" lang="bn">
          চেনা জেলা, অচেনা মানুষ, নতুন আড্ডা।
        </p>
        <p className="chat-first-invitation" lang="bn">
          এক ক্লিকেই শুরু হোক নতুন পরিচয়।
        </p>
        <button
          type="button"
          className="button primary chat-first-start"
          disabled={!canStart}
          onClick={start}
          aria-describedby="start-consent"
        >
          <Icon name="arrow" /> আড্ডা শুরু করুন — Start Chat
        </button>
        <p className="chat-first-reassurance">
          {t(
            'Anonymous · No registration · Adults 18+',
            'বেনামি আড্ডা · নিবন্ধন ছাড়াই · শুধু ১৮+',
          )}
        </p>
        <p id="start-consent" className="start-consent">
          {t(
            'By pressing Start Chat, I confirm I am 18+, agree to the ',
            'Start Chat চাপ দিয়ে আমি নিশ্চিত করছি আমার বয়স ১৮+, আমি ',
          )}
          <a href="#/guidelines">
            {t('community guidelines', 'কমিউনিটির নিয়ম')}
          </a>
          {t(' and accept the ', ' ও ')}
          <a href="#/privacy">
            {t('current privacy notice', 'বর্তমান গোপনীয়তার নোটিশ')}
          </a>
          {t('.', ' মেনে নিচ্ছি।')}
        </p>
        <RetentionNotice policy={policy} error={error} compact />
        {error && (
          <button className="text-link" onClick={refresh}>
            {t('Retry privacy notice', 'গোপনীয়তার নোটিশ আবার আনুন')}
          </button>
        )}
        <PlatformNotice platform={platform} />
        {platformError && (
          <button className="text-link" onClick={refreshPlatform}>
            {t('Retry community information', 'কমিউনিটির তথ্য আবার আনুন')}
          </button>
        )}
        {!platform && !platformError && (
          <p role="status">
            {t('Loading community rules…', 'কমিউনিটির নিয়ম লোড হচ্ছে…')}
          </p>
        )}
        <div className="home-live-status" role="status">
          <span className={`status-dot ${network ? '' : 'muted'}`} />
          {network
            ? t('Network available', 'নেটওয়ার্ক সংযুক্ত')
            : t('You are offline', 'আপনি অফলাইনে আছেন')}
          {' · '}
          {t(
            'Matches are real guests; waiting may be needed.',
            'আলাপসঙ্গী সত্যিকারের অতিথি; অপেক্ষা করতে হতে পারে।',
          )}
        </div>
      </section>
      <p className="landing-photo-credit">
        <span>
          {t('Bijoypur, Durgapur', 'বিজয়পুর, দুর্গাপুর')} ·{' '}
          <a
            href="https://commons.wikimedia.org/wiki/File:Hill_of_China_clay,_Bijoypur,_Netrokona.jpg"
            target="_blank"
            rel="noreferrer"
          >
            কুপি বাতি
          </a>{' '}
          ·{' '}
          <a
            href="https://creativecommons.org/licenses/by-sa/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 4.0
          </a>
        </span>
      </p>
      <div className="upazila-preference">
        <label htmlFor="upazila">
          {t('Upazila preference (optional)', 'পছন্দের উপজেলা (ঐচ্ছিক)')}
        </label>
        <select
          id="upazila"
          value={upazila ?? ''}
          onChange={(event) => {
            const value =
              UPAZILA_PREFERENCES.find(
                ([id]) => id === event.target.value,
              )?.[0] ?? null;
            setUpazila(value);
            if (value) setSelected((old) => old.slice(0, 2));
          }}
        >
          <option value="">
            {t('Anywhere · no preference', 'সব উপজেলা · নির্দিষ্ট পছন্দ নেই')}
          </option>
          {UPAZILA_PREFERENCES.map(([id, en, bn]) => (
            <option key={id} value={id}>
              {t(en, bn)}
            </option>
          ))}
        </select>
        <p className="form-note">
          {t(
            'A shared-interest preference, not verified location. Search widens if needed. Kept only in live session memory.',
            'এটি মিলের পছন্দ, যাচাই করা অবস্থান নয়। প্রয়োজনে অন্যদেরও খোঁজা হবে। শুধু চলতি সেশনের মেমরিতে থাকে।',
          )}
        </p>
      </div>
      <details className="optional-topics">
        <summary>
          {t(
            'Optional interests · find common ground',
            'পছন্দের বিষয় (ঐচ্ছিক) · মিলের গল্প খুঁজুন',
          )}
        </summary>
        <fieldset className="interests">
          <legend className="sr-only">
            {t('Optional interests', 'পছন্দের বিষয় (ঐচ্ছিক)')}
          </legend>
          <button
            type="button"
            className="interest"
            aria-pressed={selected.length === 0}
            onClick={() => setSelected([])}
          >
            <span aria-hidden="true">{selected.length === 0 ? '✓' : '+'}</span>
            {t('Anything', 'যেকোনো বিষয়')}
          </button>
          {INTEREST_CATEGORIES.map(([id, en, bn]) => (
            <button
              key={en}
              type="button"
              className="interest"
              aria-pressed={selected.includes(id)}
              disabled={selected.length >= topicLimit && !selected.includes(id)}
              onClick={() =>
                setSelected(
                  selected.includes(id)
                    ? selected.filter((value) => value !== id)
                    : [...selected, id],
                )
              }
            >
              <span aria-hidden="true">
                {selected.includes(id) ? '✓' : '+'}
              </span>
              {t(en, bn)}
            </button>
          ))}
        </fieldset>
      </details>
      <div className="mobile-start-dock">
        <button
          className="button primary"
          disabled={!canStart}
          onClick={start}
          aria-describedby="start-consent"
        >
          আড্ডা শুরু করুন — Start Chat <Icon name="arrow" />
        </button>
      </div>
      <details className="explore-netrokona">
        <summary>
          {t(
            'Explore Netrokona · places, food & stories',
            'নেত্রকোণা ঘুরে দেখুন · প্রকৃতি, স্বাদ ও গল্প',
          )}
        </summary>
        <LocalHighlights />
      </details>
      <LocalShare />
    </main>
  );
}
