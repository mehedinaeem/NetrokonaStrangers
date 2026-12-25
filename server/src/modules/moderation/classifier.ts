export type SafetyClassification = {
  action: 'allow' | 'block';
  label?: 'language' | 'threat' | 'spam';
};
// Local classifiers must be bounded and must never persist or log their input.
// A future asynchronous adapter must add deadlines and revalidate room membership after awaiting.
export interface SafetyClassifier {
  readonly version: string;
  classify(text: string): SafetyClassification;
}
export function normalizeSafetyText(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const terms = new Set([
  'fuck',
  'fucking',
  'motherfucker',
  'bitch',
  'cunt',
  'madarchod',
  'maderchod',
  'bokachoda',
  'khanki',
  'বোকাচোদা',
  'মাদারচোদ',
  'খানকি',
  'চুদে',
  'চুদি',
  'চোদা',
]);
const threats = [
  'i will kill you',
  'toke mere felbo',
  'তোকে মেরে ফেলব',
  'তোকে মেরে ফেলবো',
];
export class KeywordClassifier implements SafetyClassifier {
  readonly version = 'local-keywords-v1';
  classify(text: string): SafetyClassification {
    const normalized = normalizeSafetyText(text);
    if (threats.some((phrase) => normalized.includes(phrase)))
      return { action: 'block', label: 'threat' };
    const tokens = normalized.match(/[\p{L}\p{M}\p{N}@$]+/gu) ?? [];
    const substitutions: Record<string, string> = {
      '@': 'a',
      $: 's',
      '0': 'o',
      '1': 'i',
      '3': 'e',
      '5': 's',
      '7': 't',
    };
    if (
      tokens.some((t) =>
        terms.has(t.replace(/[@$01357]/g, (c) => substitutions[c]!)),
      )
    )
      return { action: 'block', label: 'language' };
    if (
      (normalized.match(/https?:\/\//g)?.length ?? 0) > 3 ||
      /(.)\1{39}/u.test(normalized) ||
      (tokens.length >= 12 && new Set(tokens).size === 1)
    )
      return { action: 'block', label: 'spam' };
    return { action: 'allow' };
  }
}
