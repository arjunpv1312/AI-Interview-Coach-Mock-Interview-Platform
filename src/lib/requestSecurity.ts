import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

export interface SessionTokenPayload {
  sid: string;
  host: string;
  iat: number;
  exp: number;
}

const VALID_HOST_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?::\d{1,5})?$/;
const DEFAULT_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

const EPHEMERAL_FALLBACK_SECRET = randomBytes(32);

export function getServerSessionSecret(): Buffer {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 32) {
    return Buffer.from(configured, 'utf8');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function normalizeAppHost(appUrl?: string): string | null {
  if (!appUrl) return null;
  const trimmed = appUrl.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.host.toLowerCase();
    return VALID_HOST_REGEX.test(host) ? host : null;
  } catch {
    return null;
  }
}

export function isValidHostHeader(
  rawHost: string | string[] | undefined,
  appUrl?: string
): string | null {
  const first = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (typeof first !== 'string') return null;
  const candidate = first.split(',')[0].trim().toLowerCase();
  if (!candidate || candidate.length > 253 || !VALID_HOST_REGEX.test(candidate)) {
    return null;
  }

  const configuredHost = normalizeAppHost(appUrl);
  if (configuredHost && candidate !== configuredHost) {
    // Allow local loopback hostnames during non-production local runs even if APP_URL points elsewhere
    const isLocalHost =
      candidate.startsWith('localhost:') ||
      candidate === 'localhost' ||
      candidate.startsWith('127.0.0.1:') ||
      candidate === '127.0.0.1';
    if (process.env.NODE_ENV === 'production' || !isLocalHost) {
      return null;
    }
  }

  return candidate;
}

export function resolveExpectedHost(
  headers: IncomingHttpHeaders,
  appUrl?: string
): string | null {
  const forwarded = headers['x-forwarded-host'];
  if (forwarded) {
    return isValidHostHeader(forwarded, appUrl);
  }
  return isValidHostHeader(headers.host, appUrl);
}

export function buildSafeHttpsRedirectUrl(
  rawHost: string | string[] | undefined,
  originalUrl: string | undefined,
  appUrl?: string
): string | null {
  const safeHost = isValidHostHeader(rawHost, appUrl);
  if (!safeHost) return null;

  let safePath = typeof originalUrl === 'string' ? originalUrl : '/';
  if (!safePath.startsWith('/') || safePath.startsWith('//') || safePath.startsWith('/\\')) {
    safePath = '/';
  }
  return `https://${safeHost}${safePath}`;
}

export type SameOriginCheckResult =
  | { ok: true; status?: never; error?: never }
  | { ok: false; status: number; error: string };

export function verifySameOriginRequest(
  headers: IncomingHttpHeaders,
  expectedHost: string | null,
  options: { isProduction: boolean; requireExplicitOrigin: boolean }
): SameOriginCheckResult {
  if (!expectedHost) {
    return { ok: false, status: 400, error: 'Invalid or missing Host header.' };
  }

  const secFetchSiteRaw = headers['sec-fetch-site'];
  const secFetchSite = Array.isArray(secFetchSiteRaw)
    ? secFetchSiteRaw[0]
    : secFetchSiteRaw;
  if (typeof secFetchSite === 'string' && secFetchSite.trim()) {
    const normalizedFetchSite = secFetchSite.trim().toLowerCase();
    if (
      normalizedFetchSite === 'cross-site' ||
      normalizedFetchSite === 'same-site'
    ) {
      return {
        ok: false,
        status: 403,
        error: 'Cross-origin request rejected by Fetch Metadata policy.',
      };
    }
  }

  const originRaw = headers.origin;
  const origin = Array.isArray(originRaw) ? originRaw[0] : originRaw;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      const originHost = new URL(origin.trim()).host.toLowerCase();
      if (originHost !== expectedHost) {
        return { ok: false, status: 403, error: 'Cross-origin request rejected.' };
      }
      return { ok: true };
    } catch {
      return { ok: false, status: 403, error: 'Invalid request origin.' };
    }
  }

  const refererRaw = headers.referer;
  const referer = Array.isArray(refererRaw) ? refererRaw[0] : refererRaw;
  if (typeof referer === 'string' && referer.trim()) {
    try {
      const refererHost = new URL(referer.trim()).host.toLowerCase();
      if (refererHost !== expectedHost) {
        return { ok: false, status: 403, error: 'Cross-origin referer rejected.' };
      }
      return { ok: true };
    } catch {
      return { ok: false, status: 403, error: 'Invalid request referer.' };
    }
  }

  if (options.isProduction && options.requireExplicitOrigin) {
    return {
      ok: false,
      status: 403,
      error: 'Missing Origin or Referer header on mutating API request.',
    };
  }

  return { ok: true };
}

export function createSessionToken(
  expectedHost: string,
  secret: Buffer,
  ttlMs = DEFAULT_SESSION_TTL_MS,
  nowMs = Date.now()
): { token: string; payload: SessionTokenPayload } {
  const payload: SessionTokenPayload = {
    sid: randomBytes(16).toString('base64url'),
    host: expectedHost.toLowerCase(),
    iat: nowMs,
    exp: nowMs + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return {
    token: `${encodedPayload}.${sig}`,
    payload,
  };
}

export function parseCookies(cookieHeader: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join(';') : cookieHeader;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export type SessionVerifyResult =
  | { ok: true; payload: SessionTokenPayload; error?: never }
  | { ok: false; error: string; payload?: never };

export function verifySessionToken(
  token: string | string[] | undefined,
  secret: Buffer,
  expectedHost: string | null,
  cookieSid?: string,
  nowMs = Date.now()
): SessionVerifyResult {
  if (!expectedHost) {
    return { ok: false, error: 'Invalid request host.' };
  }
  const rawToken = Array.isArray(token) ? token[0] : token;
  if (typeof rawToken !== 'string' || !rawToken.includes('.')) {
    return { ok: false, error: 'Missing or malformed session token.' };
  }

  const dotIdx = rawToken.indexOf('.');
  const encodedPayload = rawToken.slice(0, dotIdx);
  const providedSig = rawToken.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig || dotIdx !== rawToken.lastIndexOf('.')) {
    return { ok: false, error: 'Malformed session token.' };
  }

  const expectedSigBuf = createHmac('sha256', secret).update(encodedPayload).digest();
  let providedSigBuf: Buffer;
  try {
    providedSigBuf = Buffer.from(providedSig, 'base64url');
  } catch {
    return { ok: false, error: 'Invalid session token signature.' };
  }

  if (
    providedSigBuf.length !== expectedSigBuf.length ||
    !timingSafeEqual(providedSigBuf, expectedSigBuf)
  ) {
    return { ok: false, error: 'Invalid session token signature.' };
  }

  let payload: SessionTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'Invalid session token payload.' };
  }

  if (
    !payload ||
    typeof payload.sid !== 'string' ||
    payload.sid.length < 16 ||
    typeof payload.host !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    return { ok: false, error: 'Incomplete session token payload.' };
  }

  if (payload.host !== expectedHost.toLowerCase()) {
    return { ok: false, error: 'Session token host mismatch.' };
  }

  if (payload.exp <= nowMs) {
    return { ok: false, error: 'Session token expired.' };
  }

  if (typeof cookieSid === 'string' && cookieSid.length > 0) {
    const a = Buffer.from(cookieSid, 'utf8');
    const b = Buffer.from(payload.sid, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, error: 'Session cookie mismatch.' };
    }
  }

  return { ok: true, payload };
}

export function resolveForwardedProto(
  headers: IncomingHttpHeaders
): 'http' | 'https' | null {
  const raw = headers['x-forwarded-proto'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first !== 'string') return null;
  const candidate = first.split(',')[0].trim().toLowerCase();
  if (candidate === 'https' || candidate === 'http') {
    return candidate;
  }
  return null;
}

export function isHttpsRequest(
  reqSecure: boolean | undefined,
  headers: IncomingHttpHeaders
): boolean {
  return Boolean(reqSecure) || resolveForwardedProto(headers) === 'https';
}

export interface SecurityHeaderOptions {
  isProduction: boolean;
  isHttps: boolean;
}

export function buildContentSecurityPolicy(
  options: SecurityHeaderOptions
): string {
  const directives = [
    "default-src 'self'",
    options.isProduction
      ? "script-src 'self'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    ...(options.isProduction ? ["script-src-attr 'none'"] : []),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    options.isProduction
      ? "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com"
      : "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(options.isHttps ? ['upgrade-insecure-requests'] : []),
  ];
  return directives.join('; ');
}

export function buildSecurityHeaders(
  options: SecurityHeaderOptions
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy':
      'camera=(self), microphone=(self), geolocation=(), payment=()',
    'X-XSS-Protection': '0',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': buildContentSecurityPolicy(options),
  };

  if (options.isHttps) {
    headers['Strict-Transport-Security'] =
      'max-age=31536000; includeSubDomains; preload';
  }

  return headers;
}

