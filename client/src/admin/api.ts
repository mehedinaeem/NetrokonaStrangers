export type Staff = {
  id: string;
  username: string;
  role: 'administrator' | 'moderator' | 'auditor';
  expiresAt: string;
  totpEnabled: boolean;
  csrf: string;
};
export type Row = Record<string, string | number | boolean | null>;
export type Page = { rows: Row[]; page: number; hasNext: boolean };
export class AdminError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401
        ? 'Sign-in failed or session expired. Check your credentials and current authenticator code.'
        : status === 403
          ? 'This action is not authorized. Check your role, report assignment and session.'
          : status === 429
            ? 'Too many attempts. Wait 15 minutes before signing in again.'
            : status === 503
              ? 'Administration is unavailable. Check database configuration.'
              : 'The request could not be completed.',
    );
  }
}
export async function request<T>(
  path: string,
  csrf?: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch('/api/admin' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers:
      body === undefined
        ? {}
        : {
            'Content-Type': 'application/json',
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new AdminError(response.status);
  return response.json() as Promise<T>;
}
