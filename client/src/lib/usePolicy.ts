import { useEffect, useState } from 'react';
import {
  retentionPolicySchema,
  type RetentionPolicy,
} from '@nazrul-stranger/shared';
export function usePolicy() {
  const [policy, setPolicy] = useState<RetentionPolicy | null>(null),
    [error, setError] = useState(false),
    [revision, setRevision] = useState(0);
  const refresh = () => {
    setPolicy(null);
    setError(false);
    setRevision((v) => v + 1);
  };
  useEffect(() => {
    let active = true;
    const abort = new AbortController(),
      timeout = setTimeout(() => abort.abort(), 12000);
    void fetch('/api/policy', { signal: abort.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const value = retentionPolicySchema.parse(await r.json());
        if (active && !abort.signal.aborted) {
          setPolicy(value);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      abort.abort();
      clearTimeout(timeout);
    };
  }, [revision]);
  return { policy, error, refresh };
}
