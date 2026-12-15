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

export function buildPublicCertShareUrl(
  origin: string,
  payload: PublicCertPayload
): string {
  const cleanOrigin = (origin || '').trim().replace(/\/+$/, '');
  const token = encodeSharePayload(payload);
  return cleanOrigin ? `${cleanOrigin}/?cert=${token}` : `/?cert=${token}`;
}

export function computeCertificateFingerprint(
  payload: PublicCertPayload
): string {
  const canonical = `${cleanField(payload.name, 'Candidate').toLowerCase()}|${cleanField(payload.title, 'Achievement').toLowerCase()}|${cleanField(payload.date, 'Verified').toLowerCase()}`;
  const bytes = new TextEncoder().encode(canonical);

  let h1 = 0x811c9dc5;
  let h2 = 0x2c9277b5;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (b + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }

  const hex1 = h1.toString(16).toUpperCase().padStart(8, '0');
  const hex2 = h2.toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `IC-${hex1.slice(0, 4)}-${hex1.slice(4, 8)}-${hex2}`;
}

export interface ClipboardCopyResult {
  ok: boolean;
  method: 'clipboard' | 'fallback' | 'none';
}

export async function copyTextWithFallback(
  text: string,
  options?: {
    writeClipboard?: (value: string) => Promise<void>;
    execCommandCopy?: (value: string) => boolean;
  }
): Promise<ClipboardCopyResult> {
  if (!text) return { ok: false, method: 'none' };

  const writeClipboard =
    options?.writeClipboard ??
    (typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? (value: string) => navigator.clipboard.writeText(value)
      : undefined);

  if (writeClipboard) {
    try {
      await writeClipboard(text);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through to document execCommand fallback
    }
  }

  if (options?.execCommandCopy) {
    try {
      if (options.execCommandCopy(text)) {
        return { ok: true, method: 'fallback' };
      }
    } catch {
      return { ok: false, method: 'none' };
    }
    return { ok: false, method: 'none' };
  }

  if (typeof document !== 'undefined' && document.body) {
    let textarea: HTMLTextAreaElement | null = null;
    try {
      textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.className = 'sr-only';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied =
        typeof document.execCommand === 'function' &&
        document.execCommand('copy');
      return copied
        ? { ok: true, method: 'fallback' }
        : { ok: false, method: 'none' };
    } catch {
      return { ok: false, method: 'none' };
    } finally {
      if (textarea && textarea.parentNode) {
        textarea.parentNode.removeChild(textarea);
      }
    }
  }

  return { ok: false, method: 'none' };
}

