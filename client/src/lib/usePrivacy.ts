import { useEffect, useState } from 'react';
import {
  privacyResponseSchema,
  type PublicPrivacy,
} from '@nazrul-stranger/shared';
export function usePrivacy() {
  const [value, setValue] = useState<PublicPrivacy | null>(null);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 12000);
    void fetch('/api/privacy', { cache: 'no-store', signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const parsed = privacyResponseSchema.parse(await response.json());
        if (active) setValue(parsed);
      })
      .catch(() => {})
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      abort.abort();
      clearTimeout(timeout);
    };
  }, []);
  return value;
}
