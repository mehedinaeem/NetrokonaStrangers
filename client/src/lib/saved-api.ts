import { useEffect, useState } from 'react';
import { savedSessionSchema, type SavedSession } from '@nazrul-stranger/shared';
export async function savedRequest(
  path: string,
  csrf?: string,
  body?: unknown,
) {
  const response = await fetch('/api/saved' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers:
      body === undefined
        ? {}
        : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? 'Returning session expired. Start a new anonymous chat. / সেশন শেষ। নতুন আড্ডা শুরু করুন।'
        : response.status === 409
          ? 'The stranger is unavailable or this conversation has ended. / আলাপসঙ্গী এখন প্রস্তুত নন বা আলাপ শেষ।'
          : response.status === 403
            ? 'This action is unavailable. Check mutual consent or refresh. / পারস্পরিক সম্মতি দেখুন বা রিফ্রেশ করুন।'
            : 'Could not complete the request. Please retry. / অনুরোধ সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
    );
  return response.json() as Promise<unknown>;
}
export function useSavedSession() {
  const [session, setSession] = useState<SavedSession | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void savedRequest('/session')
      .then((value) => {
        if (active) setSession(savedSessionSchema.parse(value));
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : 'Request failed.');
      });
    return () => {
      active = false;
    };
  }, []);
  return { session, error };
}
