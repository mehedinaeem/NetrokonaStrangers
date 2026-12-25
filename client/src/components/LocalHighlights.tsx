import { useState } from 'react';
import { useCopy } from '../lib/i18n';
import birishiri from '../assets/netrokona/birishiri.webp';
import someshwari from '../assets/netrokona/someshwari.webp';
import mogra from '../assets/netrokona/mogra.webp';
import memorial from '../assets/netrokona/memorial.webp';

const highlights = [
  {
    name: ['Balish mishti', 'বালিশ মিষ্টি'],
    place: ['Netrokona town', 'নেত্রকোণা শহর'],
    description: [
      'The district’s iconic pillow-shaped sweet, recognized as a GI product in 2025.',
      'জেলার ঐতিহ্যবাহী বালিশের আকৃতির মিষ্টি, যা ২০২৫ সালে জিআই স্বীকৃতি পেয়েছে।',
    ],
    source: 'https://www.bssnews.net/district/316846',
    feature: 'food',
  },
  {
    name: ['Someshwari River', 'সোমেশ্বরী নদী'],
    place: ['Durgapur', 'দুর্গাপুর'],
    description: [
      'A river flowing out of the northern hills, with sandy banks and a beautiful riverside setting.',
      'উত্তরের পাহাড় থেকে নেমে আসা নদী, বালুচর আর নদীপাড়ের মনোরম পরিবেশ।',
    ],
    image: someshwari,
    credit: 'Salim Khandoker',
    source:
      'https://commons.wikimedia.org/wiki/File:Someshwari_River,_Durgapur,_Netrokona_1.jpg',
    license: '3.0',
  },
  {
    name: ['Birishiri & Bijoypur', 'বিরিশিরি ও বিজয়পুর'],
    place: ['Durgapur', 'দুর্গাপুর'],
    description: [
      'Colourful clay hills and blue-green pools, near Birishiri’s cultural academy.',
      'রঙিন চীনামাটির পাহাড় ও নীলাভ সবুজ জলাশয়, কাছেই বিরিশিরির সাংস্কৃতিক একাডেমি।',
    ],
    image: birishiri,
    credit: 'Md. Alamgir Hossain (Emon)',
    source: 'https://commons.wikimedia.org/wiki/File:Birishiri,_Netrokona.jpg',
    license: '4.0',
  },
  {
    name: ['Haor country', 'হাওরের দেশ'],
    place: ['Madan · Mohanganj · Khaliajuri', 'মদন · মোহনগঞ্জ · খালিয়াজুরী'],
    description: [
      'Uchitpur and Dingapota are two of the district’s memorable wetland landscapes.',
      'উচিৎপুর ও ডিঙ্গাপোতা হাওর নেত্রকোণার জলাভূমির সৌন্দর্যের দুই পরিচিত নাম।',
    ],
    feature: 'haor',
    source:
      'https://file-mymensingh.portal.gov.bd/uploads/7b001a0a-f284-4c78-9287-18ba66d1965f/64e/6ef/153/64e6ef1533807220011613.pdf#page=36',
  },
  {
    name: ['Mogra River', 'মগড়া নদী'],
    place: ['Netrokona Sadar', 'নেত্রকোণা সদর'],
    description: [
      'The river that runs through Netrokona town and its everyday stories.',
      'নেত্রকোণা শহরের মধ্য দিয়ে বয়ে যাওয়া নদী, যার সঙ্গে জড়িয়ে আছে প্রতিদিনের গল্প।',
    ],
    image: mogra,
    credit: 'Anup Sadi',
    source:
      'https://commons.wikimedia.org/wiki/File:Mogra_River_at_Ghoser_Bazar.jpg',
    license: '4.0',
  },
  {
    name: ['Durgapur war memorial', 'দুর্গাপুরের মুক্তিযুদ্ধের স্মৃতিসৌধ'],
    place: ['Durgapur', 'দুর্গাপুর'],
    description: [
      'A place to remember the district’s history and the sacrifices of the Liberation War.',
      'জেলার ইতিহাস ও মুক্তিযুদ্ধের আত্মত্যাগকে স্মরণ করার স্থান।',
    ],
    image: memorial,
    credit: 'Anup Sadi',
    source:
      'https://commons.wikimedia.org/wiki/File:War_Memorial_at_Durgapur_Netrakona.jpg',
    license: '4.0',
  },
] as const;

const upazilas = [
  ['Netrokona Sadar', 'নেত্রকোণা সদর'],
  ['Atpara', 'আটপাড়া'],
  ['Barhatta', 'বারহাট্টা'],
  ['Durgapur', 'দুর্গাপুর'],
  ['Kalmakanda', 'কলমাকান্দা'],
  ['Kendua', 'কেন্দুয়া'],
  ['Khaliajuri', 'খালিয়াজুরী'],
  ['Madan', 'মদন'],
  ['Mohanganj', 'মোহনগঞ্জ'],
  ['Purbadhala', 'পূর্বধলা'],
] as const;

export function LocalHighlights() {
  const t = useCopy();
  return (
    <section className="local-highlights" aria-labelledby="local-title">
      <div className="local-section-heading">
        <div>
          <span className="eyebrow">{t('OUR ROOTS', 'আমাদের শিকড়')}</span>
          <h2 id="local-title">
            {t('A taste of Netrokona', 'নেত্রকোণার পরিচয়')}
          </h2>
        </div>
        <p>
          {t(
            'Places, flavours and stories worth sharing in your next adda.',
            'পরের আড্ডায় উঠে আসুক আমাদের জেলা, স্বাদ আর গল্প।',
          )}
        </p>
      </div>
      <div className="local-grid">
        {highlights.map((item) => (
          <article className="local-card" key={item.name[0]}>
            {'image' in item ? (
              <img
                src={item.image}
                alt={t(item.name[0], item.name[1])}
                width={800}
                height={450}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <div className={`local-feature local-feature-${item.feature}`}>
                <span aria-hidden="true">
                  {item.feature === 'food' ? 'মিষ্টি' : 'হাওর'}
                </span>
                <span>
                  {item.feature === 'food'
                    ? t('A sweet heritage', 'মিষ্টি ঐতিহ্য')
                    : t('Water & sky', 'জল আর আকাশ')}
                </span>
              </div>
            )}
            <div className="local-card-copy">
              <p className="local-location">
                {t(item.place[0], item.place[1])}
              </p>
              <h3>{t(item.name[0], item.name[1])}</h3>
              <p>{t(item.description[0], item.description[1])}</p>
              {'credit' in item ? (
                <small className="local-source">
                  <a href={item.source} target="_blank" rel="noreferrer">
                    {item.credit}
                  </a>
                  {' · '}
                  <a
                    href={`https://creativecommons.org/licenses/by-sa/${item.license}/`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC BY-SA {item.license}
                  </a>
                </small>
              ) : (
                <a
                  className="local-source"
                  href={item.source}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('Read the story ↗', 'বিস্তারিত জানুন ↗')}
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="local-culture">
        <h3>
          {t('Culture, literature and history', 'সংস্কৃতি, সাহিত্য ও ইতিহাস')}
        </h3>
        <p>
          {t(
            'Discover the Birishiri Cultural Academy and the heritage of Garo and Hajong communities. Remember the literary voices of Humayun Ahmed, Nirmalendu Goon and Helal Hafiz, and the history of the Tonk movement.',
            'বিরিশিরির সাংস্কৃতিক একাডেমি এবং গারো ও হাজং জনগোষ্ঠীর ঐতিহ্যকে জানুন। হুমায়ূন আহমেদ, নির্মলেন্দু গুণ ও হেলাল হাফিজের সাহিত্য এবং টংক আন্দোলনের ইতিহাস মনে রাখুন।',
          )}
        </p>
      </div>
      <div className="local-upazilas">
        <h3>{t('From all ten upazilas', 'দশ উপজেলার সবার জন্য')}</h3>
        <ul aria-label={t('Upazilas of Netrokona', 'নেত্রকোণার উপজেলাসমূহ')}>
          {upazilas.map(([en, bn]) => (
            <li key={en}>{t(en, bn)}</li>
          ))}
        </ul>
        <p>
          {t(
            'And for those living away from home. Location is not required or verified.',
            'আর যারা প্রিয় জেলা ছেড়ে দূরে আছেন, তাদের জন্যও। অবস্থান জানানোর প্রয়োজন নেই এবং অবস্থান যাচাইও করা হয় না।',
          )}
        </p>
      </div>
    </section>
  );
}

export function LocalShare() {
  const t = useCopy();
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = new URL('/', window.location.origin).href;
  async function share() {
    setStatus('idle');
    const title = 'Netrokona Strangers';
    const message = t(
      'Our Netrokona. A new adda, without sharing your name. Adults 18+.',
      'আমাদের নেত্রকোণা। নাম না বলেই নতুন আড্ডা। শুধু ১৮+।',
    );
    if (navigator.share) {
      try {
        await navigator.share({ title, text: message, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError')
          return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }
  return (
    <section className="local-share" aria-labelledby="share-title">
      <div>
        <h2 id="share-title">
          {t('Bring more people into the adda.', 'আড্ডায় যোগ দিক আরও মানুষ।')}
        </h2>
        <p>
          {t(
            'Share the public link with a friend from Netrokona. No conversation details are shared.',
            'নেত্রকোণার বন্ধুকে সাধারণ লিংকটি পাঠান। কোনো ব্যক্তিগত আলাপ শেয়ার হবে না।',
          )}
        </p>
      </div>
      <div className="share-actions">
        <button
          type="button"
          className="button primary"
          onClick={() => void share()}
        >
          {t('Share this community', 'কমিউনিটি শেয়ার করুন')}
        </button>
        <span role="status" className="share-status">
          {status === 'copied' ? t('Link copied.', 'লিংক কপি হয়েছে।') : ''}
        </span>
        {status === 'manual' && (
          <label className="manual-share">
            {t('Copy this public link:', 'এই লিংকটি কপি করুন:')}
            <input
              value={url}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </label>
        )}
      </div>
    </section>
  );
}
