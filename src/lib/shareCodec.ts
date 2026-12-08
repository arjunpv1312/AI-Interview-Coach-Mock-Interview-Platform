export interface PublicCertPayload {
  name: string;
  title: string;
  date: string;
}

const MAX_SHARE_TOKEN_LENGTH = 4096;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const CHUNK_SIZE = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.byteLength));
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function cleanField(val: unknown, fallback: string, maxLen = 120): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function encodeSharePayload(payload: PublicCertPayload): string {
  const safePayload: PublicCertPayload = {
    name: cleanField(payload.name, 'Candidate'),
    title: cleanField(payload.title, 'Achievement'),
    date: cleanField(payload.date, 'Verified'),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(safePayload));
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function decodeSharePayload(
  rawToken: string | null | undefined
): PublicCertPayload | null {
  if (
    typeof rawToken !== 'string' ||
    !rawToken.trim() ||
    rawToken.length > MAX_SHARE_TOKEN_LENGTH
  ) {
    return null;
  }

  // Handle legacy URLs where '+' inside raw base64 became spaces via URLSearchParams
  const candidate = rawToken.trim().replace(/ /g, '+');
  const normalizedB64 = candidate.replace(/-/g, '+').replace(/_/g, '/');
  const padded =
    normalizedB64 + '='.repeat((4 - (normalizedB64.length % 4)) % 4);

  if (!/^[A-Za-z0-9+/=]+$/.test(padded)) {
    return null;
  }

  try {
    const bytes = base64ToBytes(padded);
    const decodedStr = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed: unknown = JSON.parse(decodedStr);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      Object.prototype.hasOwnProperty.call(obj, '__proto__') ||
      Object.prototype.hasOwnProperty.call(obj, 'constructor') ||
      Object.prototype.hasOwnProperty.call(obj, 'prototype')
    ) {
      return null;
    }
    const name = cleanField(obj.name, '');
    const title = cleanField(obj.title, '');
    const date = cleanField(obj.date, '');
    if (!name && !title) {
      return null;
    }
    return {
      name: name || 'Candidate',
      title: title || 'Achievement',
      date: date || 'Verified',
    };
  } catch {
    return null;
  }
}

export function sanitizeDownloadFilename(
  raw: string,
  fallback = 'Export',
  maxLen = 48
): string {
  const cleaned = (raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}
