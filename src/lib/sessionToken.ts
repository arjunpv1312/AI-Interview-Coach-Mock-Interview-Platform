interface CachedSession {
  token: string;
  expiresAtMs: number;
}

const SESSION_REFRESH_SKEW_MS = 60_000;
let cachedSession: CachedSession | null = null;
let inflightSessionPromise: Promise<string> | null = null;

export function clearCachedApiSession(): void {
  cachedSession = null;
}

export async function getApiSessionToken(forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSession &&
    cachedSession.expiresAtMs - SESSION_REFRESH_SKEW_MS > now
  ) {
    return cachedSession.token;
  }

  if (!forceRefresh && inflightSessionPromise) {
    return inflightSessionPromise;
  }

  const promise = fetch('/api/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Session bootstrap failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as {
        token?: string;
        expiresAt?: number;
      };
      if (!data?.token || typeof data.token !== 'string') {
        throw new Error('Server returned an invalid session token.');
      }
      cachedSession = {
        token: data.token,
        expiresAtMs:
          typeof data.expiresAt === 'number'
            ? data.expiresAt
            : Date.now() + 3 * 60 * 60 * 1000,
      };
      return data.token;
    })
    .finally(() => {
      if (inflightSessionPromise === promise) {
        inflightSessionPromise = null;
      }
    });

  inflightSessionPromise = promise;
  return promise;
}

/**
 * Wrapper around fetch for same-origin API routes that attaches the server-signed
 * ephemeral session token and automatically refreshes once if the server restarted
 * or the token expired (HTTP 401).
 */
export async function apiFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const sendWithToken = async (token: string): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('X-IC-Session', token);
    return fetch(input, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  };

  let token = '';
  try {
    token = await getApiSessionToken(false);
  } catch (err) {
    // Allow AbortError or network failures to propagate cleanly; retry will handle 401 if empty
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
  }

  const firstRes = await sendWithToken(token);
  if (firstRes.status === 401 && !init.signal?.aborted) {
    clearCachedApiSession();
    try {
      const freshToken = await getApiSessionToken(true);
      return sendWithToken(freshToken);
    } catch {
      return firstRes;
    }
  }

  return firstRes;
}
