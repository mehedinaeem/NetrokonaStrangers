import { Saved } from './features/Saved';
import { useEffect, useState } from 'react';
import { ChatSettings } from './components/ChatSettings';
import { useChatPreferences } from './lib/useChatPreferences';
import { useNetwork } from './lib/useNetwork';
import { usePwa } from './lib/usePwa';
import { ConnectionNotice } from './components/ConnectionNotice';
import { Brand } from './components/Brand';
import { Icon } from './components/Icon';
import { Home } from './features/Home';
import { Chat } from './features/Chat';
import { Information } from './features/Information';
import { AdminLogin } from './features/AdminLogin';
import { LanguageContext, type Language } from './lib/i18n';
import { readPreference, savePreference } from './lib/preferences';
import { reportClientDisplay } from './lib/client-metrics';
import { useChat } from './lib/useChat';
export function App() {
  const [path, setPath] = useState(() => window.location.hash.slice(1) || '/');
  const [language, setLanguage] = useState<Language>(() =>
    readPreference('language') === 'en' ? 'en' : 'bn',
  );
  const [dark, setDark] = useState(() => readPreference('theme') === 'dark');
  const preferences = useChatPreferences(language);
  const chat = useChat(preferences.notify);
  const online = useNetwork();
  const pwa = usePwa();
  const [settings, setSettings] = useState(false);
  const clearAlerts = preferences.clearAlerts;
  useEffect(() => {
    reportClientDisplay();
  }, []);
  useEffect(() => {
    if (!chat.room) clearAlerts();
  }, [chat.room, clearAlerts]);
  const leave = chat.leave;
  useEffect(() => {
    function navigate() {
      const next = window.location.hash.slice(1) || '/';
      if (path === '/chat' && next !== '/chat') void leave();
      setPath(next);
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.getElementById('main')?.focus());
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [path, leave]);
  useEffect(() => {
    document.documentElement.lang = language;
    savePreference('language', language);
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', dark ? '#14251E' : '#174C3C');
    savePreference('theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <LanguageContext value={language}>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {language === 'en' ? 'Skip to content' : 'মূল অংশে যান'}
      </a>
      <header className="site-header page-width">
        <Brand />
        <nav aria-label={language === 'en' ? 'Main navigation' : 'মূল নেভিগেশন'}>
          <button
            className="settings-button"
            onClick={() => setSettings(true)}
            aria-label={language === 'en' ? 'Chat preferences' : 'আলাপের পছন্দ'}
          >
            ⚙
          </button>
          <a className="saved-nav" href="#/saved">
            {language === 'en' ? 'Saved' : 'সংরক্ষিত'}
          </a>
          <a className="header-about" href="#/about">
            {language === 'en' ? 'The idea' : 'আমাদের ভাবনা'} ↗
          </a>
          <button
            className="language-button"
            onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
            aria-label={language === 'en' ? 'বাংলায় পড়ুন' : 'Read in English'}
          >
            {language === 'en' ? 'বাংলা' : 'EN'}
          </button>
          <button
            className="icon-button"
            aria-label={
              language === 'bn'
                ? dark
                  ? 'হালকা থিম'
                  : 'গাঢ় থিম'
                : dark
                  ? 'Use light theme'
                  : 'Use dark theme'
            }
            onClick={() => setDark(!dark)}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </nav>
      </header>
      <div className="page-width">
        <ConnectionNotice
          online={online}
          reconnecting={path === '/chat' && chat.accepted && !chat.connected}
          retry={() => chat.reconnect()}
        />
      </div>
      {path === '/chat' ? (
        <Chat
          key={chat.room?.conversationId ?? 'lobby'}
          chat={chat}
          preferences={preferences}
        />
      ) : path === '/saved' ? (
        <Saved chat={chat} onConnect={preferences.activate} />
      ) : path === '/guidelines' || path === '/privacy' || path === '/about' ? (
        <Information
          page={path.slice(1) as 'guidelines' | 'privacy' | 'about'}
        />
      ) : path === '/admin' ? (
        <AdminLogin />
      ) : (
        <Home
          busy={chat.busy || !chat.ready}
          liveOnline={chat.connected ? chat.online : null}
          onStart={(selected, policyVersion) => {
            preferences.activate();
            window.location.hash = '/chat';
            void chat.start(selected, policyVersion);
          }}
        />
      )}
      {settings && (
        <ChatSettings
          preferences={preferences}
          onClose={() => setSettings(false)}
        />
      )}
      <footer className="site-footer page-width">
        <div>
          <strong>
            {language === 'en'
              ? 'Made for Netrokona. Open to everyone 18+.'
              : 'নেত্রকোণার জন্য। ১৮+ সবার জন্য।'}
          </strong>
          <p>
            {language === 'en'
              ? 'Independent community project. Not a government service.'
              : 'স্বাধীন কমিউনিটি উদ্যোগ। সরকারি সেবা নয়।'}
          </p>
        </div>
        <nav aria-label={language === 'en' ? 'Footer' : 'পাতার নিচের নেভিগেশন'}>
          {!pwa.installed && (
            <button className="text-link" onClick={() => void pwa.install()}>
              {language === 'en' ? 'Install app' : 'অ্যাপ ইনস্টল করুন'}
            </button>
          )}
          <a href="#/guidelines">{language === 'en' ? 'Guidelines' : 'নিয়ম'}</a>
          <a href="#/privacy">{language === 'en' ? 'Privacy' : 'গোপনীয়তা'}</a>
          <a href="#/about">{language === 'en' ? 'About' : 'সম্পর্কে'}</a>
        </nav>
      </footer>
      {pwa.help && (
        <div className="page-width install-help" role="status">
          <p>
            {language === 'en'
              ? 'Choose Install app or Add to Home Screen in your browser menu. On iPhone, use Share → Add to Home Screen. Installation is optional; offline mode never restores conversations.'
              : 'ব্রাউজারের মেনুতে Install app বা Add to Home Screen বেছে নিন। আইফোনে Share → Add to Home Screen। ইনস্টল করা ঐচ্ছিক; অফলাইনে আলাপ ফিরে আসে না।'}
          </p>
          <button className="text-link" onClick={pwa.hideHelp}>
            {language === 'en' ? 'Close' : 'বন্ধ করুন'}
          </button>
        </div>
      )}
    </LanguageContext>
  );
}
