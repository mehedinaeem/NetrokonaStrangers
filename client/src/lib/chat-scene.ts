/** Bangladesh (Asia/Dhaka, UTC+06:00, no DST) time-based chat scenery model. */
export const CHAT_SCENE_PERIODS = [
  'dawn',
  'morning',
  'afternoon',
  'sunset',
  'evening',
  'night',
] as const;

export type ChatScenePeriod = (typeof CHAT_SCENE_PERIODS)[number];

export type ChatSceneFile =
  | 'someshwari-mist.webp'
  | 'someshwari-morning.webp'
  | 'purbadhala-mist.webp'
  | 'bijoypur.webp'
  | 'bijoypur-lake.webp'
  | 'birishiri.webp'
  | 'durgapur-green.webp'
  | 'kangsha-purbadhala.webp'
  | 'someshwari-upstream.webp'
  | 'mogra.webp'
  | 'khaliajuri-sunset.webp'
  | 'uchitpur-sunset.webp'
  | 'mohanganj-twilight.webp'
  | 'netrokona-evening.webp'
  | 'mogra-evening.webp'
  | 'durgapur-dusk.webp'
  | 'moonlight-pond.webp'
  | 'moonlight-paddy.webp';

export interface ChatScenePhoto {
  readonly id: string;
  readonly period: ChatScenePeriod;
  readonly file: ChatSceneFile;
  readonly fallback: 'haor' | 'night';
  readonly locationBn: string;
  readonly locationEn: string;
  readonly author: string;
  readonly title: string;
  readonly sourceUrl: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly objectPosition?: string;
}

export const CHAT_SCENE_PERIOD_LABELS: Readonly<
  Record<ChatScenePeriod, readonly [en: string, bn: string]>
> = {
  dawn: ['Morning mist', 'ভোরের কুয়াশা'],
  morning: ['Morning', 'সকাল'],
  afternoon: ['Afternoon', 'দুপুর'],
  sunset: ['Golden hour', 'গোধূলি'],
  evening: ['Evening', 'সন্ধ্যা'],
  night: ['Night', 'রাত'],
};

const CC_BY_SA_4 = 'https://creativecommons.org/licenses/by-sa/4.0/';

export const CHAT_SCENE_PHOTOS: readonly ChatScenePhoto[] = [
  // 05:00–08:00: Morning mist and sunrise over the Someshwari River & Purbadhala
  {
    id: 'someshwari-mist',
    period: 'dawn',
    file: 'someshwari-mist.webp',
    fallback: 'haor',
    locationBn: 'সোমেশ্বরী নদী, বিজয়পুর খেয়াঘাট',
    locationEn: 'Someshwari River, Bijoypur Ghat',
    author: 'Anup Sadi',
    title: 'Someshwari River at Bijoypur Boat Ghat',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Someshwari_River_at_Bijoypur_Boat_Ghat.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 58%',
  },
  {
    id: 'someshwari-morning',
    period: 'dawn',
    file: 'someshwari-morning.webp',
    fallback: 'haor',
    locationBn: 'সোমেশ্বরী নদী, দুর্গাপুর',
    locationEn: 'Someshwari River, Durgapur',
    author: 'Anup Sadi',
    title: 'দুর্গাপুরে সোমেশ্বরী নদী',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:%E0%A6%A6%E0%A7%81%E0%A6%B0%E0%A7%8D%E0%A6%97%E0%A6%BE%E0%A6%AA%E0%A7%81%E0%A6%B0%E0%A7%87_%E0%A6%B8%E0%A7%8B%E0%A6%AE%E0%A7%87%E0%A6%B6%E0%A7%8D%E0%A6%AC%E0%A6%B0%E0%A7%80_%E0%A6%A8%E0%A6%A6%E0%A7%80.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 62%',
  },
  {
    id: 'purbadhala-mist',
    period: 'dawn',
    file: 'purbadhala-mist.webp',
    fallback: 'haor',
    locationBn: 'ধলাই নদী, পূর্বধলা',
    locationEn: 'Dhalai River, Purbadhala',
    author: 'Anup Sadi',
    title: 'Dhalai River at Purbadhala',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:%E0%A6%A7%E0%A6%B2%E0%A6%BE%E0%A6%87_%E0%A6%A8%E0%A6%A6%E0%A7%80.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 55%',
  },

  // 08:00–12:00: Birishiri, Durgapur, white clay hills and blue lakes
  {
    id: 'bijoypur-hills',
    period: 'morning',
    file: 'bijoypur.webp',
    fallback: 'haor',
    locationBn: 'বিজয়পুর চীনামাটির পাহাড়, দুর্গাপুর',
    locationEn: 'Bijoypur China Clay Hills, Durgapur',
    author: 'কুপি বাতি',
    title: 'Hill of China clay, Bijoypur, Netrokona',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Hill_of_China_clay,_Bijoypur,_Netrokona.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 45%',
  },
  {
    id: 'bijoypur-lake',
    period: 'morning',
    file: 'bijoypur-lake.webp',
    fallback: 'haor',
    locationBn: 'বিজয়পুর নীল লেক, বিরিশিরি',
    locationEn: 'Bijoypur Blue Lake, Birishiri',
    author: 'Anup Sadi',
    title: 'Bijoypur Lake 3',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Bijoypur_Lake_3.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 52%',
  },
  {
    id: 'birishiri-lake',
    period: 'morning',
    file: 'birishiri.webp',
    fallback: 'haor',
    locationBn: 'বিরিশিরি, দুর্গাপুর',
    locationEn: 'Birishiri, Durgapur',
    author: 'Md. Alamgir Hossain (Emon)',
    title: 'Birishiri, Netrokona',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Birishiri,_Netrokona.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 50%',
  },

  // 12:00–16:00: Green countryside, rivers and haor landscapes
  {
    id: 'durgapur-green',
    period: 'afternoon',
    file: 'durgapur-green.webp',
    fallback: 'haor',
    locationBn: 'দুর্গাপুরের সবুজ প্রান্তর, নেত্রকোণা',
    locationEn: 'Green countryside, Durgapur',
    author: 'Shubha Sarker',
    title: 'Beautiful Durgapur',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beautiful_Durgapur.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 55%',
  },
  {
    id: 'kangsha-purbadhala',
    period: 'afternoon',
    file: 'kangsha-purbadhala.webp',
    fallback: 'haor',
    locationBn: 'কংস নদী, পূর্বধলা',
    locationEn: 'Kangsha River, Purbadhala',
    author: 'Salim Khandoker',
    title: 'Kangsha river, Purbadhala, Netrokona (2)',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Kangsha_river,_Purbadhala,_Netrokona_(2).jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 50%',
  },
  {
    id: 'someshwari-upstream',
    period: 'afternoon',
    file: 'someshwari-upstream.webp',
    fallback: 'haor',
    locationBn: 'সোমেশ্বরী নদী, দুর্গাপুর',
    locationEn: 'Someshwari River, Durgapur',
    author: 'কুপি বাতি',
    title: 'Upstream Someshwari River, Durgapur',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Upstream_Someshwari_River,_Durgapur.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 55%',
  },
  {
    id: 'mogra-river',
    period: 'afternoon',
    file: 'mogra.webp',
    fallback: 'haor',
    locationBn: 'মগড়া নদী, নেত্রকোণা সদর',
    locationEn: 'Mogra River, Netrokona Sadar',
    author: 'Anup Sadi',
    title: 'Mogra River at Ghoser Bazar',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Mogra_River_at_Ghoser_Bazar.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 52%',
  },

  // 16:00–18:00: Golden-hour sunset over Netrokona haors & confluence
  {
    id: 'khaliajuri-sunset',
    period: 'sunset',
    file: 'khaliajuri-sunset.webp',
    fallback: 'haor',
    locationBn: 'খালিয়াজুরী হাওর, নেত্রকোণা',
    locationEn: 'Khaliajuri Haor, Netrokona',
    author: 'Md Sagir Matubber',
    title: '12 August, 2022, 6 and 48 pm (Khaliajuri)',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:12_August,_2022,6_and_48_pm.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 52%',
  },
  {
    id: 'uchitpur-sunset',
    period: 'sunset',
    file: 'uchitpur-sunset.webp',
    fallback: 'haor',
    locationBn: 'উচিৎপুর হাওর, মদন',
    locationEn: 'Uchitpur Haor, Madan',
    author: 'তানিন',
    title: 'উচিতপুর, মদন, নেত্রকোণা',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:%E0%A6%89%E0%A6%9A%E0%A6%BF%E0%A6%A4%E0%A6%AA%E0%A7%81%E0%A6%B0,_%E0%A6%AE%E0%A6%A6%E0%A6%A8,_%E0%A6%A8%E0%A7%87%E0%A6%A4%E0%A7%8D%E0%A6%B0%E0%A6%95%E0%A7%8B%E0%A6%A3%E0%A6%BE.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 50%',
  },
  {
    id: 'mohanganj-twilight',
    period: 'sunset',
    file: 'mohanganj-twilight.webp',
    fallback: 'haor',
    locationBn: 'ধনু ও কংশ মোহনা, মোহনগঞ্জ',
    locationEn: 'Dhanu–Kangsha confluence, Mohanganj',
    author: 'US Sabbir',
    title: 'ধনু ও কংশ নদীর মোহনায় সূর্যাস্ত',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Mohanganjdhonukhangsormohona.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 52%',
  },

  // 18:00–21:00: Evening village and riverside scenery
  {
    id: 'netrokona-evening',
    period: 'evening',
    file: 'netrokona-evening.webp',
    fallback: 'haor',
    locationBn: 'নেত্রকোণার সন্ধ্যার আকাশ',
    locationEn: 'Evening sky, rural Netrokona',
    author: 'Ajharul Islam Rifat',
    title: 'Evening skyline, Netrokona, Bangladesh',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Evening_skyline,_Netrokona,_Bangladesh.July_12_2022.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 58%',
  },
  {
    id: 'mogra-evening',
    period: 'evening',
    file: 'mogra-evening.webp',
    fallback: 'haor',
    locationBn: 'মগড়া নদী, নেত্রকোণা',
    locationEn: 'Mogra River, Netrokona',
    author: 'Anup Sadi',
    title: 'Mogra River from Challisa Bridge',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Mogra_River_from_Challisa_Bridge.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 52%',
  },
  {
    id: 'durgapur-dusk',
    period: 'evening',
    file: 'durgapur-dusk.webp',
    fallback: 'haor',
    locationBn: 'সুসং দুর্গাপুর, নেত্রকোণা',
    locationEn: 'Susang Durgapur, Netrokona',
    author: 'Saimon Chandra Shil',
    title: 'Sunset view of Susang Durgapur',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Sunset_view_of_Susang_Durgapur.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 55%',
  },

  // 21:00–05:00: Moonlit landscapes and peaceful night scenery
  {
    id: 'moonlight-pond',
    period: 'night',
    file: 'moonlight-pond.webp',
    fallback: 'night',
    locationBn: 'জোছনা রাতের পুকুরপাড়, উত্তর বাংলা',
    locationEn: 'Moonlit village pond, Northern Bangladesh',
    author: 'Zarif Shams Shayaan',
    title: 'Moonlight scenic of date garden and pond in Bangladesh',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Moonlight_scenic_of_date_garden_and_pond_in_Bangladesh.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 48%',
  },
  {
    id: 'moonlight-paddy',
    period: 'night',
    file: 'moonlight-paddy.webp',
    fallback: 'night',
    locationBn: 'জোছনা রাতের ধানক্ষেত, উত্তর বাংলা',
    locationEn: 'Moonlit paddy field, Northern Bangladesh',
    author: 'Zarif Shams Shayaan',
    title: 'Moonlight scenic of date garden and paddy field in Bangladesh',
    sourceUrl:
      'https://commons.wikimedia.org/wiki/File:Moonlight_scenic_of_date_garden_and_paddy_field_in_Bangladesh.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: CC_BY_SA_4,
    objectPosition: 'center 48%',
  },
];

export const CHAT_SCENE_PRELOAD_WINDOW_MS = 15 * 60 * 1000;

const DHAKA_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export interface DhakaClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly dateKey: string;
  readonly dayNumber: number;
}

export function dhakaClock(date = new Date()): DhakaClock {
  const parts = Object.fromEntries(
    DHAKA_FORMATTER.formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return { year, month, day, hour, minute, second, dateKey, dayNumber };
}

/** Six Bangladesh (Asia/Dhaka) time periods across a 24-hour cycle. */
export function chatScene(date = new Date()): ChatScenePeriod {
  const { hour } = dhakaClock(date);
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 16) return 'afternoon';
  if (hour >= 16 && hour < 18) return 'sunset';
  if (hour >= 18 && hour < 21) return 'evening';
  return 'night';
}

const NEXT_BOUNDARY_HOUR: Readonly<Record<ChatScenePeriod, number>> = {
  dawn: 8,
  morning: 12,
  afternoon: 16,
  sunset: 18,
  evening: 21,
  night: 5,
};

export function nextChatScenePeriod(period: ChatScenePeriod): ChatScenePeriod {
  const index = CHAT_SCENE_PERIODS.indexOf(period);
  return CHAT_SCENE_PERIODS[(index + 1) % CHAT_SCENE_PERIODS.length]!;
}

export function photosForPeriod(
  period: ChatScenePeriod,
): readonly ChatScenePhoto[] {
  return CHAT_SCENE_PHOTOS.filter((photo) => photo.period === period);
}

function pickByDay(period: ChatScenePeriod, dayIndex: number): ChatScenePhoto {
  const photos = photosForPeriod(period);
  const index = ((dayIndex % photos.length) + photos.length) % photos.length;
  return photos[index]!;
}

export function msUntilNextChatScene(date = new Date()): number {
  const clock = dhakaClock(date);
  const period = chatScene(date);
  const nextHour = NEXT_BOUNDARY_HOUR[period];
  const currentSeconds = clock.hour * 3600 + clock.minute * 60 + clock.second;
  let targetSeconds = nextHour * 3600;
  if (targetSeconds <= currentSeconds) targetSeconds += 24 * 3600;
  const subsecondMs = ((date.getTime() % 1000) + 1000) % 1000;
  return Math.max(0, (targetSeconds - currentSeconds) * 1000 - subsecondMs);
}

export interface ResolvedChatScene {
  readonly period: ChatScenePeriod;
  readonly periodLabelEn: string;
  readonly periodLabelBn: string;
  readonly photo: ChatScenePhoto;
  readonly nextPeriod: ChatScenePeriod;
  readonly nextPhoto: ChatScenePhoto;
  readonly msUntilNextPeriod: number;
  readonly shouldPreloadNext: boolean;
  readonly rotationDay: number;
  readonly dhakaDateKey: string;
}

/**
 * Resolves the active photograph and next scheduled photograph for Asia/Dhaka time.
 * Overnight hours (00:00–04:59) share the rotation day that began at 05:00 so
 * late-night conversations do not jump abruptly at midnight.
 */
export function resolveChatScene(date = new Date()): ResolvedChatScene {
  const clock = dhakaClock(date);
  const period = chatScene(date);
  const nextPeriod = nextChatScenePeriod(period);
  const rotationDay = clock.hour < 5 ? clock.dayNumber - 1 : clock.dayNumber;
  const nextRotationDay =
    period === 'night' && clock.hour >= 21
      ? clock.dayNumber + 1
      : clock.dayNumber;
  const msUntilNextPeriod = msUntilNextChatScene(date);
  const [periodLabelEn, periodLabelBn] = CHAT_SCENE_PERIOD_LABELS[period];
  return {
    period,
    periodLabelEn,
    periodLabelBn,
    photo: pickByDay(period, rotationDay),
    nextPeriod,
    nextPhoto: pickByDay(nextPeriod, nextRotationDay),
    msUntilNextPeriod,
    shouldPreloadNext: msUntilNextPeriod <= CHAT_SCENE_PRELOAD_WINDOW_MS,
    rotationDay,
    dhakaDateKey: clock.dateKey,
  };
}
