import { useState } from 'react';
import { usePrivacy } from '../lib/usePrivacy';
import { PlatformNotice } from '../components/PlatformNotice';
import { usePlatform } from '../lib/usePlatform';
import { usePolicy } from '../lib/usePolicy';
import { RetentionNotice } from '../components/RetentionNotice';
import { useCopy } from '../lib/i18n';
import { BrandIcon } from '../components/Brand';
export function Information({
  page,
}: {
  page: 'guidelines' | 'privacy' | 'about';
}) {
  const t = useCopy();
  const privacy = usePrivacy();
  const [deletion, setDeletion] = useState<
    'idle' | 'pending' | 'done' | 'error'
  >('idle');
  async function endSession() {
    setDeletion('pending');
    try {
      const response = await fetch('/api/guest/session', {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (!response.ok && response.status !== 401) throw new Error();
      setDeletion('done');
    } catch {
      setDeletion('error');
    }
  }
  const { platform } = usePlatform();
  const { policy, error } = usePolicy();
  const content = {
    guidelines: {
      title: t(
        'Good company starts with kindness.',
        'ভালো আড্ডার শুরু আন্তরিকতায়।',
      ),
      intro: t(
        'A few shared rules for a welcoming local community. This community is for adults aged 18 and over.',
        'সবার স্বস্তির জন্য কিছু নিয়ম। এই কমিউনিটি শুধু ১৮ বছর বা তার বেশি বয়সীদের জন্য।',
      ),
      sections: [
        [
          t(
            '01 / Respect the person, not the profile.',
            '০১ / মানুষকে সম্মান করুন।',
          ),
          t(
            'No harassment, hate speech, discrimination, threats, or pressure to share personal details. Respect a “no” and someone’s decision to leave.',
            'হয়রানি, বিদ্বেষ, বৈষম্য, হুমকি বা ব্যক্তিগত তথ্য দেওয়ার চাপ নয়। কেউ না বললে বা চলে যেতে চাইলে সম্মান করুন।',
          ),
        ],
        [
          t(
            '02 / Keep our community safe.',
            '০২ / কমিউনিটির আলাপ নিরাপদ রাখুন।',
          ),
          t(
            'No sexual content, exploitation, illegal content, scams, spam, or impersonation. Do not share someone else’s private information or conversation screenshots.',
            'যৌন বিষয়বস্তু, শোষণ, বেআইনি বিষয়, প্রতারণা, স্প্যাম বা অন্যের পরিচয় ব্যবহার করা যাবে না। অন্যের ব্যক্তিগত তথ্য বা আলাপের স্ক্রিনশট শেয়ার করবেন না।',
          ),
        ],
        [
          t('03 / Your identity is yours.', '০৩ / আপনার পরিচয় আপনারই।'),
          t(
            'Avoid sharing your phone number, identity document number, address, passwords, or financial details. Be careful with links. Nobody here needs to know who you are.',
            'ফোন নম্বর, পরিচয়পত্রের নম্বর, ঠিকানা, পাসওয়ার্ড বা আর্থিক তথ্য দেবেন না। লিংকের ব্যাপারে সতর্ক থাকুন। এখানে আপনার পরিচয় জানানোর প্রয়োজন নেই।',
          ),
        ],
        [
          t('04 / Leave when you need to.', '০৪ / ইচ্ছা হলেই চলে যান।'),
          t(
            'You never owe a stranger a conversation. Use End chat whenever you need a break. Blocking prevents this pair from matching during these guest sessions. Reports expire under the disclosed policy and authorized staff can review them privately. Basic keyword/spam rules can miss abuse or make mistakes; repeated violations may temporarily pause sending and matching. End chat works immediately, and the last stranger can be reported or blocked for five minutes while the anonymous sessions remain valid.',
            'অচেনা কাউকে আলাপ চালিয়ে যাওয়ার প্রতিশ্রুতি দেননি। বিরতি চাইলে আলাপ শেষ করুন। এই সেশনগুলো থাকা পর্যন্ত ব্লক করা আলাপসঙ্গীর সঙ্গে আবার মিলবে না। রিপোর্ট ঘোষিত মেয়াদে থাকে; অনুমোদিত কর্মীরা ব্যক্তিগত ড্যাশবোর্ডে পর্যালোচনা করেন। সাধারণ শব্দ/স্প্যাম পরীক্ষায় ভুল বা অপব্যবহার বাদ পড়তে পারে; বারবার নিয়ম ভাঙলে পাঠানো ও ম্যাচিং সাময়িক বন্ধ হতে পারে। সঙ্গে সঙ্গে আলাপ শেষ করুন। সেশন বৈধ থাকলে পাঁচ মিনিট পর্যন্ত শেষ সঙ্গীকে রিপোর্ট বা ব্লক করা যায়। নতুন সেশনে ব্লক ও নিষেধাজ্ঞা এড়ানো সম্ভব।',
          ),
        ],
      ],
    },
    privacy: {
      title: t(
        'Chat without sharing your identity.',
        'পরিচয় না জানিয়েই আড্ডা দিন।',
      ),
      intro: t(
        'You can chat without sharing your name or identity. No name, account or personal details are required.',
        'আপনি নাম-পরিচয় না জানিয়েই চ্যাট করতে পারবেন। কোনো নাম, অ্যাকাউন্ট বা ব্যক্তিগত তথ্যের প্রয়োজন নেই।',
      ),
      sections: [
        [
          t('Your identity stays yours.', 'আপনার পরিচয় আপনার কাছেই।'),
          t(
            'Your chat partner cannot see your name or personal identity unless you share it yourself. The server and hosting provider process network information to connect you, so absolute anonymity cannot be guaranteed.',
            'আপনি নিজে না জানালে চ্যাটসঙ্গী আপনার নাম বা ব্যক্তিগত পরিচয় দেখতে পান না। সংযোগের জন্য সার্ভার ও হোস্টিং সেবা নেটওয়ার্কের তথ্য প্রক্রিয়া করে, তাই সম্পূর্ণ অজ্ঞাত থাকার নিশ্চয়তা দেওয়া যায় না।',
          ),
        ],
        [
          t('How conversations are handled.', 'কথোপকথন কীভাবে রাখা হয়।'),
          t(
            'In ordinary mode, conversation text is not stored on the server. If Saved Strangers or moderation storage is enabled, messages are encrypted and kept for the limited period stated in the current notice on this page. Text you explicitly submit with consent in a report may be stored separately for that report’s disclosed retention period.',
            'সাধারণ মোডে সার্ভারে আপনার কথোপকথনের লেখা সংরক্ষণ করা হয় না। Saved Strangers বা মডারেশন সংরক্ষণ চালু থাকলে এই পাতার বর্তমান নোটিশে জানানো সীমিত মেয়াদে বার্তা এনক্রিপ্ট করে রাখা হয়। আপনি সম্মতি দিয়ে রিপোর্টে পাঠানো লেখা সেই রিপোর্টের ঘোষিত মেয়াদে আলাদাভাবে সংরক্ষিত হতে পারে।',
          ),
        ],
      ],
    },
    about: {
      title: t(
        'One district. A new kind of hello.',
        'এক জেলা। একটু অন্যরকম পরিচয়।',
      ),
      intro: t(
        'For everyone who feels a connection to Netrokona.',
        'নেত্রকোণার সঙ্গে হৃদয়ের টান আছে এমন সবার জন্য।',
      ),
      sections: [
        [
          t('Rooted in Netrokona.', 'শিকড় নেত্রকোণায়।'),
          t(
            'Netrokona Strangers is an independent community chat project inspired by all ten upazilas of Netrokona district. Residents, people living away from home, and anyone interested in the district are welcome. It is not operated or endorsed by district authorities. Local identity is not verified.',
            'নেত্রকোণা স্ট্রেঞ্জার্স জেলার দশটি উপজেলার মানুষকে ঘিরে একটি স্বাধীন কমিউনিটি উদ্যোগ। জেলার বাসিন্দা, দূরে থাকা নেত্রকোণাবাসী এবং জেলাটি সম্পর্কে আগ্রহী সবাইকে স্বাগত। এটি জেলা প্রশাসনের পরিচালিত বা অনুমোদিত সেবা নয়। স্থানীয় পরিচয় যাচাই করা হয় না।',
          ),
        ],
        [
          t('Less profile. More person.', 'প্রোফাইল কম। মানুষ বেশি।'),
          t(
            'The idea is simple: anonymous one-to-one conversations, with no registration and no mandatory personal information. A shared interest, a song recommendation, or a little adda over tea can be enough to begin.',
            'ভাবনাটা সহজ: নিবন্ধন বা বাধ্যতামূলক ব্যক্তিগত তথ্য ছাড়াই দুজনের বেনামি আলাপ। একটি মিলের বিষয়, গানের পরামর্শ বা চায়ের কাপে একটু আড্ডাই শুরু করার জন্য যথেষ্ট।',
          ),
        ],
        [
          t('An honest work in progress.', 'সততার সঙ্গে এগিয়ে চলা।'),
          t(
            'Real guests match and chat without registration. Counts come from active guest connections, without bots or invented activity. Live pairing resets on restart; disclosed returning identities and encrypted history can survive within their finite retention period. Reports are reviewed in the private staff dashboard.',
            'নিবন্ধন ছাড়াই সত্যিকারের অতিথিরা আলাপ করেন। সংখ্যা সক্রিয় সংযোগ থেকে আসে, বট বা বানানো কার্যকলাপ নয়। রিস্টার্টে চলতি জুটি শেষ হয়; নোটিশ অনুযায়ী ফিরে আসার আইডি ও ইতিহাস সীমিত মেয়াদে থাকতে পারে। ব্যক্তিগত কর্মী ড্যাশবোর্ডে রিপোর্ট পর্যালোচনা হয়।',
          ),
        ],
      ],
    },
  }[page];
  return (
    <main id="main" tabIndex={-1} className="information page-width">
      <a className="text-link" href="#/">
        ← {t('Back to home', 'হোমে ফিরুন')}
      </a>
      <div className="information-heading">
        <BrandIcon />
        <span className="eyebrow">
          {page === 'guidelines'
            ? t('COMMUNITY GUIDELINES', 'কমিউনিটির নিয়ম')
            : page === 'privacy'
              ? t('PRIVACY POLICY', 'গোপনীয়তার নীতি')
              : t('ABOUT NETROKONA STRANGERS', 'নেত্রকোণা স্ট্রেঞ্জার্স সম্পর্কে')}
        </span>
        <h1>{content.title}</h1>
        <p>{content.intro}</p>
      </div>
      {page === 'guidelines' && <PlatformNotice platform={platform} />}
      <RetentionNotice policy={policy} error={error} />
      <div className="prose">
        {content.sections.map(([heading, body]) => (
          <section key={heading}>
            <h2>{heading}</h2>
            <p>{body}</p>
          </section>
        ))}
      </div>
      {page === 'privacy' && (
        <div className="prose">
          <section>
            <h2>
              {t(
                'Collected metadata and retention',
                'মেটাডেটা ও সংরক্ষণের মেয়াদ',
              )}
            </h2>
            <p>
              {t(
                'Anonymous session creation/expiry and activity times, conversation participants and start/end/duration/message counts support authentication, delivery, safety and aggregate statistics. Reports contain category, severity, internal references and moderation decisions. There are no ordinary profiles or public history. Staff credentials, encrypted TOTP enrollment, expiring staff sessions, roles and audit events secure administration.',
                'সেশন তৈরি, মেয়াদ ও সক্রিয়তার সময়; আলাপের অংশগ্রহণকারী, শুরু/শেষ, সময়কাল ও বার্তার সংখ্যা পরিচয় যাচাই, পাঠানো, নিরাপত্তা ও সামগ্রিক পরিসংখ্যানে ব্যবহৃত হয়। রিপোর্টে বিভাগ, গুরুত্ব, অভ্যন্তরীণ রেফারেন্স ও সিদ্ধান্ত থাকে। সাধারণ প্রোফাইল বা প্রকাশ্য ইতিহাস নেই। কর্মীদের হ্যাশ করা পাসওয়ার্ড, এনক্রিপ্ট করা TOTP, সেশন, ভূমিকা ও অডিট প্রশাসন সুরক্ষিত করে।',
              )}
            </p>
            <p>
              {privacy
                ? t(
                    `Current maximums: guest metadata ${privacy.guestDays} days; conversation metadata ${privacy.chatDays} days; reports/details/evidence/notes ${privacy.reportDays} days; audit logs ${privacy.auditDays} days; daily aggregates ${privacy.analyticsDays} days. Guest cookie: ${privacy.sessionIdleSeconds} seconds, absolute ${privacy.sessionAbsoluteSeconds} seconds; reconnect grace ${privacy.reconnectSeconds} seconds; staff sessions ${privacy.adminSessionSeconds} seconds. ${privacy.persisted ? 'Database persistence is configured.' : 'Database persistence is not configured; live state is process-local.'} Expired records are excluded from access before bounded cleanup physically removes them. Earlier deletion or related-record cleanup may shorten these periods. Staff records and site settings remain until the operator removes them; host backups/logs follow the provider policy.`,
                    `বর্তমান সর্বোচ্চ মেয়াদ: অতিথির মেটাডেটা ${privacy.guestDays} দিন; আলাপের মেটাডেটা ${privacy.chatDays} দিন; রিপোর্ট/বিবরণ/প্রমাণ/নোট ${privacy.reportDays} দিন; অডিট ${privacy.auditDays} দিন; দৈনিক সমষ্টি ${privacy.analyticsDays} দিন। অতিথি কুকি ${privacy.sessionIdleSeconds} সেকেন্ড, চূড়ান্ত সীমা ${privacy.sessionAbsoluteSeconds} সেকেন্ড; পুনঃসংযোগ ${privacy.reconnectSeconds} সেকেন্ড; কর্মীর সেশন ${privacy.adminSessionSeconds} সেকেন্ড। ${privacy.persisted ? 'ডেটাবেস চালু আছে।' : 'ডেটাবেস চালু নেই; তথ্য শুধু প্রসেস মেমরিতে।'} মেয়াদ শেষে প্রবেশ বন্ধ হয়, সীমিত ব্যাচে তথ্য মুছে যায়। সংশ্লিষ্ট তথ্য আগে মুছলে মেয়াদ কমতে পারে। কর্মীর রেকর্ড ও সাইট সেটিংস অপারেটর না মোছা পর্যন্ত থাকে; হোস্টের ব্যাকআপ/লগে পৃথক নীতি প্রযোজ্য।`,
                  )
                : t(
                    'Current retention/contact settings are unavailable. Please retry online; do not assume default periods are the active settings.',
                    'বর্তমান মেয়াদ/যোগাযোগ পাওয়া যাচ্ছে না। অনলাইনে আবার চেষ্টা করুন; ডিফল্টকে বর্তমান সেটিংস ধরে নেবেন না।',
                  )}
            </p>
          </section>
          <section>
            <h2>
              {t('Aggregate platform statistics', 'সামগ্রিক প্ল্যাটফর্ম পরিসংখ্যান')}
            </h2>
            <p>
              {t(
                'Page visits, coarse device, OS, browser (including Facebook/Messenger in-app browsers), screen-size category, PWA vs browser mode, approximate IP-derived country/region/city and Bangladesh district counts (using a local database without storing raw IP addresses or GPS coordinates), sessions and chat/moderation events are counted in non-identifying hourly, daily and lifetime totals. Analytics stores no message content, raw IP addresses, GPS coordinates, raw user agents, device fingerprints or visitor identifiers. Hourly detail lasts up to 31 days and daily detail follows the period above. Lifetime totals survive deletion of individual metadata; they cannot identify a person. Returning sessions are measured only through an existing optional Saved Strangers cookie, without fingerprinting.',
                'ভিজিট, ডিভাইস, ওএস, ব্রাউজার (ফেসবুক/মেসেঞ্জার ইন-অ্যাপ ব্রাউজারসহ), স্ক্রিন-সাইজের সাধারণ বিভাগ, পিডব্লিউএ বনাম ব্রাউজার ধরন, স্থানীয় ডেটাবেস থেকে আনুমানিক দেশ/অঞ্চল/শহর ও বাংলাদেশের জেলার সংখ্যা (মূল আইপি বা জিপিএস সংরক্ষণ না করে), সেশন, চ্যাট ও মডারেশনের ঘটনা পরিচয়হীন ঘণ্টা, দিন ও সর্বমোট সংখ্যায় গণনা করা হয়। পরিসংখ্যানে বার্তার লেখা, মূল আইপি, জিপিএস, মূল ইউজার-এজেন্ট, ডিভাইস ফিঙ্গারপ্রিন্ট বা ভিজিটরের পরিচয় রাখা হয় না। ঘণ্টাভিত্তিক তথ্য সর্বোচ্চ ৩১ দিন এবং দৈনিক তথ্য উপরের মেয়াদ অনুযায়ী থাকে। ব্যক্তিগত মেটাডেটা মুছলেও পরিচয়হীন সর্বমোট সংখ্যা থাকে। ফিরে আসা সেশন শুধু ঐচ্ছিক Saved Strangers কুকির মাধ্যমে বোঝা হয়; ফিঙ্গারপ্রিন্টিং করা হয় না।',
              )}
            </p>
          </section>
          <section>
            <h2>
              {t(
                'Deletion and operator contact',
                'তথ্য মোছা ও অপারেটরের যোগাযোগ',
              )}
            </h2>
            <p>
              {t(
                'End chat clears live display and retry state. When returning access is enabled, Saved Strangers provides conversation deletion and anonymous identity/data deletion using your secure cookie. Deleting a conversation removes stored history for both participants, not copies they already received. Identity deletion removes credentials, saved links, encrypted history and security records; separately retained reports/audits are de-identified and expire under the notice. The button below only ends the live guest credential. Never send credentials or unnecessary private text to the operator.',
                'আলাপ শেষ করলে চলতি লেখা ও পুনরায় পাঠানোর তথ্য মুছে যায়। ফিরে আসা চালু থাকলে Saved Strangers থেকে নিরাপদ কুকি দিয়ে আলাপ বা বেনামি আইডি/তথ্য মুছতে পারেন। আলাপ মুছলে দুজনের সংরক্ষিত ইতিহাস সরবে, আগে পাওয়া কপি নয়। আইডি মুছলে প্রবেশের তথ্য, সঙ্গী, এনক্রিপ্ট করা ইতিহাস ও নিরাপত্তা লগ সরবে; পৃথক রিপোর্ট/অডিটের আইডি সরিয়ে নোটিশের মেয়াদে রাখা হয়। নিচের বোতাম শুধু চলতি অতিথি কুকি সরায়। অপারেটরকে প্রবেশের তথ্য বা অপ্রয়োজনীয় ব্যক্তিগত লেখা দেবেন না।',
              )}
            </p>
            <p>
              {privacy?.operatorEmail ? (
                <a href={'mailto:' + privacy.operatorEmail}>
                  {privacy.operatorEmail}
                </a>
              ) : (
                t(
                  'The operator has not published a contact address here. Contact and hosting/back-up details must be published before a public launch; do not use a guessed address.',
                  'অপারেটরের যোগাযোগ এখানে প্রকাশিত নেই। প্রকাশ্য চালুর আগে যোগাযোগ ও হোস্টিং/ব্যাকআপের তথ্য প্রকাশ করতে হবে; অনুমান করা ঠিকানা ব্যবহার করবেন না।',
                )
              )}
            </p>
            <a className="text-link" href="#/saved">
              {t(
                'Saved Strangers & data controls',
                'সংরক্ষিত সঙ্গী ও তথ্যের নিয়ন্ত্রণ',
              )}
            </a>
            <button
              className="button outline"
              disabled={deletion === 'pending'}
              onClick={() => void endSession()}
            >
              {t('End guest session and clear cookie', 'অতিথি সেশন ও কুকি সরান')}
            </button>
            {deletion !== 'idle' && (
              <p role="status">
                {deletion === 'done'
                  ? t(
                      'Guest credential removed. Retained database records still follow the policy above.',
                      'অতিথির পরিচয় সরানো হয়েছে। ডেটাবেসে থাকা তথ্য উপরের নীতি অনুযায়ী থাকে।',
                    )
                  : deletion === 'error'
                    ? t(
                        'Could not confirm session removal. Retry online or clear the site cookie in browser settings.',
                        'সেশন সরানো নিশ্চিত করা যায়নি। অনলাইনে চেষ্টা করুন বা ব্রাউজার থেকে কুকি মুছুন।',
                      )
                    : t('Ending session…', 'সেশন সরানো হচ্ছে…')}
              </p>
            )}
          </section>
        </div>
      )}
      <div className="information-bottom">
        <p>
          {t(
            'A little kindness makes room for everyone.',
            'একটু আন্তরিকতায় সবার জন্য জায়গা হয়।',
          )}
        </p>
        <a className="button primary" href="#/">
          {t('Back to home', 'হোমে ফিরুন')} ↗
        </a>
      </div>
    </main>
  );
}
