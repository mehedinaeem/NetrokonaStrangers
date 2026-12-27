import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { isIP } from 'node:net';
import maxmind, { type Reader, type Response } from 'maxmind';

export const UNKNOWN_LOCATION = 'Uncertain / Unavailable';
export const UNRESOLVED_BD_DISTRICT = 'Uncertain / Unresolved';
export const UNKNOWN_COUNTRY_CODE = 'XX';

export type GeoScope = 'domestic' | 'international' | 'unknown';
export type GeoDimension = 'country' | 'region' | 'city' | 'bd_district';
export type GeoLookup = {
  scope: GeoScope;
  countryCode: string;
  country: string;
  region: string;
  city: string;
  district: string | null;
};
export type GeoDimensionEntry = {
  dimension: GeoDimension;
  countryCode: string;
  label: string;
};

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

const BANGLADESH_DISTRICTS: readonly string[] = [
  'Bagerhat',
  'Bandarban',
  'Barguna',
  'Barishal',
  'Bhola',
  'Bogura',
  'Brahmanbaria',
  'Chandpur',
  'Chapainawabganj',
  'Chattogram',
  'Chuadanga',
  "Cox's Bazar",
  'Cumilla',
  'Dhaka',
  'Dinajpur',
  'Faridpur',
  'Feni',
  'Gaibandha',
  'Gazipur',
  'Gopalganj',
  'Habiganj',
  'Jamalpur',
  'Jashore',
  'Jhalokati',
  'Jhenaidah',
  'Joypurhat',
  'Khagrachhari',
  'Khulna',
  'Kishoreganj',
  'Kurigram',
  'Kushtia',
  'Lakshmipur',
  'Lalmonirhat',
  'Madaripur',
  'Magura',
  'Manikganj',
  'Meherpur',
  'Moulvibazar',
  'Munshiganj',
  'Mymensingh',
  'Naogaon',
  'Narail',
  'Narayanganj',
  'Narsingdi',
  'Natore',
  'Netrokona',
  'Nilphamari',
  'Noakhali',
  'Pabna',
  'Panchagarh',
  'Patuakhali',
  'Pirojpur',
  'Rajbari',
  'Rajshahi',
  'Rangamati',
  'Rangpur',
  'Satkhira',
  'Shariatpur',
  'Sherpur',
  'Sirajganj',
  'Sunamganj',
  'Sylhet',
  'Tangail',
  'Thakurgaon',
];

const BD_ALIASES: Record<string, string> = {
  barisal: 'Barishal',
  bogra: 'Bogura',
  brahmanbaria: 'Brahmanbaria',
  chittagong: 'Chattogram',
  comilla: 'Cumilla',
  coxsbazar: "Cox's Bazar",
  jessore: 'Jashore',
  jhalokathi: 'Jhalokati',
  jhalakati: 'Jhalokati',
  jhalakathi: 'Jhalokati',
  jhenaidaha: 'Jhenaidah',
  joypurhat: 'Joypurhat',
  jaipurhat: 'Joypurhat',
  khagrachari: 'Khagrachhari',
  khagrachhori: 'Khagrachhari',
  maulvibazar: 'Moulvibazar',
  maulavibazar: 'Moulvibazar',
  nawabganj: 'Chapainawabganj',
  chapainawabganj: 'Chapainawabganj',
  chapainababganj: 'Chapainawabganj',
  netrakona: 'Netrokona',
  netrokona: 'Netrokona',
  // Netrokona upazilas and major Bangladesh suburbs reliably tied to one district.
  durgapur: 'Netrokona',
  birishiri: 'Netrokona',
  kendua: 'Netrokona',
  mohanganj: 'Netrokona',
  kalmakanda: 'Netrokona',
  barhatta: 'Netrokona',
  purbadhala: 'Netrokona',
  atpara: 'Netrokona',
  madan: 'Netrokona',
  khaliajuri: 'Netrokona',
  savar: 'Dhaka',
  keraniganj: 'Dhaka',
  uttara: 'Dhaka',
  mirpur: 'Dhaka',
  dhanmondi: 'Dhaka',
  gulshan: 'Dhaka',
  tongi: 'Gazipur',
  sreepur: 'Gazipur',
  fatullah: 'Narayanganj',
  siddhirganj: 'Narayanganj',
  saidpur: 'Nilphamari',
  bhairab: 'Kishoreganj',
  ashuganj: 'Brahmanbaria',
  teknaf: "Cox's Bazar",
  sitakunda: 'Chattogram',
  patiya: 'Chattogram',
  mirsarai: 'Chattogram',
  beanibazar: 'Sylhet',
  sreemangal: 'Moulvibazar',
  srimangal: 'Moulvibazar',
  ishwardi: 'Pabna',
  shahjadpur: 'Sirajganj',
  parbatipur: 'Dinajpur',
  benapole: 'Jashore',
  mongla: 'Bagerhat',
  kuakata: 'Patuakhali',
  bhanga: 'Faridpur',
};

const DISTRICT_LOOKUP = new Map<string, string>();
function normalizeKey(value: string) {
  return value
    .toLowerCase()
    .replace(/\b(district|zila|zilla|sadar|upazila|city|division)\b/g, '')
    .replace(/[^a-z]/g, '');
}
for (const district of BANGLADESH_DISTRICTS)
  DISTRICT_LOOKUP.set(normalizeKey(district), district);
for (const [alias, canonical] of Object.entries(BD_ALIASES))
  DISTRICT_LOOKUP.set(alias, canonical);

export function matchBangladeshDistrict(
  ...candidates: (string | undefined)[]
): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    // Never guess a district from a division name like "Dhaka Division" or "Sylhet Division".
    if (/\bdivision\b/i.test(candidate)) continue;
    const key = normalizeKey(candidate);
    if (!key) continue;
    const matched = DISTRICT_LOOKUP.get(key);
    if (matched) return matched;
  }
  return null;
}

function sanitizeLabel(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

function countryName(code: string): string {
  try {
    return sanitizeLabel(regionNames.of(code), code);
  } catch {
    return code;
  }
}

export function normalizeIp(raw: string): string | null {
  const trimmed = raw.trim().replace(/^\[|\]$/g, '');
  const stripped = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  const version = isIP(stripped);
  if (!version) return null;
  if (version === 4) {
    const parts = stripped.split('.').map(Number);
    const [a, b] = parts as [number, number];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    )
      return null;
    return stripped;
  }
  const lower = stripped.toLowerCase();
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb') ||
    lower.startsWith('ff')
  )
    return null;
  return stripped;
}

export const unknownGeo = (): GeoLookup => ({
  scope: 'unknown',
  countryCode: UNKNOWN_COUNTRY_CODE,
  country: UNKNOWN_LOCATION,
  region: UNKNOWN_LOCATION,
  city: UNKNOWN_LOCATION,
  district: null,
});

type RawRecord = {
  country_code?: string;
  state1?: string;
  state2?: string;
  city?: string | { names?: { en?: string } };
  country?: { iso_code?: string; names?: { en?: string } };
  subdivisions?: { names?: { en?: string } }[];
};

export function extractGeo(record: RawRecord | null): GeoLookup {
  if (!record) return unknownGeo();
  // Explicitly ignore latitude, longitude and postcode; never collect GPS coordinates.
  const rawCode = (
    record.country_code ??
    record.country?.iso_code ??
    ''
  ).toUpperCase();
  if (!/^[A-Z]{2}$/.test(rawCode) || rawCode === 'XX') return unknownGeo();
  const country =
    record.country?.names?.en && record.country.names.en.trim()
      ? sanitizeLabel(record.country.names.en, countryName(rawCode))
      : countryName(rawCode);
  const rawRegion = record.state1 ?? record.subdivisions?.[0]?.names?.en;
  const rawSub = record.state2 ?? record.subdivisions?.[1]?.names?.en;
  const rawCity =
    typeof record.city === 'string' ? record.city : record.city?.names?.en;
  const region = sanitizeLabel(rawRegion, UNKNOWN_LOCATION);
  const city = sanitizeLabel(rawCity, UNKNOWN_LOCATION);
  if (rawCode === 'BD') {
    const district =
      matchBangladeshDistrict(rawSub, rawCity) ?? UNRESOLVED_BD_DISTRICT;
    return {
      scope: 'domestic',
      countryCode: 'BD',
      country: 'Bangladesh',
      region,
      city,
      district,
    };
  }
  return {
    scope: 'international',
    countryCode: rawCode,
    country,
    region,
    city,
    district: null,
  };
}

export function geoEntries(geo: GeoLookup): GeoDimensionEntry[] {
  const entries: GeoDimensionEntry[] = [
    { dimension: 'country', countryCode: geo.countryCode, label: geo.country },
    { dimension: 'region', countryCode: geo.countryCode, label: geo.region },
    { dimension: 'city', countryCode: geo.countryCode, label: geo.city },
  ];
  if (geo.scope === 'domestic')
    entries.push({
      dimension: 'bd_district',
      countryCode: 'BD',
      label: geo.district ?? UNRESOLVED_BD_DISTRICT,
    });
  return entries;
}

export class GeoResolver {
  private v4: Reader<Response> | null = null;
  private v6: Reader<Response> | null = null;
  private single: Reader<Response> | null = null;
  available = false;
  source = 'unavailable';

  constructor(private customPath?: string) {}

  async load() {
    if (this.customPath) {
      try {
        this.single = await maxmind.open(this.customPath);
        this.available = true;
        this.source = 'local-custom-mmdb';
      } catch {
        this.available = false;
        this.source = 'unavailable';
      }
      return;
    }
    try {
      const require = createRequire(import.meta.url);
      const directory = dirname(
        require.resolve('@ip-location-db/geolite2-city-mmdb/package.json'),
      );
      const [v4, v6] = await Promise.all([
        maxmind.open(join(directory, 'geolite2-city-ipv4.mmdb')),
        maxmind.open(join(directory, 'geolite2-city-ipv6.mmdb')),
      ]);
      this.v4 = v4;
      this.v6 = v6;
      this.available = true;
      this.source = 'local-geolite2-city-mmdb';
    } catch {
      this.available = false;
      this.source = 'unavailable';
    }
  }

  lookup(rawIp: string): GeoLookup {
    if (!this.available) return unknownGeo();
    const ip = normalizeIp(rawIp);
    if (!ip) return unknownGeo();
    try {
      const reader = this.single ?? (isIP(ip) === 6 ? this.v6 : this.v4);
      const record = (reader?.get(ip) ?? null) as RawRecord | null;
      return extractGeo(record);
    } catch {
      return unknownGeo();
    }
  }
}
