import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCertShareUrl,
  computeCertificateFingerprint,
  copyTextWithFallback,
  decodeSharePayload,
} from '../src/lib/shareCodec';

test('buildPublicCertShareUrl encodes clean share links and preserves Unicode round-trip', () => {
  const payload = {
    name: 'José García 🚀 田中',
    title: 'Master Interviewee',
    date: 'December 15, 2026',
  };
  const url = buildPublicCertShareUrl('https://interviewcoach.example/', payload);
  assert.ok(url.startsWith('https://interviewcoach.example/?cert='));

  const token = url.split('?cert=')[1];
  const decoded = decodeSharePayload(token);
  assert.deepEqual(decoded, payload);
});

test('computeCertificateFingerprint is deterministic, canonicalizes spacing/case, and distinguishes distinct awards', () => {
  const fpA = computeCertificateFingerprint({
    name: '  Ada Lovelace ',
    title: 'Top Performer',
    date: 'December 15, 2026',
  });
  const fpB = computeCertificateFingerprint({
    name: 'ada lovelace',
    title: 'top performer',
    date: 'december 15, 2026',
  });
  const fpOther = computeCertificateFingerprint({
    name: 'Ada Lovelace',
    title: 'Master Interviewee',
    date: 'December 15, 2026',
  });

  assert.match(fpA, /^IC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(fpA, fpB);
  assert.notEqual(fpA, fpOther);
});

test('copyTextWithFallback tries Clipboard API first, falls back to execCommand, and fails cleanly when blocked', async () => {
  const primary = await copyTextWithFallback('https://example.com/?cert=abc', {
    writeClipboard: async () => {},
  });
  assert.deepEqual(primary, { ok: true, method: 'clipboard' });

  const fallback = await copyTextWithFallback('https://example.com/?cert=abc', {
    writeClipboard: async () => {
      throw new Error('Permissions policy blocked clipboard-write');
    },
    execCommandCopy: () => true,
  });
  assert.deepEqual(fallback, { ok: true, method: 'fallback' });

  const blocked = await copyTextWithFallback('https://example.com/?cert=abc', {
    writeClipboard: async () => {
      throw new Error('Blocked');
    },
    execCommandCopy: () => false,
  });
  assert.deepEqual(blocked, { ok: false, method: 'none' });
});
